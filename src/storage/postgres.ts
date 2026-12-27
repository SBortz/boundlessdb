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
  type UnconstrainedCondition,
} from '../types.js';
import { asDuplicate, checkConfigHash } from '../errors.js';
import { AppendSignal } from './append-signal.js';
import { PostgresSubjectKeys } from './subject-keys.js';
import { CLEAR_PROJECTIONS, PostgresProjections } from './projections.js';
import { type RebuildOptions, type RebuildResult, rebuildPostgres } from './rebuild.js';
import { migratePostgres } from './schema.js';
import {
  type DataChange,
  combineConflicts,
  conditionParts,
  type AppendWithConditionResult,
  type EventStorage,
  type EventToStore,
  type StorageAppendCondition,
  type StorageAppendOptions,
  type StorageStats,
  type StoredEvent,
} from './interface.js';

export interface PostgresOptions extends PostgresRetryOptions {
  /** Schema for the tables, created by init() if needed. Default: the first one in the search_path */
  schema?: string;
}

/** Pools of another copy of pg count too */
const isPool = (value: unknown): value is Pool =>
  typeof (value as Pool).connect === 'function' && typeof (value as Pool).totalCount === 'number';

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

const LOCK_APPENDS = 'LOCK TABLE append_lock IN EXCLUSIVE MODE';

/**
 * Fetches each event by its position. Works like INNER JOIN events e ON e.position = k.position, but leaves the planner
 * no choice (OFFSET 0). If autovacuum runs during a big append, PostgreSQL believes afterwards that there is one event,
 * and goes through all events for every key it found: 15 seconds instead of 30 milliseconds for 30,000 events.
 */
const EVENT_AT = (k: string) =>
  `CROSS JOIN LATERAL (SELECT * FROM events WHERE position = ${k}.position OFFSET 0) e`;

/** Channel for LISTEN/NOTIFY: something was appended */
const CHANNEL = 'boundless_append';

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
  private readonly pool: Pool;
  private readonly ownPool: boolean;
  private readonly schema: string | undefined;
  private readonly config: PoolConfig;
  private readonly signal = new AppendSignal();
  readonly projections = new PostgresProjections(
    () => {
      this.ensureInitialized();
      return this.pool;
    },
    work => this.transaction(work)
  );
  readonly subjectKeys = new PostgresSubjectKeys(() => {
    this.ensureInitialized();
    return this.pool;
  });
  private listener: Client | undefined;
  private closed = false;
  private initialized = false;
  private maxRetries: number;
  private retryBaseMs: number;
  private retryMaxMs: number;
  private retryJitter: boolean;
  private onRetry?: (attempt: number, delayMs: number) => void;

  /**
   * @param connection Connection string, configuration for a new pool, or a pool of the application.
   *   A given pool is not closed by close().
   */
  constructor(connection: string | PoolConfig | Pool, options: PostgresOptions = {}) {
    const { schema } = options;
    if (isPool(connection)) {
      if (schema) {
        throw new Error(
          `With a pool of your own, set the schema there: new Pool({ options: '-c search_path=${schema}' })`
        );
      }
      this.pool = connection;
      this.ownPool = false;
      this.config = (connection as unknown as { options: PoolConfig }).options;
    } else {
      this.config =
        typeof connection === 'string' ? { connectionString: connection } : { ...connection };
      if (schema) {
        // It goes into the options of the connection, where other characters would need several kinds of quotes
        if (!/^[a-z_][a-z0-9_]*$/.test(schema)) {
          throw new Error('schema may contain lower case letters, digits and underscores');
        }
        this.config.options = `${this.config.options ?? ''} -c search_path=${schema}`.trim();
      }
      this.pool = new Pool(this.config);
      this.ownPool = true;
    }
    this.schema = schema;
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
      await client.query('BEGIN');
      if (this.schema) await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.schema}`);
      await migratePostgres(client);
      await client.query('COMMIT');
      this.initialized = true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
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
    condition: StorageAppendCondition | null,
    options: StorageAppendOptions = {}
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

    if (options.tx !== undefined) {
      return this.appendInTransaction(
        options.tx as PoolClient,
        eventsToStore,
        keys,
        condition,
        options
      );
    }

    while (attempt < maxRetries) {
      attempt++;
      const client = await this.pool.connect();

      try {
        // Positions are assigned on insert but become visible on commit. Without taking turns, position 6 can be
        // visible before 5, and whoever has read up to 6 never sees 5: not in a projection, not as a conflict.
        // The lock has to come first, so that the snapshot is taken after waiting, not before. Reads never wait.
        // All in one round trip. The result is a list with one entry per statement.
        const begun = (await client.query(
          `BEGIN ISOLATION LEVEL SERIALIZABLE; ${LOCK_APPENDS};
           SELECT value FROM metadata WHERE key = 'config_hash'`
        )) as unknown as { rows: { value: string }[] }[];
        checkConfigHash(begun[2].rows[0]?.value, options.configHash);

        const result = await this.checkAndInsert(client, eventsToStore, keys, condition);
        if (result.conflicting) {
          await client.query('ROLLBACK');
          return result;
        }
        // PostgreSQL delivers the notification only if the commit succeeds
        await client.query(`NOTIFY ${CHANNEL}; COMMIT`);
        this.signal.fire();
        return result;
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

  /** The application commits, together with whatever else it writes */
  private async appendInTransaction(
    client: PoolClient,
    events: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null,
    options: StorageAppendOptions
  ): Promise<AppendWithConditionResult> {
    const { rows } = await client.query("SELECT current_setting('transaction_isolation') AS level");
    if (rows[0].level !== 'read committed') {
      // Its view of the data is from the first statement, and may miss events that were committed since
      throw new Error(
        `Appending in a transaction of your own needs the isolation level READ COMMITTED, not ${rows[0].level.toUpperCase()}`
      );
    }
    // Fails outside of a transaction. From here to the commit all other appends wait
    await client.query(LOCK_APPENDS);
    const hash = await client.query("SELECT value FROM metadata WHERE key = 'config_hash'");
    checkConfigHash(hash.rows[0]?.value, options.configHash);
    const result = await this.checkAndInsert(client, events, keys, condition);
    if (!result.conflicting) await client.query(`NOTIFY ${CHANNEL}`);
    return result;
  }

  private async checkAndInsert(
    client: PoolClient,
    events: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null
  ): Promise<AppendWithConditionResult> {
    if (condition !== null) {
      const found: StoredEvent[][] = [];
      for (const p of conditionParts(condition)) {
        found.push(await this.queryWithClient(client, p.failIfEventsMatch, p.after));
      }
      const conflicting = combineConflicts(found);
      if (conflicting.length > 0) return { conflicting };
    }

    const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value));
    // One list per column, because the number of parameters is limited. The positions follow the order of the list
    const { rows } = await client
      .query<{ position: string }>(
        `INSERT INTO events (event_id, event_type, data, metadata, timestamp)
       SELECT id, type, data::jsonb, metadata::jsonb, timestamp
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::timestamptz[])
         WITH ORDINALITY AS e(id, type, data, metadata, timestamp, n)
       ORDER BY n
       RETURNING position`,
        [
          events.map(e => e.id),
          events.map(e => e.type),
          events.map(e => json(e.data)),
          events.map(e => json(e.metadata)),
          events.map(e => e.timestamp.toISOString()),
        ]
      )
      .catch(error => {
        throw asDuplicate(error);
      });
    const all = keys.flatMap((own, i) => own.map(key => ({ ...key, position: rows[i].position })));
    if (all.length > 0) {
      await client.query(
        `INSERT INTO event_keys (key_name, key_value, position)
         SELECT * FROM unnest($1::text[], $2::text[], $3::bigint[])`,
        [all.map(k => k.name), all.map(k => k.value), all.map(k => k.position)]
      );
    }
    return { position: BigInt(rows[rows.length - 1].position) };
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

  async hasEvent(id: string): Promise<boolean> {
    this.ensureInitialized();
    const { rowCount } = await this.pool.query('SELECT 1 FROM events WHERE event_id = $1', [id]);
    return rowCount === 1;
  }

  async getLatestPosition(): Promise<bigint> {
    this.ensureInitialized();

    const result = await this.pool.query<{ pos: string | null }>(
      'SELECT MAX(position) as pos FROM events'
    );
    return result.rows[0].pos ? BigInt(result.rows[0].pos) : 0n;
  }

  /** The old rows stay in the files of the database until VACUUM FULL */
  async replaceData(changes: DataChange[]): Promise<void> {
    this.ensureInitialized();
    await this.pool.query(
      `UPDATE events SET data = changed.data::jsonb
       FROM unnest($1::bigint[], $2::text[]) AS changed(position, data)
       WHERE events.position = changed.position`,
      [changes.map(c => c.position.toString()), changes.map(c => JSON.stringify(c.data))]
    );
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.stopListening();
    if (this.ownPool) await this.pool.end();
  }

  /** Numbers for `npx boundlessdb info` */
  async stats(): Promise<StorageStats> {
    this.ensureInitialized();
    const { rows } = await this.pool.query(
      `SELECT (SELECT COUNT(*) FROM events) AS events, (SELECT COUNT(*) FROM event_keys) AS keys`
    );
    const projections = await this.pool.query<{ name: string; version: number; position: string }>(
      'SELECT name, version, position FROM boundless_projections ORDER BY name, version'
    );
    return {
      events: Number(rows[0].events),
      keys: Number(rows[0].keys),
      projections: projections.rows.map(p => ({ ...p, position: BigInt(p.position) })),
    };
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
      await client.query('DELETE FROM boundless_subject_keys');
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

  // --- Internal Helper Methods ---

  /**
   * Builds the key index anew while the application, in all processes, goes on reading and appending.
   */
  reindex(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    this.ensureInitialized();
    return rebuildPostgres(
      this.pool,
      work => this.transaction(work),
      LOCK_APPENDS,
      row => this.rowToEvent(row),
      extractKeys,
      options
    );
  }

  /** Same as reindex() */
  reindexBatch(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    return this.reindex(extractKeys, options);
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
                                 ${EVENT_AT('keys')}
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
                                 ${EVENT_AT('k')}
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
                                 ${EVENT_AT('keys')}`;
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
                                 ${EVENT_AT('k')}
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
                             ${EVENT_AT('k')}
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
                             ${EVENT_AT('keys')}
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
