/**
 * Builds the key index anew next to the current one, and switches over at the end
 *
 * The application can go on reading and appending meanwhile. Only the switch holds up appends for a moment: it adds
 * the events that came in the meantime, replaces the table and stores the new config hash, all in one transaction.
 * A process that still has the old config is refused by its next append, see EventStore.
 *
 * An interrupted rebuild continues where it stopped, unless it was for another config.
 */

import type { ExtractedKey } from '../types.js';
import type { StoredEvent } from './interface.js';
import {
  POSTGRES_KEY_TABLE,
  POSTGRES_KEY_TRIGGER,
  POSTGRES_TYPE_INDEX,
  SQLITE_KEY_TABLE,
  SQLITE_KEY_TRIGGER,
} from './schema.js';

export interface RebuildOptions {
  /** Events per transaction (default 10,000) */
  batchSize?: number;
  onProgress?: (done: number, total: number) => void;
  /** Hash of the config the keys come from. Stored with the switch. An interrupted rebuild only continues with the same. */
  configHash?: string;
}

export interface RebuildResult {
  events: number;
  /** Written in this run. Less than all of them after an interruption */
  keys: number;
  durationMs: number;
}

type Extract = (event: StoredEvent) => ExtractedKey[];

/** What the rebuild needs from SQLite or sql.js */
export interface RebuildDatabase {
  exec(sql: string): void;
  value(sql: string): string | number | undefined;
  events(after: number, limit: number): StoredEvent[];
  insertKey(table: string, key: ExtractedKey, event: StoredEvent): void;
}

const NEXT = 'event_keys_next';
const forget = `DELETE FROM metadata WHERE key IN ('reindex_position', 'reindex_config')`;

/** Pauses after every batch, so that whoever drives it can let others work in between */
export function* rebuildSqlite(
  db: RebuildDatabase,
  extract: Extract,
  { batchSize = 10_000, onProgress, configHash = '' }: RebuildOptions = {}
): Generator<void, RebuildResult, void> {
  const started = Date.now();
  const hash = configHash.replace(/'/g, "''");
  let keys = 0;

  const transaction = <T>(work: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const head = () => Number(db.value('SELECT MAX(position) FROM events') ?? 0);
  /** Adds the keys of the next events and returns the last position, or undefined if there are none */
  const step = (after: number): number | undefined => {
    const events = db.events(after, batchSize);
    for (const event of events) {
      for (const key of extract(event)) {
        db.insertKey(NEXT, key, event);
        keys++;
      }
    }
    return events.length > 0 ? Number(events[events.length - 1].position) : undefined;
  };

  let position = transaction(() => {
    const same = db.value("SELECT value FROM metadata WHERE key = 'reindex_config'") === configHash;
    const there = db.value(`SELECT name FROM sqlite_master WHERE name = '${NEXT}'`);
    if (same && there) {
      return Number(db.value("SELECT value FROM metadata WHERE key = 'reindex_position'") ?? 0);
    }
    db.exec(`DROP TABLE IF EXISTS ${NEXT}`);
    db.exec(SQLITE_KEY_TABLE(NEXT));
    db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('reindex_config', '${hash}')`);
    db.exec("INSERT OR REPLACE INTO metadata (key, value) VALUES ('reindex_position', '0')");
    return 0;
  });

  const progress = () => {
    const done = Number(db.value(`SELECT COUNT(*) FROM events WHERE position <= ${position}`));
    onProgress?.(done, Number(db.value('SELECT COUNT(*) FROM events')));
  };

  // Whatever is left of one batch is done with the switch
  while (head() - position > batchSize) {
    const next = transaction(() => {
      const last = step(position);
      if (last !== undefined) {
        db.exec(`UPDATE metadata SET value = '${last}' WHERE key = 'reindex_position'`);
      }
      return last;
    });
    if (next === undefined) break;
    position = next;
    if (onProgress) progress();
    yield;
  }

  transaction(() => {
    for (let last = step(position); last !== undefined; last = step(position)) position = last;
    db.exec('DROP TABLE event_keys');
    db.exec(`ALTER TABLE ${NEXT} RENAME TO event_keys`);
    db.exec(SQLITE_KEY_TRIGGER);
    if (configHash) {
      db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', '${hash}')`);
    }
    db.exec(forget);
  });
  const events = Number(db.value('SELECT COUNT(*) FROM events'));
  if (events > 0 && onProgress) progress();
  return { events, keys, durationMs: Date.now() - started };
}

interface PgClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }>;
}

export async function rebuildPostgres(
  pool: PgClient,
  transaction: <T>(work: (client: PgClient) => Promise<T>) => Promise<T>,
  /** Same lock as an append */
  lockAppends: string,
  toEvent: (row: any) => StoredEvent,
  extract: Extract,
  { batchSize = 10_000, onProgress, configHash = '' }: RebuildOptions = {}
): Promise<RebuildResult> {
  const started = Date.now();
  let keys = 0;
  const value = async (client: PgClient, sql: string) =>
    Object.values((await client.query(sql)).rows[0] ?? {})[0] as string | null | undefined;
  const remember = (client: PgClient, key: string, v: string) =>
    client.query(
      'INSERT INTO metadata (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2',
      [key, v]
    );
  const step = async (client: PgClient, after: bigint): Promise<bigint | undefined> => {
    const { rows } = await client.query(
      `SELECT position, event_id, event_type, data, metadata, timestamp
       FROM events WHERE position > $1 ORDER BY position LIMIT $2`,
      [after.toString(), batchSize]
    );
    const found: [string, string, string, string][] = [];
    for (const row of rows) {
      const event = toEvent(row);
      for (const { name, value } of extract(event))
        found.push([name, value, row.position, event.type]);
    }
    await client.query(
      `INSERT INTO ${NEXT} (key_name, key_value, position, event_type)
       SELECT * FROM unnest($1::text[], $2::text[], $3::bigint[], $4::text[])`,
      [0, 1, 2, 3].map(column => found.map(k => k[column]))
    );
    keys += found.length;
    return rows.length > 0 ? BigInt(rows[rows.length - 1].position) : undefined;
  };

  let position = await transaction(async client => {
    // Two at the same time would get in each other's way
    const free = await value(
      client,
      "SELECT pg_try_advisory_xact_lock(hashtext('boundless_reindex'))"
    );
    if (!free) throw new Error('Another reindex is running');
    const same =
      (await value(client, "SELECT value FROM metadata WHERE key = 'reindex_config'")) ===
      configHash;
    if (same && (await value(client, `SELECT to_regclass('${NEXT}')`))) {
      return BigInt(
        (await value(client, "SELECT value FROM metadata WHERE key = 'reindex_position'")) ?? 0
      );
    }
    await client.query(`DROP TABLE IF EXISTS ${NEXT}`);
    await client.query(POSTGRES_KEY_TABLE(NEXT));
    await remember(client, 'reindex_config', configHash);
    await remember(client, 'reindex_position', '0');
    return 0n;
  });

  const progress = async () => {
    if (!onProgress) return;
    const { rows } = await pool.query(
      'SELECT COUNT(*) FILTER (WHERE position <= $1) AS done, COUNT(*) AS total FROM events',
      [position.toString()]
    );
    onProgress(Number(rows[0].done), Number(rows[0].total));
  };

  for (;;) {
    const head = BigInt((await value(pool, 'SELECT MAX(position) FROM events')) ?? 0);
    if (head - position <= BigInt(batchSize)) break;
    const next = await transaction(async client => {
      // Whoever changed the position in between is a second reindex
      const { rowCount } = await client.query(
        "SELECT 1 FROM metadata WHERE key = 'reindex_position' AND value = $1 FOR UPDATE",
        [position.toString()]
      );
      if (rowCount !== 1) throw new Error('Another reindex is running');
      const last = await step(client, position);
      if (last !== undefined) await remember(client, 'reindex_position', last.toString());
      return last;
    });
    if (next === undefined) break;
    position = next;
    await progress();
  }
  // Does not hold up anybody. An invalid one is left behind if it was interrupted
  const valid = await value(
    pool,
    "SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass('idx_event_type_position')"
  );
  if (valid === undefined || (valid as unknown) === false) {
    await pool.query('DROP INDEX CONCURRENTLY IF EXISTS idx_event_type_position');
    await pool.query(`CREATE INDEX CONCURRENTLY ${POSTGRES_TYPE_INDEX}`);
  }
  await pool.query('DROP INDEX CONCURRENTLY IF EXISTS idx_event_type');
  // Statistics for the new table, so the first queries after the switch have good plans
  await pool.query(`ANALYZE ${NEXT}`);

  await transaction(async client => {
    await client.query(lockAppends);
    for (
      let last = await step(client, position);
      last !== undefined;
      last = await step(client, position)
    ) {
      position = last;
    }
    await client.query('DROP TABLE event_keys');
    await client.query(`ALTER TABLE ${NEXT} RENAME TO event_keys`);
    await client.query(`ALTER INDEX ${NEXT}_pkey RENAME TO event_keys_pkey`);
    await client.query(POSTGRES_KEY_TRIGGER);
    if (configHash) await remember(client, 'config_hash', configHash);
    await client.query(forget);
  });
  const events = Number(await value(pool, 'SELECT COUNT(*) FROM events'));
  if (events > 0) await progress();
  return { events, keys, durationMs: Date.now() - started };
}
