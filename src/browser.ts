/**
 * DCB Event Store - Browser Bundle Entry Point
 *
 * This file exports everything needed for browser usage with sql.js storage.
 */

// Core types
export type {
  // Event types
  Event,
  EventWithMetadata,
  StoredEvent,
  // Query types
  Query,
  QueryCondition,
  UnconstrainedCondition,
  ConstrainedCondition,
  MultiKeyConstrainedCondition,
  MultiTypeCondition,
  MultiTypeConstrainedCondition,
  KeyOnlyCondition,
  TagCondition,
  // Config types
  ConsistencyConfig,
  ConsistencyKeyDef,
  EventTypeConfig,
  ExtractedKey,
  // Result types
  AppendResult,
  ConflictResult,
  AppendCondition,
  AppendOptions,
  Upcasters,
  Operation,
  MergeableAppendCondition,
  EventStoreOptions,
} from './types.js';

export {
  QueryResult,
  isConflict,
  mergeConditions,
  isConstrainedCondition,
  isMultiKeyCondition,
  isMultiTypeCondition,
  isMultiTypeConstrainedCondition,
  isKeyOnlyCondition,
  normalizeCondition,
  hasKeys,
} from './types.js';

// Event Store (browser version)
export { EventStore, createEventStore, type EventStoreConfig } from './event-store.js';
export { ConfigMismatchError, DuplicateEventError, TooManyConflictsError } from './errors.js';
export type { Command, CommandResult, SnapshotOptions } from './command.js';
export type {
  EncryptOptions,
  EncryptResult,
  PersonalDataConfig,
  PersonalDataRule,
  SubjectKey,
  SubjectKeys,
} from './personal-data.js';
export { Subscription, type StreamOptions, type SubscribeOptions } from './subscription.js';
export { Projection, type StateProjection, type TableProjection } from './projection.js';

// Storage - Only sql.js and InMemory for browser (not better-sqlite3)
export type { EventStorage, EventToStore } from './storage/interface.js';
export { InMemoryStorage } from './storage/memory.js';
export { SqlJsStorage, type SqlJsStorageOptions } from './storage/sqljs.js';

// Config
export { KeyExtractor, KeyExtractionError } from './config/extractor.js';
export { hashConfig } from './config/hash.js';
export { keyToTag, tagToKey } from './tags.js';
export { validateConfig, ConfigValidationError } from './config/validator.js';
