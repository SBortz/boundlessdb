/**
 * PostgreSQL Storage implementation using pg
 */

import { Client, Pool, PoolClient, type PoolConfig } from 'pg';
import { type ExtractedKey, normalizeCondition, type QueryCondition } from '../types.js';
import { matches } from './matches.js';
import {
  checkAppend,
  CONFIG_ROWS,
  type ConfigMark,
  planFit,
  type StoredMark,
  toStoredMark,
} from '../config/fit.js';
import { asDuplicate, ConfigMismatchError, DuplicateEventError } from '../errors.js';
import { AppendSignal } from './append-signal.js';
import type { Turn } from '../turns.js';
import { buildQuery, POSTGRES } from './query.js';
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

/** Then a turn is over, so that a decision that hangs does not keep a connection */
const MAX_TURN_MS = 10_000;

/** So many appends at most in one transaction, and no further one after so many events */
const MAX_GROUP = 100;
const MAX_GROUP_EVENTS = 1000;

interface NewAppend {
  events: EventToStore[];
  keys: ExtractedKey[][];
  condition: StorageAppendCondition | null;
}

interface WaitingAppend extends NewAppend {
  options: StorageAppendOptions;
  resolve(result: AppendWithConditionResult): void;
  reject(error: unknown): void;
}

/** Whether the condition of an append could match what an earlier one stores */
const isInTheWay = (earlier: NewAppend, { condition }: NewAppend): boolean =>
  condition !== null &&
  conditionParts(condition).some(
    ({ failIfEventsMatch }) =>
      // No condition means every event
      failIfEventsMatch.length === 0 ||
      failIfEventsMatch
        .map(normalizeCondition)
        .some(c =>
          earlier.events.some((e, i) => matches({ type: e.type, keys: earlier.keys[i] }, c))
        )
  );

/**
 * PostgreSQL has refused something, so it is certain that nothing was stored. Not if the connection was lost: then the
 * commit may have worked. Nor if it has no resources (53), shuts down (57) or had an internal error (58, XX).
 */
function isAboutData(error: any): boolean {
  if (error instanceof DuplicateEventError) return true;
  return typeof error?.severity === 'string' && !/^(08|53|57|58|XX)/.test(error.code);
}

const LOCK_APPENDS = 'LOCK TABLE append_lock IN EXCLUSIVE MODE';

const NO_TURN: Turn = { waited: false, end: () => {} };
const ignore = () => {};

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
  private typeInKeys = true;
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
  private readonly waiting: WaitingAppend[] = [];
  private writing: Promise<void> | undefined;
  /** Connections that are used for turns right now */
  private turns = 0;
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
      // An idle connection was lost, for example because the database restarts. The pool opens a new one when needed
      this.pool.on('error', ignore);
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
   * If a connection is lost, the statement fails, and whoever waits for it hears of it. But pg reports it a second time
   * as an event, and without a listener that ends the process.
   */
  private async connect(): Promise<PoolClient> {
    const client = await this.pool.connect();
    if (!client.listeners('error').includes(ignore)) client.on('error', ignore);
    return client;
  }

  /**
   * Initialize the database schema.
   * Must be called before any other operations.
   */
  async init(): Promise<void> {
    if (this.initialized) return;
    const client = await this.connect();
    try {
      await client.query('BEGIN');
      if (this.schema) await client.query(`CREATE SCHEMA IF NOT EXISTS ${this.schema}`);
      await migratePostgres(client);
      await client.query('COMMIT');
      this.typeInKeys = await this.hasTypeInKeys(client);
      this.initialized = true;
    } catch (error) {
      await client.query('ROLLBACK').catch(ignore);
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

  /**
   * The line for commands of several processes about the same things: locks of PostgreSQL, which are given in the order
   * in which they were asked for. Each turn needs a connection until it is over. So that enough of them are left for the
   * appends, at most half of the pool may be used for it. The others go on without a turn.
   */
  async takeTurn(topics: string[], maxWaitMs: number): Promise<Turn> {
    this.ensureInitialized();
    const max = (this.pool as unknown as { options: PoolConfig }).options.max ?? 10;
    if (this.turns >= Math.floor(max / 2)) return NO_TURN;
    this.turns++;
    let client: PoolClient;
    try {
      client = await this.connect();
    } catch {
      this.turns--;
      return NO_TURN;
    }
    // A lost connection ends the turn. Without a listener it would end the process
    const lost = () => end(true);
    let over = false;
    const end = (broken = false) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      this.turns--;
      const release = (error?: unknown) => {
        client.off('error', lost);
        client.release(broken || error !== undefined);
      };
      if (broken) release();
      else client.query('ROLLBACK').then(() => release(), release);
    };
    client.on('error', lost);
    const timer = setTimeout(end, maxWaitMs + MAX_TURN_MS);
    timer.unref();
    const started = Date.now();
    try {
      // Locks of a transaction, because those of a session do not work behind a transaction pooler
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const lock = (attempt: boolean) =>
        `SELECT pg_${attempt ? 'try_' : ''}advisory_xact_lock(hashtextextended('boundlessdb ' || current_schema() || $1, 0)) AS free`;
      let waited = false;
      // Always in the same order, otherwise two could wait for each other
      for (const topic of [...new Set(topics)].sort()) {
        if ((await client.query(lock(true), [topic])).rows[0].free) continue;
        waited = true;
        const left = Math.max(1, maxWaitMs - (Date.now() - started));
        await client.query(`SET LOCAL lock_timeout = ${Math.round(left)}`);
        await client.query(lock(false), [topic]);
      }
      return { waited, end: () => end() };
    } catch {
      // Waited too long
      end();
      return { waited: true, end: () => {} };
    }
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

    if (options.tx !== undefined) {
      return this.appendInTransaction(
        options.tx as PoolClient,
        eventsToStore,
        keys,
        condition,
        options
      );
    }

    return new Promise((resolve, reject) => {
      this.waiting.push({ events: eventsToStore, keys, condition, options, resolve, reject });
      this.writing ??= this.writeWaiting();
    });
  }

  /**
   * Appends of this process that arrive while another one is being written go into the next transaction together. All
   * appends to a database take turns anyway. This way many share the round trips and the commit of one turn.
   * Whoever is alone does not wait for others.
   */
  private async writeWaiting(): Promise<void> {
    // Those that are called in the same moment belong together
    await Promise.resolve();
    while (this.waiting.length > 0) {
      let events = 0;
      let count = 0;
      while (count < Math.min(this.waiting.length, MAX_GROUP) && events < MAX_GROUP_EVENTS) {
        events += this.waiting[count++].events.length;
      }
      await this.writeGroup(this.waiting.splice(0, count));
    }
    this.writing = undefined;
  }

  private async writeGroup(group: WaitingAppend[]): Promise<void> {
    try {
      const results = await this.commitGroup(group);
      // Only now, because nothing of it counts before the commit
      const again = group.filter((append, i) => {
        const result = results[i];
        if (result instanceof Error) append.reject(result);
        else if (result) append.resolve(result);
        return !result;
      });
      this.waiting.unshift(...again);
    } catch (error) {
      if (group.length === 1) group[0].reject(error);
      // One of them does not work, for example because its id is stored already. The others must not suffer from it
      else if (isAboutData(error)) for (const append of group) await this.writeGroup([append]);
      // The database is gone or full. Trying again one by one could store something twice
      else for (const append of group) append.reject(error);
    }
  }

  /**
   * One result for each append. An error if only this one is not possible, nothing if it has to come again because it is
   * about the same as one before it
   */
  private async commitGroup(
    group: WaitingAppend[]
  ): Promise<(AppendWithConditionResult | Error | undefined)[]> {
    let lastDelay = this.retryBaseMs;
    for (let attempt = 1; ; attempt++) {
      const client = await this.connect();
      let broken = false;
      try {
        // Positions are assigned on insert but become visible on commit. Without taking turns, position 6 can be
        // visible before 5, and whoever has read up to 6 never sees 5: not in a projection, not as a conflict.
        // The lock has to come first, so that the snapshot is taken after waiting, not before. Reads never wait.
        // All in one round trip. The result is a list with one entry per statement.
        const begun = (await client.query(
          `BEGIN ISOLATION LEVEL SERIALIZABLE; ${LOCK_APPENDS};
           ${CONFIG_ROWS}`
        )) as unknown as { rows: { key: string; value: string }[] }[];
        const mark = toStoredMark(begun[2].rows);

        const results: (AppendWithConditionResult | Error | undefined)[] = group.map(append => {
          try {
            checkAppend(mark, append.options, append.events);
          } catch (error) {
            return error as Error;
          }
        });
        const conflicts = await this.findConflicts(client, group);
        const accepted: number[] = [];
        group.forEach((append, i) => {
          if (results[i]) return;
          // What the ones before it are about to store is not in the database yet. It is checked there in the next group
          if (accepted.some(earlier => isInTheWay(group[earlier], append))) return;
          if (conflicts[i]) results[i] = { conflicting: conflicts[i] };
          else accepted.push(i);
        });
        if (accepted.length === 0) {
          await client.query('ROLLBACK');
          return results;
        }
        const positions = await this.insert(
          client,
          accepted.map(i => group[i])
        );
        accepted.forEach((i, n) => (results[i] = { position: positions[n] }));
        // PostgreSQL delivers the notification only if the commit succeeds
        await client.query(`NOTIFY ${CHANNEL}; COMMIT`);
        this.signal.fire();
        return results;
      } catch (error: any) {
        await client.query('ROLLBACK').catch(() => (broken = true));

        // Retry on serialization failure (PostgreSQL error code 40001)
        if (error.code !== '40001') throw error;
        if (attempt >= this.maxRetries) {
          throw new Error(`[PostgresStorage] Failed after ${this.maxRetries} retries`, {
            cause: error,
          });
        }
        lastDelay = this.getRetryDelay(lastDelay);
        this.onRetry?.(attempt, lastDelay);
        await new Promise(r => setTimeout(r, lastDelay));
      } finally {
        client.release(broken);
      }
    }
  }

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
    checkAppend(toStoredMark((await client.query(CONFIG_ROWS)).rows), options, events);
    const append = { events, keys, condition };
    const [conflicting] = await this.findConflicts(client, [append]);
    if (conflicting) return { conflicting };
    const [position] = await this.insert(client, [append]);
    await client.query(`NOTIFY ${CHANNEL}`);
    return { position };
  }

  /** For each append the stored events that are in its way, in one query */
  private async findConflicts(
    client: PoolClient,
    appends: NewAppend[]
  ): Promise<(StoredEvent[] | undefined)[]> {
    const parts: string[] = [];
    const params: (string | number)[] = [];
    appends.forEach(({ condition }, i) => {
      if (condition === null) return;
      for (const { failIfEventsMatch, after } of conditionParts(condition)) {
        const offset = params.length;
        const query = buildQuery(
          { conditions: failIfEventsMatch, fromPosition: after, typeInKeys: this.typeInKeys },
          { ...POSTGRES, placeholder: n => POSTGRES.placeholder(n + offset) }
        );
        parts.push(`SELECT ${i} AS append, ${parts.length} AS part, q.* FROM (${query.sql}) AS q`);
        params.push(...query.params);
      }
    });
    if (parts.length === 0) return [];
    const { rows } = await client.query<EventRow & { append: number; part: number }>(
      `${parts.join(' UNION ALL ')} ORDER BY append, part, position`,
      params
    );
    const found = new Map<number, Map<number, StoredEvent[]>>();
    for (const row of rows) {
      let own = found.get(row.append);
      if (!own) found.set(row.append, (own = new Map()));
      const events = own.get(row.part);
      if (events) events.push(this.rowToEvent(row));
      else own.set(row.part, [this.rowToEvent(row)]);
    }
    return appends.map((_, i) => {
      const own = found.get(i);
      return own && combineConflicts([...own.values()]);
    });
  }

  /** Stores the events of all appends, in this order. Returns the last position of each */
  private async insert(client: PoolClient, appends: NewAppend[]): Promise<bigint[]> {
    const events = appends.flatMap(a => a.events);
    const keys = appends.flatMap(a => a.keys);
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
    const all = keys.flatMap((own, i) =>
      own.map(key => ({ ...key, position: rows[i].position, type: events[i].type }))
    );
    if (all.length > 0) {
      const columns = [all.map(k => k.name), all.map(k => k.value), all.map(k => k.position)];
      if (this.typeInKeys) {
        await client.query(
          `INSERT INTO event_keys (key_name, key_value, position, event_type)
           SELECT * FROM unnest($1::text[], $2::text[], $3::bigint[], $4::text[])`,
          [...columns, all.map(k => k.type)]
        );
      } else {
        await client.query(
          `INSERT INTO event_keys (key_name, key_value, position)
           SELECT * FROM unnest($1::text[], $2::text[], $3::bigint[])`,
          columns
        );
      }
    }
    let last = -1;
    return appends.map(a => BigInt(rows[(last += a.events.length)].position));
  }

  async query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]> {
    this.ensureInitialized();

    const { sql, params } = buildQuery(
      { conditions, fromPosition, limit, backwards, typeInKeys: this.typeInKeys },
      POSTGRES
    );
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
    await this.writing;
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

    const client = await this.connect();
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
      await client.query('ROLLBACK').catch(ignore);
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

  async getConfigMark(): Promise<StoredMark> {
    this.ensureInitialized();
    return toStoredMark((await this.pool.query(CONFIG_ROWS)).rows);
  }

  /** Only writes if there is something to store, so a start normally holds up nobody */
  async fitConfig(own: ConfigMark): Promise<void> {
    if (!planFit(await this.getConfigMark(), own).store) return;
    await this.transaction(async client => {
      await client.query(LOCK_APPENDS);
      const stored = toStoredMark((await client.query(CONFIG_ROWS)).rows);
      const { store, without } = planFit(stored, own);
      if (!store) return;
      for (const type of without) {
        const { rowCount } = await client.query(
          'SELECT 1 FROM events WHERE event_type = $1 LIMIT 1',
          [type]
        );
        if (rowCount) throw new ConfigMismatchError(stored.hash!, own.hash);
      }
      await client.query(
        `INSERT INTO metadata (key, value) VALUES ('config_hash', $1), ('config_types', $2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [own.hash, JSON.stringify(own)]
      );
    });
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
  async reindex(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: RebuildOptions
  ): Promise<RebuildResult> {
    this.ensureInitialized();
    const result = await rebuildPostgres(
      this.pool,
      work => this.transaction(work),
      LOCK_APPENDS,
      row => this.rowToEvent(row),
      extractKeys,
      options
    );
    this.typeInKeys = await this.hasTypeInKeys(this.pool);
    return result;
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

  private async hasTypeInKeys(client: Pool | PoolClient): Promise<boolean> {
    const { rowCount } = await client.query(
      `SELECT 1 FROM pg_attribute
       WHERE attrelid = 'event_keys'::regclass AND attname = 'event_type' AND NOT attisdropped`
    );
    return rowCount === 1;
  }

  /** Commits unless work fails or returns false */
  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    this.ensureInitialized();
    const client = await this.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query(result === false ? 'ROLLBACK' : 'COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(ignore);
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
   * Query with specific client (for use within transactions)
   */
  private async queryWithClient(
    client: PoolClient,
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number
  ): Promise<StoredEvent[]> {
    const { sql, params } = buildQuery(
      { conditions, fromPosition, limit, typeInKeys: this.typeInKeys },
      POSTGRES
    );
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
