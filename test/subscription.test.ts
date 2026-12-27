/**
 * stream() and subscribe()
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConfigMismatchError,
  createEventStore,
  EventStore,
  InMemoryStorage,
  SqliteStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { emptyPostgres, POSTGRES_URL, STORAGES } from './storages.js';

const consistency = {
  eventTypes: {
    A: { keys: [{ name: 'id', path: 'data.id' }] },
    B: { keys: [{ name: 'id', path: 'data.id' }] },
  },
};
const a = (n: number, id = '1') => ({ type: 'A', data: { id, n } });
const b = (n: number) => ({ type: 'B', data: { id: '1', n } });
const numbers = (events: { data: unknown }[]) => events.map(e => (e.data as { n: number }).n);
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
/** Only the signal can wake it up in time, not the interval */
const NEVER = 600_000;

const stores: EventStore[] = [];
const track = (store: EventStore) => (stores.push(store), store);
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) await store.close();
});

describe.each(STORAGES)('%s', (_name, open) => {
  const start = async () => track(createEventStore({ storage: await open(), consistency }));

  describe('stream()', () => {
    it('gives the same events as read(), over many batches', async () => {
      const store = await start();
      await store.append(
        range(0, 25).map(n => (n % 5 ? a(n) : b(n))),
        null
      );
      const collect = async (events: AsyncIterable<{ data: unknown }>) => {
        const all = [];
        for await (const e of events) all.push(e);
        return numbers(all);
      };
      const query = () => store.query().matchType('A');
      for (const batchSize of [1, 3, 20, 1000]) {
        expect(await collect(query().stream({ batchSize }))).toEqual(
          numbers((await query().read()).events)
        );
        expect(await collect(query().fromPosition(7n).limit(6).stream({ batchSize }))).toEqual(
          numbers((await query().fromPosition(7n).limit(6).read()).events)
        );
        expect(await collect(query().fromPosition(12n).backwards().stream({ batchSize }))).toEqual(
          numbers((await query().fromPosition(12n).backwards().read()).events)
        );
      }
    });

    it('ends at what was there at the beginning', async () => {
      const store = await start();
      await store.append(
        range(0, 5).map(n => a(n)),
        null
      );
      for (const backwards of [false, true]) {
        const query = store.all();
        if (backwards) query.backwards();
        const seen = [];
        for await (const e of query.stream({ batchSize: 2 })) {
          if (seen.push(e) > 20) break;
          await store.append([a(99)], null);
        }
        expect(seen.length).toBe(backwards ? 10 : 5);
      }
    });
  });

  describe('subscribe()', () => {
    it('catches up, then receives new events at once', async () => {
      const store = await start();
      await store.append([a(0), b(1), a(2)], null);
      const seen: number[] = [];
      const caughtUp: bigint[] = [];
      const subscription = store
        .query()
        .matchType('A')
        .subscribe({
          onEvents: events => void seen.push(...numbers(events)),
          onCaughtUp: position => void caughtUp.push(position),
          pollInterval: NEVER,
        });
      await vi.waitFor(() => expect(caughtUp).toEqual([3n]));
      expect(seen).toEqual([0, 2]);

      await store.append([a(3)], null);
      await vi.waitFor(() => expect(seen).toEqual([0, 2, 3]));
      // Not for us, but the position moves on
      await store.append([b(4)], null);
      await vi.waitFor(() => expect(subscription.position).toBe(5n));
      expect(seen).toEqual([0, 2, 3]);

      await subscription.stop();
      await store.append([a(5)], null);
      await new Promise(resolve => setTimeout(resolve, 30));
      expect(seen).toEqual([0, 2, 3]);
    });

    it('misses nothing and repeats nothing while others write', async () => {
      const store = await start();
      const seen: number[] = [];
      let running = 0;
      const subscription = store
        .query()
        .matchKeys({ id: '1' })
        .subscribe({
          batchSize: 7,
          pollInterval: NEVER,
          onEvents: async events => {
            expect(++running).toBe(1);
            await new Promise(resolve => setTimeout(resolve, 1));
            seen.push(...numbers(events));
            running--;
          },
        });
      await Promise.all(
        range(0, 5).map(async w => {
          for (let i = 0; i < 30; i++) await store.append([a(w * 100 + i), a(-1, 'other')], null);
        })
      );
      await vi.waitFor(() => expect(seen).toHaveLength(150), { timeout: 5000 });
      expect(new Set(seen).size).toBe(150);
      const inOrder = numbers((await store.query().matchKeys({ id: '1' }).read()).events);
      expect(seen).toEqual(inOrder);
      await subscription.stop();
    });

    it('continues from a remembered position', async () => {
      const store = await start();
      await store.append(
        range(0, 4).map(n => a(n)),
        null
      );
      const seen: number[] = [];
      const first = store.all().subscribe({
        batchSize: 2,
        onEvents: async (events, position) => {
          seen.push(...numbers(events));
          if (position === 2n) void first.stop();
        },
      });
      await first.done;
      expect(first.position).toBe(2n);
      const second = store
        .all()
        .fromPosition(first.position)
        .subscribe({
          onEvents: events => void seen.push(...numbers(events)),
        });
      await vi.waitFor(() => expect(seen).toEqual([0, 1, 2, 3]));
      await second.stop();
    });

    it('ends with the error of the handler, before the events it could not handle', async () => {
      const store = await start();
      await store.append(
        range(0, 3).map(n => a(n)),
        null
      );
      const subscription = store.all().subscribe({
        batchSize: 1,
        onEvents: events => {
          if (numbers(events)[0] === 1) throw new Error('cannot handle this');
        },
      });
      await expect(subscription.done).rejects.toThrow('cannot handle this');
      expect(subscription.position).toBe(1n);
    });

    it('close() waits for the running handler', async () => {
      const store = createEventStore({ storage: await open(), consistency });
      await store.append([a(0)], null);
      let finished = false;
      let started = false;
      store.all().subscribe({
        onEvents: async () => {
          started = true;
          await new Promise(resolve => setTimeout(resolve, 40));
          finished = true;
        },
      });
      await vi.waitFor(() => expect(started).toBe(true));
      await store.close();
      expect(finished).toBe(true);
    });
  });
});

describe('subscribe(), special cases', () => {
  const memory = () => track(createEventStore({ storage: new InMemoryStorage(), consistency }));

  it('cannot be limited or read backwards', () => {
    const options = { onEvents: () => {} };
    expect(() => memory().all().limit(3).subscribe(options)).toThrow('.limit()');
    expect(() => memory().all().backwards().subscribe(options)).toThrow('.backwards()');
    expect(() =>
      memory()
        .all()
        .subscribe({ ...options, batchSize: 0 })
    ).toThrow('batchSize');
  });

  it('tries again after a read error and reports it', async () => {
    const store = memory();
    await store.append([a(0)], null);
    const errors: unknown[] = [];
    const query = vi
      .spyOn(store.getStorage(), 'query')
      .mockRejectedValueOnce(new Error('connection lost'));
    const seen: number[] = [];
    store.all().subscribe({
      onEvents: events => void seen.push(...numbers(events)),
      onReadError: e => void errors.push(e),
    });
    await vi.waitFor(() => expect(seen).toEqual([0]));
    expect(errors).toHaveLength(1);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('works by polling with a storage that cannot tell', async () => {
    const storage = new InMemoryStorage();
    Object.defineProperty(storage, 'onAppend', { value: undefined });
    const store = track(createEventStore({ storage, consistency }));
    const seen: number[] = [];
    store.all().subscribe({ onEvents: e => void seen.push(...numbers(e)), pollInterval: 10 });
    await new Promise(resolve => setTimeout(resolve, 30));
    await store.append([a(1)], null);
    await vi.waitFor(() => expect(seen).toEqual([1]));
  });

  it('notices appends through another connection to the same SQLite file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'boundless-live-'));
    try {
      const [one, two] = [1, 2].map(() =>
        createEventStore({ storage: new SqliteStorage(join(dir, 'events.sqlite')), consistency })
      );
      const seen: number[] = [];
      one.all().subscribe({ onEvents: e => void seen.push(...numbers(e)), pollInterval: 10 });
      await two.append([a(1)], null);
      await vi.waitFor(() => expect(seen).toEqual([1]));
      await one.close();
      await two.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!POSTGRES_URL)('subscribe() with PostgreSQL', () => {
  const second = async () => {
    const storage = new PostgresStorage(POSTGRES_URL!);
    await storage.init();
    return track(createEventStore({ storage, consistency }));
  };
  const listeners = async (store: EventStore) =>
    (
      await (store.getStorage() as unknown as { pool: Pool }).pool.query(
        `SELECT pid FROM pg_stat_activity WHERE query LIKE 'LISTEN boundless%'`
      )
    ).rows.map(r => r.pid as number);

  it('hears at once of appends from another process', async () => {
    const one = track(createEventStore({ storage: await emptyPostgres(), consistency }));
    const two = await second();
    const seen: number[] = [];
    const subscription = one
      .all()
      .subscribe({ onEvents: e => void seen.push(...numbers(e)), pollInterval: NEVER });
    await vi.waitFor(async () => expect(await listeners(two)).toHaveLength(1));
    await two.append([a(1)], null);
    await vi.waitFor(() => expect(seen).toEqual([1]));
    await subscription.stop();
    await vi.waitFor(async () => expect(await listeners(two)).toHaveLength(0));
  });

  it('listens again after losing the connection, and catches up', async () => {
    const one = track(createEventStore({ storage: await emptyPostgres(), consistency }));
    const two = await second();
    const seen: number[] = [];
    one.all().subscribe({ onEvents: e => void seen.push(...numbers(e)), pollInterval: NEVER });
    await vi.waitFor(async () => expect(await listeners(two)).toHaveLength(1));
    const [pid] = await listeners(two);
    await (two.getStorage() as unknown as { pool: Pool }).pool.query(
      'SELECT pg_terminate_backend($1)',
      [pid]
    );
    await two.append([a(1)], null);
    await vi.waitFor(() => expect(seen).toEqual([1]), { timeout: 3000 });
    await two.append([a(2)], null);
    await vi.waitFor(() => expect(seen).toEqual([1, 2]), { timeout: 3000 });
  });

  it('ends if the config does not match the index', async () => {
    const storage = await emptyPostgres();
    await track(createEventStore({ storage, consistency })).append([a(1)], null);
    const changed = { eventTypes: { A: { keys: [{ name: 'other', path: 'data.n' }] } } };
    const other = createEventStore({ storage, consistency: changed });
    await expect(other.all().subscribe({ onEvents: () => {} }).done).rejects.toThrow(
      ConfigMismatchError
    );
  });
});
