/**
 * A typo in a query must not look like "nothing happened yet"
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ConsistencyConfig,
  createEventStore,
  type Event,
  InMemoryStorage,
  type QueryCondition,
  UnknownKeyError,
} from '../src/index.js';

type CourseEvent =
  | Event<'Created', { course: string }>
  | Event<'Subscribed', { course: string; student: string }>
  | Event<'Greeted', { student: string }>;

const key = (name: string) => ({ name, path: `data.${name}` as const });
const consistency: ConsistencyConfig = {
  eventTypes: {
    Created: { keys: [key('course')] },
    Subscribed: { keys: [key('course'), key('student')] },
    Greeted: { keys: [key('student')] },
    Noted: { keys: [] },
  },
};
const store = createEventStore({ storage: new InMemoryStorage(), consistency });
afterEach(() => (store.getStorage() as InMemoryStorage).clear());

const wrong: [string, QueryCondition, string][] = [
  ['any type', { keys: [{ name: 'curse', value: '1' }] }, 'There are: course, student'],
  [
    'one of several',
    {
      keys: [
        { name: 'course', value: '1' },
        { name: 'x', value: '1' },
      ],
    },
    '"x"',
  ],
  ['a type', { type: 'Created', keys: [{ name: 'student', value: '1' }] }, 'It has: course'],
  ['the old form', { type: 'Created', key: 'student', value: '1' }, 'It has: course'],
  ['a type without keys', { type: 'Noted', keys: [{ name: 'course', value: '1' }] }, 'It has none'],
  [
    'all of several types',
    { types: ['Noted', 'Created'], keys: [{ name: 'student', value: '1' }] },
    '"Created" has no key "student"',
  ],
  [
    'a type that is not configured',
    { type: 'Craeted', keys: [{ name: 'course', value: '1' }] },
    '"Craeted" is not in the consistency config',
  ],
];

describe('unknown keys', () => {
  it.each(wrong)('%s', async (_name, condition, message) => {
    const conditions = [{ type: 'Created' }, condition];
    const refused = async (work: () => unknown) => {
      const error = (await (async () => work())().catch(e => e)) as Error;
      expect(error).toBeInstanceOf(UnknownKeyError);
      expect(error.message).toContain(message);
    };
    await refused(() => store.read({ conditions }));
    await refused(() => store.stream({ conditions }).next());
    await refused(() => store.subscribe({ conditions }, { onEvents: () => {} }));
    await refused(() => store.append([], { failIfEventsMatch: conditions }));
  });

  it('are refused in commands and projections, before anything is stored', async () => {
    await expect(
      store.execute<CourseEvent, number>({
        query: q => q.matchKeys({ curse: '1' }),
        init: () => 0,
        evolve: n => n + 1,
        decide: () => [{ type: 'Created', data: { course: '1' } }],
      })
    ).rejects.toThrow(UnknownKeyError);
    expect(() =>
      store.projection<CourseEvent, number>({
        name: 'n',
        query: q => q.matchKeys({ curse: '1' }),
        init: () => 0,
        evolve: n => n + 1,
      })
    ).toThrow(UnknownKeyError);
    expect((await store.all().read()).count).toBe(0);
  });

  it('are refused in one part of a merged condition too', async () => {
    const one = await store.query().matchKeys({ course: '1' }).read();
    const condition = one.appendCondition.mergeWith({
      failIfEventsMatch: [{ keys: [{ name: 'curse', value: '1' }] }],
      after: 0n,
    });
    await expect(store.append([], condition)).rejects.toThrow(UnknownKeyError);
  });

  it('says so if no type has the keys together, or a value is missing', async () => {
    const separate = createEventStore({
      storage: new InMemoryStorage(),
      consistency: { eventTypes: { A: { keys: [key('a')] }, B: { keys: [key('b')] } } },
    });
    await expect(separate.query().matchKeys({ a: '1', b: '1' }).read()).rejects.toThrow(
      'No event type has all of these keys'
    );
    await expect(
      store
        .query()
        .matchKeys({ course: undefined as unknown as string })
        .read()
    ).rejects.toThrow('has to be a text, not undefined');
  });

  it('warns once if only some of the types have the key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const query = () =>
      store.query<CourseEvent>().matchTypeAndKeys(['Created', 'Subscribed'], { student: 's' });
    await query().read();
    await query().read();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"Created" has no key "student"');
    warn.mockRestore();
  });

  it('leaves everything alone that can find something', async () => {
    await store.append<CourseEvent>(
      [
        { type: 'Created', data: { course: '1' } },
        { type: 'Subscribed', data: { course: '1', student: 's' } },
      ],
      null
    );
    const q = () => store.query<CourseEvent>();
    expect((await q().matchKeys({ course: '1', student: 's' }).read()).count).toBe(1);
    expect(
      (await q().matchTypeAndKeys(['Created', 'Subscribed'], { course: '1' }).read()).count
    ).toBe(2);
    expect((await q().matchType('Created', 'Greeted').read()).count).toBe(1);
    expect((await store.query().matchType('NotConfigured').read()).count).toBe(0);
  });
});
