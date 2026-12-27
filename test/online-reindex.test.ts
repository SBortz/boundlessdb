/**
 * reindex() while the application runs, and the leaner key table
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  ConfigMismatchError,
  type ConsistencyConfig,
  createEventStore,
  hashConfig,
  KeyExtractor,
  type QueryCondition,
  SqliteStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { SQLITE_STEPS } from '../src/storage/schema.js';
import { emptyPostgres, POSTGRES_URL, STORAGES } from './storages.js';

const config = (name: string): ConsistencyConfig => ({
  eventTypes: { A: { keys: [{ name, path: 'data.id' }] } },
});
const before = config('before');
const after = config('after');
const event = (id: string) => ({ type: 'A', data: { id } });
const count = async (
  storage: { query(c: QueryCondition[]): Promise<unknown[]> },
  name: string,
  id: string
) => (await storage.query([{ keys: [{ name, value: id }] }])).length;

describe.each(STORAGES.filter(([name]) => name !== 'InMemoryStorage'))('%s', (_name, open) => {
  it('loses nothing that is appended meanwhile, and then refuses the old config', async () => {
    const storage = await open();
    const old = createEventStore({ storage, consistency: before });
    await old.append(
      Array.from({ length: 300 }, (_, i) => event(`e${i % 10}`)),
      null
    );

    const errors: unknown[] = [];
    let live = 0;
    const subscription = old
      .query()
      .matchKeys({ before: 'live' })
      .subscribe({
        onEvents: events => void (live += events.length),
        pollInterval: 20,
      });
    subscription.done.catch(e => errors.push(e));

    let reindexing = true;
    let written = 0;
    const writer = (async () => {
      while (reindexing) {
        try {
          await old.append([event('live')], null);
          written++;
          // SQLite answers without ever waiting, so give the others a turn
          await new Promise(resolve => setTimeout(resolve, 0));
        } catch (error) {
          errors.push(error);
          return;
        }
      }
    })();
    const extractor = new KeyExtractor(after);
    const { events } = await (storage as SqliteStorage).reindex(e => extractor.extract(e), {
      batchSize: 20,
      configHash: hashConfig(after),
    });
    await vi.waitFor(() => expect(errors).toHaveLength(1), { timeout: 3000 });
    reindexing = false;
    await writer;
    const now = createEventStore({ storage, consistency: after });
    await now.append([event('other')], null);
    await vi.waitFor(() => expect(errors).toHaveLength(2), { timeout: 3000 });

    // The old process noticed it by itself, both when writing and when listening
    for (const error of errors) expect(error).toBeInstanceOf(ConfigMismatchError);
    expect(written).toBeGreaterThan(0);
    expect(live).toBeLessThanOrEqual(written);
    expect(events).toBe(300 + written);

    expect((await now.query().matchKeys({ after: 'live' }).read()).count).toBe(written);
    expect((await now.query().matchKeys({ after: 'e3' }).read()).count).toBe(30);
    const gone = [{ keys: [{ name: 'before', value: 'e3' }] }];
    expect(await storage.query(gone)).toEqual([]);
    await now.append([event('live')], null);
    expect((await now.query().matchKeys({ after: 'live' }).read()).count).toBe(written + 1);
    await now.close();
  });
});

describe('SQLite databases from before 0.14', () => {
  const oldDatabase = (events: number, position = 0) => {
    const path = join(mkdtempSync(join(tmpdir(), 'boundless-keys-')), 'events.sqlite');
    const db = new Database(path);
    db.exec(SQLITE_STEPS[0] as string);
    if (position) db.exec(`INSERT INTO sqlite_sequence VALUES ('events', ${position})`);
    const insert = db.prepare(
      'INSERT INTO events (event_id, event_type, data, timestamp) VALUES (?, ?, ?, ?)'
    );
    const key = db.prepare(
      'INSERT INTO event_keys (position, key_name, key_value) VALUES (?, ?, ?)'
    );
    for (let i = 0; i < events; i++) {
      const { lastInsertRowid } = insert.run(
        `id${i}`,
        i % 2 ? 'A' : 'B',
        `{"id":"e${i % 5}"}`,
        '2026-01-01'
      );
      key.run(lastInsertRowid, 'before', `e${i % 5}`);
      key.run(lastInsertRowid, 'odd', String(i % 2));
    }
    db.close();
    return path;
  };
  const indexes = (path: string) =>
    new Database(path)
      .prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'event_keys' AND type = 'index'")
      .pluck()
      .all();

  it('small ones get the new key table at once', async () => {
    const path = oldDatabase(20);
    const storage = new SqliteStorage(path);
    expect(indexes(path)).not.toContain('idx_key_position');
    expect(await count(storage, 'before', 'e1')).toBe(4);
    await storage.close();
  });

  it('big ones keep working as they are, and change with the next reindex', async () => {
    const path = oldDatabase(20, 1_000_000);
    const storage = new SqliteStorage(path);
    expect(indexes(path)).toContain('idx_key_position');
    expect(await count(storage, 'before', 'e1')).toBe(4);
    const extractor = new KeyExtractor(after);
    storage.reindexBatch(e => extractor.extract({ ...e, type: 'A' }));
    expect(indexes(path)).not.toContain('idx_key_position');
    expect(await count(storage, 'after', 'e1')).toBe(4);
    await storage.close();
  });

  it.each([
    ['old key table', 1_000_000],
    ['new key table', 0],
  ])('queries go through the key index, never through all events (%s)', async (_, position) => {
    const path = oldDatabase(200, position);
    const storage = new SqliteStorage(path);
    const db = (storage as unknown as { db: Database.Database }).db;
    const keys = [{ name: 'before', value: 'e1' }];
    const two = [...keys, { name: 'odd', value: '1' }];
    const conditions: QueryCondition[] = [
      { keys },
      { keys: two },
      { type: 'A', keys },
      { type: 'A', keys: two },
      { types: ['A', 'B'], keys },
      { types: ['A', 'B'], keys: two },
    ];
    const prepare = vi.spyOn(db, 'prepare');
    for (const condition of conditions) {
      for (const from of [undefined, 5n]) {
        prepare.mockClear();
        await storage.query([condition], from);
        const sql = prepare.mock.calls.at(-1)![0];
        const parameters = Array.from({ length: sql.split('?').length - 1 }, () => 1);
        const plan = (
          db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters) as { detail: string }[]
        ).map(r => r.detail);
        // k can also be the short list of positions that was looked up before
        const scan = plan.some(d => d.startsWith('MATERIALIZE'))
          ? /SCAN (e|events|event_keys)\b/
          : /SCAN (e|events|event_keys|k)\b/;
        expect(plan.join('\n')).not.toMatch(scan);
        expect(plan.join('\n')).toMatch(
          /(PRIMARY KEY|idx_key_position) \(key_name=\? AND key_value=\?/
        );
      }
    }
    await storage.close();
  });
});

describe.skipIf(!POSTGRES_URL)('PostgreSQL', () => {
  it('only one reindex at a time, and the table looks the same afterwards', async () => {
    const storage = await emptyPostgres();
    const second = new PostgresStorage(POSTGRES_URL!);
    await second.init();
    const store = createEventStore({ storage, consistency: before });
    await store.append(
      Array.from({ length: 100 }, (_, i) => event(`e${i}`)),
      null
    );
    const extractor = new KeyExtractor(after);
    const run = (s: PostgresStorage) =>
      s.reindex(e => extractor.extract(e), { batchSize: 10, configHash: hashConfig(after) });
    const results = await Promise.allSettled([run(storage), run(second)]);
    expect(results.some(r => r.status === 'fulfilled')).toBe(true);
    await run(storage);
    for (let i = 0; i < 100; i += 9) expect(await count(storage, 'after', `e${i}`)).toBe(1);
    const { rows } = await (storage as unknown as { pool: Pool }).pool.query(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'event_keys'`
    );
    expect(rows).toEqual([{ indexname: 'event_keys_pkey' }]);
    await second.close();
    await storage.close();
  });
});
