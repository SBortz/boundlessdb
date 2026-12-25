/**
 * Concurrency and overlap guarantees that every storage has to give.
 */

import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEventStore, type EventStore } from '../src/event-store.js';
import type { EventStorage } from '../src/storage/interface.js';
import { InMemoryStorage } from '../src/storage/memory.js';
import { SqliteStorage } from '../src/storage/sqlite.js';
import { SqlJsStorage } from '../src/storage/sqljs.js';

const wasmUrl = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');

const consistency = {
  eventTypes: {
    CourseCreated: { keys: [{ name: 'course', path: 'data.courseId' }] },
    StudentSubscribed: {
      keys: [
        { name: 'course', path: 'data.courseId' },
        { name: 'student', path: 'data.studentId' },
      ],
    },
  },
};

const created = (courseId: string) => ({ type: 'CourseCreated', data: { courseId } });
const subscribed = (courseId: string, studentId: string) => ({
  type: 'StudentSubscribed',
  data: { courseId, studentId },
});

describe.each<[string, () => EventStorage]>([
  ['InMemoryStorage', () => new InMemoryStorage()],
  ['SqliteStorage', () => new SqliteStorage(':memory:')],
  ['SqlJsStorage', () => new SqlJsStorage({ wasmUrl })],
])('%s', (_name, createStorage) => {
  let store: EventStore;

  beforeEach(() => {
    store = createEventStore({ storage: createStorage(), consistency });
  });

  afterEach(async () => {
    await store.close();
  });

  it('lets exactly one of several simultaneous appends win', async () => {
    await store.append([created('cs101')], null);
    const { appendCondition } = await store.query().matchKeys({ course: 'cs101' }).read();

    const results = await Promise.all(
      ['alice', 'bob', 'carol'].map(s => store.append([subscribed('cs101', s)], appendCondition))
    );

    expect(results.filter(r => !r.conflict)).toHaveLength(1);
    expect(results.filter(r => r.conflict)).toHaveLength(2);
    const { events } = await store.query().matchType('StudentSubscribed').read();
    expect(events).toHaveLength(1);
  });

  it('accepts all simultaneous appends that do not overlap', async () => {
    const results = await Promise.all(
      ['a', 'b', 'c'].map(async course => {
        const { appendCondition } = await store.query().matchKeys({ course }).read();
        return store.append([created(course)], appendCondition);
      })
    );

    expect(results.every(r => !r.conflict)).toBe(true);
    const { events } = await store.all().read();
    expect(events.map(e => e.position)).toEqual([1n, 2n, 3n]);
  });

  // An event appended while an empty read is in flight must either be part of the
  // result or cause a conflict. It must never slip in unnoticed.
  it('never misses an event appended during an empty read', async () => {
    for (let delay = 0; delay < 20; delay++) {
      const course = `course-${delay}`;
      const appendLater = async () => {
        for (let i = 0; i < delay; i++) await null;
        await store.append([created(course)], null);
      };
      const [read] = await Promise.all([store.query().matchKeys({ course }).read(), appendLater()]);

      if (read.events.length === 0) {
        const result = await store.append([created(course)], read.appendCondition);
        expect(result.conflict, `delay ${delay}`).toBe(true);
      }
    }
  });

  it('combines several types with several keys, also after a position', async () => {
    const query = () =>
      store.query().matchTypeAndKeys(['StudentSubscribed', 'CourseCreated'], {
        course: 'cs101',
        student: 'alice',
      });
    await store.append([subscribed('cs101', 'alice'), subscribed('cs101', 'bob')], null);

    const { events, appendCondition } = await query().read();
    expect(events.map(e => e.position)).toEqual([1n]);
    expect((await query().fromPosition(1n).read()).events).toEqual([]);

    const result = await store.append([subscribed('cs102', 'alice')], appendCondition);
    expect(result.conflict).toBe(false);
  });

  describe('overlapping conditions', () => {
    beforeEach(async () => {
      await store.append(
        [created('cs101'), subscribed('cs101', 'alice'), subscribed('cs101', 'bob')],
        null
      );
    });

    const overlapping = () =>
      store
        .query()
        .matchKeys({ course: 'cs101' })
        .matchKeys({ student: 'alice' })
        .matchType('StudentSubscribed', 'CourseCreated')
        .matchType('CourseCreated');

    it('returns each event once', async () => {
      const { events } = await overlapping().read();
      expect(events.map(e => e.position)).toEqual([1n, 2n, 3n]);
    });

    it('applies the limit to distinct events', async () => {
      const { events } = await overlapping().limit(2).read();
      expect(events.map(e => e.position)).toEqual([1n, 2n]);
    });

    it('reports each conflicting event once', async () => {
      const { appendCondition } = await overlapping().read();
      await store.append([subscribed('cs101', 'alice')], null);

      const result = await store.append([subscribed('cs101', 'alice')], appendCondition);
      expect(result.conflict).toBe(true);
      if (result.conflict) expect(result.conflictingEvents).toHaveLength(1);
    });
  });
});
