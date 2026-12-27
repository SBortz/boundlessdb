/**
 * Changes of the config that need no reindex, and those that do
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../src/cli.js';
import {
  ConfigMismatchError,
  type ConsistencyConfig,
  createEventStore,
  EventStore,
  hashConfig,
  KeyExtractor,
  SqliteStorage,
} from '../src/index.js';
import { STORAGES } from './storages.js';

const config = (types: Record<string, string[]>): ConsistencyConfig => ({
  eventTypes: Object.fromEntries(
    Object.entries(types).map(([type, keys]) => [
      type,
      { keys: keys.map(name => ({ name, path: `data.${name}` })) },
    ])
  ),
});
const event = (type: string) => ({ type, data: { course: 'c1', student: 's1' } });
const before = config({ A: ['course'] });
const after = config({ A: ['course'], B: ['course', 'student'] });

const stores: EventStore[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) await store.close();
});

// InMemoryStorage starts empty every time, there is nothing to compare
describe.each(STORAGES.filter(([name]) => name !== 'InMemoryStorage'))('%s', (_name, open) => {
  const start = async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = await open();
    return (consistency: ConsistencyConfig) => {
      const store = createEventStore({ storage, consistency });
      stores.push(store);
      return store;
    };
  };
  /** SQLite refuses at once, the others with the first read */
  const refused = async (openStore: () => EventStore) =>
    expect((async () => openStore().all().read())()).rejects.toThrow(ConfigMismatchError);
  const count = async (store: EventStore, keys: Record<string, string>) =>
    (await store.query().matchKeys(keys).read()).count;

  it('accepts a new event type, and the older process goes on without it', async () => {
    const open = await start();
    const old = open(before);
    await old.append([event('A')], null);
    const seen: string[] = [];
    old
      .query()
      .matchKeys({ course: 'c1' })
      .subscribe({
        pollInterval: 20,
        onEvents: events => void seen.push(...events.map(e => e.type)),
      });
    const now = open(after);
    await now.append([event('B')], null);
    await old.append([event('A')], null);
    await now.append([event('A')], null);
    expect(await count(now, { course: 'c1' })).toBe(4);
    expect(await count(now, { student: 's1' })).toBe(1);
    await vi.waitFor(() => expect(seen).toEqual(['A', 'B', 'A', 'A']));

    // It would store them without keys
    await expect(old.append([event('A'), event('B')], null)).rejects.toThrow(ConfigMismatchError);
    expect((await now.all().read()).count).toBe(4);
    // The older version can also start again
    const again = open(before);
    await again.append([event('A')], null);
    await expect(again.append([event('B')], null)).rejects.toThrow(ConfigMismatchError);
  });

  it('needs a reindex if there are events of the type already', async () => {
    const open = await start();
    const old = open(before);
    await old.append([event('A'), event('B')], null);
    await refused(() => open(after));
    await old.append([event('B')], null);
    await refused(() => open(config({ A: ['course', 'student'] })));
  });

  it('needs none for a type without keys, or for changed keys without events', async () => {
    const open = await start();
    await open(config({ A: ['course'], B: ['course'] })).append([event('A'), event('C')], null);
    const store = open(config({ A: ['course'], B: ['student'], C: [] }));
    await store.append([event('B'), event('C')], null);
    expect(await count(store, { student: 's1' })).toBe(1);
    expect(await count(store, { course: 'c1' })).toBe(1);
    await refused(() => open(config({ A: ['course'], B: ['course'] })));
  });

  it('refuses two versions that both know something the other one does not', async () => {
    const open = await start();
    await open(before).append([event('A')], null);
    await open(after).all().read();
    await refused(() => open(config({ A: ['course'], C: ['course'] })));
  });

  it('after a reindex the old config is refused, also for types that stay the same', async () => {
    const open = await start();
    const old = open(before);
    await old.append([event('A')], null);
    const changed = config({ A: ['student'], B: ['course'] });
    const extractor = new KeyExtractor(changed);
    await (old.getStorage() as SqliteStorage).reindex(e => extractor.extract(e), {
      configHash: hashConfig(changed),
    });
    await expect(old.append([event('A')], null)).rejects.toThrow(ConfigMismatchError);
    const now = open(changed);
    await now.append([event('A')], null);
    await expect(old.append([event('A')], null)).rejects.toThrow(ConfigMismatchError);
    expect(await count(now, { student: 's1' })).toBe(2);
  });

  it('never stores an event of the new type without keys, whoever is faster', async () => {
    for (let round = 0; round < 10; round++) {
      const open = await start();
      const old = open(before);
      await old.append([event('A')], null);
      const appends = Promise.allSettled(
        Array.from({ length: 10 }, (_, i) => old.append([event(i % 3 ? 'A' : 'B')], null))
      );
      const accepted = await (async () => {
        const store = open(after);
        await store.append([event('B')], null);
        return store;
      })().catch(error => {
        expect(error).toBeInstanceOf(ConfigMismatchError);
        return undefined;
      });
      await appends;
      if (!accepted) continue;
      const all = (await accepted.query().matchType('B').read()).count;
      expect((await accepted.query().matchTypeAndKeys('B', { course: 'c1' }).read()).count).toBe(
        all
      );
    }
  });
});

describe('SQLite files', () => {
  const file = () => join(mkdtempSync(join(tmpdir(), 'boundless-types-')), 'events.sqlite');
  const cli = async (command: string, db: string, consistency: ConsistencyConfig) => {
    const path = file().replace('.sqlite', '.json');
    writeFileSync(path, JSON.stringify(consistency));
    let out = '';
    await main([command, '--db', db, '--config', path], { out: t => void (out += t), log() {} });
    return out;
  };

  it('from 0.14.0 remember the types with the first start', async () => {
    const path = file();
    const old = new SqliteStorage(path);
    // Only the hash, as 0.14.0 does it
    old.setConfigHash(hashConfig(before));
    await old.appendWithCondition(
      [{ id: '1', ...event('A'), timestamp: new Date() }],
      [[{ name: 'course', value: 'c1' }]],
      null
    );
    expect(() => createEventStore({ storage: old, consistency: after })).toThrow(
      ConfigMismatchError
    );
    createEventStore({ storage: old, consistency: before });
    createEventStore({ storage: old, consistency: after });
    await old.close();
  });

  it('the command line says whether a reindex is needed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const path = file();
    const store = createEventStore({ storage: new SqliteStorage(path), consistency: after });
    await store.append([event('A')], null);
    await store.close();
    const added = config({ A: ['course'], B: ['course', 'student'], C: ['course'] });
    expect(await cli('info', path, added)).toContain('it fits');
    expect(await cli('reindex', path, added)).toContain('No reindex needed');
    const changed = config({ A: ['student'], B: ['course', 'student'] });
    expect(await cli('info', path, changed)).toContain('reindex needed');
    expect(await cli('reindex', path, changed)).toContain('Reindex complete');
    // The keys of a type that is gone from the config are only removed by a reindex
    expect(await cli('reindex', path, config({ B: ['course'] }))).toContain('Reindex complete');
    expect(await cli('info', path, config({ B: ['course'] }))).toMatch(/Keys +0\n/);
  });
});
