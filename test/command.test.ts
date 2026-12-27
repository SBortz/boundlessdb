/**
 * execute(): decisions in one call, with snapshots and ids
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Command,
  type ConsistencyConfig,
  createEventStore,
  DuplicateEventError,
  type Event,
  EventStore,
  InMemoryStorage,
  TooManyConflictsError,
} from '../src/index.js';
import { STORAGES } from './storages.js';

type Subscribed = Event<'Subscribed', { course: string; student: string }>;
type Changed = Event<'CapacityChanged', { course: string; capacity: number }>;
type Events = Subscribed | Changed;
type State = { capacity: number; students: string[] };
const consistency: ConsistencyConfig = {
  eventTypes: {
    Subscribed: { keys: [{ name: 'course', path: 'data.course' }] },
    CapacityChanged: { keys: [{ name: 'course', path: 'data.course' }] },
  },
};
const evolve = (s: State, e: Events): State =>
  e.type === 'CapacityChanged'
    ? { ...s, capacity: e.data.capacity }
    : { ...s, students: [...s.students, e.data.student] };
const subscribe = (
  student: string,
  more: Partial<Command<Events, State>> = {}
): Command<Events, State> => ({
  query: q => q.matchKeys({ course: 'cs101' }),
  init: () => ({ capacity: 0, students: [] }),
  evolve,
  decide: state => {
    if (state.students.length >= state.capacity) throw new Error('Course is full');
    return [{ type: 'Subscribed', data: { course: 'cs101', student } }];
  },
  ...more,
});
const capacity = (n: number): Changed => ({
  type: 'CapacityChanged',
  data: { course: 'cs101', capacity: n },
});

const stores: EventStore[] = [];
const track = (store: EventStore) => (stores.push(store), store);
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) await store.close();
});

describe.each(STORAGES)('%s', (_name, open) => {
  const start = async () => track(createEventStore({ storage: await open(), consistency }));
  const students = async (store: EventStore) =>
    (await store.query().matchType('Subscribed').read()).events.map(e => e.data.student);

  it('never gives away more seats than there are, however many come at once', async () => {
    const store = await start();
    await store.append([capacity(5)], null);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => store.execute(subscribe(`s${i}`, { maxAttempts: 50 })))
    );
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(5);
    for (const r of results)
      if (r.status === 'rejected') expect(r.reason.message).toBe('Course is full');
    expect(new Set(await students(store)).size).toBe(5);
  });

  it('decides again with the events from the conflict, without reading once more', async () => {
    const store = await start();
    await store.append([capacity(2)], null);
    const read = vi.spyOn(store, 'read');
    const seen: number[] = [];
    const command = subscribe('late');
    const result = await store.execute({
      ...command,
      decide: async state => {
        seen.push(state.students.length);
        if (seen.length === 1) await store.append(await subscribe('fast').decide(state), null);
        return command.decide(state);
      },
    });
    expect(seen).toEqual([0, 1]);
    expect(result).toMatchObject({ attempts: 2, position: 3n, duplicate: false });
    expect(result.events).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await students(store)).toEqual(['fast', 'late']);
  });

  it('everybody gets a turn, however many want the same', async () => {
    const store = await start();
    await store.append([capacity(1000)], null);
    const CLIENTS = 12;
    const EACH = 6;
    const order: number[] = [];
    const attempts = await Promise.all(
      Array.from({ length: CLIENTS }, async (_, client) => {
        let most = 0;
        for (let i = 0; i < EACH; i++) {
          const result = await store.execute(subscribe(`${client}/${i}`));
          most = Math.max(most, result.attempts);
          order.push(client);
        }
        return most;
      })
    );
    expect(new Set(await students(store)).size).toBe(CLIENTS * EACH);
    // Usually one to three. Without turns one of them wins again and again, and the others give up after ten
    expect(Math.max(...attempts)).toBeLessThanOrEqual(8);
    const half = order.slice(0, order.length / 2);
    expect(new Set(half).size).toBe(CLIENTS);
  });

  it('a command with an id happens once, also when it comes twice at the same time', async () => {
    const store = await start();
    await store.append([capacity(1)], null);
    const command = subscribe('alice', { id: 'request-1', maxAttempts: 50 });
    const results = await Promise.all([1, 2, 3].map(() => store.execute(command)));
    expect(results.filter(r => !r.duplicate)).toHaveLength(1);
    // Without the id this would now be "Course is full"
    expect(await store.execute(command)).toMatchObject({ duplicate: true, events: [] });
    expect(await students(store)).toEqual(['alice']);
  });

  it('append() refuses an id that is already stored, and stores nothing of the rest', async () => {
    const store = await start();
    await store.append([{ ...capacity(1), id: 'one' }], null);
    expect((await store.all().read()).events[0].id).toBe('one');
    await expect(store.append([capacity(2), { ...capacity(3), id: 'one' }], null)).rejects.toThrow(
      DuplicateEventError
    );
    await expect(
      store.append(
        [
          { ...capacity(2), id: 'two' },
          { ...capacity(3), id: 'two' },
        ],
        null
      )
    ).rejects.toThrow(DuplicateEventError);
    expect((await store.all().read()).count).toBe(1);
    await store.append([{ ...capacity(2), id: 'two' }], null);
  });

  it('a snapshot saves reading, and changes nothing about the decision', async () => {
    const store = await start();
    await store.append([capacity(60)], null);
    const loaded: number[] = [];
    const evolveCounted = vi.fn(evolve);
    const run = (student: string, version = 1) =>
      store.execute(
        subscribe(student, {
          evolve: evolveCounted,
          snapshot: { name: 'course', key: 'cs101', every: 10, version },
        })
      );
    for (let i = 0; i < 40; i++) {
      evolveCounted.mockClear();
      await run(`s${i}`);
      loaded.push(evolveCounted.mock.calls.length);
    }
    // At most ten events to read, instead of forty in the end
    expect(Math.max(...loaded)).toBe(10);
    expect(await students(store)).toEqual(Array.from({ length: 40 }, (_, i) => `s${i}`));

    // Another version starts from the beginning
    evolveCounted.mockClear();
    await run('v2', 2);
    expect(evolveCounted).toHaveBeenCalledTimes(41);
    await store.removeSnapshots('course');
    evolveCounted.mockClear();
    await run('new');
    expect(evolveCounted).toHaveBeenCalledTimes(42);
  });

  it('a snapshot does not hide what others append', async () => {
    const store = await start();
    await store.append([capacity(12)], null);
    const snapshot = { name: 'course', key: 'cs101', every: 3 };
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        store.execute(subscribe(`s${i}`, { snapshot, maxAttempts: 99 }))
      )
    );
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(12);
    expect(await students(store)).toHaveLength(12);
  });
});

describe('special cases', () => {
  const memory = (config = consistency, storage = new InMemoryStorage()) =>
    track(createEventStore({ storage, consistency: config }));

  it('an empty decision appends nothing', async () => {
    const store = memory();
    await store.append([capacity(1)], null);
    const result = await store.execute(subscribe('x', { decide: () => [] }));
    expect(result).toEqual({ events: [], position: 1n, attempts: 1, duplicate: false });
    expect((await store.all().read()).count).toBe(1);
  });

  it('gives up after maxAttempts', async () => {
    const store = memory();
    await store.append([capacity(99)], null);
    const command = subscribe('unlucky', { maxAttempts: 3 });
    const decide = vi.fn(async (state: State) => {
      await store.append(await subscribe('other').decide(state), null);
      return command.decide(state);
    });
    await expect(store.execute({ ...command, decide })).rejects.toThrow(TooManyConflictsError);
    expect(decide).toHaveBeenCalledTimes(3);
  });

  it('refuses a query that would not see everything', async () => {
    const store = memory();
    const query: Command<Events, State>['query'] = q => q.matchKeys({ course: 'cs101' }).limit(5);
    await expect(store.execute(subscribe('x', { query }))).rejects.toThrow('cannot use .limit()');
  });

  it('ignores a snapshot from another config', async () => {
    const storage = new InMemoryStorage();
    const snapshot = { name: 'course', key: 'cs101', every: 1 };
    const store = memory(consistency, storage);
    await store.append([capacity(3)], null);
    await store.execute(subscribe('a', { snapshot }));
    const other = memory({ eventTypes: { ...consistency.eventTypes, X: { keys: [] } } }, storage);
    const count = vi.fn(evolve);
    await other.execute(subscribe('b', { snapshot, evolve: count }));
    expect(count).toHaveBeenCalledTimes(2);
  });

  it('a snapshot that cannot be saved does not stop the command', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = new InMemoryStorage();
    const store = memory(consistency, storage);
    await store.append([capacity(3)], null);
    vi.spyOn(storage.projections, 'save').mockRejectedValue(new Error('disk full'));
    const result = await store.execute(
      subscribe('a', { snapshot: { name: 'c', key: 'cs101', every: 1 } })
    );
    expect(result.events).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
