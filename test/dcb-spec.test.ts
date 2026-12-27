/**
 * The DCB specification, requirement by requirement, on every storage
 * https://dcb.events/specification/
 */

import { describe, expect, it } from 'vitest';
import { createEventStore, isConflict } from '../src/index.js';
import { STORAGES } from './storages.js';

const event = (type: string, ...tags: string[]) => ({ type, data: { some: 'data' }, tags });

describe.each(STORAGES)('DCB specification (%s)', (_name, open) => {
  const start = async () => {
    // No config: everything is said by the events themselves
    const store = createEventStore({ storage: await open() });
    const types = async (conditions: { types?: string[]; tags: string[] }[]) =>
      (await store.read({ conditions })).events.map(e => e.type);
    return { store, types };
  };

  describe('Reading Events', () => {
    it('MUST provide a way to filter Events based on their Type and/or Tag', async () => {
      const { store, types } = await start();
      await store.append([event('A', 't1'), event('B', 't1', 't2'), event('C')], null);
      expect(await types([{ types: ['A'], tags: [] }])).toEqual(['A']);
      expect(await types([{ tags: ['t1'] }])).toEqual(['A', 'B']);
      expect(await types([{ types: ['B', 'C'], tags: ['t1'] }])).toEqual(['B']);
      await store.close();
    });

    it('SHOULD provide a way to read Events from a given starting Sequence Position', async () => {
      const { store } = await start();
      await store.append([event('A'), event('B'), event('C')], null);
      const { events } = await store.all().fromPosition(1n).read();
      expect(events.map(e => e.type)).toEqual(['B', 'C']);
      await store.close();
    });
  });

  describe('Writing Events', () => {
    it('MUST provide a way to atomically persist one or more Events', async () => {
      const { store } = await start();
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      await expect(
        store.append([event('A', 't1'), { type: 'B', data: circular, tags: [''] }], null)
      ).rejects.toThrow();
      expect((await store.all().read()).count).toBe(0);
      await store.append([event('A'), event('B')], null);
      expect((await store.all().read()).count).toBe(2);
      await store.close();
    });

    it('MUST fail if at least one Event matches the Append Condition', async () => {
      const { store } = await start();
      await store.append([event('A', 't1')], null);
      const condition = { failIfEventsMatch: [{ types: ['A'], tags: ['t1'] }] };
      const result = await store.append([event('B')], condition);
      expect(isConflict(result)).toBe(true);
      expect((await store.all().read()).count).toBe(1);
      await store.close();
    });
  });

  describe('Query', () => {
    it('represents all Events, or items combined with OR', async () => {
      const { store, types } = await start();
      await store.append([event('A'), event('B', 't1'), event('C')], null);
      expect(await types([])).toEqual(['A', 'B', 'C']);
      expect(await types([{ types: ['A'], tags: [] }, { tags: ['t1'] }])).toEqual(['A', 'B']);
      await store.close();
    });

    it('an item matches one of its Types and all of its Tags (example of the specification)', async () => {
      const { store, types } = await start();
      await store.append(
        [
          event('EventType1'),
          event('EventType2'),
          event('EventType3'),
          event('EventType3', 'tag1'),
          event('EventType3', 'tag1', 'tag3'),
          event('Other', 'tag1', 'tag2'),
          event('Other', 'tag1', 'tag3'),
        ],
        null
      );
      expect(
        await types([
          { types: ['EventType1', 'EventType2'], tags: [] },
          { tags: ['tag1', 'tag2'] },
          { types: ['EventType2', 'EventType3'], tags: ['tag1', 'tag3'] },
        ])
      ).toEqual(['EventType1', 'EventType2', 'EventType3', 'Other']);
      await store.close();
    });

    it('refuses an item that says nothing', async () => {
      const { store } = await start();
      await expect(store.read({ conditions: [{ types: [], tags: [] }] })).rejects.toThrow(
        'at least one'
      );
      await store.close();
    });
  });

  describe('Sequenced Event and Sequence Position', () => {
    it('contains the Event and a unique position in a fixed order', async () => {
      const { store } = await start();
      await Promise.all(Array.from({ length: 10 }, (_, i) => store.append([event(`T${i}`)], null)));
      const { events } = await store.all().read();
      const positions = events.map(e => e.position);
      expect(new Set(positions).size).toBe(10);
      expect(positions).toEqual([...positions].sort((a, b) => (a < b ? -1 : 1)));
      await store.close();
    });
  });

  describe('Event', () => {
    it('MUST contain Type, Data and Tags, and always expose all Tags', async () => {
      const { store } = await start();
      const tags = [
        'product:p123',
        'vip',
        'url:https://example.org/a:b',
        ':odd',
        'ä ü "quoted" \'single\'',
      ];
      await store.append([event('A', ...tags), { type: 'B', data: {} }], null);
      const [a, b] = (await store.all().read()).events;
      expect(a.type).toBe('A');
      expect(a.data).toEqual({ some: 'data' });
      expect([...a.tags].sort()).toEqual([...tags].sort());
      expect(b.tags).toEqual([]);
      for (const tag of tags) {
        expect((await store.query().matchTags(tag).read()).count).toBe(1);
      }
      await store.close();
    });

    it('SHOULD not contain multiple Tags with the same value', async () => {
      const { store } = await start();
      await store.append([event('A', 't1', 't1')], null);
      expect((await store.all().read()).events[0].tags).toEqual(['t1']);
      await store.close();
    });
  });

  describe('Append Condition', () => {
    it('MUST ignore the Events before "after", which may be higher than the last match', async () => {
      const { store } = await start();
      await store.append([event('A', 't1'), event('Other'), event('Other')], null);
      const failIfEventsMatch = [{ tags: ['t1'] }];
      const first = await store.append([event('A', 't1')], { failIfEventsMatch, after: 3n });
      expect(isConflict(first)).toBe(false);
      const second = await store.append([event('A', 't1')], { failIfEventsMatch, after: 3n });
      expect(isConflict(second)).toBe(true);
      if (second.conflict) expect(second.conflictingEvents[0].tags).toEqual(['t1']);
      await store.close();
    });

    it('fails on ANY matching Event if "after" is omitted', async () => {
      const { store } = await start();
      const failIfEventsMatch = [{ types: ['UsernameClaimed'], tags: ['username:alice'] }];
      const claim = event('UsernameClaimed', 'username:alice');
      expect(isConflict(await store.append([claim], { failIfEventsMatch }))).toBe(false);
      expect(isConflict(await store.append([claim], { failIfEventsMatch }))).toBe(true);
      await store.close();
    });
  });
});
