/**
 * SQLite Storage implementation using better-sqlite3
 */

import Database from 'better-sqlite3';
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

    const insertKey = this.db.prepare(`
      INSERT INTO event_keys (position, key_name, key_value)
      VALUES (?, ?, ?)
    `);

    // Everything in one transaction for atomicity
    const transaction = this.db.transaction(() => {
      checkConfigHash(this.getConfigHash(), options.configHash);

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
          insertKey.run(Number(position), key.name, key.value);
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
      if (done) return value;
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
      if (done) return value;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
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
      insertKey: (table, { name, value }, position) =>
        void this.db
          .prepare(`INSERT INTO ${table} (key_name, key_value, position) VALUES (?, ?, ?)`)
          .run(name, value, position),
    };
  }

  /**
   * Synchronous query for use within transactions
   */
  private querySync(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): StoredEvent[] {
    const order = backwards ? 'DESC' : 'ASC';

    if (conditions.length === 0) {
      // No conditions = return all events
      let sql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
      `;
      const params: (string | number)[] = [];

      if (fromPosition !== undefined) {
        sql += backwards ? ' WHERE position < ?' : ' WHERE position > ?';
        params.push(Number(fromPosition));
      }

      sql += ` ORDER BY position ${order}`;

      if (limit !== undefined) {
        sql += ' LIMIT ?';
        params.push(limit);
      }

      const rows = this.db.prepare(sql).all(...params) as EventRow[];
      return rows.map(row => this.rowToEvent(row));
    }

    // Normalize all conditions to the internal format
    const normalized = conditions.map(normalizeCondition);

    // Separate conditions by type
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

    // Build CTE-based query with UNION for better index utilization
    const ctes: string[] = [];
    const cteNames: string[] = [];
    const params: (string | number)[] = [];

    const positionFilter = fromPosition !== undefined ? Number(fromPosition) : null;
    // Backwards reads continue before the position
    const after = backwards ? '<' : '>';

    // CTE for unconstrained conditions (type-only, no join needed)
    if (unconstrained.length > 0) {
      const typePlaceholders = unconstrained.map(() => '?').join(', ');
      let cteSql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
        WHERE event_type IN (${typePlaceholders})`;
      if (positionFilter !== null) {
        cteSql += ` AND position ${after} ?`;
      }
      ctes.push(`unconstrained_matches AS (${cteSql})`);
      cteNames.push('unconstrained_matches');
      params.push(...unconstrained.map(c => c.type));
      if (positionFilter !== null) params.push(positionFilter);
    }

    // CTE for multi-type unconstrained conditions (multiple types, no keys)
    if (multiType.length > 0) {
      multiType.forEach((c, i) => {
        const typePlaceholders = c.types.map(() => '?').join(', ');
        let cteSql = `
        SELECT position, event_id, event_type, data, metadata, timestamp
        FROM events
        WHERE event_type IN (${typePlaceholders})`;
        if (positionFilter !== null) {
          cteSql += ` AND position ${after} ?`;
        }
        ctes.push(`multitype_${i} AS (${cteSql})`);
        cteNames.push(`multitype_${i}`);
        params.push(...c.types);
        if (positionFilter !== null) params.push(positionFilter);
      });
    }

    // CTEs for multi-type constrained conditions (multiple types + keys)
    if (multiTypeConstrained.length > 0) {
      multiTypeConstrained.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;
        const typePlaceholders = c.types.map(() => '?').join(', ');

        if (positionFilter !== null) {
          const keyCteName = `mtc_keys_${i}`;

          if (isMultiKey) {
            const intersectParts = c.keys.map(
              () => `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`
            );
            ctes.push(
              `${keyCteName} AS MATERIALIZED (${intersectParts.join('\n          INTERSECT')})`
            );
            for (const key of c.keys) {
              params.push(key.name, key.value, positionFilter);
            }
          } else {
            const keyCte = `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`;
            ctes.push(`${keyCteName} AS MATERIALIZED (${keyCte})`);
            params.push(c.keys[0].name, c.keys[0].value, positionFilter);
          }

          const cteName = `mtc_${i}`;
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM ${keyCteName} k
            INNER JOIN events e ON e.position = k.position
            WHERE e.event_type IN (${typePlaceholders})`;
          ctes.push(`${cteName} AS (${cteSql})`);
          cteNames.push(cteName);
          params.push(...c.types);
        } else {
          if (isMultiKey) {
            const cteName = `mtc_${i}`;
            const intersectParts = c.keys.map(
              () => `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ?`
            );
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join('\n          INTERSECT')}) keys
            INNER JOIN events e ON e.position = keys.position
            WHERE e.event_type IN (${typePlaceholders})`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            for (const key of c.keys) {
              params.push(key.name, key.value);
            }
            params.push(...c.types);
          } else {
            const cteName = `mtc_${i}`;
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ? AND k.key_value = ? AND e.event_type IN (${typePlaceholders})`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            params.push(c.keys[0].name, c.keys[0].value, ...c.types);
          }
        }
      });
    }

    // CTEs for key-only conditions (no type filter, just key matching)
    if (keyOnly.length > 0) {
      keyOnly.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;

        if (positionFilter !== null) {
          // MATERIALIZED: key positions first, then join events by PK
          const keyCteName = `keyonly_keys_${i}`;

          if (isMultiKey) {
            const intersectParts = c.keys.map(() => {
              return `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`;
            });
            ctes.push(
              `${keyCteName} AS MATERIALIZED (${intersectParts.join('\n          INTERSECT')})`
            );
            for (const key of c.keys) {
              params.push(key.name, key.value, positionFilter);
            }
          } else {
            const keyCte = `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`;
            ctes.push(`${keyCteName} AS MATERIALIZED (${keyCte})`);
            params.push(c.keys[0].name, c.keys[0].value, positionFilter);
          }

          const cteName = `keyonly_${i}`;
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM ${keyCteName} k
            INNER JOIN events e ON e.position = k.position`;
          ctes.push(`${cteName} AS (${cteSql})`);
          cteNames.push(cteName);
        } else {
          if (isMultiKey) {
            const cteName = `keyonly_${i}`;
            const intersectParts = c.keys.map(
              () => `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ?`
            );
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join('\n          INTERSECT')}) keys
            INNER JOIN events e ON e.position = keys.position`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            for (const key of c.keys) {
              params.push(key.name, key.value);
            }
          } else {
            const cteName = `keyonly_${i}`;
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ? AND k.key_value = ?`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            params.push(c.keys[0].name, c.keys[0].value);
          }
        }
      });
    }

    // CTEs for constrained conditions (keys first)
    //
    // Two strategies depending on whether a position filter is active:
    //
    // WITHOUT position filter (normal queries):
    //   Flat CTE. CROSS JOIN means in SQLite: from left to right, so the key first, then the events by position.
    //   Otherwise it might go through all events of a type and look up the key of each.
    //
    // WITH position filter (AppendCondition conflict checks):
    //   MATERIALIZED CTE forces key-index-first execution. Without this,
    //   SQLite scans ALL events of a type after the position (up to millions
    //   of index entries). With MATERIALIZED, it scans only key positions
    //   after the threshold — often zero rows. Fixes 2019ms → <1ms at 50M.
    //
    // Multi-key AND: INTERSECT within a CTE. Each key gets its own sub-select
    // on the key index; INTERSECT returns only positions with ALL keys.
    // Single-key (1 element in keys[]): no INTERSECT — keep current efficient path.
    if (constrained.length > 0) {
      constrained.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;

        if (positionFilter !== null) {
          // MATERIALIZED: key positions first, then join events by PK
          const keyCteName = `keys_${i}`;

          if (isMultiKey) {
            // Multi-key: INTERSECT within MATERIALIZED CTE
            const intersectParts = c.keys.map(() => {
              const part = `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`;
              return part;
            });
            ctes.push(
              `${keyCteName} AS MATERIALIZED (${intersectParts.join('\n          INTERSECT')})`
            );
            for (const key of c.keys) {
              params.push(key.name, key.value, positionFilter);
            }
          } else {
            // Single key: no INTERSECT needed
            const keyCte = `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ? AND position ${after} ?`;
            ctes.push(`${keyCteName} AS MATERIALIZED (${keyCte})`);
            params.push(c.keys[0].name, c.keys[0].value, positionFilter);
          }

          const cteName = `constrained_${i}`;
          const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM ${keyCteName} k
            INNER JOIN events e ON e.position = k.position
            WHERE e.event_type = ?`;
          ctes.push(`${cteName} AS (${cteSql})`);
          cteNames.push(cteName);
          params.push(c.type);
        } else {
          if (isMultiKey) {
            // Multi-key without position filter: INTERSECT in flat CTE
            const cteName = `constrained_${i}`;
            const intersectParts = c.keys.map(
              () => `
            SELECT position FROM event_keys
            WHERE key_name = ? AND key_value = ?`
            );
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM (${intersectParts.join('\n          INTERSECT')}) keys
            INNER JOIN events e ON e.position = keys.position
            WHERE e.event_type = ?`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            for (const key of c.keys) {
              params.push(key.name, key.value);
            }
            params.push(c.type);
          } else {
            // single key: flat CTE
            const cteName = `constrained_${i}`;
            const cteSql = `
            SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
            FROM event_keys k
            CROSS JOIN events e ON e.position = k.position
            WHERE k.key_name = ? AND k.key_value = ? AND e.event_type = ?`;
            ctes.push(`${cteName} AS (${cteSql})`);
            cteNames.push(cteName);
            params.push(c.keys[0].name, c.keys[0].value, c.type);
          }
        }
      });
    }

    // Build final query with UNION
    const unionParts = cteNames.map(name => `SELECT * FROM ${name}`);

    // UNION (not UNION ALL): an event matching several conditions must be returned once
    let sql = `WITH ${ctes.join(',\n')}
SELECT * FROM (${unionParts.join(' UNION ')}) AS combined
ORDER BY position ${order}`;

    if (limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(limit);
    }

    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...params) as EventRow[];

    return rows.map(row => this.rowToEvent(row));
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
