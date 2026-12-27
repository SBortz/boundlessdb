/**
 * Given, when, then
 */

import { describe, expect, it } from 'vitest';
import type { Command, ConsistencyConfig, Event } from '../src/index.js';
import { scenarios } from '../src/testing.js';

type CourseEvent =
  | Event<'Created', { course: string; capacity: number }>
  | Event<'Subscribed', { course: string; student: string }>;
const course = { name: 'course', path: 'data.course' } as const;
const consistency: ConsistencyConfig = {
  eventTypes: { Created: { keys: [course] }, Subscribed: { keys: [course] } },
};
const created = (capacity: number, id = 'c1'): CourseEvent => ({
  type: 'Created',
  data: { course: id, capacity },
});
const subscribed = (student: string, id = 'c1'): CourseEvent => ({
  type: 'Subscribed',
  data: { course: id, student },
});
class Refused extends Error {}
const subscribe = (
  student: string,
  id = 'c1'
): Command<CourseEvent, { capacity: number; students: string[] }> => ({
  query: q => q.matchKeys({ course: id }),
  init: () => ({ capacity: 0, students: [] }),
  evolve: (s, e) =>
    e.type === 'Created'
      ? { ...s, capacity: e.data.capacity }
      : { ...s, students: [...s.students, e.data.student] },
  decide: s => {
    if (s.students.includes(student)) return [];
    if (s.students.length >= s.capacity) throw new Refused('Course is full');
    return [{ ...subscribed(student, id), metadata: { by: student } }];
  },
});
const { given } = scenarios({ consistency });

describe('scenarios of commands', () => {
  it('pass if the decision is as expected', async () => {
    await given(created(2), subscribed('a')).when(subscribe('b')).then(subscribed('b'));
    await given(created(1), subscribed('a', 'c2')).when(subscribe('b')).then(subscribed('b'));
    await given(created(2), subscribed('a')).when(subscribe('a')).thenNothing();
    for (const expected of ['is full', /^Course/, Refused])
      await given(created(1), subscribed('a')).when(subscribe('b')).thenError(expected);
    await given().when(subscribe('a')).thenError('full');
    await given(created(1))
      .when(subscribe('a'))
      .then({ ...subscribed('a'), metadata: { by: 'a' } });
  });

  it('fail with a message that shows both sides', async () => {
    const b = given(created(2)).when(subscribe('b'));
    await expect(b.then(subscribed('c'))).rejects.toThrow(/Expected:[^]*"c"[^]*Got:[^]*"b"/);
    await expect(b.then(subscribed('b'), subscribed('b'))).rejects.toThrow('Expected:');
    await expect(b.thenNothing()).rejects.toThrow('Got:');
    await expect(b.thenError('full')).rejects.toThrow('Expected an error, but got');
    await expect(b.then({ ...subscribed('b'), metadata: { by: 'x' } })).rejects.toThrow('Got:');
    const full = given(created(0)).when(subscribe('b'));
    await expect(full.thenError('empty')).rejects.toThrow('Expected another error: empty, got');
    await expect(full.thenError(TypeError)).rejects.toThrow('Expected another error');
    // Otherwise the stack trace of the decision would be lost
    await expect(full.then(subscribed('b'))).rejects.toBeInstanceOf(Refused);
  });

  it('notice if the query does not find what the decision needs', async () => {
    const wrong = { ...subscribe('b'), query: (q: any) => q.matchKeys({ course: 'c2' }) };
    await expect(given(created(2)).when(wrong).then(subscribed('b'))).rejects.toThrow('full');
    const typo = { ...subscribe('b'), query: (q: any) => q.matchKeys({ curse: 'c1' }) };
    await expect(given(created(2)).when(typo).then(subscribed('b'))).rejects.toThrow('"curse"');
  });

  it('fail if nobody says what is expected', async () => {
    const scenario = given(created(2)).when(subscribe('b')) as unknown as Promise<void>;
    await expect((async () => await scenario)()).rejects.toThrow('This scenario checks nothing');
  });
});

describe('scenarios of projections', () => {
  const seats = {
    name: 'seats',
    init: () => 0,
    evolve: (n: number, e: CourseEvent) => (e.type === 'Subscribed' ? n + 1 : n),
  };
  const events = [created(5), subscribed('a'), subscribed('b'), subscribed('a', 'c2')];

  it('compare all states by key, or the only one', async () => {
    const byCourse = { ...seats, key: (e: CourseEvent) => e.data.course };
    await given(...events)
      .project(byCourse)
      .then({ c2: 1, c1: 2 });
    await given(...events)
      .project(seats)
      .then(3);
    await given().project(seats).then(0);
    await given().project(byCourse).then({});
    await expect(
      given(...events)
        .project(byCourse)
        .then({ c1: 2 })
    ).rejects.toThrow('"c2": 1');
  });
});
