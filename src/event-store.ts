/**
 * Main EventStore class
 */

import { KeyExtractor } from './config/extractor.js';
import { checkFit, type ConfigMark, markOf } from './config/fit.js';
import { KnownKeys } from './config/known-keys.js';
import { ConfigMismatchError } from './errors.js';
import { type Command, type CommandResult, executeCommand, SNAPSHOT_PREFIX } from './command.js';
import { validateConfig } from './config/validator.js';
import type { EventStorage } from './storage/interface.js';
import {
  type AppendCondition,
  type AppendOptions,
  type AppendResult,
  type ConflictResult,
  type ConsistencyConfig,
  type ConstrainedCondition,
  createAppendCondition,
  type Event,
  type EventStoreOptions,
  type EventWithMetadata,
  hasKeys,
  normalizeCondition,
  type Operation,
  type Query,
  type QueryCondition,
  QueryResult,
  type StoredEvent,
} from './types.js';
import {
  countReadable,
  encryptStored,
  type EncryptOptions,
  type EncryptResult,
  PersonalData,
} from './personal-data.js';
import { Turns } from './turns.js';
import { Projection, type StateProjection, type TableProjection } from './projection.js';
import { QueryBuilder, type QueryExecutor } from './query-builder.js';
import { EventReader } from './reader.js';
import {
  streamEvents,
  type StreamOptions,
  type SubscribeOptions,
  Subscription,
} from './subscription.js';

/**
 * Generate UUID with fallback for environments without node:crypto
 */
function generateUUID(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // crypto.randomUUID might throw in insecure contexts
  }
  // Fallback: Math.random-based UUID v4
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export interface EventStoreConfig extends EventStoreOptions {
  storage: EventStorage;
}

/**
 * DCB-native Event Store
 *
 * Implements Dynamic Consistency Boundaries for event sourcing.
 * No cryptographic signing - tokens are Base64 encoded for convenience.
 */
export class EventStore {
  private readonly storage: EventStorage;
  private readonly reader: EventReader;
  private readonly keyExtractor: KeyExtractor;
  private readonly config: ConsistencyConfig;
  private readonly configMark: ConfigMark;
  private readonly knownKeys: KnownKeys;
  private readonly personalData: PersonalData;
  private readonly onOperation: ((operation: Operation) => void) | undefined;
  private configCheck?: Promise<void>;
  private readonly unconfiguredTypes = new Set<string>();
  private readonly subscriptions = new Set<Subscription<any>>();
  private readonly turns = new Turns();
  private readonly projections = new Set<Projection<any, any>>();

  constructor(options: EventStoreConfig) {
    // Validate configuration
    const { consistency } = options;
    validateConfig(consistency);

    this.storage = options.storage;
    this.config = consistency;
    this.configMark = markOf(consistency);
    this.knownKeys = new KnownKeys(consistency);
    this.onOperation = options.onOperation;
    this.keyExtractor = new KeyExtractor(this.config);
    this.personalData = new PersonalData(
      options.personalData ?? {},
      options.subjectKeys ?? this.storage.subjectKeys,
      consistency
    );
    this.reader = new EventReader(this.storage, this.configMark, this.personalData, options.upcast);

    // Throws on mismatch if the storage answers synchronously, otherwise the first read or append does
    this.checkConfigHash();
  }

  /**
   * Create a fluent query builder.
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryBuilder for chaining
   *
   * @example
   * ```typescript
   * const result = await store.query<CourseEvent>()
   *   .matchType('CourseCreated')
   *   .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
   *   .fromPosition(100n)
   *   .limit(50)
   *   .read();
   * ```
   */
  query<E extends Event = Event>(): QueryBuilder<E> {
    return new QueryBuilder<E>(this as unknown as QueryExecutor<E>);
  }

  /**
   * Create a fluent query builder that reads all events (no type filter required).
   *
   * Returns the same QueryBuilder as `query()`, but does not require any
   * `.matchType()` or `.matchTypeAndKeys()` calls before `.read()`.
   * You can still use `.fromPosition()` and `.limit()` for pagination.
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryBuilder for chaining
   *
   * @example
   * ```typescript
   * // All events, paginated
   * const result = await store.all().fromPosition(0n).limit(1000).read();
   *
   * // All events (no filter)
   * const result = await store.all().read();
   * ```
   */
  all<E extends Event = Event>(): QueryBuilder<E> {
    return new QueryBuilder<E>(this as unknown as QueryExecutor<E>);
  }

  /**
   * Read events matching a query
   *
   * @typeParam E - Event union type for typed results
   * @returns QueryResult with typed events and consistency token
   *
   * @example
   * ```typescript
   * // Typed read
   * const result = await store.read<CartEvents>({
   *   conditions: [{ type: 'ProductItemAdded', key: 'cart', value: 'cart-123' }]
   * });
   *
   * // Untyped read (all events of type)
   * const result = await store.read({
   *   conditions: [{ type: 'ProductItemAdded' }]
   * });
   * ```
   */
  async read<E extends Event = Event>(query: Query): Promise<QueryResult<E>> {
    return this.observed(
      'read',
      () => this.readNow<E>(query),
      result => ({ events: result.count })
    );
  }

  private async readNow<E extends Event>(query: Query): Promise<QueryResult<E>> {
    this.knownKeys.check(query.conditions);
    await this.ensureConfigMatches();
    const runQuery = () =>
      this.reader.query(query.conditions, query.fromPosition, query.limit, query.backwards);
    let events = await runQuery();
    let latestPosition = 0n;

    // Nothing found: the append condition starts at the latest position. An event may have been
    // appended between the query and reading that position, so look again afterwards.
    // Otherwise it would be neither in the result nor cause a conflict.
    if (events.length === 0) {
      latestPosition = await this.storage.getLatestPosition();
      if (latestPosition > 0n) {
        events = await runQuery();
      }
    }

    // Get the position for the append condition
    // For backwards queries, the highest position is the first event
    // For forward queries, it's the last event
    const position =
      events.length > 0
        ? query.backwards
          ? events[0].position
          : events[events.length - 1].position
        : latestPosition;

    return new QueryResult<E>(events as StoredEvent<E>[], position, query.conditions);
  }

  /**
   * Read any number of events without holding them all in memory.
   * Ends at the last event the store had at the beginning.
   *
   * @example
   * ```typescript
   * for await (const event of store.stream({ conditions: [] })) { ... }
   * ```
   */
  async *stream<E extends Event = Event>(
    query: Query,
    options?: StreamOptions
  ): AsyncGenerator<StoredEvent<E>, void, undefined> {
    this.knownKeys.check(query.conditions);
    await this.ensureConfigMatches();
    yield* streamEvents(this.reader, query, options) as AsyncGenerator<StoredEvent<E>>;
  }

  /**
   * Read what is there, then receive new events as they are appended.
   * Easier through `store.query().subscribe()`.
   */
  subscribe<E extends Event = Event>(
    query: Pick<Query, 'conditions' | 'fromPosition'>,
    options: SubscribeOptions<E>
  ): Subscription<E> {
    this.knownKeys.check(query.conditions);
    const subscription = new Subscription<E>(this.reader, query, options, () =>
      this.ensureConfigMatches()
    );
    this.subscriptions.add(subscription);
    const forget = () => void this.subscriptions.delete(subscription);
    subscription.settled.then(forget, forget);
    return subscription;
  }

  /**
   * Read, decide and append in one call. After a conflict it decides again, with the events of the others.
   *
   * @example
   * ```typescript
   * await store.execute<CourseEvent, { enrolled: number }>({
   *   query: q => q.matchKeys({ course: 'cs101' }),
   *   init: () => ({ enrolled: 0 }),
   *   evolve: (state, event) =>
   *     event.type === 'StudentSubscribed' ? { enrolled: state.enrolled + 1 } : state,
   *   decide: state => {
   *     if (state.enrolled >= 30) throw new Error('Course is full');
   *     return [{ type: 'StudentSubscribed', data: { courseId: 'cs101', studentId: 'alice' } }];
   *   },
   * });
   * ```
   */
  execute<E extends Event, State, New extends Event = E>(
    command: Command<E, State, New>,
    options?: AppendOptions
  ): Promise<CommandResult<New>> {
    return executeCommand<E, State, New>(
      {
        toQuery: build =>
          build(new QueryBuilder<any>(this as unknown as QueryExecutor<any>)).toQuery(),
        read: query => this.read(query),
        append: (events, condition, o) => this.append(events, condition, o),
        hasEvent: id => {
          if (!this.storage.hasEvent)
            throw new Error('This storage does not support commands with an id');
          return this.storage.hasEvent(id);
        },
        turns: this.turns,
        takeSharedTurn: this.storage.takeTurn?.bind(this.storage),
        matches: (condition, event) => this.couldMatch(condition, event),
        snapshots: this.storage.projections,
        configHash: this.configMark.hash,
      },
      command,
      options
    );
  }

  private couldMatch(condition: QueryCondition, event: StoredEvent): boolean {
    const normalized = normalizeCondition(condition);
    if ('type' in normalized && normalized.type !== event.type) return false;
    if ('types' in normalized && !normalized.types.includes(event.type)) return false;
    if (!hasKeys(normalized)) return true;
    try {
      const keys = this.keyExtractor.extract(event);
      return normalized.keys.every(k => keys.some(x => x.name === k.name && x.value === k.value));
    } catch {
      // Upcast has brought it into a form that has the keys elsewhere
      return true;
    }
  }

  /** Forget the snapshots of a kind, or only its versions below the given one */
  async removeSnapshots(name: string, options: { below?: number } = {}): Promise<void> {
    await this.storage.projections?.remove(SNAPSHOT_PREFIX + name, options.below);
  }

  /**
   * Define a read model that remembers how far it is. It is built after `start()`, and readable at any time.
   *
   * @example
   * ```typescript
   * const seats = store.projection<CourseEvent, { taken: number }>({
   *   name: 'seats',
   *   query: q => q.matchType('StudentSubscribed'),
   *   key: event => event.data.courseId,
   *   init: () => ({ taken: 0 }),
   *   evolve: state => ({ taken: state.taken + 1 }),
   * }).start();
   *
   * await seats.waitFor(result.position);
   * await seats.get('cs101');  // { taken: 12 }
   * ```
   */
  projection<E extends Event = Event, State = unknown>(
    definition: StateProjection<E, State>
  ): Projection<E, State>;
  projection<E extends Event = Event, Tx = unknown>(
    definition: TableProjection<E, Tx>
  ): Projection<E, undefined>;
  projection(
    definition: StateProjection<any, any> | TableProjection<any, any>
  ): Projection<any, any> {
    const all = new QueryBuilder<any>(this as unknown as QueryExecutor<any>);
    const { conditions } = (definition.query?.(all) ?? all).toQuery();
    this.knownKeys.check(conditions);
    const projection = new Projection<any, any>(this.reader, definition, conditions, () =>
      this.ensureConfigMatches()
    );
    this.projections.add(projection);
    return projection;
  }

  /**
   * Forget position and state of a projection, or only its versions below the given one.
   * Stop it first in all processes. Your own tables are not touched.
   */
  async removeProjection(name: string, options: { below?: number } = {}): Promise<void> {
    await this.storage.projections?.remove(name, options.below);
  }

  /**
   * Append events with optional consistency check
   *
   * @typeParam E - Event type for type checking
   * @param events Events to append
   * @param condition Consistency check - can be:
   *   - null: Skip consistency check (optimistic first write)
   *   - AppendCondition: { position, conditions } from a previous read
   * @returns AppendResult on success, ConflictResult on conflict
   *
   * @example
   * ```typescript
   * // With appendCondition from read
   * const result = await store.read<CartEvents>({ conditions: [...] });
   * await store.append<CartEvents>([newEvent], result.appendCondition);
   *
   * // Without consistency check (first write)
   * await store.append<CartEvents>([newEvent], null);
   * ```
   */
  async append<E extends Event = Event>(
    events: EventWithMetadata<E>[],
    condition: AppendCondition | null,
    options: AppendOptions = {}
  ): Promise<AppendResult | ConflictResult<E>> {
    return this.observed(
      'append',
      () => this.appendNow(events, condition, options),
      result => (result.conflict ? { events: 0, conflict: true } : { events: events.length })
    );
  }

  private async observed<T>(
    kind: Operation['kind'],
    work: () => Promise<T>,
    describe: (result: T) => { events: number; conflict?: boolean }
  ): Promise<T> {
    if (!this.onOperation) return work();
    const start = performance.now();
    const report = (rest: Omit<Operation, 'kind' | 'durationMs'>) => {
      try {
        this.onOperation!({ kind, durationMs: performance.now() - start, ...rest });
      } catch {
        // Measuring must not break anything
      }
    };
    try {
      const result = await work();
      report({ conflict: false, ...describe(result) });
      return result;
    } catch (error) {
      report({ events: 0, conflict: false, error });
      throw error;
    }
  }

  private async appendNow<E extends Event>(
    events: EventWithMetadata<E>[],
    condition: AppendCondition | null,
    options: AppendOptions
  ): Promise<AppendResult | ConflictResult<E>> {
    for (const part of condition ? (condition.parts ?? [condition]) : [])
      this.knownKeys.check(part.failIfEventsMatch);
    await this.ensureConfigMatches();

    if (events.length === 0) {
      // Nothing to append
      const position = await this.storage.getLatestPosition();
      return {
        conflict: false,
        position,
        appendCondition: createAppendCondition(condition?.failIfEventsMatch ?? [], position),
      };
    }

    this.warnAboutUnconfiguredTypes(events);

    // Extract keys from all events
    const keysPerEvent = events.map(event => this.keyExtractor.extract(event));

    // Prepare events for storage
    const now = new Date();
    const complete = events.map(event => ({
      id: event.id ?? generateUUID(),
      type: event.type,
      data: event.data,
      metadata: event.metadata,
      timestamp: now,
    }));

    const eventsToStore = await this.personalData.encrypt(complete);

    // Build storage condition (if provided)
    const storageCondition =
      condition !== null
        ? {
            failIfEventsMatch: condition.failIfEventsMatch,
            after: condition.after ?? 0n,
            parts: condition.parts?.map(p => ({ ...p, after: p.after ?? 0n })),
          }
        : null;

    // Append with atomic conflict check
    const result = await this.storage.appendWithCondition(
      eventsToStore,
      keysPerEvent,
      storageCondition,
      { configHash: this.configMark.hash, config: this.configMark, tx: options.tx }
    );

    // Check if conflict detected
    if (result.conflicting) {
      // Everything up to here is known now: from the reads, or as a conflict
      const latestPosition = [
        result.conflicting[result.conflicting.length - 1].position,
        ...(condition?.parts ?? []).map(p => p.after ?? 0n),
      ].reduce((a, b) => (a > b ? a : b));
      return {
        conflict: true,
        conflictingEvents: (await this.reader.toPublic(result.conflicting)) as StoredEvent<E>[],
        appendCondition: createAppendCondition(condition?.failIfEventsMatch ?? [], latestPosition),
      };
    }

    // Success - build new appendCondition
    const newConditions = this.buildConditionsFromEvents(events, condition);

    return {
      conflict: false,
      position: result.position!,
      appendCondition: createAppendCondition(newConditions, result.position!),
    };
  }

  /**
   * Makes the personal data of a person unreadable, in all events and for good. What happened stays.
   * Needs `personalData` in the options of the store.
   *
   * Afterwards the fields are null. Projections and snapshots that contain personal data have to be built again.
   *
   * @returns How many events of this person still have readable data, because they were stored before there was a rule
   * for it. If it is not 0, run `encryptPersonalData()` and then `forget()` again.
   */
  async forget(subject: string): Promise<{ unencrypted: number }> {
    if (!this.personalData.hasRules) throw new Error('The store has no personalData to forget');
    await this.ensureConfigMatches();
    await this.personalData.forget(subject);
    return { unencrypted: await countReadable(this.storage, this.personalData, subject) };
  }

  /**
   * Encrypts personal data in events that were stored before there was a rule for it. This is the only thing that
   * changes stored events, so it only happens when you call it. Start all processes with the new rules before.
   *
   * It can run while the application is used, and be interrupted and started again. Backups keep the old data.
   */
  async encryptPersonalData(options?: EncryptOptions): Promise<EncryptResult> {
    if (!this.personalData.hasRules) throw new Error('The store has no personalData to encrypt');
    return encryptStored(this.storage, this.personalData, options);
  }

  /**
   * Get the underlying storage (for advanced use cases)
   */
  getStorage(): EventStorage {
    return this.storage;
  }

  /**
   * Stop all projections and subscriptions and close the storage
   */
  async close(): Promise<void> {
    await Promise.allSettled([...this.projections].map(p => p.stop()));
    await Promise.allSettled([...this.subscriptions].map(s => s.stop()));
    await this.storage.close();
  }

  /**
   * Compare the config with the one the key index was built with.
   * Works with any storage that implements fitConfig, or getConfigHash/setConfigHash.
   * Throws directly for sync storages. For async ones (PostgresStorage, SqlJsStorage) the result waits in configCheck.
   */
  private checkConfigHash(): void {
    const result = this.fitConfig();
    if (!result) return;
    this.configCheck = result;
    // Reported by the first read or append, not as an unhandled rejection
    this.configCheck.catch(() => {});
  }

  private fitConfig(): void | Promise<void> {
    if (this.storage.fitConfig) return this.storage.fitConfig(this.configMark);
    const storage = this.storage as any;
    if (
      typeof storage.getConfigHash !== 'function' ||
      typeof storage.setConfigHash !== 'function'
    ) {
      return;
    }
    const compare = (hash: string | null): void | Promise<void> => {
      if (hash === null) return storage.setConfigHash(this.configMark.hash);
      checkFit({ hash }, this.configMark);
    };
    const hash = storage.getConfigHash();
    return hash && typeof hash.then === 'function' ? hash.then(compare) : compare(hash);
  }

  /**
   * Wait for the check of an async storage. A mismatch stays an error, anything else
   * (storage not initialized yet, connection lost) is tried again on the next call.
   */
  private async ensureConfigMatches(): Promise<void> {
    if (!this.configCheck) return;
    try {
      await this.configCheck;
    } catch (error) {
      if (error instanceof ConfigMismatchError) throw error;
      this.checkConfigHash();
      await this.configCheck;
    }
  }

  /**
   * Events of a type missing in the config get no keys, so queries and conflict checks by key never see them.
   * That is easy to overlook, so say it once per type. Types without keys are declared with `keys: []`.
   */
  private warnAboutUnconfiguredTypes(events: EventWithMetadata[]): void {
    for (const { type } of events) {
      if (Object.hasOwn(this.config.eventTypes, type) || this.unconfiguredTypes.has(type)) continue;
      this.unconfiguredTypes.add(type);
      console.warn(
        `[BoundlessDB] Event type "${type}" is not in the consistency config: it is stored without keys, ` +
          `so matchKeys() and conflict checks by key will not find it. ` +
          `Add it to the config, with "keys: []" if it has none on purpose.`
      );
    }
  }

  /**
   * Build conditions that cover the appended events
   * Used to create the appendCondition returned after append
   */
  private buildConditionsFromEvents<E extends Event>(
    events: EventWithMetadata<E>[],
    originalCondition: AppendCondition | null
  ): QueryCondition[] {
    // Start with original conditions if provided
    // Use a Map with a stable key to deduplicate
    const conditions = new Map<string, QueryCondition>();

    if (originalCondition !== null) {
      // No conditions means "all events" (from store.all()), and nothing can be added to that
      if (originalCondition.failIfEventsMatch.length === 0) {
        return [];
      }
      for (const cond of originalCondition.failIfEventsMatch) {
        const normalized = normalizeCondition(cond);
        const keysStr = hasKeys(normalized)
          ? normalized.keys
              .map(k => `${k.name}:${k.value}`)
              .sort()
              .join('|')
          : '';
        const typeStr =
          'type' in normalized
            ? (normalized as any).type
            : 'types' in normalized
              ? (normalized as any).types.join('|')
              : '*';
        conditions.set(`${typeStr}:${keysStr}`, normalized);
      }
    }

    // Add conditions from the newly appended events
    // Each event generates one condition per extracted key (single-key conditions)
    for (const event of events) {
      const extractedKeys = this.keyExtractor.extract(event);
      for (const extracted of extractedKeys) {
        const cond: ConstrainedCondition = {
          type: event.type,
          key: extracted.name,
          value: extracted.value,
        };
        const dedupKey = `${cond.type}:${extracted.name}:${extracted.value}`;
        conditions.set(dedupKey, cond);
      }
    }

    return Array.from(conditions.values());
  }
}

/**
 * Factory function to create an event store
 */
export function createEventStore(options: EventStoreConfig): EventStore {
  return new EventStore(options);
}
