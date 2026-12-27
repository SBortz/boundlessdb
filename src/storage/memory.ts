/**
 * In-Memory Storage implementation (for testing)
 */

import {
  type ExtractedKey,
  hasKeys,
  isKeyOnlyCondition,
  isMultiTypeCondition,
  isMultiTypeConstrainedCondition,
  type MultiKeyConstrainedCondition,
  type NormalizedCondition,
  normalizeCondition,
  type QueryCondition,
} from '../types.js';
import { DuplicateEventError } from '../errors.js';
import { AppendSignal } from './append-signal.js';
import { MemorySubjectKeys } from './subject-keys.js';
import { MemoryProjections } from './projections.js';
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

interface StoredEventInternal extends StoredEvent {
  keys: ExtractedKey[];
}

/** Converts a position to a valid array index */
function clamp(position: bigint, max: number): number {
  if (position <= 0n) return 0;
  return position >= BigInt(max) ? max : Number(position);
}

/** First place in an ascending list whose value is not below min */
function lowerBound(list: number[], min: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle] < min) low = middle + 1;
    else high = middle;
  }
  return low;
}

function push(map: Map<string, number[]>, key: string, index: number): void {
  const list = map.get(key);
  if (!list) map.set(key, [index]);
  // An event can carry the same key twice
  else if (list[list.length - 1] !== index) list.push(index);
}

function hasAllKeys(event: StoredEventInternal, keys: ExtractedKey[]): boolean {
  return keys.every(required =>
    event.keys.some(key => key.name === required.name && key.value === required.value)
  );
}

const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

/** Whether an event matches a single normalized condition */
function matches(event: StoredEventInternal, cond: NormalizedCondition): boolean {
  // Key-only condition: no type filter, just match keys
  if (isKeyOnlyCondition(cond)) return hasAllKeys(event, cond.keys);

  // Multi-type conditions: type must be in types[]
  if (isMultiTypeConstrainedCondition(cond)) {
    return cond.types.includes(event.type) && hasAllKeys(event, cond.keys);
  }
  if (isMultiTypeCondition(cond)) return cond.types.includes(event.type);

  // Type must match
  if (event.type !== (cond as { type: string }).type) return false;

  // If unconstrained, type match is enough. Otherwise ALL keys must match (AND within a condition)
  return !hasKeys(cond) || hasAllKeys(event, (cond as MultiKeyConstrainedCondition).keys);
}

/**
 * In-memory event storage for testing purposes
 * NOT suitable for production use
 */
export class InMemoryStorage implements EventStorage {
  private events: StoredEventInternal[] = [];
  private nextPosition: bigint = 1n;
  private readonly ids = new Set<string>();
  private readonly signal = new AppendSignal();
  readonly projections = new MemoryProjections();
  readonly subjectKeys = new MemorySubjectKeys();
  /** Where in events each type and each key value occurs. Without it every query scans all events. */
  private typeIndex = new Map<string, number[]>();
  private keyIndex = new Map<string, Map<string, number[]>>();

  onAppend(listener: () => void): () => void {
    return this.signal.listen(listener);
  }

  async appendWithCondition(
    eventsToStore: EventToStore[],
    keys: ExtractedKey[][],
    condition: StorageAppendCondition | null,
    options?: StorageAppendOptions
  ): Promise<AppendWithConditionResult> {
    refuseTransaction(options, 'InMemoryStorage');
    if (eventsToStore.length !== keys.length) {
      throw new Error('Events and keys arrays must have the same length');
    }

    if (eventsToStore.length === 0) {
      const position = await this.getLatestPosition();
      return { position };
    }

    // 1. Conflict check (if condition provided)
    // Check and insert run synchronously: an await in between would let another append slip in.
    if (condition !== null) {
      const conflictingEvents = combineConflicts(
        conditionParts(condition).map(p => this.querySync(p.failIfEventsMatch, p.after))
      );

      if (conflictingEvents.length > 0) {
        return { conflicting: conflictingEvents };
      }
    }

    // As in the databases: what is stored is JSON, and later changes to the object do not change the log
    const copies = eventsToStore.map(e => ({ data: copy(e.data), metadata: copy(e.metadata) }));
    const ids = eventsToStore.map(e => e.id);
    if (new Set(ids).size < ids.length || ids.some(id => this.ids.has(id)))
      throw new DuplicateEventError();
    for (const id of ids) this.ids.add(id);

    // 2. Insert events
    let lastPosition: bigint = 0n;

    for (let i = 0; i < eventsToStore.length; i++) {
      const event = eventsToStore[i];
      const eventKeys = keys[i];
      const position = this.nextPosition++;

      const stored: StoredEventInternal = {
        id: event.id,
        type: event.type,
        data: copies[i].data as Record<string, unknown>,
        metadata: copies[i].metadata,
        ...(event.tags?.length && { tags: [...event.tags] }),
        timestamp: event.timestamp,
        position,
        keys: eventKeys,
      };
      this.addToIndexes(stored, this.events.length);
      this.events.push(stored);

      lastPosition = position;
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

  /**
   * Synchronous query, also used for the conflict check in appendWithCondition
   */
  private querySync(
    conditions: QueryCondition[],
    fromPosition?: bigint,
    limit?: number,
    backwards?: boolean
  ): StoredEvent[] {
    // Positions are gapless and start at 1, so the event at position p sits at index p - 1.
    // Matching indexes are in [start, end).
    const total = this.events.length;
    const start = backwards || fromPosition === undefined ? 0 : clamp(fromPosition, total);
    const end = backwards && fromPosition !== undefined ? clamp(fromPosition - 1n, total) : total;

    let indexes: number[];
    if (conditions.length === 0) {
      indexes = Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
    } else {
      const matching = new Set<number>();
      for (const condition of conditions.map(normalizeCondition)) {
        for (const candidates of this.candidates(condition)) {
          for (let i = lowerBound(candidates, start); i < candidates.length; i++) {
            const index = candidates[i];
            if (index >= end) break;
            if (!matching.has(index) && matches(this.events[index], condition)) matching.add(index);
          }
        }
      }
      indexes = [...matching].sort((a, b) => a - b);
    }

    if (backwards) indexes.reverse();
    if (limit !== undefined) indexes = indexes.slice(0, limit);

    // Strip internal keys
    return indexes.map(index => {
      const { keys: _keys, ...event } = this.events[index];
      return event;
    });
  }

  /**
   * Ascending index lists that together contain every event the condition can match.
   * May contain too many events, never too few: matches() has the final say.
   */
  private candidates(condition: QueryCondition): number[][] {
    const { type, types, keys } = condition as {
      type?: string;
      types?: string[];
      keys?: ExtractedKey[];
    };
    const wanted = types ?? (type !== undefined ? [type] : undefined);
    const byType = wanted?.map(t => this.typeIndex.get(t) ?? []);

    if (keys && keys.length > 0) {
      // The rarest key leads
      const byKey = keys
        .map(key => this.keyIndex.get(key.name)?.get(key.value) ?? [])
        .reduce((a, b) => (b.length < a.length ? b : a));
      const typeCount = byType?.reduce((n, list) => n + list.length, 0) ?? Infinity;
      return byType && typeCount < byKey.length ? byType : [byKey];
    }
    return byType ?? [this.events.map((_, i) => i)];
  }

  private addToIndexes(event: StoredEventInternal, index: number): void {
    push(this.typeIndex, event.type, index);
    this.addKeysToIndex(event.keys, index);
  }

  private addKeysToIndex(keys: ExtractedKey[], index: number): void {
    for (const { name, value } of keys) {
      let values = this.keyIndex.get(name);
      if (!values) this.keyIndex.set(name, (values = new Map()));
      push(values, value, index);
    }
  }

  private rebuildKeyIndex(): void {
    this.keyIndex.clear();
    this.events.forEach((event, i) => this.addKeysToIndex(event.keys, i));
  }

  async hasEvent(id: string): Promise<boolean> {
    return this.ids.has(id);
  }

  async getLatestPosition(): Promise<bigint> {
    if (this.events.length === 0) {
      return 0n;
    }
    return this.events[this.events.length - 1].position;
  }

  async replaceData(changes: DataChange[]): Promise<void> {
    const byPosition = new Map(
      changes.map(c => [c.position, copy(c.data) as Record<string, unknown>])
    );
    this.events = this.events.map(event =>
      byPosition.has(event.position) ? { ...event, data: byPosition.get(event.position)! } : event
    );
  }

  async close(): Promise<void> {
    // Nothing to do
  }

  /**
   * Get all events (internal/test use only)
   * Note: Kept as public for test convenience, but not part of public API contract
   */
  getAllEvents(): StoredEvent[] {
    return this.events.map(({ keys: _keys, ...event }) => event);
  }

  /**
   * Clear all events (for testing)
   */
  clear(): void {
    this.events = [];
    this.ids.clear();
    this.nextPosition = 1n;
    this.typeIndex.clear();
    this.keyIndex.clear();
  }

  /** Same as reindexBatch(), like the other storages */
  async reindex(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: { onProgress?: (done: number, total: number) => void }
  ) {
    return this.reindexBatch(extractKeys, options);
  }

  /**
   * Batch-based reindex for in-memory storage.
   * Since everything is in memory, no batching needed — just re-extracts all keys.
   */
  reindexBatch(
    extractKeys: (event: StoredEvent) => ExtractedKey[],
    options?: {
      batchSize?: number;
      onProgress?: (done: number, total: number) => void;
      /** Hash of the config the keys come from. An interrupted reindex only resumes with the same one. */
      configHash?: string;
    }
  ): { events: number; keys: number; durationMs: number } {
    const onProgress = options?.onProgress;
    const startTime = Date.now();
    let totalKeys = 0;

    for (let i = 0; i < this.events.length; i++) {
      const internal = this.events[i];
      const event: StoredEvent = {
        id: internal.id,
        type: internal.type,
        data: internal.data,
        metadata: internal.metadata,
        tags: internal.tags,
        timestamp: internal.timestamp,
        position: internal.position,
      };
      const keys = extractKeys(event);
      internal.keys = keys;
      totalKeys += keys.length;

      if (onProgress) {
        onProgress(i + 1, this.events.length);
      }
    }

    this.rebuildKeyIndex();

    return { events: this.events.length, keys: totalKeys, durationMs: Date.now() - startTime };
  }
}
