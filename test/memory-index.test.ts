/**
 * The in-memory index may only make queries faster, never change what they find.
 * SQLite answers the same random questions and serves as the reference.
 */

import { describe, expect, it } from 'vitest';
import { InMemoryStorage } from '../src/storage/memory.js';
import { SqliteStorage } from '../src/storage/sqlite.js';
import type { ExtractedKey, QueryCondition } from '../src/types.js';

/** mulberry32: same seed, same sequence */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('InMemoryStorage index', () => {
  it.each([1, 2, 3, 4])('finds the same events as SQLite (seed %i)', async seed => {
    const next = random(seed);
    const int = (n: number) => Math.floor(next() * n);
    const type = () => 'ABCDE'[int(5)];
    const key = (): ExtractedKey => ({ name: ['x', 'y'][int(2)], value: String(int(10)) });
    const condition = (): QueryCondition =>
      [
        { type: type() },
        { types: [type(), type()] },
        { keys: [key()] },
        { keys: [key(), key()] },
        { type: type(), keys: [key()] },
        { types: [type(), type()], keys: [key(), key()] },
        { type: type(), key: 'x', value: String(int(10)) },
      ][int(7)] as QueryCondition;

    const memory = new InMemoryStorage();
    const sqlite = new SqliteStorage(':memory:');
    for (let round = 0; round < 30; round++) {
      const events = Array.from({ length: 1 + int(6) }, (_, i) => ({
        id: `${round}-${i}`,
        type: type(),
        data: { round, i },
        timestamp: new Date('2026-02-20T10:00:00Z'),
      }));
      const keys = events.map(() =>
        next() < 0.2
          ? []
          : next() < 0.5
            ? [key()]
            : [
                { name: 'x', value: String(int(10)) },
                { name: 'y', value: String(int(10)) },
              ]
      );
      await memory.appendWithCondition(events, keys, null);
      await sqlite.appendWithCondition(events, keys, null);

      for (let i = 0; i < 20; i++) {
        const conditions = Array.from({ length: int(4) }, condition);
        const from = [undefined, 0n, BigInt(int(120))][int(3)];
        const limit = [undefined, 3][int(2)];
        const backwards = next() < 0.3;
        const found = await memory.query(conditions, from, limit, backwards);

        // SQLite only decides which events match, range and order are applied here
        let expected = await sqlite.query(conditions);
        if (from !== undefined) {
          expected = expected.filter(e => (backwards ? e.position < from : e.position > from));
        }
        if (backwards) expected.reverse();

        expect(
          found.map(e => e.id),
          JSON.stringify({ conditions, from: String(from), limit, backwards })
        ).toEqual(expected.slice(0, limit).map(e => e.id));
      }
    }
    await sqlite.close();
  });

  it('follows new keys after a reindex and forgets everything after clear()', async () => {
    const storage = new InMemoryStorage();
    const event = { id: '1', type: 'A', data: { city: 'Bern' }, timestamp: new Date() };
    await storage.appendWithCondition([event], [[{ name: 'x', value: '1' }]], null);

    storage.reindexBatch(e => [{ name: 'city', value: (e.data as { city: string }).city }]);
    expect(await storage.query([{ keys: [{ name: 'x', value: '1' }] }])).toEqual([]);
    expect(await storage.query([{ keys: [{ name: 'city', value: 'Bern' }] }])).toHaveLength(1);

    storage.clear();
    expect(await storage.query([{ type: 'A' }])).toEqual([]);
    await storage.appendWithCondition([event], [[{ name: 'x', value: '1' }]], null);
    expect(await storage.query([{ type: 'A', keys: [{ name: 'x', value: '1' }] }])).toHaveLength(1);
  });

  it('counts an event with the same key twice only once', async () => {
    const storage = new InMemoryStorage();
    const twice = [
      { name: 'x', value: '1' },
      { name: 'x', value: '1' },
    ];
    await storage.appendWithCondition(
      [{ id: '1', type: 'A', data: {}, timestamp: new Date() }],
      [twice],
      null
    );
    expect(await storage.query([{ keys: [twice[0]] }])).toHaveLength(1);
  });
});
