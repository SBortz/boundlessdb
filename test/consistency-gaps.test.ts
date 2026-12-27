/**
 * Conflicts that must not go unnoticed: conditions returned by append, a changed config, event types missing in the config
 */

import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConfigMismatchError,
  createEventStore,
  InMemoryStorage,
  SqliteStorage,
  SqlJsStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import type { ConsistencyConfig } from '../src/types.js';

const wasmUrl = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const config = (path: string): ConsistencyConfig => ({
  eventTypes: { Subscribed: { keys: [{ name: 'course', path }] }, SettingsChanged: { keys: [] } },
});
const CONFIG = config('data.course');
const subscribed = (course: string) => ({ type: 'Subscribed', data: { course } });
const settings = { type: 'SettingsChanged', data: {} };

afterEach(() => vi.restoreAllMocks());

describe.each([
  ['InMemoryStorage', () => new InMemoryStorage()],
  ['SqliteStorage', () => new SqliteStorage(':memory:')],
  ['SqlJsStorage', () => new SqlJsStorage({ wasmUrl })],
])('append condition returned by append (%s)', (_name, storage) => {
  const open = () => createEventStore({ storage: storage(), consistency: CONFIG });

  it('still covers a type that was read without keys', async () => {
    const store = open();
    const read = await store.query().matchType('SettingsChanged').read();
    const first = await store.append([subscribed('cs101')], read.appendCondition);
    await store.append([settings], null);
    const second = await store.append([subscribed('cs102')], first.appendCondition);
    expect(second.conflict).toBe(true);
  });

  it('still covers everything after reading all events', async () => {
    const store = open();
    const read = await store.all().read();
    const first = await store.append([subscribed('cs101')], read.appendCondition);
    await store.append([settings], null);
    const second = await store.append([subscribed('cs102')], first.appendCondition);
    expect(second.conflict).toBe(true);
  });

  it('does not conflict with the events just appended or with unrelated ones', async () => {
    const store = open();
    const read = await store.query().matchType('SettingsChanged').read();
    const first = await store.append([settings, subscribed('cs101')], read.appendCondition);
    await store.append([subscribed('cs999')], null);
    const second = await store.append([subscribed('cs102')], first.appendCondition);
    expect(second.conflict).toBe(false);
  });
});

describe('changed config on an async storage', () => {
  it('SqlJsStorage: read and append fail instead of using the old index', async () => {
    const storage = new SqlJsStorage({ wasmUrl });
    await createEventStore({ storage, consistency: CONFIG }).append([subscribed('cs101')], null);

    const store = createEventStore({ storage, consistency: config('data.other') });
    await expect(store.all().read()).rejects.toThrow(ConfigMismatchError);
    await expect(store.append([settings], null)).rejects.toThrow('Config hash mismatch');

    const same = createEventStore({ storage, consistency: CONFIG });
    expect((await same.all().read()).count).toBe(1);
  });

  it.skipIf(!process.env.POSTGRES_URL)('PostgresStorage: the same', async () => {
    const storage = new PostgresStorage(process.env.POSTGRES_URL!);
    // The store may be created before the storage is initialized
    const early = createEventStore({ storage, consistency: CONFIG });
    await expect(early.all().read()).rejects.toThrow('not initialized');
    await storage.init();
    await storage.clear();
    await (storage as unknown as { pool: Pool }).pool.query(
      `DELETE FROM metadata WHERE key <> 'schema_version'`
    );
    await early.append([subscribed('cs101')], null);

    const store = createEventStore({ storage, consistency: config('data.other') });
    await expect(store.all().read()).rejects.toThrow(ConfigMismatchError);
    await expect(store.append([settings], null)).rejects.toThrow(ConfigMismatchError);
    await storage.clear();
    await storage.close();
  });
});

describe('event types missing in the config', () => {
  it('warns once per type, and not for types declared without keys', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createEventStore({ storage: new InMemoryStorage(), consistency: CONFIG });
    await store.append([settings, subscribed('cs101')], null);
    expect(warn).not.toHaveBeenCalled();
    await store.append([{ type: 'Forgotten', data: { course: 'cs101' } }], null);
    await store.append([{ type: 'Forgotten', data: { course: 'cs101' } }], null);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"Forgotten"');
  });
});
