/**
 * Storage Interface for the Event Store
 */

import type { ConfigMark, StoredMark } from '../config/fit.js';
import type { SubjectKeys } from '../personal-data.js';
import type { Turn } from '../turns.js';
import type { ExtractedKey, QueryCondition, StoredEvent } from '../types.js';

export type { StoredEvent };

/**
 * Event to be stored (before position assignment)
 */
export interface EventToStore {
  id: string;
  type: string;
  data: unknown;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}

/**
 * Result of appendWithCondition operation
 */
export interface AppendWithConditionResult {
  /** Position of last appended event (only present if successful) */
  position?: bigint;
  /** Conflicting events found (only present if conflict detected) */
  conflicting?: StoredEvent[];
}

/**
 * Condition for atomic append operation
 */
export interface StorageAppendCondition {
  /** Query conditions that define what constitutes a conflict */
  failIfEventsMatch: QueryCondition[];
  /** Check for conflicts only after this position */
  after: bigint;
  /** Of a merged condition: check each of these instead, from its own position */
  parts?: { failIfEventsMatch: QueryCondition[]; after: bigint }[];
}

/**
 * The conditions to check one by one, and the events they found together: each once, in order
 */
export const conditionParts = (condition: StorageAppendCondition) => condition.parts ?? [condition];
export function combineConflicts<T extends { position: bigint | number | string }>(
  found: T[][]
): T[] {
  if (found.length === 1) return found[0];
  const byPosition = new Map(found.flat().map(e => [BigInt(e.position), e]));
  return [...byPosition].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, e]) => e);
}

export interface StorageAppendOptions {
  /**
   * Config the keys come from. If the key index in the database belongs to another one, the append has to fail
   * with a ConfigMismatchError, checked in the same transaction.
   */
  configHash?: string;
  /** The same in detail, for storages with fitConfig(). Check it with checkFit() */
  config?: ConfigMark;
  /**
   * An open transaction of the application to append in, for PostgreSQL. It decides about commit or rollback.
   * Storages that cannot do this have to throw.
   */
  tx?: unknown;
}

export function refuseTransaction(
  options: StorageAppendOptions | undefined,
  storage: string
): void {
  if (options?.tx !== undefined)
    throw new Error(`${storage} cannot append in a transaction of the application`);
}

/**
 * One step of a projection
 */
export interface ProjectionUpdate {
  name: string;
  version: number;
  /** Where the projection was. If the stored position is another one, nothing may be changed */
  from: bigint;
  to: bigint;
  /** Changed states by key, undefined removes one */
  states: Map<string, unknown>;
  /** Changes to tables of the application, in the same transaction */
  handle?: (tx: unknown) => void | Promise<void>;
}

/**
 * Where projections keep position and state
 */
export interface ProjectionStorage {
  /** 0n if the projection does not exist yet */
  loadPosition(name: string, version: number): Promise<bigint>;
  /** The states for these keys, or all of them */
  loadStates(name: string, version: number, keys?: string[]): Promise<Map<string, unknown>>;
  /** All or nothing. Returns false if the projection has been moved by someone else. */
  save(update: ProjectionUpdate): Promise<boolean>;
  /** Forgets a projection, or its versions below this one */
  remove(name: string, belowVersion?: number): Promise<void>;
}

/** New data for a stored event */
export interface DataChange {
  position: bigint;
  data: unknown;
}

export interface StorageStats {
  events: number;
  keys: number;
  projections: { name: string; version: number; position: bigint }[];
}

/**
 * Storage backend interface
 */
export interface EventStorage {
  /**
   * Atomically append events with optional conflict check
   *
   * Must be atomic: either all events are stored, or none
   * If condition is provided, must check for conflicts before appending
   *
   * @param events Events to append
   * @param keys Extracted keys for each event (same length as events)
   * @param condition Optional conflict check condition
   * @param options See StorageAppendOptions
   * @returns Result with position (success) or conflicting events (conflict)
   * @throws DuplicateEventError if one of the ids is already stored
   */
  appendWithCondition(
    events: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null,
    options?: StorageAppendOptions
  ): Promise<AppendWithConditionResult>;

  /**
   * Query events by conditions
   * @param conditions Query conditions (type + key + value)
   * @param fromPosition Start position (exclusive)
   * @param limit Maximum number of events to return
   * @param backwards Read in reverse order (newest first)
   */
  query(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): Promise<StoredEvent[]>;

  /** Optional: whether there is an event with this id. Needed for commands with an id. */
  hasEvent?(id: string): Promise<boolean>;

  /**
   * Get the current highest position in the store
   * @returns 0n if store is empty
   */
  getLatestPosition(): Promise<bigint>;

  /**
   * Optional: call the listener after every append this storage gets to know of. It is only a hint to look again.
   * Without it subscriptions look for new events in intervals.
   * @returns Function that stops listening
   */
  onAppend?(listener: () => void): () => void;

  /**
   * Optional: commands of several processes that get into each other's way take turns. Only called after such conflicts.
   * It is about fairness, not about correctness: if it takes longer than maxWaitMs, or if anything goes wrong, it has to
   * let the command go on without its turn.
   * @param topics What the command is about, the same strings in all processes
   */
  takeTurn?(topics: string[], maxWaitMs: number): Promise<Turn>;

  /**
   * Optional: notices if the keys in the database come from another config. Follows planFit(): the check whether there
   * are events of a type and storing the mark are one step, during which nobody appends.
   */
  fitConfig?(own: ConfigMark): void | Promise<void>;

  /** Optional, together with fitConfig(): what it has stored */
  getConfigMark?(): StoredMark | Promise<StoredMark>;

  /** Optional: needed for personal data, unless the keys are kept elsewhere */
  readonly subjectKeys?: SubjectKeys;

  /**
   * Optional: replace the data of stored events, all or nothing. The only change to a log that never changes, needed
   * for `store.encryptPersonalData()`. The old data must not be left behind where the storage can avoid it.
   */
  replaceData?(changes: DataChange[]): Promise<void>;

  /** Optional: needed for `store.projection()` */
  readonly projections?: ProjectionStorage;

  /**
   * Close the storage connection
   */
  close(): Promise<void>;
}
