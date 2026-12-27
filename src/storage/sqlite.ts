/**
 * SQLite Storage implementation using better-sqlite3
 */

import Database from 'better-sqlite3';
import { type ExtractedKey, type QueryCondition } from '../types.js';
import {
  checkAppend,
  CONFIG_ROWS,
  type ConfigMark,
  planFit,
  type StoredMark,
  toStoredMark,
} from '../config/fit.js';
import { asDuplicate, ConfigMismatchError } from '../errors.js';
import { AppendSignal } from './append-signal.js';
import { buildQuery, SQLITE } from './query.js';
import { CLEAR_PROJECTIONS, SqliteProjections, type SyncDatabase } from './projections.js';
import { SqliteSubjectKeys } from './subject-keys.js';
import {
  type RebuildDatabase,
  type RebuildOptions,
  type RebuildResult,
  rebuildSqlite,
} from './rebuild.js';
import { migrateSqlite } from './schema.js';
import {
  type DataChange,
  combineConflicts,
  conditionParts,
  refuseTransaction,
  type AppendWithConditionResult,
  type EventStorage,
  type EventToStore,
  type StorageAppendCondition,
  type StorageAppendOptions,
  type StorageStats,
  type StoredEvent,
} from './interface.js';

interface EventRow {
  position: number;
  event_id: string;
  event_type: string;
  data: string;
  metadata: string | null;
  timestamp: string;
}

/**
 * SQLite-backed event storage
 */
export class SqliteStorage implements EventStorage {
  private db: Database.Database;
  private readonly signal = new AppendSignal();
  private typeInKeys: boolean;
  private readonly sync = async (): Promise<SyncDatabase> => ({
    all: (sql, params) => this.db.prepare(sql).all(...params) as Record<string, unknown>[],
    run: (sql, params) => void this.db.prepare(sql).run(...params),
    tx: this.db,
  });
  readonly projections = new SqliteProjections(this.sync);
  readonly subjectKeys = new SqliteSubjectKeys(this.sync);

  constructor(path: string = ':memory:') {
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    // Deleted keys of persons must not stay in unused parts of the file. From the beginning, because SQLite also
    // leaves copies behind when it moves rows to another page
    this.db.pragma('secure_delete = ON');
    migrateSqlite({
      exec: sql => void this.db.exec(sql),
      value: sql => this.db.prepare(sql).pluck().get() as string | undefined,
    });
    this.typeInKeys = this.hasTypeInKeys();
  }

  onAppend(listener: () => void): () => void {
    return this.signal.listen(listener);
  }

  async appendWithCondition(
    eventsToStore: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null,
    options: StorageAppendOptions = {}
  ): Promise<AppendWithConditionResult> {
    refuseTransaction(options, 'SqliteStorage');
    if (eventsToStore.length !== keys.length) {
      throw new Error('Events and keys arrays must have the same length');
    }

    if (eventsToStore.length === 0) {
      const position = await this.getLatestPosition();
      return { position };
    }

    let lastPosition: bigint = 0n;
    let conflicting: StoredEvent[] | undefined;

    const insertEvent = this.db.prepare(`
      INSERT INTO events (event_id, event_type, data, metadata, timestamp)
      VALUES (?, ?, ?, ?, ?)
    `);

    const insertKey = this.insertKey('event_keys');

    // Everything in one transaction for atomicity
    const transaction = this.db.transaction(() => {
      checkAppend(this.getConfigMark(), options, eventsToStore);

      // 1. Conflict check (if condition provided)
      if (condition !== null) {
        const rows = combineConflicts(
          conditionParts(condition).map(p => this.querySync(p.failIfEventsMatch, p.after))
        );

        if (rows.length > 0) {
          conflicting = rows;
          return; // Exit transaction without inserting
        }
      }

      // 2. Insert events
      for (let i = 0; i < eventsToStore.length; i++) {
        const event = eventsToStore[i];
        const eventKeys = keys[i];

        // Insert event
        const result = insertEvent.run(
          event.id,
          event.type,
          JSON.stringify(event.data),
          event.metadata ? JSON.stringify(event.metadata) : null,
          event.timestamp.toISOString()
        );

        const position = BigInt(result.lastInsertRowid);
        lastPosition = position;

        // Insert keys
        for (const key of eventKeys) {
          insertKey(key, position, event.type);
        }
      }
    });

    try {
      transaction();
    } catch (error) {
      throw asDuplicate(error);
    }

    // Return result
    if (conflicting) {
      return { conflicting };
    }
    this.signal.fire();
    return { position: lastPosition };
  }

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    return this.querySync(conditions, fromPosition, limit, backwards);
  }

  async hasEvent(id: string): Promise<boolean> {
    return this.db.prepare('SELECT 1 FROM events WHERE event_id = ?').get(id) !== undefined;
  }

  async getLatestPosition(): Promise<bigint> {
    const row = this.db.prepare('SELECT MAX(position) as pos FROM events').get() as {
      pos: number | null;
    };
    return row.pos ? BigInt(row.pos) : 0n;
  }

  async replaceData(changes: DataChange[]): Promise<void> {
    const update = this.db.prepare('UPDATE events SET data = ? WHERE position = ?');
    this.db
      .transaction(() => {
        for (const { position, data } of changes) update.run(JSON.stringify(data), position);
      })
      .immediate();
    // Otherwise the old data would stay in the write-ahead log
    this.db.pragma('wal_checkpoint(TRUNCATE)');
  }

  async close(): Promise<void> {
    this.db.close();
  }

  /** Numbers for `npx boundlessdb info` */
  async stats(): Promise<StorageStats> {
    const count = (table: string) =>
      this.db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get() as number;
    const projections = this.db
      .prepare('SELECT name, version, position FROM boundless_projections ORDER BY name, version')
      .all() as { name: string; version: number; position: number }[];
    return {
      events: count('events'),
      keys: count('event_keys'),
      projections: projections.map(p => ({ ...p, position: BigInt(p.position) })),
    };
  }

  /**
   * Clear all data (for testing)
   */
  clear(): void {
    this.db.exec('DELETE FROM event_keys');
    this.db.exec('DELETE FROM events');
    this.db.exec("DELETE FROM sqlite_sequence WHERE name IN ('events', 'event_keys')");
    this.db.exec(CLEAR_PROJECTIONS);
    this.db.exec('DELETE FROM boundless_subject_keys');
  }

  // --- Internal Helper Methods ---

  /**
   * Get stored config hash
   */
  getConfigHash(): string | null {
    const row = this.db.prepare("SELECT value FROM metadata WHERE key = 'config_hash'").get() as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  getConfigMark(): StoredMark {
    return toStoredMark(this.db.prepare(CONFIG_ROWS).all() as { key: string; value: string }[]);
  }

  /** Only writes if there is something to store, so several processes can start at the same time */
  fitConfig(own: ConfigMark): void {
    if (!planFit(this.getConfigMark(), own).store) return;
    this.db
      .transaction(() => {
        const stored = this.getConfigMark();
        const { store, without } = planFit(stored, own);
        if (!store) return;
        const exists = this.db.prepare('SELECT 1 FROM events WHERE event_type = ? LIMIT 1');
        if (without.some(type => exists.get(type)))
          throw new ConfigMismatchError(stored.hash!, own.hash);
        this.setConfigHash(own.hash);
        this.db
          .prepare("INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_types', ?)")
          .run(JSON.stringify(own));
      })
      .immediate();
  }

  /**
   * Set config hash
   */
  setConfigHash(hash: string): void {
    this.db
      .prepare("INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', ?)")
      .run(hash);
  }

  // --- Metadata Methods ---

  /**
   * Builds the key index anew, next to the current one, and switches over at the end.
   * Blocks this process until it is done. In a running application use reindex() instead.
   */
  reindexBatch(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): RebuildResult {
    const steps = rebuildSqlite(this.rebuildDatabase(), extractKeys, options);
    for (;;) {
      const { done, value } = steps.next();
      if (done) {
        this.typeInKeys = this.hasTypeInKeys();
        return value;
      }
    }
  }

  /**
   * Builds the key index anew while the application goes on reading and appending.
   */
  async reindex(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    const steps = rebuildSqlite(this.rebuildDatabase(), extractKeys, options);
    for (;;) {
      const { done, value } = steps.next();
      if (done) {
        this.typeInKeys = this.hasTypeInKeys();
        return value;
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  private insertKey(table: string) {
    // The new table of a rebuild always has the type
    if (table === 'event_keys' && !this.typeInKeys) {
      const insert = this.db.prepare(
        'INSERT INTO event_keys (key_name, key_value, position) VALUES (?, ?, ?)'
      );
      return ({ name, value }: ExtractedKey, position: bigint, _type: string) =>
        void insert.run(name, value, Number(position));
    }
    const insert = this.db.prepare(
      `INSERT INTO ${table} (key_name, key_value, position, event_type) VALUES (?, ?, ?, ?)`
    );
    return ({ name, value }: ExtractedKey, position: bigint, type: string) =>
      void insert.run(name, value, Number(position), type);
  }

  private hasTypeInKeys(): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM pragma_table_info('event_keys') WHERE name = 'event_type'")
        .get() !== undefined
    );
  }

  private rebuildDatabase(): RebuildDatabase {
    return {
      exec: sql => void this.db.exec(sql),
      value: sql => this.db.prepare(sql).pluck().get() as string | number | undefined,
      events: (after, limit) =>
        (
          this.db
            .prepare(
              `SELECT position, event_id, event_type, data, metadata, timestamp
               FROM events WHERE position > ? ORDER BY position LIMIT ?`
            )
            .all(after, limit) as EventRow[]
        ).map(row => this.rowToEvent(row)),
      insertKey: (table, key, event) => this.insertKey(table)(key, event.position, event.type),
    };
  }

  private querySync(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): StoredEvent[] {
    const { sql, params } = buildQuery(
      { conditions, fromPosition, limit, backwards, typeInKeys: this.typeInKeys },
      SQLITE
    );
    return (this.db.prepare(sql).all(...params) as EventRow[]).map(row => this.rowToEvent(row));
  }

  private rowToEvent(row: EventRow): StoredEvent {
    return {
      id: row.event_id,
      type: row.event_type,
      data: JSON.parse(row.data),
      metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
      timestamp: new Date(row.timestamp),
      position: BigInt(row.position),
    };
  }
}
