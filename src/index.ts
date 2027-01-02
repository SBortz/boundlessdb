/**
 * DCB Event Store - Public API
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

// Event Store
export { EventStore, createEventStore, type EventStoreConfig } from './event-store.js';
export { SchemaVersionError } from './storage/schema.js';
export {
  ConfigMismatchError,
  DuplicateEventError,
  TooManyConflictsError,
  UnknownKeyError,
} from './errors.js';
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

// Storage
export type {
  EventStorage,
  EventToStore,
  ProjectionStorage,
  ProjectionUpdate,
} from './storage/interface.js';
export { InMemoryStorage } from './storage/memory.js';
export { SqliteStorage } from './storage/sqlite.js';
export { SqlJsStorage, type SqlJsStorageOptions } from './storage/sqljs.js';
export {
  PostgresStorage,
  type PostgresOptions,
  type PostgresRetryOptions,
} from './storage/postgres.js';

// Config
export { KeyExtractor, KeyExtractionError } from './config/extractor.js';
export { hashConfig } from './config/hash.js';
export { validateConfig, ConfigValidationError } from './config/validator.js';

// Query Builder
export { QueryBuilder } from './query-builder.js';

// Projections
export type { EventNotifier } from './projections/notifier.js';
export type { ProjectionHandler, ProjectionState } from './projections/types.js';
export { InProcessNotifier } from './projections/in-process-notifier.js';
export { PollingNotifier, type PollingNotifierOptions } from './projections/polling-notifier.js';
export { ProjectionRunner } from './projections/runner.js';
