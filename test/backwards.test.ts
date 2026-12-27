/**
 * backwards() together with fromPosition(), for every kind of condition: continues before the position, newest first
 */

import { describe, expect, it } from 'vitest';
import { createEventStore, type QueryCondition } from '../src/index.js';
import { STORAGES } from './storages.js';

const a = { name: 'a', value: '1' };
const b = { name: 'b', value: '2' };
const CONDITIONS: [string, QueryCondition[]][] = [
  ['all events', []],
  ['type', [{ type: 'X' }]],
  ['several types', [{ types: ['X', 'Y'] }]],
  ['key', [{ keys: [a] }]],
  ['several keys', [{ keys: [a, b] }]],
  ['type and key', [{ type: 'X', keys: [a] }]],
  ['type and several keys', [{ type: 'X', keys: [a, b] }]],
  ['several types and key', [{ types: ['X', 'Y'], keys: [a] }]],
  ['several types and keys', [{ types: ['X', 'Y'], keys: [a, b] }]],
  ['several conditions', [{ type: 'X' }, { keys: [a] }, { types: ['X', 'Y'], keys: [b] }]],
];

describe.each(STORAGES)('backwards() from a position (%s)', (_name, open) => {
  it.each(CONDITIONS)('%s', async (_condition, conditions) => {
    const storage = await open();
    const store = createEventStore({
      storage,
      consistency: {
        eventTypes: {
          X: {
            keys: [
              { name: 'a', path: 'data.a' },
              { name: 'b', path: 'data.b' },
            ],
          },
        },
      },
    });
    await store.append(
      Array.from({ length: 6 }, () => ({ type: 'X', data: { a: '1', b: '2' } })),
      null
    );
    const read = async (fromPosition: bigint, limit?: number) =>
      (await store.read({ conditions, fromPosition, backwards: true, limit })).events.map(e =>
        Number(e.position)
      );
    expect(await read(4n)).toEqual([3, 2, 1]);
    expect(await read(4n, 2)).toEqual([3, 2]);
    expect(await read(1n)).toEqual([]);
    expect(
      (await store.read({ conditions, fromPosition: 4n })).events.map(e => Number(e.position))
    ).toEqual([5, 6]);
    await store.close();
  });
});
