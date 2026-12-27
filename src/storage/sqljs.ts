/**
 * sql.js Storage implementation for browser environments
 */

import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import {
  type ExtractedKey,
  hasKeys,
  isKeyOnlyCondition,
  isMultiTypeCondition,
  isMultiTypeConstrainedCondition,
  type KeyOnlyCondition,
  type MultiKeyConstrainedCondition,
  type MultiTypeCondition,
  type MultiTypeConstrainedCondition,
  normalizeCondition,
  type QueryCondition,
  type UnconstrainedCondition,
} from '../types.js';
import { asDuplicate, checkConfigHash } from '../errors.js';
import { AppendSignal } from './append-signal.js';
import { CLEAR_PROJECTIONS, SqliteProjections, type SyncDatabase } from './projections.js';
import { SqliteSubjectKeys } from './subject-keys.js';
import { type RebuildOptions, type RebuildResult, rebuildSqlite } from './rebuild.js';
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
  type StoredEvent,
} from './interface.js';

/**
 * The WASM file has to match the sql.js version exactly, so the default URL is versioned.
 * Keep in sync with the pinned dependency in package.json (checked by a test).
 */
export const SQLJS_VERSION = '1.14.1';

/** Deleted keys of persons must not stay in unused parts of the database, see SqliteStorage */
const SECURE_DELETE = 'PRAGMA secure_delete = ON';

interface EventRow {
  position: number;
  event_id: string;
  event_type: string;
  data: string;
  metadata: string | null;
  timestamp: string;
}

export interface SqlJsStorageOptions {
  /** URL to load sql.js WASM from (optional, uses CDN by default) */
  wasmUrl?: string;
  /** Existing database bytes to restore from */
  data?: ArrayLike<number>;
}

/**
 * sql.js-backed event storage for browser environments
 */
export class SqlJsStorage implements EventStorage {
  private db: SqlJsDatabase | null = null;
  private initPromise: Promise<void>;
  private readonly signal = new AppendSignal();
  private readonly sync = async (): Promise<SyncDatabase> => {
    const db = await this.ensureInitialized();
    return {
      all: (sql, params) => {
        const [result] = db.exec(sql, params);
        if (!result) return [];
        const columns = result.columns ?? (result as unknown as { lc: string[] }).lc;
        return result.values.map(row => Object.fromEntries(row.map((v, i) => [columns[i], v])));
      },
      run: (sql, params) => db.run(sql, params),
      tx: db,
    };
  };
  readonly projections = new SqliteProjections(this.sync);
  readonly subjectKeys = new SqliteSubjectKeys(this.sync);

  constructor(options: SqlJsStorageOptions = {}) {
    this.initPromise = this.initialize(options);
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
    refuseTransaction(options, 'SqlJsStorage');
    const db = await this.ensureInitialized();

    if (eventsToStore.length !== keys.length) {
      throw new Error('Events and keys arrays must have the same length');
    }

    if (eventsToStore.length === 0) {
      const position = await this.getLatestPosition();
      return { position };
    }

    let lastPosition: bigint = 0n;

    // sql.js doesn't have built-in transactions, but we can use BEGIN/COMMIT
    // Everything up to COMMIT runs synchronously: an await inside the transaction would let
    // another append start a second BEGIN on the same connection.
    db.run('BEGIN TRANSACTION');

    try {
      const hash = db.exec("SELECT value FROM metadata WHERE key = 'config_hash'")[0]
        ?.values[0]?.[0];
      checkConfigHash(hash as string | undefined, options.configHash);

      // 1. Conflict check (if condition provided)
      if (condition !== null) {
        const conflictingEvents = combineConflicts(
          conditionParts(condition).map(p => this.querySync(db, p.failIfEventsMatch, p.after))
        );

        if (conflictingEvents.length > 0) {
          db.run('ROLLBACK');
          return { conflicting: conflictingEvents };
        }
      }

      // 2. Insert events
      // sql.js db.run() doesn't support params properly - use escaped SQL
      const escapeSql = (s: string | null): string => {
        if (s === null) return 'NULL';
        return "'" + s.replace(/'/g, "''") + "'";
      };

      for (let i = 0; i < eventsToStore.length; i++) {
        const event = eventsToStore[i];
        const eventKeys = keys[i];

        // Insert event
        const eventId = String(event.id);
        const eventType = String(event.type);
        const eventData = JSON.stringify(event.data);
        const eventMeta = event.metadata ? JSON.stringify(event.metadata) : null;
        const eventTime = event.timestamp.toISOString();

        if (!eventId || eventId === 'undefined' || eventId === 'null') {
          throw new Error(`[SqlJsStorage] Invalid event ID: "${eventId}"`);
        }

        const sql = `INSERT INTO events (event_id, event_type, data, metadata, timestamp)
           VALUES (${escapeSql(eventId)}, ${escapeSql(eventType)}, ${escapeSql(eventData)}, ${escapeSql(eventMeta)}, ${escapeSql(eventTime)})`;

        db.run(sql);

        // Get the last inserted position
        const result = db.exec('SELECT last_insert_rowid() as position');
        const position = BigInt(result[0].values[0][0] as number);
        lastPosition = position;

        // Insert keys
        for (const key of eventKeys) {
          const keySql = `INSERT INTO event_keys (position, key_name, key_value) VALUES (${Number(position)}, ${escapeSql(key.name)}, ${escapeSql(key.value)})`;
          db.run(keySql);
        }
      }

      db.run('COMMIT');
    } catch (error) {
      db.run('ROLLBACK');
      throw asDuplicate(error);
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
    const db = await this.ensureInitialized();
    return this.querySync(db, conditions, fromPosition, limit, backwards);
  }

  /**
   * Synchronous query for use within transactions
   */
  private querySync(
    db: SqlJsDatabase,
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): StoredEvent[] {
    // sql.js doesn't support params properly - use escaped SQL
    const escapeSql = (s: string): string => "'" + s.replace(/'/g, "''") + "'";
    const order = backwards ? 'DESC' : 'ASC';

    if (conditions.length === 0) {
      // No conditions = return all events
      let sql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
      `;

      if (fromPosition !== undefined) {
        sql += backwards
          ? ` WHERE position < ${Number(fromPosition)}`
          : ` WHERE position > ${Number(fromPosition)}`;
      }

      sql += ` ORDER BY position ${order}`;

      if (limit !== undefined) {
        sql += ` LIMIT ${Number(limit)}`;
      }

      const result = db.exec(sql);
      if (result.length === 0) return [];

      const columns = (result[0] as any).columns || (result[0] as any).lc;
      const rows = result[0].values;

      return rows.map((row: SqlValue[]) => {
        const obj: Record<string, unknown> = {};
        columns.forEach((col: string, i: number) => {
          obj[col] = row[i];
        });
        return this.rowToEvent(obj as unknown as EventRow);
      });
    }

    // Normalize all conditions to the internal format
    const normalized = conditions.map(normalizeCondition);
    const keyOnly = normalized.filter(isKeyOnlyCondition) as KeyOnlyCondition[];
    const multiType = normalized.filter(isMultiTypeCondition) as MultiTypeCondition[];
    const multiTypeConstrained = normalized.filter(
      isMultiTypeConstrainedCondition
    ) as MultiTypeConstrainedCondition[];
    const singleType = normalized.filter(
      c => !isKeyOnlyCondition(c) && !isMultiTypeCondition(c) && !isMultiTypeConstrainedCondition(c)
    );
    const constrained = singleType.filter(hasKeys) as MultiKeyConstrainedCondition[];
    const unconstrained = singleType.filter(c => !hasKeys(c)) as UnconstrainedCondition[];

    const positionFilter = fromPosition !== undefined ? Number(fromPosition) : null;
    // Backwards reads continue before the position
    const after = backwards ? '<' : '>';

    // Build CTE-based query (mirrors SQLite approach but without MATERIALIZED)
    const ctes: string[] = [];
    const cteNames: string[] = [];

    // CTE for unconstrained conditions (type-only, no join needed)
    if (unconstrained.length > 0) {
      const typeList = unconstrained.map(c => escapeSql(c.type)).join(', ');
      let cteSql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
        WHERE event_type IN (${typeList})`;
      if (positionFilter !== null) {
        cteSql += ` AND position ${after} ${positionFilter}`;
      }
      ctes.push(`unconstrained_matches AS (${cteSql})`);
      cteNames.push('unconstrained_matches');
    }

    // CTE for multi-type unconstrained conditions
    if (multiType.length > 0) {
      multiType.forEach((c, i) => {
        const typeList = c.types.map(t => escapeSql(t)).join(', ');
        let cteSql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
        WHERE event_type IN (${typeList})`;
        if (positionFilter !== null) {
          cteSql += ` AND position ${after} ${positionFilter}`;
        }
        ctes.push(`multitype_${i} AS (${cteSql})`);
        cteNames.push(`multitype_${i}`);
      });
    }

    // CTEs for multi-type constrained conditions (types[] + keys)
    if (multiTypeConstrained.length > 0) {
      multiTypeConstrained.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;
        const typeList = c.types.map(t => escapeSql(t)).join(', ');

        if (isMultiKey) {
          const cteName = `mtc_${i}`;
          const intersectParts = c.keys.map(key => {
            let part = `SELECT position FROM event_keys WHERE key_name = ${escapeSql(key.name)} AND key_value = ${escapeSql(key.value)}`;
            if (positionFilter !== null) {
              part += ` AND position ${after} ${positionFilter}`;
            }
            return part;
          });
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join(' INTERSECT ')}) keys
            INNER JOIN events e ON e.position = keys.position
            WHERE e.event_type IN (${typeList})`;
          ctes.push(`${cteName} AS (${cteSql})`);
          cteNames.push(cteName);
        } else {
          const cteName = `mtc_${i}`;
          let cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ${escapeSql(c.keys[0].name)} AND k.key_value = ${escapeSql(c.keys[0].value)}
            AND e.event_type IN (${typeList})`;
          if (positionFilter !== null) {
            cteSql += ` AND e.position ${after} ${positionFilter}`;
          }
          ctes.push(`${cteName} AS (${cteSql})`);
          cteNames.push(cteName);
        }
      });
    }

    // CTEs for key-only conditions (no type filter)
    if (keyOnly.length > 0) {
      keyOnly.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;
        const cteName = `keyonly_${i}`;

        if (isMultiKey) {
          const intersectParts = c.keys.map(key => {
            let part = `SELECT position FROM event_keys WHERE key_name = ${escapeSql(key.name)} AND key_value = ${escapeSql(key.value)}`;
            if (positionFilter !== null) {
              part += ` AND position ${after} ${positionFilter}`;
            }
            return part;
          });
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join(' INTERSECT ')}) keys
            INNER JOIN events e ON e.position = keys.position`;
          ctes.push(`${cteName} AS (${cteSql})`);
        } else {
          let cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ${escapeSql(c.keys[0].name)} AND k.key_value = ${escapeSql(c.keys[0].value)}`;
          if (positionFilter !== null) {
            cteSql += ` AND e.position ${after} ${positionFilter}`;
          }
          ctes.push(`${cteName} AS (${cteSql})`);
        }
        cteNames.push(cteName);
      });
    }

    // CTEs for constrained conditions
    if (constrained.length > 0) {
      constrained.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;
        const cteName = `constrained_${i}`;

        if (isMultiKey) {
          // Multi-key: INTERSECT sub-selects
          const intersectParts = c.keys.map(key => {
            let part = `SELECT position FROM event_keys WHERE key_name = ${escapeSql(key.name)} AND key_value = ${escapeSql(key.value)}`;
            if (positionFilter !== null) {
              part += ` AND position ${after} ${positionFilter}`;
            }
            return part;
          });
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join(' INTERSECT ')}) keys
            INNER JOIN events e ON e.position = keys.position
            WHERE e.event_type = ${escapeSql(c.type)}`;
          ctes.push(`${cteName} AS (${cteSql})`);
        } else {
          // Single key: direct join
          let cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ${escapeSql(c.keys[0].name)} AND k.key_value = ${escapeSql(c.keys[0].value)}
              AND e.event_type = ${escapeSql(c.type)}`;
          if (positionFilter !== null) {
            cteSql += ` AND e.position ${after} ${positionFilter}`;
          }
          ctes.push(`${cteName} AS (${cteSql})`);
        }
        cteNames.push(cteName);
      });
    }

    // Build final query with UNION
    const unionParts = cteNames.map(name => `SELECT * FROM ${name}`);

    // UNION (not UNION ALL): an event matching several conditions must be returned once
    let sql = `WITH ${ctes.join(',\n')}
SELECT * FROM (${unionParts.join(' UNION ')}) AS combined
ORDER BY position ${order}`;

    if (limit !== undefined) {
      sql += ` LIMIT ${Number(limit)}`;
    }

    const result = db.exec(sql);
    if (result.length === 0) return [];

    // sql.js uses 'columns' or 'lc' depending on version
    const columns = (result[0] as any).columns || (result[0] as any).lc;
    const rows = result[0].values;

    return rows.map((row: SqlValue[]) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col: string, i: number) => {
        obj[col] = row[i];
      });
      return this.rowToEvent(obj as unknown as EventRow);
    });
  }

  async hasEvent(id: string): Promise<boolean> {
    const db = await this.ensureInitialized();
    return db.exec('SELECT 1 FROM events WHERE event_id = ?', [id]).length > 0;
  }

  async getLatestPosition(): Promise<bigint> {
    const db = await this.ensureInitialized();
    const result = db.exec('SELECT MAX(position) as pos FROM events');
    if (result.length === 0 || result[0].values[0][0] === null) {
      return 0n;
    }
    return BigInt(result[0].values[0][0] as number);
  }

  async replaceData(changes: DataChange[]): Promise<void> {
    const db = await this.ensureInitialized();
    db.run('BEGIN TRANSACTION');
    try {
      for (const { position, data } of changes) {
        db.run('UPDATE events SET data = ? WHERE position = ?', [
          JSON.stringify(data),
          Number(position),
        ]);
      }
      db.run('COMMIT');
    } catch (error) {
      db.run('ROLLBACK');
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.initPromise;
    this.db?.close();
    this.db = null;
  }

  /**
   * Clear all data (for testing)
   */
  async clear(): Promise<void> {
    const db = await this.ensureInitialized();
    db.run('DELETE FROM event_keys');
    db.run('DELETE FROM events');
    db.run("DELETE FROM sqlite_sequence WHERE name IN ('events', 'event_keys')");
    db.run(CLEAR_PROJECTIONS);
    db.run('DELETE FROM boundless_subject_keys');
  }

  /**
   * Export database as Uint8Array for persistence
   */
  async export(): Promise<Uint8Array> {
    const db = await this.ensureInitialized();
    const bytes = db.export();
    // sql.js opens the database anew for this, and forgets the setting
    db.run(SECURE_DELETE);
    return bytes;
  }

  // --- Internal Helper Methods ---

  /**
   * Get stored config hash
   */
  async getConfigHash(): Promise<string | null> {
    const db = await this.ensureInitialized();
    const result = db.exec("SELECT value FROM metadata WHERE key = 'config_hash'");
    if (result.length === 0 || result[0].values.length === 0) {
      return null;
    }
    return result[0].values[0][0] as string;
  }

  /**
   * Set config hash
   */
  async setConfigHash(hash: string): Promise<void> {
    if (!hash) {
      console.warn('[SqlJsStorage] setConfigHash called with empty hash, skipping');
      return;
    }
    const db = await this.ensureInitialized();
    // sql.js ignores params - use escaped SQL
    const escapedHash = hash.replace(/'/g, "''");
    db.run(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('config_hash', '${escapedHash}')`);
  }

  // --- Metadata Methods ---

  /**
   * Builds the key index anew while the application goes on reading and appending.
   */
  async reindex(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    const db = await this.ensureInitialized();
    const rows = (sql: string) => {
      const [result] = db.exec(sql);
      if (!result) return [];
      const columns = result.columns ?? (result as unknown as { lc: string[] }).lc;
      return result.values.map(row => Object.fromEntries(row.map((v, i) => [columns[i], v])));
    };
    const steps = rebuildSqlite(
      {
        exec: sql => db.run(sql),
        value: sql => (db.exec(sql)[0]?.values[0]?.[0] ?? undefined) as string | number | undefined,
        events: (after, limit) =>
          rows(
            `SELECT position, event_id, event_type, data, metadata, timestamp
             FROM events WHERE position > ${after} ORDER BY position LIMIT ${limit}`
          ).map(row => this.rowToEvent(row as unknown as EventRow)),
        insertKey: (table, { name, value }, position) =>
          db.run(`INSERT INTO ${table} (key_name, key_value, position) VALUES (?, ?, ?)`, [
            name,
            value,
            position,
          ]),
      },
      extractKeys,
      options
    );
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  /** Same as reindex() */
  reindexBatch(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    return this.reindex(extractKeys, options);
  }

  private async initialize(options: SqlJsStorageOptions): Promise<void> {
    const SQL = await initSqlJs({
      locateFile: (file: string) => {
        if (options.wasmUrl) return options.wasmUrl;
        // Use CDN by default
        return `https://cdn.jsdelivr.net/npm/sql.js@${SQLJS_VERSION}/dist/${file}`;
      },
    });

    if (options.data) {
      this.db = new SQL.Database(new Uint8Array(options.data));
    } else {
      this.db = new SQL.Database();
    }

    const db = this.db!;
    db.run(SECURE_DELETE);
    migrateSqlite({
      exec: sql => db.run(sql),
      value: sql => db.exec(sql)[0]?.values[0]?.[0] as string | undefined,
    });
  }

  private async ensureInitialized(): Promise<SqlJsDatabase> {
    await this.initPromise;
    if (!this.db) {
      throw new Error('Database not initialized');
    }
    return this.db;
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
