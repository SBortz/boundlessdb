/**
 * Commands that got into each other's way take turns. It must never be more than politeness: no deadlock, no waiting for
 * others that have nothing to do with it.
 */

import { afterEach, expect, it, vi } from 'vitest';
import { createEventStore, type Event, InMemoryStorage } from '../src/index.js';
import { Turns } from '../src/turns.js';

const consistency = {
  eventTypes: {
    Added: { keys: [{ name: 'list', path: 'data.list' as const }] },
    Setting: { keys: [] },
  },
};
const store = () => createEventStore({ storage: new InMemoryStorage(), consistency });
type Added = Event<'Added', { list: string }>;
const add = (list: string, before?: () => Promise<unknown>) => ({
  query: (q: any) => q.matchKeys({ list }).matchType('Setting'),
  init: () => 0,
  evolve: (n: number) => n + 1,
  decide: async (): Promise<Added[]> => {
    await before?.();
    return [{ type: 'Added', data: { list } }];
  },
});
const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
afterEach(() => void vi.useRealTimers());

it('goes first come, first served, and leaves nothing behind', async () => {
  const turns = new Turns();
  const seen: number[] = [];
  const first = await turns.take(['a', 'b']);
  expect(first.waited).toBe(false);
  const others = [1, 2, 3].map(async i => {
    const turn = await turns.take(i % 2 ? ['b', 'a'] : ['a']);
    expect(turn.waited).toBe(true);
    seen.push(i);
    await later(2);
    turn.end();
  });
  expect(turns.isBusy(['x', 'b'])).toBe(true);
  expect(turns.isBusy(['x'])).toBe(false);
  first.end();
  first.end();
  await Promise.all(others);
  expect(seen).toEqual([1, 2, 3]);
  expect(turns.isBusy(['a', 'b'])).toBe(false);
});

it('gives up waiting after a second', async () => {
  vi.useFakeTimers();
  const turns = new Turns();
  const first = await turns.take(['a']);
  const second = turns.take(['a']);
  await vi.advanceTimersByTimeAsync(1100);
  (await second).end();
  // Still the turn of the first one
  expect(turns.isBusy(['a'])).toBe(true);
  first.end();
  expect(turns.isBusy(['a'])).toBe(false);
});

it('a decision may execute another command about the same', async () => {
  const s = store();
  let inner = 0;
  const nested = () =>
    s.execute<Added, number>(add('x', async () => inner++ < 6 && s.execute(add('x'))));
  await Promise.all([nested(), nested(), nested()]);
  expect((await s.query().matchKeys({ list: 'x' }).read()).count).toBeGreaterThanOrEqual(6);
}, 20_000);

it('does not wait for commands about something else, even if they read the same settings', async () => {
  const s = store();
  // Both get into each other's way about x, and take long
  const slow = [0, 1].map(() => s.execute(add('x', () => later(150))));
  await later(200);
  const started = Date.now();
  await s.execute(add('y'));
  expect(Date.now() - started).toBeLessThan(100);
  await Promise.all(slow);
});

it('ends the turn if the decision refuses', async () => {
  const s = store();
  const refuse = () =>
    s.execute({
      ...add('x'),
      decide: (n: number) => (n > 0 ? Promise.reject(new Error('no')) : add('x').decide()),
    });
  const results = await Promise.allSettled([refuse(), refuse(), refuse()]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  const started = Date.now();
  await s.execute(add('x'));
  expect(Date.now() - started).toBeLessThan(100);
});
