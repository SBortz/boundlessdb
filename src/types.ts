/**
 * Core types for the DCB Event Store
 */

import type { PersonalDataConfig, SubjectKeys } from './personal-data.js';
import { tagToKey } from './tags.js';

// ============================================================
// Events
// ============================================================

/**
 * Base Event type - marker interface for domain events.
 *
 * @example
 * ```typescript
 * type ProductItemAdded = Event<'ProductItemAdded', {
 *   cartId: string;
 *   productId: string;
 *   quantity: number;
 * }>;
 *
 * type CartEvents = ProductItemAdded | ProductItemRemoved;
 * ```
 */
export type Event<
  EventType extends string = string,
  EventPayload extends Record<string, unknown> = Record<string, unknown>,
> = Readonly<{
  type: EventType;
  data: EventPayload;
}>;

/**
 * Event with optional metadata (for append operations)
 */
export type EventWithMetadata<E extends Event = Event> = E & {
  /**
   * Unique in the database. Given by the store if you leave it out. Appending the same id again fails with a
   * DuplicateEventError, so an append can be repeated safely if nobody knows whether it arrived.
   */
  id?: string;
  metadata?: Record<string, unknown>;
  /** In addition to the keys from the config, e.g. `['course:cs101', 'vip']` */
  tags?: readonly string[];
};

/**
 * Event as returned by the store (after storage)
 */
export type StoredEvent<E extends Event = Event> = E &
  Readonly<{
    id: string;
    metadata?: Record<string, unknown>;
    timestamp: Date;
    position: bigint;
    /** All tags: keys from the config as `name:value`, and the ones given with the event */
    tags: readonly string[];
  }>;

// ============================================================
// Query
// ============================================================

/**
 * Unconstrained condition: matches ALL events of the given type.
 */
export interface UnconstrainedCondition {
  type: string;
}

/**
 * Constrained condition (single key): matches events of type with specific key-value.
 * @deprecated Use MultiKeyConstrainedCondition with keys[] for new code.
 * Kept for backward compatibility — normalized internally to keys[].
 */
export interface ConstrainedCondition {
  type: string;
  key: string;
  value: string;
}

/**
 * Multi-key constrained condition: matches events of type with ALL specified keys (AND).
 * This is the internal representation used by storage engines.
 */
export interface MultiKeyConstrainedCondition {
  type: string;
  keys: { name: string; value: string }[];
}

/**
 * Multi-type unconstrained condition: matches ALL events of any of the given types.
 * Used by `.matchType('TypeA', 'TypeB')` with multiple types.
 */
export interface MultiTypeCondition {
  types: string[];
}

/**
 * Multi-type constrained condition: matches events of any of the given types with ALL specified keys (AND).
 */
export interface MultiTypeConstrainedCondition {
  types: string[];
  keys: { name: string; value: string }[];
}

/**
 * Key-only condition: matches events that have ALL specified keys, regardless of event type.
 * Used by `.matchKeys({ key: value })` when no type is specified.
 */
export interface KeyOnlyCondition {
  keys: { name: string; value: string }[];
}

/**
 * A query item as in the DCB specification: one of the types, and all of the tags.
 * `course:cs101` also finds events that have the key `course` with the value `cs101` from the config.
 */
export interface TagCondition {
  types?: string[];
  tags: string[];
}

/**
 * A single query condition:
 * - Unconstrained: `{ type }` - all events of type
 * - Constrained (legacy): `{ type, key, value }` - events of type with specific key
 * - Multi-key constrained: `{ type, keys: [...] }` - events of type with ALL specified keys (AND)
 * - Key-only: `{ keys: [...] }` - events with ALL specified keys, any type
 * - DCB: `{ types: [...], tags: [...] }` - events of one of the types with ALL tags
 *
 * @example
 * ```typescript
 * // Constrained: Match specific type + key-value (legacy)
 * { type: 'ProductItemAdded', key: 'cart', value: 'cart-123' }
 *
 * // Multi-key AND: Match events with ALL keys
 * { type: 'StudentEnrolled', keys: [
 *   { name: 'course', value: 'cs101' },
 *   { name: 'student', value: 'alice' }
 * ]}
 *
 * // Unconstrained: Match all events of type
 * { type: 'ProductItemAdded' }
 *
 * // Key-only: Match events with keys, any type
 * { keys: [{ name: 'course', value: 'cs101' }] }
 * ```
 */
export type QueryCondition =
  | UnconstrainedCondition
  | ConstrainedCondition
  | MultiKeyConstrainedCondition
  | MultiTypeCondition
  | MultiTypeConstrainedCondition
  | KeyOnlyCondition
  | TagCondition;

/**
 * Type guard: check if condition is constrained with single key (legacy format)
 */
export function isConstrainedCondition(c: QueryCondition): c is ConstrainedCondition {
  return 'type' in c && 'key' in c && 'value' in c;
}

/**
 * Type guard: check if condition is multi-key constrained
 */
export function isMultiKeyCondition(c: QueryCondition): c is MultiKeyConstrainedCondition {
  return 'type' in c && 'keys' in c && Array.isArray((c as MultiKeyConstrainedCondition).keys);
}

/**
 * Type guard: check if condition is multi-type (types[] without keys)
 */
export function isMultiTypeCondition(c: QueryCondition): c is MultiTypeCondition {
  return 'types' in c && !('keys' in c);
}

/**
 * Type guard: check if condition is multi-type constrained (types[] + keys[])
 */
export function isMultiTypeConstrainedCondition(
  c: QueryCondition
): c is MultiTypeConstrainedCondition {
  return 'types' in c && 'keys' in c;
}

/**
 * Type guard: check if condition is key-only (no type/types field)
 */
export function isKeyOnlyCondition(c: QueryCondition): c is KeyOnlyCondition {
  return (
    !('type' in c) && !('types' in c) && 'keys' in c && Array.isArray((c as KeyOnlyCondition).keys)
  );
}

/**
 * Normalize a QueryCondition to the internal multi-key format.
 * - `{ type, key, value }` → `{ type, keys: [{ name: key, value }] }`
 * - `{ type, keys: [...] }` → pass through
 * - `{ type }` → pass through (unconstrained)
 * - `{ keys: [...] }` → pass through (key-only)
 */
export type NormalizedCondition =
  | UnconstrainedCondition
  | MultiKeyConstrainedCondition
  | MultiTypeCondition
  | MultiTypeConstrainedCondition
  | KeyOnlyCondition;

export function normalizeCondition(c: QueryCondition): NormalizedCondition {
  if (isConstrainedCondition(c)) {
    return { type: c.type, keys: [{ name: c.key, value: c.value }] };
  }
  if ('tags' in c) {
    const keys = c.tags.map(tagToKey);
    const types = c.types ?? [];
    if (types.length > 0) return keys.length > 0 ? { types, keys } : { types };
    if (keys.length > 0) return { keys };
    throw new Error(
      'A condition needs at least one type or tag. For all events use an empty list of conditions'
    );
  }
  return c as NormalizedCondition;
}

/**
 * Check if a normalized condition has keys (is constrained)
 */
export function hasKeys(
  c: NormalizedCondition
): c is MultiKeyConstrainedCondition | MultiTypeConstrainedCondition | KeyOnlyCondition {
  return (
    'keys' in c &&
    Array.isArray((c as MultiKeyConstrainedCondition).keys) &&
    (c as MultiKeyConstrainedCondition).keys.length > 0
  );
}

/**
 * Query to read events from the store
 */
export interface Query {
  conditions: QueryCondition[];
  fromPosition?: bigint;
  limit?: number;
  backwards?: boolean;
}

// ============================================================
// Query Result
// ============================================================

/**
 * Result of a read operation - provides typed access to events and metadata.
 */
export class QueryResult<E extends Event = Event> {
  readonly events: StoredEvent<E>[];
  readonly position: bigint;
  readonly conditions: QueryCondition[];

  constructor(events: StoredEvent<E>[], position: bigint, conditions: QueryCondition[]) {
    this.events = events;
    this.position = position;
    this.conditions = conditions;
  }

  /** Number of events in the result */
  get count(): number {
    return this.events.length;
  }

  /** Get the append condition for use with store.append() */
  get appendCondition(): MergeableAppendCondition {
    return createAppendCondition(this.conditions, this.position);
  }

  /** Whether the result contains no events */
  isEmpty(): boolean {
    return this.events.length === 0;
  }

  /** Get the first event, or undefined if empty */
  first(): StoredEvent<E> | undefined {
    return this.events[0];
  }

  /** Get the last event, or undefined if empty */
  last(): StoredEvent<E> | undefined {
    return this.events[this.events.length - 1];
  }
}

// ============================================================
// Consistency Config
// ============================================================

type IsAny<T> = 0 extends 1 & T ? true : false;

type Paths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: IsAny<T[K]> extends true
    ? `${Prefix}${K}` | `${Prefix}${K}.${string}` // stop recursing, allow any suffix
    : T[K] extends readonly (infer Item)[]
      ? // a list gives one key per entry, "items.sku" reaches into its objects
        `${Prefix}${K}` | (Item extends object ? Paths<Item, `${Prefix}${K}.`> : never)
      : T[K] extends object
        ? Paths<T[K], `${Prefix}${K}.`> | `${Prefix}${K}`
        : `${Prefix}${K}`;
}[keyof T & string];

/**
 * Definition of a consistency key extraction rule
 */
export interface ConsistencyKeyDef<T> {
  /** Key name (e.g., "course") */
  name: string;
  /**
   * Path in event payload (e.g., "data.courseId"). Lists give one key per entry (e.g., "data.items.sku").
   * If older events have it elsewhere, give several: the first one with a value counts.
   */
  path: Paths<{ data: T }> | Paths<{ data: T }>[];
  /** Optional transformation */
  transform?: 'LOWER' | 'UPPER' | 'MONTH' | 'YEAR' | 'DATE';
  /** Behavior when path resolves to null/undefined */
  nullHandling?: 'error' | 'skip' | 'default';
  /** Default value when nullHandling = 'default' */
  defaultValue?: string;
}

/**
 * Configuration for a single event type
 */
export interface EventTypeConfig<T> {
  keys: ConsistencyKeyDef<T>[];
}

// Map of event name → its config, constrained to known event types
type EventTypeMap<Events extends Record<string, object>> = {
  [K in keyof Events]?: EventTypeConfig<Events[K]>;
};

/**
 * Full consistency configuration
 */
// The final config class/type
export type ConsistencyConfig<Events extends Record<string, object> = Record<string, any>> = {
  eventTypes: EventTypeMap<Events>;
};

// ============================================================
// Extracted Keys
// ============================================================

/**
 * A key extracted from an event via ConsistencyConfig
 */
export interface ExtractedKey {
  name: string;
  value: string;
}

// ============================================================
// Results
// ============================================================

/**
 * Result of a successful append operation
 */
export interface AppendResult {
  conflict: false;
  position: bigint;
  appendCondition: MergeableAppendCondition;
}

/**
 * Result when a conflict is detected
 */
export interface ConflictResult<E extends Event = Event> {
  conflict: true;
  conflictingEvents: StoredEvent<E>[];
  appendCondition: MergeableAppendCondition;
}

/**
 * Type guard for conflict detection
 */
export function isConflict<E extends Event = Event>(
  result: AppendResult | ConflictResult<E>
): result is ConflictResult<E> {
  return result.conflict;
}

// ============================================================
// Append Condition (as in the DCB specification)
// ============================================================

/**
 * Condition for optimistic concurrency check on append.
 * Pass to store.append() to ensure no conflicting events were written
 * since your read.
 *
 * @see https://dcb.events/specification/#append-condition
 */
export interface AppendCondition {
  /**
   * Query that defines what constitutes a conflict.
   * If any events match this query (after the specified position), append fails.
   */
  failIfEventsMatch: QueryCondition[];

  /**
   * Position from which to check for conflicts (optional).
   * If omitted, ALL events are checked against failIfEventsMatch.
   */
  after?: bigint;

  /**
   * The single conditions of a merged one, each with the position of its own read.
   * Without them (e.g. after sending the condition as JSON) `failIfEventsMatch` and `after` above still catch
   * every conflict, but may also report events that one of the reads already knew.
   */
  parts?: Pick<AppendCondition, 'failIfEventsMatch' | 'after'>[];
}

/**
 * An AppendCondition as returned by read() and append()
 */
export interface MergeableAppendCondition extends AppendCondition {
  /**
   * Merge this condition with one or more other conditions. Each keeps the position of its own read.
   *
   * @example
   * ```typescript
   * const merged = cartResult.appendCondition
   *   .mergeWith(inventoryResult.appendCondition);
   * ```
   */
  mergeWith(...others: AppendCondition[]): MergeableAppendCondition;
}

/**
 * Create an AppendCondition with mergeWith() method.
 */
export function createAppendCondition(
  failIfEventsMatch: QueryCondition[],
  after?: bigint
): MergeableAppendCondition {
  return {
    failIfEventsMatch,
    after,
    mergeWith(...others: AppendCondition[]): MergeableAppendCondition {
      return mergeConditions(this, ...others);
    },
  };
}

/**
 * Merge multiple AppendConditions into one.
 *
 * Use when reading from multiple boundaries (e.g. cart + inventory)
 * and appending with a single condition that protects all of them.
 *
 * Each condition is checked from the position of its own read. An event that was appended after the first read
 * and before the second is a conflict, unless the second read has seen it.
 *
 * @example
 * ```typescript
 * const cartResult = await store.query().matchKeys({ cart: cartId }).read();
 * const inventoryResult = await store.query().matchType('InventoryChanged').read();
 *
 * const merged = mergeConditions(
 *   cartResult.appendCondition,
 *   inventoryResult.appendCondition,
 * );
 *
 * await store.append(allEvents, merged);
 * ```
 */
export function mergeConditions(...conditions: AppendCondition[]): MergeableAppendCondition {
  const parts = conditions.flatMap(
    c => c.parts ?? [{ failIfEventsMatch: c.failIfEventsMatch, after: c.after }]
  );
  // For whoever ignores the parts: the lowest position misses nothing, the highest would
  const after = parts.some(p => p.after === undefined)
    ? undefined
    : parts.map(p => p.after!).reduce((a, b) => (a < b ? a : b), parts[0]?.after ?? 0n);
  const merged = createAppendCondition(
    // An empty list means "all events", adding to it must not narrow it down
    parts.some(p => p.failIfEventsMatch.length === 0)
      ? []
      : parts.flatMap(p => p.failIfEventsMatch),
    conditions.length === 0 ? undefined : after
  );
  return parts.length > 1 ? { ...merged, parts } : merged;
}

// ============================================================
// Event Store Options
// ============================================================

export interface EventStoreOptions {
  /**
   * Which keys (tags) to derive from which events. Without it, only the tags given with the events count.
   */
  consistency?: ConsistencyConfig;
  /**
   * Brings the data of older events into the current form when they are read. What is stored stays as it is.
   *
   * @example
   * ```typescript
   * upcast: {
   *   // Until last year there was only one name
   *   PersonRegistered: data => ('name' in data ? { first: '', last: data.name } : data)
   * }
   * ```
   */
  upcast?: Upcasters;
  /**
   * Which fields of which events are personal data. They are stored encrypted, with one key per person, and
   * `store.forget(person)` makes them unreadable.
   */
  personalData?: PersonalDataConfig;
  /** Where the keys for personal data are. Default: in the same database */
  subjectKeys?: SubjectKeys;
  /**
   * Called after every read and append, for logs and metrics. It is not waited for, and errors in it are ignored.
   *
   * @example
   * ```typescript
   * onOperation: op => histogram.record(op.durationMs, { kind: op.kind, conflict: op.conflict })
   * ```
   */
  onOperation?: (operation: Operation) => void;
}

/**
 * By event type. Gets every event of this type, also current ones. Keys and tags still come from the stored data,
 * for those give the config several paths.
 */
export type Upcasters = Record<
  string,
  (data: any, event: Omit<StoredEvent, 'data'>) => Record<string, unknown>
>;

export interface Operation {
  kind: 'read' | 'append';
  durationMs: number;
  /** Events read or appended */
  events: number;
  /** An append that was refused because of its condition */
  conflict: boolean;
  /** If it failed */
  error?: unknown;
}

export interface AppendOptions {
  /**
   * PostgreSQL only: an open transaction (`PoolClient` after BEGIN) to append in, so that events and other changes are
   * stored together or not at all. After a conflict nothing has been appended, and you decide how to go on.
   * All other appends wait until you commit, so keep it short.
   */
  tx?: unknown;
}

// ============================================================
// Legacy Aliases (for backwards compatibility)
// ============================================================

/**
 * @deprecated Use Event<EventType, EventPayload> instead
 */
export type NewEvent<T = unknown> = {
  type: string;
  data: T;
  metadata?: Record<string, unknown>;
};
