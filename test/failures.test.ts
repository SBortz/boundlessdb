/**
 * Whatever runs in the background must not end unnoticed
 */

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { createEventStore, type Event, InMemoryStorage } from '../src/index.js';

const open = () =>
  createEventStore({
    storage: new InMemoryStorage(),
    consistency: { eventTypes: { A: { keys: [] } } },
  });
let store: ReturnType<typeof open>;
let log: MockInstance;
const rejections: unknown[] = [];
const remember = (error: unknown) => void rejections.push(error);

beforeEach(async () => {
  process.on('unhandledRejection', remember);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  store = open();
  await store.append([{ type: 'A', data: {} }], null);
});
afterEach(async () => {
  await store.close();
  await new Promise(resolve => setTimeout(resolve, 20));
  process.off('unhandledRejection', remember);
  expect(rejections.splice(0)).toEqual([]);
  log.mockRestore();
});

const bug = new Error('bug');
const fail = () => {
  throw bug;
};
const kinds = {
  subscription: (onError?: (error: unknown) => void) =>
    store.all().subscribe({ onEvents: fail, onError }),
  projection: (onError?: (error: unknown) => void) =>
    store.projection<Event, number>({ name: 'n', init: () => 0, evolve: fail, onError }).start(),
};

describe.each(Object.entries(kinds))('a %s that fails', (kind, start) => {
  it('is written to the console, once', async () => {
    const it = start();
    expect(it.error).toBeUndefined();
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log.mock.calls[0][0].toLowerCase()).toContain(kind);
    expect(log.mock.calls[0][0]).toContain('position 0');
    expect(log.mock.calls[0][1]).toBe(bug);
    expect(it.error).toBe(bug);
  });

  it('calls onError instead', async () => {
    const onError = vi.fn();
    start(onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError).toHaveBeenCalledWith(bug);
    expect(log).not.toHaveBeenCalled();
  });

  it('is left to whoever waits for done', async () => {
    await expect(start().done).rejects.toBe(bug);
    expect(log).not.toHaveBeenCalled();
  });

  it('is not reported again by close()', async () => {
    start();
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    await store.close();
    expect(log).toHaveBeenCalledTimes(1);
  });
});

it('nothing is reported for what is stopped', async () => {
  const subscription = store.all().subscribe({ onEvents: () => {} });
  const projection = store
    .projection<Event, number>({ name: 'n', init: () => 0, evolve: n => n + 1 })
    .start();
  await projection.waitFor();
  await subscription.stop();
  await projection.stop();
  expect(subscription.error).toBeUndefined();
  expect(projection.error).toBeUndefined();
  expect(log).not.toHaveBeenCalled();
});

it('a projection can start again after an error', async () => {
  let broken = true;
  const projection = store.projection<Event, number>({
    name: 'n',
    init: () => 0,
    evolve: n => (broken ? fail() : n + 1),
  });
  await expect(projection.start().done).rejects.toBe(bug);
  broken = false;
  await projection.stop();
  await projection.start().waitFor();
  expect(projection.error).toBeUndefined();
  expect(await projection.get()).toBe(1);
});
