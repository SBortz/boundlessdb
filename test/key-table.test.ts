/**
 * The key table with the type in it: old databases, old processes, and all kinds of queries against a simple model
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { type QueryCondition, SqliteStorage } from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { POSTGRES_STEPS, SQLITE_STEPS } from '../src/storage/schema.js';
import { type AnyStorage, POSTGRES_URL, STORAGES } from './storages.js';

const TYPES = ['A', 'B', 'C'];
/** Event n has this type and these keys */
const typeOf = (n: number) => TYPES[n % 3];
const keysOf = (n: number) => [
  { name: 'five', value: String(n % 5) },
  { name: 'two', value: String(n % 2) },
];
const CONDITIONS: QueryCondition[] = [
  { type: 'A' },
  { types: ['A', 'B'] },
  { keys: [{ name: 'five', value: '1' }] },
  {
    keys: [
      { name: 'five', value: '1' },
      { name: 'two', value: '0' },
    ],
  },
  { type: 'B', keys: [{ name: 'five', value: '1' }] },
  {
    type: 'B',
    keys: [
      { name: 'five', value: '1' },
      { name: 'two', value: '0' },
    ],
  },
  { types: ['A', 'C'], keys: [{ name: 'two', value: '1' }] },
  {
    types: ['A', 'C'],
    keys: [
      { name: 'five', value: '3' },
      { name: 'two', value: '1' },
    ],
  },
];
const fits = (
  n: number,
  c: { type?: string; types?: string[]; keys?: { name: string; value: string }[] }
) =>
  (!c.type || c.type === typeOf(n)) &&
  (!c.types || c.types.includes(typeOf(n))) &&
  (c.keys ?? []).every(k => keysOf(n).some(own => own.name === k.name && own.value === k.value));

/** Every condition and every pair of them, with all combinations of position, limit and direction */
async function compareWithModel(storage: AnyStorage, count: number, base = 0n) {
  const pairs = CONDITIONS.flatMap((a, i) => [[a], ...CONDITIONS.slice(i + 1).map(b => [a, b])]);
  for (const conditions of [[], ...pairs]) {
    for (const from of [undefined, 17]) {
      for (const limit of [undefined, 4]) {
        for (const backwards of [false, true]) {
          let expected = Array.from({ length: count }, (_, i) => i + 1).filter(
            n => conditions.length === 0 || conditions.some(c => fits(n, c))
          );
          if (backwards) expected.reverse();
          if (from !== undefined)
            expected = expected.filter(n => (backwards ? n < from : n > from));
          expected = expected.slice(0, limit);
          const found = await storage.query(
            conditions,
            from === undefined ? undefined : base + BigInt(from),
            limit,
            backwards
          );
          expect(
            found.map(e => Number(e.position - base)),
            JSON.stringify({ conditions, from, limit, backwards })
          ).toEqual(expected);
        }
      }
    }
  }
}
const events = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `e${i + 1}`,
    type: typeOf(i + 1),
    data: { n: i + 1 },
    timestamp: new Date(),
  }));
const keys = (count: number) => Array.from({ length: count }, (_, i) => keysOf(i + 1));

describe.each(STORAGES)('%s', (_name, open) => {
  it('finds the same as a simple model, for all kinds of queries', async () => {
    const storage = await open();
    await storage.appendWithCondition(events(40), keys(40), null);
    await compareWithModel(storage, 40);
    await storage.close();
  });
});

const BASE = 1_000_000;

describe('SQLite databases from before 0.14 with many events', () => {
  it('answer the same before and after the reindex', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'boundless-old-')), 'events.sqlite');
    const db = new Database(path);
    db.exec(SQLITE_STEPS[0] as string);
    db.exec(`INSERT INTO sqlite_sequence VALUES ('events', ${BASE})`);
    db.close();
    const storage = new SqliteStorage(path);
    await storage.appendWithCondition(events(40), keys(40), null);
    await compareWithModel(storage, 40, BigInt(BASE));
    storage.reindexBatch(e => keysOf(Number(e.position) - BASE));
    await compareWithModel(storage, 40, BigInt(BASE));
    await storage.close();
  });

  it('a process with 0.13 can go on writing into the new table', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'boundless-old-')), 'events.sqlite');
    const storage = new SqliteStorage(path);
    const old = new Database(path);
    old.exec(
      "INSERT INTO events (event_id, event_type, data, timestamp) VALUES ('x', 'A', '{}', '2026-01-01')"
    );
    old.exec("INSERT INTO event_keys (position, key_name, key_value) VALUES (1, 'id', '1')");
    expect(await storage.query([{ type: 'A', keys: [{ name: 'id', value: '1' }] }])).toHaveLength(
      1
    );
    expect(await storage.query([{ type: 'B', keys: [{ name: 'id', value: '1' }] }])).toHaveLength(
      0
    );
    old.close();
    await storage.close();
  });
});

describe.skipIf(!POSTGRES_URL)('PostgreSQL databases from before 0.14 with many events', () => {
  it('answer the same before and after the reindex, and 0.13 can go on writing', async () => {
    const schema = 'old_events';
    const pool = new Pool({ connectionString: POSTGRES_URL, options: `-c search_path=${schema}` });
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
    await pool.query(POSTGRES_STEPS[0] as string);
    await pool.query(`SELECT setval('events_position_seq', ${BASE}, true)`);

    const storage = new PostgresStorage(pool);
    // An old event, so that the tables do not count as small
    await pool.query(
      `INSERT INTO events (position, event_id, event_type, data, timestamp) VALUES (${BASE}, 'old', 'X', '{}', now())`
    );
    await storage.init();
    const other = new PostgresStorage(POSTGRES_URL!, { schema });
    await other.init();
    await storage.appendWithCondition(events(40), keys(40), null);
    const columns = async () =>
      (
        await pool.query(
          `SELECT column_name FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'event_keys'`
        )
      ).rows.map(r => r.column_name);
    expect(await columns()).not.toContain('event_type');
    const only = (condition: QueryCondition) => storage.query([condition]);
    expect(await only({ type: 'B', keys: [{ name: 'five', value: '1' }] })).toHaveLength(3);

    await storage.reindex(e => (e.type === 'X' ? [] : keysOf(Number(e.position) - BASE)), {
      batchSize: 15,
    });
    expect(await columns()).toContain('event_type');
    expect(await only({ type: 'B', keys: [{ name: 'five', value: '1' }] })).toHaveLength(3);

    // One process does not know yet that the table has changed, another one is from before 0.14
    await other.appendWithCondition(
      [{ ...events(1)[0], id: 'other', type: 'B' }],
      [[{ name: 'five', value: '1' }]],
      null
    );
    const { rows } = await pool.query(
      `INSERT INTO events (event_id, event_type, data, timestamp) VALUES ('013', 'B', '{}', now()) RETURNING position`
    );
    await pool.query(
      `INSERT INTO event_keys (position, key_name, key_value) VALUES ($1, 'five', '1')`,
      [rows[0].position]
    );
    expect(await only({ type: 'B', keys: [{ name: 'five', value: '1' }] })).toHaveLength(5);
    const indexes = await pool.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = '${schema}' AND tablename = 'events'`
    );
    expect(indexes.rows.map(r => r.indexname).sort()).toEqual([
      'events_event_id_key',
      'events_pkey',
      'idx_event_type_position',
    ]);

    await other.close();
    await storage.close();
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  });
});
