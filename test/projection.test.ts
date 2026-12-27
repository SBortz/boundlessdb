/**
 * Projections: built once, remembered, and exactly once per event
 */

import type { Database } from 'better-sqlite3';
import type { PoolClient } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createEventStore,
  type Event,
  EventStore,
  InMemoryStorage,
  SqliteStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { type AnyStorage, emptyPostgres, POSTGRES_URL, STORAGES } from './storages.js';

type Added = Event<'Added', { id: string; n: number }>;
type Removed = Event<'Removed', { id: string }>;
type Events = Added | Removed;
const consistency = {
  eventTypes: Object.fromEntries(
    ['Added', 'Removed', 'Other'].map(t => [t, { keys: [{ name: 'id', path: 'data.id' }] }])
  ),
};
const added = (id: string, n = 1): Added => ({ type: 'Added', data: { id, n } });
const removed = (id: string): Removed => ({ type: 'Removed', data: { id } });
const other = { type: 'Other', data: { id: 'x' } };

const stores: EventStore[] = [];
const on = (storage: AnyStorage) => {
  const store = createEventStore({ storage, consistency });
  stores.push(store);
  return store;
};
afterEach(async () => {
  for (const store of stores.splice(0)) await store.close();
});

/** Sum of n by id, gone after Removed */
const sums = (store: EventStore, extra: object = {}) =>
  store.projection<Events, { sum: number; events: number }>({
    name: 'sums',
    query: q => q.matchType('Added', 'Removed'),
    key: e => e.data.id,
    init: () => ({ sum: 0, events: 0 }),
    evolve: (s, e) =>
      e.type === 'Removed' ? undefined : { sum: s.sum + e.data.n, events: s.events + 1 },
    ...extra,
  });

describe.each(STORAGES)('%s', (_name, open) => {
  it('builds states by key, keeps up and can wait for an append', async () => {
    const store = on(await open());
    await store.append([added('a', 2), added('b', 5), other, added('a', 3)], null);
    const projection = sums(store).start();
    await projection.waitFor();
    expect(await projection.getAll()).toEqual(
      new Map([
        ['a', { sum: 5, events: 2 }],
        ['b', { sum: 5, events: 1 }],
      ])
    );
    const result = await store.append([added('a', 1), removed('b')], null);
    if (result.conflict) throw new Error();
    await projection.waitFor(result.position);
    expect(await projection.get('a')).toEqual({ sum: 6, events: 3 });
    expect(await projection.get('b')).toBeUndefined();
    expect(projection.position).toBe(6n);
  });

  it('keeps a single state without a key', async () => {
    const store = on(await open());
    const count = store.projection<Events, number>({
      name: 'count',
      init: () => 0,
      evolve: n => n + 1,
    });
    expect(await count.get()).toBeUndefined();
    await store.append([added('a'), other], null);
    await count.start().waitFor();
    expect(await count.get()).toBe(2);
  });

  it('continues after a restart instead of reading everything again', async () => {
    const storage = await open();
    const store = on(storage);
    await store.append([added('a'), added('a')], null);
    const evolve = vi.fn((n: number) => n + 1);
    const definition = { name: 'n', init: () => 0, evolve };
    const first = store.projection<Events, number>(definition).start();
    await first.waitFor();
    await first.stop();
    expect(evolve).toHaveBeenCalledTimes(2);
    await store.append([added('a')], null);

    const second = store.projection<Events, number>(definition);
    expect(await second.get()).toBe(2);
    await second.start().waitFor();
    expect(evolve).toHaveBeenCalledTimes(3);
    expect(await second.get()).toBe(3);
  });

  it('remembers how far it looked, even if nothing matched', async () => {
    const storage = await open();
    const store = on(storage);
    await store.append([other, other, other], null);
    const projection = sums(store).start();
    await projection.waitFor();
    await projection.stop();
    expect(await storage.projections.loadPosition('sums', 1)).toBe(3n);
  });

  it('stops with the error, changes nothing, and continues after the fix', async () => {
    const store = on(await open());
    await store.append([added('a'), added('b'), added('a')], null);
    const broken = sums(store, {
      evolve: (s: { sum: number; events: number }, e: Events) => {
        if (e.data.id === 'b') throw new Error('bug');
        return { ...s, events: s.events + 1 };
      },
    }).start();
    await expect(broken.waitFor()).rejects.toThrow('bug');
    await expect(broken.done).rejects.toThrow('bug');
    expect((await broken.getAll()).size).toBe(0);

    const fixed = sums(store).start();
    await fixed.waitFor();
    expect(await fixed.get('a')).toEqual({ sum: 2, events: 2 });
  });

  it('builds a new version next to the old one', async () => {
    const store = on(await open());
    await store.append([added('a', 2)], null);
    const one = sums(store).start();
    await one.waitFor();
    const two = sums(store, { version: 2, evolve: () => ({ sum: -1, events: 0 }) }).start();
    await two.waitFor();
    expect(await one.get('a')).toEqual({ sum: 2, events: 1 });
    expect(await two.get('a')).toEqual({ sum: -1, events: 0 });
    await one.stop();
    await store.removeProjection('sums', { below: 2 });
    expect(await one.get('a')).toBeUndefined();
    expect(await two.get('a')).toEqual({ sum: -1, events: 0 });
    await two.stop();
    await store.removeProjection('sums');
    expect(await two.get('a')).toBeUndefined();
  });

  it('counts every event once, although two run it and others write', async () => {
    const storage = await open();
    const store = on(storage);
    const runs = [1, 2].map(() => sums(store, { batchSize: 5, pollInterval: 5 }).start());
    await Promise.all(
      ['a', 'b', 'c'].map(async id => {
        for (let i = 0; i < 40; i++) await store.append([added(id, i)], null);
      })
    );
    await Promise.all(runs.map(r => r.waitFor()));
    for (const id of ['a', 'b', 'c'])
      expect(await runs[0].get(id)).toEqual({ sum: 780, events: 40 });
  });

  it('gives a stored state that nobody can change from outside', async () => {
    const store = on(await open());
    await store.append([added('a')], null);
    const projection = sums(store).start();
    await projection.waitFor();
    (await projection.get('a'))!.sum = 99;
    expect((await projection.get('a'))!.sum).toBe(1);
  });

  it('waitFor() gives up after the timeout and when stopped', async () => {
    const store = on(await open());
    const projection = sums(store);
    await expect(projection.waitFor()).rejects.toThrow('not running');
    projection.start();
    await expect(projection.waitFor(10n, { timeout: 20 })).rejects.toThrow(
      'has not reached position 10'
    );
    const waiting = expect(projection.waitFor(10n)).rejects.toThrow('was stopped');
    await projection.stop();
    await waiting;
  });
});

describe('own tables', () => {
  it('SQLite: rows and position change together or not at all', async () => {
    const store = on(new SqliteStorage(':memory:'));
    let db: Database | undefined;
    let fail = true;
    await store.append([added('a', 1), added('b', 2)], null);
    const run = () =>
      store
        .projection<Added, Database>({
          name: 'table',
          query: q => q.matchType('Added'),
          handle: (events, tx) => {
            db = tx;
            tx.exec('CREATE TABLE IF NOT EXISTS totals (id TEXT PRIMARY KEY, n INTEGER)');
            for (const e of events)
              tx.prepare('INSERT INTO totals VALUES (?, ?)').run(e.data.id, e.data.n);
            if (fail) throw new Error('disk full');
          },
        })
        .start();
    await expect(run().waitFor()).rejects.toThrow('disk full');
    expect(
      db!.prepare(`SELECT name FROM sqlite_master WHERE name = 'totals'`).get()
    ).toBeUndefined();
    fail = false;
    await run().waitFor();
    expect(db!.prepare('SELECT sum(n) AS n FROM totals').get()).toEqual({ n: 3 });
  });

  it('SQLite: refuses an asynchronous handler', async () => {
    const store = on(new SqliteStorage(':memory:'));
    await store.append([added('a')], null);
    const projection = store.projection<Added>({ name: 'async', handle: async () => {} }).start();
    await expect(projection.waitFor()).rejects.toThrow('synchronous');
    // and leaves no open transaction behind
    expect((await store.append([added('b')], null)).conflict).toBe(false);
  });

  it.skipIf(!POSTGRES_URL)('PostgreSQL: two processes, every row once', async () => {
    const storage = await emptyPostgres();
    const second = new PostgresStorage(POSTGRES_URL!);
    await second.init();
    const [one, two] = [on(storage), on(second)];
    const pool = (storage as unknown as { pool: PoolClient }).pool;
    await pool.query('DROP TABLE IF EXISTS test_rows');
    await pool.query('CREATE TABLE test_rows (position BIGINT)');
    const runs = [one, two].map(store =>
      store
        .projection<Added, PoolClient>({
          name: 'rows',
          batchSize: 7,
          pollInterval: 5,
          handle: async (events, tx) => {
            for (const e of events)
              await tx.query('INSERT INTO test_rows VALUES ($1)', [e.position.toString()]);
          },
        })
        .start()
    );
    for (let i = 0; i < 60; i++) await (i % 2 ? one : two).append([added('a')], null);
    await Promise.all(runs.map(r => r.waitFor()));
    const { rows } = await pool.query(
      'SELECT count(*)::int AS n, count(DISTINCT position)::int AS d FROM test_rows'
    );
    expect(rows[0]).toEqual({ n: 60, d: 60 });
    await pool.query('DROP TABLE test_rows');
  });
});

it('checks the definition', () => {
  const store = on(new InMemoryStorage());
  const base = { init: () => 0, evolve: () => 0 };
  expect(() => store.projection({ ...base, name: '' })).toThrow('needs a name');
  expect(() => store.projection({ ...base, name: 'x', version: 0 })).toThrow('version');
  const running = store.projection({ ...base, name: 'x' }).start();
  expect(() => running.start()).toThrow('already running');
});
