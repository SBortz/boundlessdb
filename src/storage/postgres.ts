/**
 * PostgreSQL Storage implementation using pg
 */

import { Client, Pool, PoolClient, type PoolConfig } from 'pg';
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
  type StoredEvent,
  type UnconstrainedCondition,
} from '../types.js';
import { AppendSignal } from './append-signal.js';
import {
  CLEAR_PROJECTIONS,
  POSTGRES_PROJECTION_TABLES,
  PostgresProjections,
} from './projections.js';
import {
  combineConflicts,
  conditionParts,
  type AppendWithConditionResult,
  type EventStorage,
  type EventToStore,
  type StorageAppendCondition,
} from './interface.js';

export interface PostgresRetryOptions {
  /** Max retry attempts for serialization failures (default: 10) */
  maxRetries?: number;
  /** Base delay in ms for exponential backoff (default: 50) */
  retryBaseMs?: number;
  /** Max delay in ms — caps exponential growth (default: 2000) */
  retryMaxMs?: number;
  /** Add random jitter to retry delay (default: true) */
  retryJitter?: boolean;
  /** Called on each serialization retry (for monitoring/metrics) */
  onRetry?: (attempt: number, delayMs: number) => void;
}

/** Channel for LISTEN/NOTIFY: something was appended */
const CHANNEL = 'boundless_append';

const SCHEMA = `
-- Events (Append-Only Log)
CREATE TABLE IF NOT EXISTS events (
  position BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  data JSONB NOT NULL,
  metadata JSONB,
  timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consistency Key Index (populated by store on write)
CREATE TABLE IF NOT EXISTS event_keys (
  position BIGINT NOT NULL REFERENCES events(position) ON DELETE CASCADE,
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  PRIMARY KEY (position, key_name, key_value)
);

-- Metadata (for config hash, etc.)
CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Appends take turns on this empty table, see appendWithCondition
CREATE TABLE IF NOT EXISTS append_lock (
  id INTEGER PRIMARY KEY
);

-- Indices for fast queries
CREATE INDEX IF NOT EXISTS idx_event_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_key ON event_keys(key_name, key_value);
CREATE INDEX IF NOT EXISTS idx_key_position ON event_keys(key_name, key_value, position);
`;

interface EventRow {
  position: string; // PostgreSQL BIGINT comes as string
  event_id: string;
  event_type: string;
  data: unknown;
  metadata: unknown | null;
  timestamp: Date;
}

/**
 * PostgreSQL-backed event storage
 *
 * Uses connection pooling for efficient database access.
 * Supports both connection strings and pool configuration objects.
 *
 * @example
 * ```typescript
 * // Using connection string
 * const storage = new PostgresStorage('postgresql://user:pass@localhost/db');
 * await storage.init();
 *
 * // Using pool config
 * const storage = new PostgresStorage({
 *   host: 'localhost',
 *   port: 5432,
 *   database: 'mydb',
 *   user: 'myuser',
 *   password: 'mypass',
 *   max: 20, // max pool size
 * });
 * await storage.init();
 * ```
 */
export class PostgresStorage implements EventStorage {
  private pool: Pool;
  private readonly config: PoolConfig;
  private readonly signal = new AppendSignal();
  readonly projections = new PostgresProjections(
    () => {
      this.ensureInitialized();
      return this.pool;
    },
    work => this.transaction(work)
  );
  private listener: Client | undefined;
  private closed = false;
  private initialized = false;
  private maxRetries: number;
  private retryBaseMs: number;
  private retryMaxMs: number;
  private retryJitter: boolean;
  private onRetry?: (attempt: number, delayMs: number) => void;

  constructor(connectionStringOrConfig: string | PoolConfig, options?: PostgresRetryOptions) {
    this.config =
      typeof connectionStringOrConfig === 'string'
        ? { connectionString: connectionStringOrConfig }
        : connectionStringOrConfig;
    this.pool = new Pool(this.config);
    this.maxRetries = options?.maxRetries ?? 10;
    this.retryBaseMs = options?.retryBaseMs ?? 50;
    this.retryMaxMs = options?.retryMaxMs ?? 2000;
    this.retryJitter = options?.retryJitter ?? true;
    this.onRetry = options?.onRetry;
  }

  /**
   * Initialize the database schema.
   * Must be called before any other operations.
   */
  async init(): Promise<void> {
    if (this.initialized) return;

    const client = await this.pool.connect();
    try {
      await client.query(SCHEMA);
      await client.query(POSTGRES_PROJECTION_TABLES);
      this.initialized = true;
    } finally {
      client.release();
    }
  }

  /**
   * Hears of appends from all processes. Uses one connection of its own, outside of the pool, as long as someone listens.
   */
  onAppend(listener: () => void): () => void {
    const stop = this.signal.listen(listener);
    if (!this.listener) void this.listen();
    return () => {
      stop();
      if (this.signal.size === 0) this.stopListening();
    };
  }

  private async listen(attempt = 0): Promise<void> {
    if (this.closed || this.listener || this.signal.size === 0) return;
    const client = new Client(this.config);
    this.listener = client;
    let over = false;
    const again = () => {
      if (over) return;
      over = true;
      if (this.listener === client) this.listener = undefined;
      client.end().catch(() => {});
      // Meanwhile subscriptions look for new events in intervals
      setTimeout(() => void this.listen(attempt + 1), Math.min(200 * 2 ** attempt, 10_000)).unref();
    };
    client.on('error', again);
    client.on('end', again);
    client.on('notification', () => this.signal.fire());
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
      attempt = 0;
      // Something may have been appended before we were listening
      this.signal.fire();
    } catch {
      again();
    }
    if (this.signal.size === 0 || this.closed) this.stopListening();
  }

  private stopListening(): void {
    const client = this.listener;
    this.listener = undefined;
    client?.end().catch(() => {});
  }

  async appendWithCondition(
    eventsToStore: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null
  ): Promise<AppendWithConditionResult> {
    this.ensureInitialized();

    if (eventsToStore.length !== keys.length) {
      throw new Error('Events and keys arrays must have the same length');
    }

    if (eventsToStore.length === 0) {
      const position = await this.getLatestPosition();
      return { position };
    }

    const maxRetries = this.maxRetries;
    let attempt = 0;
    let lastDelay = this.retryBaseMs;

    while (attempt < maxRetries) {
      attempt++;
      const client = await this.pool.connect();

      try {
        // BEGIN with SERIALIZABLE isolation for conflict detection
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');

        // Positions are assigned on insert but become visible on commit. Without taking turns, position 6 can be
        // visible before 5, and whoever has read up to 6 never sees 5: not in a projection, not as a conflict.
        // Has to be the first statement, so that the snapshot is taken after waiting, not before. Reads never wait.
        await client.query('LOCK TABLE append_lock IN EXCLUSIVE MODE');

        // 1. Conflict check (if condition provided)
        if (condition !== null) {
          const found: StoredEvent[][] = [];
          for (const p of conditionParts(condition)) {
            found.push(await this.queryWithClient(client, p.failIfEventsMatch, p.after));
          }
          const conflictingEvents = combineConflicts(found);

          if (conflictingEvents.length > 0) {
            await client.query('ROLLBACK');
            return { conflicting: conflictingEvents };
          }
        }

        // 2. Batch insert all events in one query
        const eventValues: string[] = [];
        const eventParams: unknown[] = [];
        for (let i = 0; i < eventsToStore.length; i++) {
          const event = eventsToStore[i];
          const offset = i * 5;
          eventValues.push(
            `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5})`
          );
          eventParams.push(
            event.id,
            event.type,
            JSON.stringify(event.data),
            event.metadata ? JSON.stringify(event.metadata) : null,
            event.timestamp.toISOString()
          );
        }

        const result = await client.query<{ position: string }>(
          `INSERT INTO events (event_id, event_type, data, metadata, timestamp)
                     VALUES ${eventValues.join(', ')} RETURNING position`,
          eventParams
        );

        const positions = result.rows.map(row => BigInt(row.position));
        const lastPosition = positions[positions.length - 1];

        // 3. Batch insert all keys in one query
        const keyValues: string[] = [];
        const keyParams: unknown[] = [];
        let keyParamIdx = 1;
        for (let i = 0; i < keys.length; i++) {
          const position = positions[i].toString();
          for (const key of keys[i]) {
            keyValues.push(`($${keyParamIdx}, $${keyParamIdx + 1}, $${keyParamIdx + 2})`);
            keyParams.push(position, key.name, key.value);
            keyParamIdx += 3;
          }
        }

        if (keyValues.length > 0) {
          await client.query(
            `INSERT INTO event_keys (position, key_name, key_value)
                         VALUES ${keyValues.join(', ')}`,
            keyParams
          );
        }

        // PostgreSQL delivers the notification only if the commit succeeds
        await client.query(`NOTIFY ${CHANNEL}; COMMIT`);
        this.signal.fire();
        return { position: lastPosition };
      } catch (error: any) {
        await client.query('ROLLBACK');

        // Retry on serialization failure (PostgreSQL error code 40001)
        if (error.code === '40001' && attempt < maxRetries) {
          lastDelay = this.getRetryDelay(lastDelay);
          this.onRetry?.(attempt, lastDelay);
          await new Promise(r => setTimeout(r, lastDelay));
          continue;
        }

        throw error;
      } finally {
        client.release();
      }
    }

    throw new Error(`[PostgresStorage] Failed after ${maxRetries} retries`);
  }

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    this.ensureInitialized();

    const { sql, params } = this.buildPostgresQuery(conditions, fromPosition, limit, backwards);
    const result = await this.pool.query<EventRow>(sql, params);
    return result.rows.map(row => this.rowToEvent(row));
  }

  async getLatestPosition(): Promise<bigint> {
    this.ensureInitialized();

    const result = await this.pool.query<{ pos: string | null }>(
      'SELECT MAX(position) as pos FROM events'
    );
    return result.rows[0].pos ? BigInt(result.rows[0].pos) : 0n;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stopListening();
    await this.pool.end();
  }

  /**
   * Clear all data (for testing)
   */
  async clear(): Promise<void> {
    this.ensureInitialized();

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM event_keys');
      await client.query('DELETE FROM events');
      // Reset the sequence
      await client.query('ALTER SEQUENCE events_position_seq RESTART WITH 1');
      await client.query(CLEAR_PROJECTIONS);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get stored config hash
   */
  async getConfigHash(): Promise<string | null> {
    this.ensureInitialized();

    const result = await this.pool.query<{ value: string }>(
      "SELECT value FROM metadata WHERE key = 'config_hash'"
    );
    return result.rows[0]?.value ?? null;
  }

  /**
   * Set config hash
   */
  async setConfigHash(hash: string): Promise<void> {
    this.ensureInitialized();

    await this.pool.query(
      `INSERT INTO metadata (key, value)
             VALUES ('config_hash', $1) ON CONFLICT (key) DO
            UPDATE SET value = $1`,
      [hash]
    );
  }

  /**
   * Reindex all events with new keys
   * @deprecated Use reindexBatch() for production-safe batch-based reindexing
   */
  async reindex(extractKeys: (event: StoredEvent) => ExtractedKey[]): Promise<void> {
    this.ensureInitialized();

    const events = await this.getAllEvents();

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Clear all keys
      await client.query('DELETE FROM event_keys');

      // Re-extract and insert keys for all events
      for (const event of events) {
        const keys = extractKeys(event);
        for (const key of keys) {
          await client.query(
            'INSERT INTO event_keys (position, key_name, key_value) VALUES ($1, $2, $3)',
            [event.position.toString(), key.name, key.value]
          );
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // --- Internal Helper Methods ---

  /**
   * Batch-based reindex: processes events in cursor-based batches.
   * Crash-safe via reindex_position metadata. Resumes from last completed batch.
   */
  async reindexBatch(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: {
      batchSize?: number;
      onProgress?: (done: number, total: number) => void;
      /** Hash of the config the keys come from. An interrupted reindex only resumes with the same one. */
      configHash?: string;
    }
  ): Promise<{ events: number; keys: number; durationMs: number }> {
    this.ensureInitialized();

    const batchSize = options?.batchSize ?? 10_000;
    const onProgress = options?.onProgress;
    const startTime = Date.now();

    // Count total events
    const countResult = await this.pool.query<{ cnt: string }>(
      'SELECT COUNT(*) as cnt FROM events'
    );
    const totalEvents = Number(countResult.rows[0].cnt);

    if (totalEvents === 0) {
      await this.pool.query(
        "DELETE FROM metadata WHERE key IN ('reindex_position', 'reindex_config')"
      );
      return { events: 0, keys: 0, durationMs: Date.now() - startTime };
    }

    // Check for resume position (crash recovery)
    const resumeResult = await this.pool.query<{ value: string }>(
      "SELECT value FROM metadata WHERE key = 'reindex_position'"
    );
    let cursor = resumeResult.rows.length > 0 ? BigInt(resumeResult.rows[0].value) : 0n;
    const configHash = options?.configHash;
    // Continuing with another config would mix the keys of both, so start over then
    if (configHash) {
      const startedWith = await this.pool.query<{ value: string }>(
        "SELECT value FROM metadata WHERE key = 'reindex_config'"
      );
      if (startedWith.rows[0]?.value !== configHash) cursor = 0n;
      await this.pool.query(
        `INSERT INTO metadata (key, value) VALUES ('reindex_config', $1)
         ON CONFLICT (key) DO UPDATE SET value = $1`,
        [configHash]
      );
    }

    let totalProcessed = 0;
    if (cursor > 0n) {
      const countDone = await this.pool.query<{ cnt: string }>(
        'SELECT COUNT(*) as cnt FROM events WHERE position <= $1',
        [cursor.toString()]
      );
      totalProcessed = Number(countDone.rows[0].cnt);
    }
    let totalKeys = 0;

    // Process batches
    while (true) {
      const batchResult = await this.pool.query<EventRow>(
        `SELECT position, event_id, event_type, data, metadata, timestamp
                 FROM events
                 WHERE position > $1
                 ORDER BY position
                     LIMIT $2`,
        [cursor.toString(), batchSize]
      );

      const rows = batchResult.rows;
      if (rows.length === 0) break;

      const minPos = BigInt(rows[0].position);
      const maxPos = BigInt(rows[rows.length - 1].position);

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');

        // Delete old keys for this batch range
        await client.query('DELETE FROM event_keys WHERE position >= $1 AND position <= $2', [
          minPos.toString(),
          maxPos.toString(),
        ]);

        // Extract and insert new keys (batch insert, max ~20k params per INSERT)
        const MAX_PARAMS = 20_000; // well below PostgreSQL's 65535 limit
        const MAX_KEYS_PER_INSERT = Math.floor(MAX_PARAMS / 3);
        let keyValues: string[] = [];
        let keyParams: unknown[] = [];
        let paramIdx = 1;

        for (const row of rows) {
          const event = this.rowToEvent(row);
          const keys = extractKeys(event);
          for (const key of keys) {
            keyValues.push(`($${paramIdx}, $${paramIdx + 1}, $${paramIdx + 2})`);
            keyParams.push(row.position, key.name, key.value);
            paramIdx += 3;
            totalKeys++;

            if (keyValues.length >= MAX_KEYS_PER_INSERT) {
              await client.query(
                `INSERT INTO event_keys (position, key_name, key_value)
                                 VALUES ${keyValues.join(', ')}`,
                keyParams
              );
              keyValues = [];
              keyParams = [];
              paramIdx = 1;
            }
          }
        }

        if (keyValues.length > 0) {
          await client.query(
            `INSERT INTO event_keys (position, key_name, key_value)
                         VALUES ${keyValues.join(', ')}`,
            keyParams
          );
        }

        // Store progress
        await client.query(
          `INSERT INTO metadata (key, value)
                     VALUES ('reindex_position', $1) ON CONFLICT (key) DO
                    UPDATE SET value = $1`,
          [maxPos.toString()]
        );

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      cursor = maxPos;
      totalProcessed += rows.length;

      if (onProgress) {
        onProgress(totalProcessed, totalEvents);
      }
    }

    // Completion: remove progress marker
    await this.pool.query(
      "DELETE FROM metadata WHERE key IN ('reindex_position', 'reindex_config')"
    );

    return { events: totalProcessed, keys: totalKeys, durationMs: Date.now() - startTime };
  }

  private getRetryDelay(lastDelay: number): number {
    if (!this.retryJitter) {
      return Math.min(lastDelay * 2, this.retryMaxMs);
    }
    // Decorrelated jitter: random(base, lastDelay * 3), capped
    const lo = this.retryBaseMs;
    const hi = Math.min(lastDelay * 3, this.retryMaxMs);
    return lo + Math.random() * (hi - lo);
  }

  // --- Metadata Methods ---

  /** Commits unless work fails or returns false */
  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    this.ensureInitialized();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query(result === false ? 'ROLLBACK' : 'COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error('PostgresStorage not initialized. Call init() first.');
    }
  }

  /**
   * Build PostgreSQL query from normalized conditions.
   * Shared between queryWithClient and query methods.
   */
  private buildPostgresQuery(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): { sql: string; params: (string | number)[] } {
    const params: (string | number)[] = [];
    let paramIndex = 1;
    const order = backwards ? 'DESC' : 'ASC';

    if (conditions.length === 0) {
      let sql = `
                SELECT position, event_id, event_type, data, metadata, timestamp
                FROM events
            `;
      if (fromPosition !== undefined) {
        sql += backwards ? ` WHERE position < $${paramIndex}` : ` WHERE position > $${paramIndex}`;
        params.push(fromPosition.toString());
        paramIndex++;
      }
      sql += ` ORDER BY position ${order}`;
      if (limit !== undefined) {
        sql += ` LIMIT $${paramIndex}`;
        params.push(limit);
      }
      return { sql, params };
    }

    // Normalize all conditions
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

    const ctes: string[] = [];
    const cteNames: string[] = [];
    const positionFilter = fromPosition !== undefined ? fromPosition.toString() : null;
    // Backwards reads continue before the position
    const after = backwards ? '<' : '>';

    // CTE for unconstrained conditions
    if (unconstrained.length > 0) {
      const typePlaceholders = unconstrained.map(() => {
        const ph = `$${paramIndex}`;
        paramIndex++;
        return ph;
      });
      let cteSql = `
                SELECT position, event_id, event_type, data, metadata, timestamp
                FROM events
                WHERE event_type IN (${typePlaceholders.join(', ')})`;
      params.push(...unconstrained.map(c => c.type));
      if (positionFilter !== null) {
        cteSql += ` AND position ${after} $${paramIndex}`;
        params.push(positionFilter);
        paramIndex++;
      }
      ctes.push(`unconstrained_matches AS (${cteSql})`);
      cteNames.push('unconstrained_matches');
    }

    // CTE for multi-type unconstrained conditions
    if (multiType.length > 0) {
      multiType.forEach((c, i) => {
        const typePlaceholders = c.types.map(() => {
          const ph = `$${paramIndex}`;
          paramIndex++;
          return ph;
        });
        let cteSql = `
                    SELECT position, event_id, event_type, data, metadata, timestamp
                    FROM events
                    WHERE event_type IN (${typePlaceholders.join(', ')})`;
        params.push(...c.types);
        if (positionFilter !== null) {
          cteSql += ` AND position ${after} $${paramIndex}`;
          params.push(positionFilter);
          paramIndex++;
        }
        ctes.push(`multitype_${i} AS (${cteSql})`);
        cteNames.push(`multitype_${i}`);
      });
    }

    // CTEs for multi-type constrained conditions (types[] + keys)
    if (multiTypeConstrained.length > 0) {
      multiTypeConstrained.forEach((c, i) => {
        const isMultiKey = c.keys.length > 1;

        if (isMultiKey) {
          const intersectParts = c.keys.map(key => {
            const namePh = `$${paramIndex++}`;
            const valPh = `$${paramIndex++}`;
            params.push(key.name, key.value);
            let part = `
                            SELECT position
                            FROM event_keys
                            WHERE key_name = ${namePh}
                              AND key_value = ${valPh}`;
            if (positionFilter !== null) {
              part += ` AND position ${after} $${paramIndex++}`;
              params.push(positionFilter);
            }
            return part;
          });

          const typesPhs = c.types.map(t => {
            const ph = `$${paramIndex++}`;
            params.push(t);
            return ph;
          });

          const cteSql = `
                        SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                        FROM (${intersectParts.join('\n          INTERSECT')}) keys
                                 INNER JOIN events e ON e.position = keys.position
                        WHERE e.event_type IN (${typesPhs.join(', ')})`;
          ctes.push(`mtc_${i} AS (${cteSql})`);
          cteNames.push(`mtc_${i}`);
        } else {
          const namePh = `$${paramIndex++}`;
          const valPh = `$${paramIndex++}`;
          params.push(c.keys[0].name, c.keys[0].value);

          const typesPhs = c.types.map(t => {
            const ph = `$${paramIndex++}`;
            params.push(t);
            return ph;
          });

          let cteSql = `
                        SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                        FROM event_keys k
                                 INNER JOIN events e ON e.position = k.position
                        WHERE k.key_name = ${namePh}
                          AND k.key_value = ${valPh}
                          AND e.event_type IN (${typesPhs.join(', ')})`;
          if (positionFilter !== null) {
            cteSql += ` AND e.position ${after} $${paramIndex++}`;
            params.push(positionFilter);
          }
          ctes.push(`mtc_${i} AS (${cteSql})`);
          cteNames.push(`mtc_${i}`);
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
            const keyNameParam = `$${paramIndex}`;
            params.push(key.name);
            paramIndex++;
            const keyValueParam = `$${paramIndex}`;
            params.push(key.value);
            paramIndex++;

            let part = `
                            SELECT position
                            FROM event_keys
                            WHERE key_name = ${keyNameParam}
                              AND key_value = ${keyValueParam}`;
            if (positionFilter !== null) {
              part += ` AND position ${after} $${paramIndex}`;
              params.push(positionFilter);
              paramIndex++;
            }
            return part;
          });

          const cteSql = `
                        SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                        FROM (${intersectParts.join('\n          INTERSECT')}) keys
                                 INNER JOIN events e ON e.position = keys.position`;
          ctes.push(`${cteName} AS (${cteSql})`);
        } else {
          const keyNameParam = `$${paramIndex}`;
          params.push(c.keys[0].name);
          paramIndex++;
          const keyValueParam = `$${paramIndex}`;
          params.push(c.keys[0].value);
          paramIndex++;

          let cteSql = `
                        SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                        FROM event_keys k
                                 INNER JOIN events e ON e.position = k.position
                        WHERE k.key_name = ${keyNameParam}
                          AND k.key_value = ${keyValueParam}`;
          if (positionFilter !== null) {
            cteSql += ` AND e.position ${after} $${paramIndex}`;
            params.push(positionFilter);
            paramIndex++;
          }
          ctes.push(`${cteName} AS (${cteSql})`);
        }
        cteNames.push(cteName);
      });
    }

    // Constrained conditions — each condition is its own CTE
    // Multi-key conditions use INTERSECT within a CTE
    // Single-key conditions with the same (key_name, key_value) are grouped
    // into one CTE with IN (type1, type2, ...) to avoid redundant index scans.
    if (constrained.length > 0) {
      // Separate multi-key (own CTE each) from single-key (groupable)
      const multiKey = constrained.filter(c => c.keys.length > 1);
      const singleKey = constrained.filter(c => c.keys.length === 1);

      // Group single-key conditions by (key_name, key_value)
      const keyGroups = new Map<string, { name: string; value: string; types: string[] }>();
      for (const c of singleKey) {
        const groupKey = `${c.keys[0].name}\0${c.keys[0].value}`;
        let group = keyGroups.get(groupKey);
        if (!group) {
          group = { name: c.keys[0].name, value: c.keys[0].value, types: [] };
          keyGroups.set(groupKey, group);
        }
        group.types.push(c.type);
      }

      // Emit grouped single-key CTEs
      let groupIdx = 0;
      for (const group of keyGroups.values()) {
        const cteName = `constrained_${groupIdx}`;

        const keyNameParam = `$${paramIndex}`;
        params.push(group.name);
        paramIndex++;
        const keyValueParam = `$${paramIndex}`;
        params.push(group.value);
        paramIndex++;

        const typeParams = group.types.map(t => {
          const ph = `$${paramIndex}`;
          params.push(t);
          paramIndex++;
          return ph;
        });

        let cteSql = `
                    SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                    FROM event_keys k
                             INNER JOIN events e ON e.position = k.position
                    WHERE k.key_name = ${keyNameParam}
                      AND k.key_value = ${keyValueParam}
                      AND e.event_type IN (${typeParams.join(', ')})`;
        if (positionFilter !== null) {
          cteSql += ` AND e.position ${after} $${paramIndex}`;
          params.push(positionFilter);
          paramIndex++;
        }
        ctes.push(`${cteName} AS (${cteSql})`);
        cteNames.push(cteName);
        groupIdx++;
      }

      // Emit multi-key CTEs (INTERSECT, one CTE each)
      for (let m = 0; m < multiKey.length; m++) {
        const c = multiKey[m];
        const cteName = `constrained_multi_${m}`;

        const intersectParts = c.keys.map(key => {
          const keyNameParam = `$${paramIndex}`;
          params.push(key.name);
          paramIndex++;
          const keyValueParam = `$${paramIndex}`;
          params.push(key.value);
          paramIndex++;

          let part = `
                        SELECT position
                        FROM event_keys
                        WHERE key_name = ${keyNameParam}
                          AND key_value = ${keyValueParam}`;
          if (positionFilter !== null) {
            part += ` AND position ${after} $${paramIndex}`;
            params.push(positionFilter);
            paramIndex++;
          }
          return part;
        });

        const typeParam = `$${paramIndex}`;
        params.push(c.type);
        paramIndex++;

        const cteSql = `
                    SELECT e.position, e.event_id, e.event_type, e.data, e.metadata, e.timestamp
                    FROM (${intersectParts.join('\n          INTERSECT')}) keys
                             INNER JOIN events e ON e.position = keys.position
                    WHERE e.event_type = ${typeParam}`;
        ctes.push(`${cteName} AS (${cteSql})`);
        cteNames.push(cteName);
      }
    }

    const unionParts = cteNames.map(
      name => `SELECT *
                     FROM ${name}`
    );
    // An event matching several conditions must be returned once
    const distinct = cteNames.length > 1 ? 'DISTINCT ON (position) ' : '';
    let sql = `WITH ${ctes.join(',\n')}
SELECT ${distinct}* FROM (${unionParts.join(' UNION ALL ')}) AS combined
ORDER BY position ${order}`;

    if (limit !== undefined) {
      sql += ` LIMIT $${paramIndex}`;
      params.push(limit);
    }

    return { sql, params };
  }

  /**
   * Query with specific client (for use within transactions)
   */
  private async queryWithClient(
    client: PoolClient,
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number
  ): Promise<StoredEvent[]> {
    const { sql, params } = this.buildPostgresQuery(conditions, fromPosition, limit);
    const result = await client.query<EventRow>(sql, params);
    return result.rows.map(row => this.rowToEvent(row));
  }

  /**
   * Get all events (internal use only - needed for reindex)
   */
  private async getAllEvents(): Promise<StoredEvent[]> {
    this.ensureInitialized();

    const result = await this.pool.query<EventRow>(`
            SELECT position, event_id, event_type, data, metadata, timestamp
            FROM events
            ORDER BY position ASC
        `);

    return result.rows.map(row => this.rowToEvent(row));
  }

  private rowToEvent(row: EventRow): StoredEvent {
    return {
      id: row.event_id,
      type: row.event_type,
      data: row.data as Record<string, unknown>,
      metadata: row.metadata as Record<string, unknown> | undefined,
      timestamp: new Date(row.timestamp),
      position: BigInt(row.position),
    };
  }
}
