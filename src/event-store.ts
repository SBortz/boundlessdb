/**
 * Main EventStore class
 */

import {KeyExtractor} from './config/extractor.js';
import {validateConfig} from './config/validator.js';
import type {EventStorage} from './storage/interface.js';
import {
    type AppendCondition,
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
    type Query,
    type QueryCondition,
    QueryResult,
    type StoredEvent,
} from './types.js';
import {QueryBuilder, type QueryExecutor} from './query-builder.js';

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

/**
 * Recursively sort object keys for deterministic JSON
 */
function sortObjectKeys(obj: unknown): unknown {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }
    if (Array.isArray(obj)) {
        return obj.map(sortObjectKeys);
    }
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
        sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
    }
    return sorted;
}

/**
 * Compute a deterministic hash of ConsistencyConfig (FNV-1a).
 * No crypto dependency — just needs to detect config changes.
 */
function hashConfig(config: ConsistencyConfig): string {
    const normalized = JSON.stringify(sortObjectKeys(config));
    let hash = 0x811c9dc5; // FNV offset basis
    for (let i = 0; i < normalized.length; i++) {
        hash ^= normalized.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193); // FNV prime
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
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
    private readonly keyExtractor: KeyExtractor;
    private readonly config: ConsistencyConfig;

    constructor(options: EventStoreConfig) {
        // Validate configuration
        validateConfig(options.consistency);

        this.storage = options.storage;
        this.config = options.consistency;
        this.keyExtractor = new KeyExtractor(this.config);

        // Check config hash and throw on mismatch
        this.checkAndReindexIfNeeded();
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
        const runQuery = () =>
            this.storage.query(
                query.conditions,
                query.fromPosition,
                query.limit,
                query.backwards
            );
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
        condition: AppendCondition | null
    ): Promise<AppendResult | ConflictResult<E>> {
        if (events.length === 0) {
            // Nothing to append
            const position = await this.storage.getLatestPosition();
            return {
                conflict: false,
                position,
                appendCondition: createAppendCondition(condition?.failIfEventsMatch ?? [], position),
            };
        }

        // Extract keys from all events
        const keysPerEvent = events.map(event => this.keyExtractor.extract(event));

        // Prepare events for storage
        const now = new Date();
        const eventsToStore = events.map(event => ({
            id: generateUUID(),
            type: event.type,
            data: event.data,
            metadata: event.metadata,
            timestamp: now,
        }));

        // Build storage condition (if provided)
        const storageCondition =
            condition !== null
                ? {failIfEventsMatch: condition.failIfEventsMatch, after: condition.after ?? 0n}
                : null;

        // Append with atomic conflict check
        const result = await this.storage.appendWithCondition(
            eventsToStore,
            keysPerEvent,
            storageCondition
        );

        // Check if conflict detected
        if (result.conflicting) {
            const latestPosition = result.conflicting[result.conflicting.length - 1].position;
            return {
                conflict: true,
                conflictingEvents: result.conflicting as StoredEvent<E>[],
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
     * Get the underlying storage (for advanced use cases)
     */
    getStorage(): EventStorage {
        return this.storage;
    }

    /**
     * Close the event store
     */
    async close(): Promise<void> {
        await this.storage.close();
    }

    /**
     * Check if config has changed since last run, reindex if needed.
     * Works with any storage that implements getConfigHash/setConfigHash.
     * Handles both sync (SqliteStorage) and async (SqlJsStorage) methods.
     */
    private checkAndReindexIfNeeded(): void {
        const storage = this.storage as any;
        if (
            typeof storage.getConfigHash !== 'function' ||
            typeof storage.setConfigHash !== 'function'
        ) {
            return;
        }

        const currentHash = hashConfig(this.config);
        const result = storage.getConfigHash();

        // Handle async storage (SqlJsStorage returns Promises)
        if (result && typeof result.then === 'function') {
            result.then((storedHash: string | null) => {
                if (storedHash === null) {
                    storage.setConfigHash(currentHash);
                } else if (storedHash !== currentHash) {
                    console.error(
                        `Config hash mismatch (stored: ${storedHash}, current: ${currentHash}). ` +
                        `Run the reindex script before starting the application.`
                    );
                }
            });
            return;
        }

        // Sync storage (SqliteStorage)
        const storedHash = result as string | null;
        if (storedHash === null) {
            storage.setConfigHash(currentHash);
        } else if (storedHash !== currentHash) {
            throw new Error(
                `Config hash mismatch (stored: ${storedHash}, current: ${currentHash}). ` +
                `Run the reindex script before starting the application.`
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
            for (const cond of originalCondition.failIfEventsMatch) {
                const normalized = normalizeCondition(cond);
                if (hasKeys(normalized)) {
                    // Build a dedup key from all keys
                    const keysStr = normalized.keys
                        .map(k => `${k.name}:${k.value}`)
                        .sort()
                        .join('|');
                    const typeStr =
                        'type' in normalized
                            ? (normalized as any).type
                            : 'types' in normalized
                                ? (normalized as any).types.join('|')
                                : '*';
                    const dedupKey = `${typeStr}:${keysStr}`;
                    conditions.set(dedupKey, normalized);
                }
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
