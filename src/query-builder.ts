/**
 * Fluent Query Builder for BoundlessDB
 */

import type {
  Event,
  QueryCondition,
  QueryResult,
  MultiKeyConstrainedCondition,
  MultiTypeCondition,
  KeyOnlyCondition,
  Query,
  StoredEvent,
} from './types.js';
import type { StreamOptions, SubscribeOptions, Subscription } from './subscription.js';

export interface QueryExecutor<E extends Event> {
  read(query: {
    conditions: QueryCondition[];
    fromPosition?: bigint;
    limit?: number;
    backwards?: boolean;
  }): Promise<QueryResult<E>>;
  stream(query: Query, options?: StreamOptions): AsyncGenerator<StoredEvent<E>, void, undefined>;
  subscribe(
    query: Pick<Query, 'conditions' | 'fromPosition'>,
    options: SubscribeOptions<E>
  ): Subscription<E>;
}

/**
 * Fluent API for building queries.
 *
 * Each top-level call adds one QueryItem (OR between items).
 * Keys within a single call are AND-combined.
 *
 * @example
 * ```typescript
 * // Key-only query
 * .matchKeys({ course: 'cs101' })
 *
 * // Key-only AND query
 * .matchKeys({ course: 'cs101', student: 'alice' })
 *
 * // Type-only query
 * .matchType('CourseCreated')
 *
 * // Multiple types (OR within item)
 * .matchType('CourseCreated', 'CourseCancelled')
 *
 * // Type + keys (AND within item)
 * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
 *
 * // OR between items
 * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
 * .matchKeys({ student: 'alice' })
 * ```
 */
export class QueryBuilder<E extends Event> {
  private conditions: QueryCondition[] = [];
  private _fromPosition?: bigint;
  private _limit?: number;
  private _backwards = false;

  constructor(private readonly executor: QueryExecutor<E>) {}

  /**
   * Match events by key(s). All keys must match (AND).
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchKeys({ course: 'cs101' })
   * .matchKeys({ course: 'cs101', student: 'alice' })  // AND
   * ```
   */
  matchKeys(keys: Record<string, string>): this {
    const entries = Object.entries(keys);
    if (entries.length === 0) {
      throw new Error('.matchKeys() requires at least one key');
    }
    this.conditions.push({
      keys: entries.map(([name, value]) => ({ name, value })),
    } as KeyOnlyCondition);
    return this;
  }

  /**
   * Match events of one or more types (OR within item).
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchType('CourseCreated')
   * .matchType('CourseCreated', 'CourseCancelled')
   * ```
   */
  matchType(...types: string[]): this {
    if (types.length === 0) {
      throw new Error('.matchType() requires at least one type');
    }
    if (types.length === 1) {
      this.conditions.push({ type: types[0] });
    } else {
      this.conditions.push({ types } as MultiTypeCondition);
    }
    return this;
  }

  /**
   * Match events of a given type where all keys match (AND).
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
   * .matchTypeAndKeys('StudentSubscribed', { course: 'cs101', student: 'alice' })
   * .matchTypeAndKeys(['CourseCreated', 'CourseCancelled'], { course: 'cs101' })
   * ```
   */
  matchTypeAndKeys(type: string | string[], keys: Record<string, string>): this {
    const entries = Object.entries(keys);
    if (entries.length === 0) {
      throw new Error('.matchTypeAndKeys() requires at least one key');
    }
    const keyList = entries.map(([name, value]) => ({ name, value }));
    const types = Array.isArray(type) ? type : [type];
    if (types.length === 0) {
      throw new Error('.matchTypeAndKeys() requires at least one type');
    }
    if (types.length === 1) {
      this.conditions.push({ type: types[0], keys: keyList } as MultiKeyConstrainedCondition);
    } else {
      this.conditions.push({ types, keys: keyList } as unknown as MultiKeyConstrainedCondition);
    }
    return this;
  }

  /**
   * Match events that have all of these tags (AND), any type. The tag `course:cs101` is the same as the key
   * `{ course: 'cs101' }`. Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchTags('course:cs101', 'student:alice')
   * ```
   */
  matchTags(...tags: string[]): this {
    if (tags.length === 0) throw new Error('.matchTags() requires at least one tag');
    this.conditions.push({ tags });
    return this;
  }

  /**
   * Match events of one of the types that have all of these tags.
   * Starts a new query item (OR with previous items).
   *
   * @example
   * ```typescript
   * .matchTypeAndTags(['CourseCreated', 'CourseCancelled'], 'course:cs101')
   * ```
   */
  matchTypeAndTags(type: string | string[], ...tags: string[]): this {
    const types = Array.isArray(type) ? type : [type];
    if (types.length === 0) throw new Error('.matchTypeAndTags() requires at least one type');
    if (tags.length === 0) throw new Error('.matchTypeAndTags() requires at least one tag');
    this.conditions.push({ types, tags });
    return this;
  }

  /**
   * Shorthand for `.matchTypeAndKeys(type, { key: value })`.
   * @deprecated Use `.matchTypeAndKeys(type, { key: value })` instead.
   */
  matchTypeAndKey(type: string, key: string, value: string): this {
    return this.matchTypeAndKeys(type, { [key]: value });
  }

  /**
   * Start reading after a specific position (the event at the position itself is not included).
   */
  fromPosition(position: bigint): this {
    this._fromPosition = position;
    return this;
  }

  /**
   * Limit the number of events returned.
   */
  limit(count: number): this {
    this._limit = count;
    return this;
  }

  /**
   * Read events in reverse order (newest first).
   *
   * @example
   * ```typescript
   * await store.all().backwards().limit(100).read();
   * ```
   */
  backwards(): this {
    this._backwards = true;
    return this;
  }

  /**
   * Execute the query and return results.
   */
  async read(): Promise<QueryResult<E>> {
    return this.executor.read(this.toQuery());
  }

  /**
   * Go through the results one by one, without holding them all in memory.
   * Ends at the last event the store had at the beginning.
   *
   * @example
   * ```typescript
   * for await (const event of store.query().matchType('OrderPlaced').stream()) { ... }
   * ```
   */
  stream(options?: StreamOptions): AsyncGenerator<StoredEvent<E>, void, undefined> {
    return this.executor.stream(this.toQuery(), options);
  }

  /**
   * Read what is there, then receive new events as they are appended.
   *
   * @example
   * ```typescript
   * const subscription = store.query().matchKeys({ course: 'cs101' }).subscribe({
   *   onEvents: events => events.forEach(apply),
   *   onCaughtUp: () => render(),
   * });
   * await subscription.stop();
   * ```
   */
  subscribe(options: SubscribeOptions<E>): Subscription<E> {
    if (this._backwards || this._limit !== undefined) {
      throw new Error('.subscribe() cannot be combined with .backwards() or .limit()');
    }
    const { conditions, fromPosition } = this.toQuery();
    return this.executor.subscribe({ conditions, fromPosition }, options);
  }

  /** The query as plain data, as read() takes it */
  toQuery(): Query {
    return {
      conditions: [...this.conditions],
      fromPosition: this._fromPosition,
      limit: this._limit,
      backwards: this._backwards || undefined,
    };
  }
}
