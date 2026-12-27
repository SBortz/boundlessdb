/**
 * Commands of several processes that get into each other's way take turns. Here each "process" is a store with its own
 * connections, they know nothing of each other.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createEventStore, type Event, InMemoryStorage } from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import type { Turn } from '../src/turns.js';
import { emptyPostgres, POSTGRES_URL } from './storages.js';

const consistency = {
  eventTypes: { Booked: { keys: [{ name: 'course', path: 'data.course' as const }] } },
};
type Booked = Event<'Booked', { course: string }>;
const book = (course: string, seats = Infinity, before?: () => Promise<unknown>) => ({
  query: (q: any) => q.matchKeys({ course }),
  init: () => 0,
  evolve: (n: number) => n + 1,
  decide: async (n: number): Promise<Booked[]> => {
    await before?.();
    if (n >= seats) throw new Error('full');
    return [{ type: 'Booked', data: { course } }];
  },
});
const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

it('asks the storage only if somebody outside of this process was faster', async () => {
  const asked: string[][] = [];
  const storage = new InMemoryStorage() as InMemoryStorage & {
    takeTurn(topics: string[]): Promise<Turn>;
  };
  let ended = 0;
  storage.takeTurn = async topics => {
    asked.push(topics);
    return { waited: false, end: () => void ended++ };
  };
  const here = createEventStore({ storage, consistency });
  const elsewhere = createEventStore({ storage, consistency });

  await Promise.all(Array.from({ length: 5 }, () => here.execute(book('a'))));
  expect(asked).toHaveLength(0);

  let times = 0;
  const { attempts } = await here.execute(
    book('b', Infinity, async () => times++ < 2 && elsewhere.execute(book('b')))
  );
  expect(attempts).toBe(3);
  expect(asked).toHaveLength(1);
  // Now it is known that others are after it too, so the next one lines up at once. For something else nobody does
  await here.execute(book('b'));
  expect(asked).toHaveLength(2);
  await here.execute(book('c'));
  expect(asked).toHaveLength(2);
  expect(ended).toBe(2);
});

describe.skipIf(!POSTGRES_URL)('with PostgreSQL', () => {
  const open: PostgresStorage[] = [];
  const connect = async (max = 10) => {
    const storage = new PostgresStorage({ connectionString: POSTGRES_URL, max });
    await storage.init();
    open.push(storage);
    return storage;
  };
  afterEach(async () => {
    await Promise.all(open.splice(0).map(s => s.close()));
  });
  const isOver = async (turn: Promise<Turn>, ms: number) =>
    Promise.race([turn.then(() => true), later(ms).then(() => false)]);

  it('everybody gets through, and no seat is given twice', async () => {
    await (await emptyPostgres()).close();
    const results = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const store = createEventStore({ storage: await connect(), consistency });
        return Promise.allSettled(
          Array.from({ length: 5 }, async () => {
            for (let i = 0; i < 6; i++) await store.execute(book('last', 100));
          })
        );
      })
    );
    const reasons = results
      .flat()
      .flatMap(r => (r.status === 'rejected' ? [r.reason.message] : []));
    // 120 want one of 100 seats. Nobody gives up because of too many conflicts
    expect(new Set(reasons)).toEqual(new Set(['full']));
    const store = createEventStore({ storage: await connect(), consistency });
    expect((await store.query().matchKeys({ course: 'last' }).read()).count).toBe(100);
  }, 60_000);

  it('goes first come, first served, and only about the same', async () => {
    const [a, b, c] = [await connect(), await connect(), await connect()];
    const first = await a.takeTurn(['x', 'y'], 1000);
    expect(first.waited).toBe(false);
    const other = await b.takeTurn(['z'], 1000);
    expect(other.waited).toBe(false);
    other.end();

    const second = b.takeTurn(['y'], 5000);
    await later(100);
    const third = c.takeTurn(['y', 'x'], 5000);
    expect(await isOver(second, 100)).toBe(false);
    first.end();
    first.end();
    expect((await second).waited).toBe(true);
    expect(await isOver(third, 100)).toBe(false);
    (await second).end();
    (await third).end();
  });

  it('gives up waiting, and leaves nothing behind', async () => {
    const [a, b] = [await connect(), await connect()];
    const first = await a.takeTurn(['x'], 1000);
    const started = Date.now();
    (await b.takeTurn(['x'], 200)).end();
    expect(Date.now() - started).toBeLessThan(1000);
    first.end();
    const next = await b.takeTurn(['x'], 5000);
    expect(next.waited).toBe(false);
    next.end();
  });

  it('leaves enough connections for the appends, however small the pool', async () => {
    const few = await connect(4);
    const turns = await Promise.all(['a', 'b', 'c', 'd', 'e'].map(t => few.takeTurn([t], 1000)));
    const store = createEventStore({ storage: few, consistency });
    await store.execute(book('meanwhile'));
    turns.forEach(turn => turn.end());

    const [one, two] = [await connect(1), await connect(1)].map(storage =>
      createEventStore({ storage, consistency })
    );
    await Promise.all([one, two, one, two].map(s => s.execute(book('tiny'))));
  });

  it('a lost connection ends the turn and nothing else', async () => {
    const [a, b] = [await connect(2), await connect()];
    const first = await a.takeTurn(['x'], 1000);
    const { pool } = b as unknown as { pool: import('pg').Pool };
    await pool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted`
    );
    const second = await b.takeTurn(['x'], 5000);
    second.end();
    first.end();
    await createEventStore({ storage: a, consistency }).execute(book('after'));
    // The place in the pool is free again
    const again = await a.takeTurn(['x'], 1000);
    again.end();
  });
});
