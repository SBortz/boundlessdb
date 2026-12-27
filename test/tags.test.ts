/**
 * Tags given with the event together with keys from the config
 */

import { describe, expect, it, vi } from 'vitest';
import {
  type ConsistencyConfig,
  createEventStore,
  type Event,
  hashConfig,
  InMemoryStorage,
  KeyExtractor,
  keyToTag,
  tagToKey,
} from '../src/index.js';
import { STORAGES } from './storages.js';

const config = (name: string): ConsistencyConfig => ({
  eventTypes: { Subscribed: { keys: [{ name, path: 'data.course' }] } },
});
const subscribed = (course: string, ...tags: string[]) => ({
  type: 'Subscribed',
  data: { course },
  ...(tags.length && { tags }),
});

it('a tag and a key are the same thing, in both directions', () => {
  for (const tag of ['course:cs101', 'vip', ':x', 'a:b:c', 'a:', ':'])
    expect(keyToTag(tagToKey(tag))).toBe(tag);
  expect(tagToKey('course:cs101')).toEqual({ name: 'course', value: 'cs101' });
  expect(() => tagToKey('')).toThrow('not empty');
});

describe.each(STORAGES)('%s', (_name, open) => {
  it('finds by tag what the config made a key, and the other way round', async () => {
    const store = createEventStore({ storage: await open(), consistency: config('course') });
    await store.append([subscribed('cs101', 'student:alice'), subscribed('cs102')], null);
    const [first] = (await store.query().matchTags('course:cs101', 'student:alice').read()).events;
    expect(first.tags).toEqual(['course:cs101', 'student:alice']);
    expect((await store.query().matchKeys({ student: 'alice' }).read()).count).toBe(1);
    expect((await store.query().matchTypeAndTags('Subscribed', 'course:cs102').read()).count).toBe(
      1
    );
    expect((await store.query().matchTypeAndTags(['X', 'Y'], 'course:cs102').read()).count).toBe(0);

    const read = await store.query().matchKeys({ student: 'alice' }).read();
    await store.append([subscribed('cs103', 'student:alice')], null);
    expect((await store.append([subscribed('cs104')], read.appendCondition)).conflict).toBe(true);
    await store.close();
  });

  it('subscriptions, streams and projections see the tags too', async () => {
    const store = createEventStore({ storage: await open(), consistency: config('course') });
    await store.append([subscribed('cs101', 'vip')], null);
    const expected = ['course:cs101', 'vip'];
    for await (const e of store.all().stream()) expect(e.tags).toEqual(expected);
    const seen: unknown[] = [];
    store.all().subscribe({ onEvents: events => void seen.push(...events.map(e => e.tags)) });
    await vi.waitFor(() => expect(seen).toEqual([expected]));
    const projection = store
      .projection<Event, string[]>({ name: 't', init: () => [], evolve: (_, e) => [...e.tags] })
      .start();
    await projection.waitFor();
    expect(await projection.get()).toEqual(expected);
    await store.close();
  });

  it('a reindex keeps the given tags and derives the others anew', async () => {
    const storage = await open();
    const before = createEventStore({ storage, consistency: config('course') });
    await before.append([subscribed('cs101', 'vip')], null);

    const next = config('class');
    const extractor = new KeyExtractor(next);
    await storage.reindexBatch(e => extractor.extract(e));
    if ('setConfigHash' in storage) await storage.setConfigHash(hashConfig(next));
    const after = createEventStore({ storage, consistency: next });
    expect((await after.query().matchTags('vip', 'class:cs101').read()).count).toBe(1);
    expect((await after.query().matchTags('course:cs101').read()).count).toBe(0);
    expect((await after.all().read()).events[0].tags).toEqual(['class:cs101', 'vip']);
    await after.close();
  });
});

describe('without config', () => {
  it('works with tags only, and warns about nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createEventStore({ storage: new InMemoryStorage() });
    await store.append([{ type: 'A', data: {} }, subscribed('x', 'vip')], null);
    const withConfig = createEventStore({
      storage: new InMemoryStorage(),
      consistency: config('course'),
    });
    await withConfig.append([{ type: 'Unknown', data: {}, tags: [] }], null);
    expect(warn).not.toHaveBeenCalled();
    await withConfig.append([{ type: 'Unknown', data: {} }], null);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
