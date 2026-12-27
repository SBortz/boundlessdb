/**
 * PostgreSQL: appends that arrive at the same time share a transaction. Nobody may notice, except that it is faster.
 */

import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEventStore,
  DuplicateEventError,
  type ExtractedKey,
  type QueryCondition,
} from '../src/index.js';
import type { EventToStore, StorageAppendCondition } from '../src/storage/interface.js';
import type { PostgresStorage } from '../src/storage/postgres.js';
import { emptyPostgres, POSTGRES_URL } from './storages.js';

let counter = 0;
const event = (type: string, id = `e${++counter}`): EventToStore => ({
  id,
  type,
  data: {},
  timestamp: new Date(),
});
const key = (name: string, value: string): ExtractedKey => ({ name, value });

describe.skipIf(!POSTGRES_URL)('appends at the same time', () => {
  let storage: PostgresStorage;
  let pool: Pool;
  /** Statements that end a transaction with something stored */
  let commits: number;
  beforeEach(async () => {
    storage = await emptyPostgres();
    pool = (storage as unknown as { pool: Pool }).pool;
    commits = 0;
    pool.on('connect', client => {
      const query = client.query.bind(client) as (...args: unknown[]) => unknown;
      client.query = ((...args: unknown[]) => {
        if (String(args[0]).includes('COMMIT')) commits++;
        return query(...args);
      }) as typeof client.query;
    });
    // Only new connections are counted
    const idle = await pool.connect();
    idle.release(true);
  });
  afterEach(() => storage.close());

  const append = (type: string, value: string, condition: StorageAppendCondition | null = null) =>
    storage.appendWithCondition([event(type)], [[key('k', value)]], condition);

  it('share transactions, and each gets its own position', async () => {
    const results = await Promise.all(
      Array.from({ length: 250 }, (_, i) =>
        storage.appendWithCondition(
          [event('A', `x${i}`), event('B', `y${i}`)],
          [[key('k', `${i}`)], []],
          { failIfEventsMatch: [{ keys: [key('k', `${i}`)] }] }
        )
      )
    );
    expect(commits).toBeLessThan(10);
    const all = await storage.query([]);
    expect(all).toHaveLength(500);
    const idAt = new Map(all.map(e => [e.position, e.id]));
    results.forEach((r, i) => expect(idAt.get(r.position!)).toBe(`y${i}`));
  });

  it('of several about the same, one wins, and the others hear of it', async () => {
    const condition = { failIfEventsMatch: [{ keys: [key('k', 'seat')] }] };
    const results = await Promise.all([
      append('Other', 'x'),
      append('Booked', 'seat', condition),
      append('Booked', 'seat', condition),
      append('Booked', 'seat', condition),
      append('Other', 'y', { failIfEventsMatch: [{ type: 'Nothing' }] }),
      // Without a condition of its own nothing can be in its way
      append('Note', 'seat'),
    ]);
    expect(results.map(r => r.conflicting?.length ?? 0)).toEqual(
      [0, 0, 1, 1, 0, 0].map(n => n && expect.any(Number))
    );
    expect(results[2].conflicting![0].position).toBe(results[1].position);
    expect((await storage.query([{ type: 'Booked' }])).length).toBe(1);
    // An empty list of conditions means: any event at all
    const [, second] = await Promise.all([
      append('Other', 'z'),
      append('Other', 'z', { failIfEventsMatch: [], after: await storage.getLatestPosition() }),
    ]);
    expect(second.conflicting).toHaveLength(1);
  });

  it('never store a decision that something was in the way of, whatever comes together', async () => {
    const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const types = ['A', 'B', 'C'];
    const randomKeys = () =>
      ['x', 'y'].filter(() => Math.random() < 0.6).map(name => key(name, pick(['1', '2', '3'])));
    const randomCondition = (): QueryCondition => {
      const keys = randomKeys();
      if (keys.length === 0) return pick([{ type: pick(types) }, { types: ['A', 'C'] }]);
      return pick<QueryCondition>([
        { keys },
        { type: pick(types), keys },
        { types: ['A', 'B'], keys },
      ]);
    };
    let conflicts = 0;
    for (let round = 0; round < 12; round++) {
      const seen = await storage.getLatestPosition();
      const tried = Array.from({ length: 60 }, () => {
        const events = Array.from({ length: pick([1, 1, 2]) }, () => event(pick(types)));
        const condition = {
          failIfEventsMatch: Array.from({ length: pick([1, 1, 2]) }, randomCondition),
          after: seen,
        };
        return { events, keys: events.map(randomKeys), condition };
      });
      const results = await Promise.all(
        tried.map(t => storage.appendWithCondition(t.events, t.keys, t.condition))
      );
      for (const [i, { position, conflicting }] of results.entries()) {
        // Asked again, now that everything is there: PostgreSQL itself says what was in the way
        const matching = await storage.query(tried[i].condition.failIfEventsMatch, seen);
        const own = new Set(tried[i].events.map(e => e.id));
        if (position !== undefined) {
          expect(matching.filter(e => e.position < position && !own.has(e.id))).toEqual([]);
        } else {
          conflicts++;
          const ids = new Set(matching.map(e => e.id));
          expect(conflicting!.length).toBeGreaterThan(0);
          expect(conflicting!.every(e => ids.has(e.id))).toBe(true);
        }
      }
    }
    expect(conflicts).toBeGreaterThan(50);
  }, 60_000);

  it('do not suffer from one that does not work', async () => {
    await storage.appendWithCondition([event('A', 'taken')], [[]], null);
    const results = await Promise.allSettled([
      append('A', '1'),
      storage.appendWithCondition([event('A', 'taken')], [[]], null),
      append('A', '2'),
      storage.appendWithCondition([event('A')], [[key('k', 'null byte \0')]], null),
      storage.appendWithCondition([event('A', 'twice')], [[]], null),
      storage.appendWithCondition([event('A', 'twice')], [[]], null),
      append('A', '3'),
    ]);
    expect(results.map(r => r.status === 'fulfilled')).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(DuplicateEventError);
    expect((results[5] as PromiseRejectedResult).reason).toBeInstanceOf(DuplicateEventError);
    expect(await storage.query([])).toHaveLength(5);
  });

  it('only those with an outdated config are refused', async () => {
    const config = (path: 'data.a' | 'data.b') => ({
      storage,
      consistency: { eventTypes: { A: { keys: [{ name: 'k', path }] } } },
    });
    await createEventStore(config('data.a')).append([{ type: 'A', data: { a: '1' } }], null);
    const results = await Promise.allSettled([
      append('A', '1'),
      storage.appendWithCondition([event('A')], [[]], null, { configHash: 'another' }),
      append('A', '2'),
    ]);
    expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });

  it('all fail if the connection is lost, nothing is tried twice, and then it goes on', async () => {
    const other = await emptyPostgres();
    const blocker = await (other as unknown as { pool: Pool }).pool.connect();
    await blocker.query('BEGIN; LOCK TABLE append_lock IN EXCLUSIVE MODE');
    const waiting = Promise.allSettled([append('A', '1'), append('A', '2')]);
    let ended = 0;
    while (ended === 0) {
      const { rowCount } = await blocker.query(
        `SELECT pg_terminate_backend(pid) FROM pg_locks
         WHERE relation = 'append_lock'::regclass AND NOT granted`
      );
      ended = rowCount ?? 0;
    }
    expect((await waiting).map(r => r.status)).toEqual(['rejected', 'rejected']);
    await blocker.query('ROLLBACK');
    blocker.release();
    await append('A', '3');
    expect(await storage.query([])).toHaveLength(1);
    await other.close();
  });

  it('are finished before the storage closes', async () => {
    const all = Array.from({ length: 150 }, (_, i) => append('A', `${i}`));
    await storage.close();
    await Promise.all(all);
    storage = await emptyPostgresWithout();
  });
  // Leaves what is stored, afterEach closes it
  const emptyPostgresWithout = async () => {
    const { PostgresStorage } = await import('../src/storage/postgres.js');
    const next = new PostgresStorage(POSTGRES_URL!);
    await next.init();
    expect(await next.query([])).toHaveLength(150);
    return next;
  };
});
