/**
 * What a log needs that lives for years: forgetting persons, and older forms of events
 */

import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ConsistencyConfig,
  createEventStore,
  type Event,
  EventStore,
  type EventStoreConfig,
  hashConfig,
  InMemoryStorage,
  KeyExtractor,
  SqliteStorage,
  type SubjectKey,
} from '../src/index.js';
import { STORAGES } from './storages.js';

const consistency: ConsistencyConfig = {
  eventTypes: {
    Registered: { keys: [{ name: 'person', path: 'data.personId' }] },
    Ordered: { keys: [{ name: 'person', path: 'data.personId' }] },
  },
};
const personalData = {
  Registered: {
    subject: 'data.personId',
    fields: ['data.name', 'data.address', 'data.children.name'],
  },
};
const registered = (personId: string, name: string, rest: object = {}) => ({
  type: 'Registered',
  data: { personId, name, ...rest },
});
const stores: EventStore[] = [];
const track = (options: EventStoreConfig) => {
  const store = createEventStore(options);
  stores.push(store);
  return store;
};
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) await store.close();
});

describe.each(STORAGES)('personal data (%s)', (_name, open) => {
  const start = async () => {
    const storage = await open();
    return { storage, store: track({ storage, consistency, personalData }) };
  };
  const data = async (store: EventStore) => (await store.all().read()).events.map(e => e.data);

  it('is readable through the store, but not in the database', async () => {
    const { storage, store } = await start();
    const alice = registered('p1', 'Alice', {
      address: { street: 'Main Street 1', no: 7 },
      children: [
        { name: 'Carol', age: 4 },
        { name: 'Dave', age: 6 },
      ],
      newsletter: true,
    });
    await store.append([alice, registered('p2', 'Bob')], null);
    expect(await data(store)).toEqual([alice.data, { personId: 'p2', name: 'Bob' }]);
    expect((await store.query().matchKeys({ person: 'p1' }).read()).events[0].data).toEqual(
      alice.data
    );

    const [raw] = await storage.query([]);
    const stored = JSON.stringify(raw.data);
    for (const secret of ['Alice', 'Main Street', 'Carol']) expect(stored).not.toContain(secret);
    expect(raw.data).toMatchObject({
      personId: 'p1',
      newsletter: true,
      children: [{ age: 4 }, { age: 6 }],
    });
  });

  it('forget() makes it null everywhere, and only for this person', async () => {
    const { store } = await start();
    await store.append([registered('p1', 'Alice'), registered('p2', 'Bob')], null);
    await store.append(
      [{ type: 'Ordered', data: { personId: 'p1' } }, registered('p1', 'Alice B.')],
      null
    );
    await store.forget('p1');
    expect(await data(store)).toEqual([
      { personId: 'p1', name: null },
      { personId: 'p2', name: 'Bob' },
      { personId: 'p1' },
      { personId: 'p1', name: null },
    ]);
    // Coming back is a new beginning, the old data stays unreadable
    await store.append([registered('p1', 'Alice C.')], null);
    expect((await data(store)).map(d => d.name)).toEqual([
      null,
      'Bob',
      undefined,
      null,
      'Alice C.',
    ]);
  });

  it('works in streams, subscriptions, projections, commands and conflicts', async () => {
    const { store } = await start();
    const { appendCondition } = await store.query().matchKeys({ person: 'p1' }).read();
    await store.append([registered('p1', 'Alice')], null);
    for await (const e of store.all().stream()) expect(e.data.name).toBe('Alice');
    const seen: unknown[] = [];
    store.all().subscribe({ onEvents: events => void seen.push(...events.map(e => e.data.name)) });
    await vi.waitFor(() => expect(seen).toEqual(['Alice']));
    const names = store
      .projection<Event, unknown[]>({
        name: 'names',
        init: () => [],
        evolve: (s, e) => [...s, e.data.name],
      })
      .start();
    await names.waitFor();
    expect(await names.get()).toEqual(['Alice']);
    const conflict = await store.append([registered('p1', 'X')], appendCondition);
    expect(conflict.conflict && conflict.conflictingEvents[0].data.name).toBe('Alice');
    await store.execute<Event, unknown>({
      query: q => q.matchKeys({ person: 'p1' }),
      init: () => null,
      evolve: (_, e) => e.data.name,
      decide: name => [registered('p1', `${name} again`)],
    });
    expect((await data(store)).at(-1)!.name).toBe('Alice again');
  });

  it('gives everybody one key, also when several write at the same time', async () => {
    const { store } = await start();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => store.append([registered('p1', `n${i}`)], null))
    );
    expect(new Set((await data(store)).map(d => d.name)).size).toBe(12);
    expect((await data(store)).every(d => typeof d.name === 'string')).toBe(true);
  });

  it('survives a reindex', async () => {
    const { storage, store } = await start();
    await store.append([registered('p1', 'Alice')], null);
    const next = { eventTypes: { Registered: { keys: [{ name: 'who', path: 'data.personId' }] } } };
    const extractor = new KeyExtractor(next);
    await storage.reindex(e => extractor.extract(e), { configHash: hashConfig(next) });
    const after = track({ storage, consistency: next, personalData });
    expect((await after.query().matchKeys({ who: 'p1' }).read()).events[0].data.name).toBe('Alice');
  });
});

describe('personal data, special cases', () => {
  it('keeps nothing readable in the SQLite file after forgetting', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'boundless-forget-'));
    const storage = new SqliteStorage(join(dir, 'events.sqlite'));
    const store = track({ storage, consistency, personalData });
    await store.append([registered('p1', 'Alice'), registered('p2', 'Bob')], null);
    const { key } = (await storage.subjectKeys.load(['p1'])).get('p1')!;
    const files = () =>
      readdirSync(dir)
        .map(f => readFileSync(join(dir, f), 'latin1'))
        .join('');
    expect(files()).toContain(key);
    expect(files()).not.toContain('Alice');
    await store.forget('p1');
    expect(files()).not.toContain(key);
  });

  it('can keep the keys elsewhere', async () => {
    const keys = new Map<string, SubjectKey>();
    const storage = new InMemoryStorage();
    const store = track({
      storage,
      consistency,
      personalData,
      subjectKeys: {
        load: async subjects => new Map([...keys].filter(([s]) => subjects.includes(s))),
        create: async (subject, key) => keys.get(subject) ?? (keys.set(subject, key), key),
        remove: async subject => void keys.delete(subject),
      },
    });
    await store.append([registered('p1', 'Alice')], null);
    expect([...keys.keys()]).toEqual(['p1']);
    expect((await storage.subjectKeys.load(['p1'])).size).toBe(0);
    await store.forget('p1');
    expect((await store.all().read()).events[0].data.name).toBeNull();
  });

  it('reads events from before there was a rule, and writes null and missing fields as they are', async () => {
    const storage = new InMemoryStorage();
    await track({ storage, consistency }).append(
      [registered('p1', 'Early'), { type: 'Registered', data: { personId: 'x', name: 'odd' } }],
      null
    );
    const store = track({ storage, consistency, personalData });
    await store.append([{ type: 'Registered', data: { personId: 'p2', name: null } }], null);
    await store.append([{ type: 'Registered', data: { personId: 'p3' } }], null);
    expect((await store.all().read()).events.map(e => e.data)).toEqual([
      { personId: 'p1', name: 'Early' },
      { personId: 'x', name: 'odd' },
      { personId: 'p2', name: null },
      { personId: 'p3' },
    ]);
  });

  it('refuses rules that would not protect anything', async () => {
    const storage = new InMemoryStorage();
    const open =
      (rule: { subject: string; fields: string[] }, keyPath = 'data.personId') =>
      () =>
        createEventStore({
          storage,
          consistency: { eventTypes: { Registered: { keys: [{ name: 'k', path: keyPath }] } } },
          personalData: { Registered: rule },
        });
    expect(open({ subject: 'data.personId', fields: ['data.email'] }, 'data.email')).toThrow(
      'is used as a key'
    );
    expect(
      open({ subject: 'data.personId', fields: ['data.person'] }, 'data.person.email')
    ).toThrow('is used as a key');
    expect(open({ subject: 'data.name', fields: ['data.name'] })).toThrow('is used as subject');
    expect(open({ subject: 'personId', fields: ['data.name'] })).toThrow(
      'has to be a path like data.name'
    );
    const store = track({ storage, personalData });
    await expect(
      store.append([{ type: 'Registered', data: { name: 'Nobody' } }], null)
    ).rejects.toThrow('whose data it is');
    await expect(track({ storage }).forget('p1')).rejects.toThrow('no personalData');
  });
});

describe('older forms of events', () => {
  it('upcast brings them into the current form, whatever way they are read', async () => {
    const storage = new InMemoryStorage();
    const plain = track({ storage, consistency });
    await plain.append(
      [registered('p1', 'Alice Smith'), { type: 'Ordered', data: { personId: 'p1' } }],
      null
    );
    const store = track({
      storage,
      consistency,
      upcast: {
        Registered: (data, event) =>
          'name' in data
            ? { personId: data.personId, last: data.name.split(' ')[1], since: event.position }
            : data,
      },
    });
    await store.append([{ type: 'Registered', data: { personId: 'p2', last: 'Jones' } }], null);
    expect((await store.all().read()).events.map(e => e.data)).toEqual([
      { personId: 'p1', last: 'Smith', since: 1n },
      { personId: 'p1' },
      { personId: 'p2', last: 'Jones' },
    ]);
    for await (const e of store.query().matchType('Registered').stream())
      expect(e.data).toHaveProperty('last');
    // What is stored has not changed
    expect((await plain.all().read()).events[0].data).toEqual({
      personId: 'p1',
      name: 'Alice Smith',
    });
  });

  it('upcast sees personal data decrypted', async () => {
    const store = track({
      storage: new InMemoryStorage(),
      consistency,
      personalData,
      upcast: { Registered: data => ({ ...data, name: data.name && data.name.toUpperCase() }) },
    });
    await store.append([registered('p1', 'Alice')], null);
    expect((await store.all().read()).events[0].data.name).toBe('ALICE');
    await store.forget('p1');
    expect((await store.all().read()).events[0].data.name).toBeNull();
  });

  it('a key can have several paths, the first one with a value counts', async () => {
    const several: ConsistencyConfig = {
      eventTypes: {
        Ordered: {
          keys: [{ name: 'person', path: ['data.person.id', 'data.personId', 'data.guests.id'] }],
        },
      },
    };
    const store = track({ storage: new InMemoryStorage(), consistency: several });
    await store.append(
      [
        { type: 'Ordered', data: { personId: 'p1' } },
        { type: 'Ordered', data: { person: { id: 'p1' }, personId: 'old' } },
        { type: 'Ordered', data: { person: null, guests: [{ id: 'p1' }, { id: 'p2' }] } },
      ],
      null
    );
    expect((await store.query().matchKeys({ person: 'p1' }).read()).count).toBe(3);
    expect((await store.query().matchKeys({ person: 'old' }).read()).count).toBe(0);
    await expect(store.append([{ type: 'Ordered', data: {} }], null)).rejects.toThrow(
      'null/undefined'
    );
    expect(() =>
      createEventStore({
        storage: new InMemoryStorage(),
        consistency: { eventTypes: { A: { keys: [{ name: 'a', path: ['data.a', 'no good'] }] } } },
      })
    ).toThrow('must be a valid dot-notation path');
  });
});
