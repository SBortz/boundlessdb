# Changelog

All notable changes to BoundlessDB will be documented in this file.

## [0.16.0] - 2026-12-27

### Before you update

- **Nothing to do.** Processes with 0.15 can go on writing to the same database meanwhile. They just do not line up yet.
- **If you give `PostgresStorage` a pool of your own**, add `pool.on('error', log)`. Its idle connections are yours, and without a
  listener `pg` ends the process when one is lost.

### Fixed

- **A lost connection to PostgreSQL ended the whole process**, for example when the database restarts, even if nothing was going
  on. Now only what is running fails, with an error, and the next call opens a new connection.
- **`execute()` is fair across servers too**, with PostgreSQL: if several processes wanted the same thing at once, some commands
  lost ten times in a row and failed with a `TooManyConflictsError`. They line up in the database now. Commands without conflicts
  work as before, without another round trip.

### Changed

- **More appends per second on PostgreSQL:** appends that arrive while another one is being written go into the next transaction
  together. With many clients about three times as many commands fit through. Whoever is alone is as fast as before.

### Added

- **`takeTurn()`** in `EventStorage`, optional: the same for storages of your own.

## [0.15.1] - 2026-12-27

### Fixed

- **`execute()` is fair:** if many commands wanted the same thing at once, one of them won again and again, and the others could
  wait for seconds or give up. Commands of the same process that got into each other's way now take turns.

## [0.15.0] - 2026-12-27

### Before you update

- **Queries that never found anything fail now.** If you see an `UnknownKeyError`, the query asks for a key that is not in the
  consistency config, and the decision was made without these events. The same goes for new errors of TypeScript in `matchType()`.
- **Start once with your unchanged config** before you add new event types, see below.

### Changed

- **A query for a key that is not in the consistency config is an error** (`UnknownKeyError`), in reads, subscriptions,
  projections, commands and append conditions. So far a typo found nothing, and the append after it saw no conflict.
- **A subscription or projection that fails is written to the console**, unless you give it `onError` or wait for `done`. So far it
  just ended. `error` says why, for example for a health check.
- **TypeScript checks the types of events in queries:** with `store.query<CourseEvent>()` a wrong name in `matchType()` or
  `matchTypeAndKeys()` does not compile.
- **A new event type needs no reindex** as long as there are no events of it. Processes that do not know it yet go on working,
  and are refused only if they append events of this type. The database needs one start with an unchanged config to remember
  the keys of each type. So update BoundlessDB first and add new types later, or run one last reindex. Processes with 0.14.0
  and older still compare the whole config.

### Added

- **Given, when, then:** `scenarios()` in `boundlessdb/testing` tests commands and projections, with any test framework.

## [0.14.0] - 2026-12-27

### Before you update

- **Nothing to do for most.** The tables are brought up to date on the first start, and processes with 0.13 can go on writing
  meanwhile.
- **Update all processes before you run a reindex.** 0.13 only checks its config at the start, so it would go on writing keys of
  the old config.
- **Storages of your own** keep working, everything new in `EventStorage` is optional.

### Fixed

- **`InMemoryStorage` stores a copy**, as JSON like the databases. So far a later change to the object changed the log.
- **Very slow queries on PostgreSQL after a big append:** if autovacuum ran at the same time, PostgreSQL believed the table to
  be almost empty and chose a plan that took seconds to minutes. The order "key first, then each event by its position" is
  fixed now. All versions so far are affected, until the next `ANALYZE`.

### Changed

- **Leaner and smarter key table:** one index instead of three, and the type of the event is in it. In our benchmark loading is
  1.8 times (SQLite) and 2.8 times (PostgreSQL) as fast, and queries by type and key about five times. New and small databases
  use it right away, databases with more than 100,000 events from their next reindex on.
- **Reindex while the application runs:** the new index is built next to the current one, for all databases. Afterwards
  processes with the old config are refused, also by `append()` and subscriptions that are already running.
- PostgreSQL takes any number of events in one append. The limit was about 11,000.
- `reindex()` of the storages, deprecated so far, is now this. `getReindexPosition()` and `setReindexPosition()` are gone.

### Added

- **`boundlessdb/testing`**: checks for storages of your own.
- **`personalData` and `forget()`**: chosen fields are stored encrypted with a key per person. Forgetting the person deletes
  the key, and says if events from before the rule are still readable. `encryptPersonalData()` or `npx boundlessdb encrypt`
  encrypts those.
- **`upcast`**: brings older events into the current form when they are read.
- **Several paths for a key**, for older events that have it elsewhere.
- **`execute()`**: read, decide and append in one call, and decide again after a conflict without reading once more. With an
  `id` a command happens once, with a `snapshot` it reads only what is new.
- **Event ids:** give events an `id` of your own. The same id again is refused with a `DuplicateEventError`.
- **Command line:** `npx boundlessdb info`, `reindex`, `check`, `export` and `import`. The reindex script was only in the
  repository so far, not in the npm package.
- **PostgreSQL:** use a `Pool` of the application, or a `schema` of its own.
- **`append(events, condition, { tx })`** for PostgreSQL: append in a transaction of the application, together with other changes.
- **`onOperation`**: duration, number of events and conflicts of every read and append.
- **Schema versions:** the database remembers which version its tables have and is brought up to date on start. A database
  from a newer version is refused. Processes with 0.13 can go on writing meanwhile.
- **`subscribe()`**: a query that catches up and then receives new events, on all storages. PostgreSQL uses `LISTEN/NOTIFY`,
  polling is the fallback everywhere.
- **`stream()`**: goes through any number of events without holding them all in memory.
- **`projection()`**: read models that remember their position, with stored state by key or your own tables, in one
  transaction. New tables `boundless_projections` and `boundless_projection_states`.
- Storages can offer `onAppend()` to wake up subscriptions. It is optional.

## [0.13.0] - 2026-12-26

### Before you update

- **PostgreSQL:** update all processes that write to the same database together. `init()` creates a small table `append_lock`.
- **Changed config:** if you changed the consistency config on PostgreSQL or sql.js and never ran a reindex, the store now
  stops with a `ConfigMismatchError`. Run the reindex script once. The same goes for databases reindexed with an older script.

### Fixed

- **Merged conditions:** `mergeConditions()` and `mergeWith()` used the highest position of all reads. An event appended after
  the first read and before the second went unnoticed. Each condition is now checked from the position of its own read.
- **Hand-written conditions** `{ failIfEventsMatch, after }` did not compile, because `mergeWith()` was required. It belongs to
  the new type `MergeableAppendCondition` now, which `read()` and `append()` return.
- **Condition returned by `append()`:** conditions without keys (`matchType('A')`, `store.all()`) were missing in it, so a
  conflict on the next append could go unnoticed. Reading again before each append was not affected.
- **Changed config on PostgreSQL and sql.js:** a config hash mismatch was only logged, and the store kept working with the
  old key index. The first `read()` or `append()` now fails with a `ConfigMismatchError`, as SQLite does on startup.
- **Missed events on PostgreSQL:** with simultaneous appends, a later position could become visible before an earlier one.
  Whoever had read up to the later one never saw the earlier event, neither when reading on nor as a conflict. Appends now
  take turns, reads never wait. Update all processes that write to the same database, older versions do not take turns.
- **`backwards()` with `fromPosition()`** returned the events after the position instead of before it, as soon as the query
  had conditions (SQLite, sql.js, PostgreSQL).
- **Reindex script:** it stored a different kind of hash than the store expects, so SQLite still refused to start after a
  successful reindex. Both use the same function now. If the store reports a mismatch after an earlier reindex, run the script
  once more.
- **Interrupted reindex:** if the config was changed again before the next run, it resumed in the middle and left keys of both
  configs in the index. The script starts over in that case, `reindexBatch()` does with the new option `configHash`.
- **Same key from two definitions:** `from` and `to` as one key failed when both had the same value.
- **Types:** projects without `@types/pg` got a compile error, even without using PostgreSQL.
- **Demo:** "Apply & Reindex" rebuilds the key index in place instead of deleting and appending all events again.

### Added

- **Lists as keys:** a path to a list (`data.skus`) or through one (`data.items.sku`) gives one key per entry. This was an
  error before.
- **`hashConfig()`** is exported, so a reindex is also possible with the npm package alone (see README).
- **Warning for event types missing in the config:** they are stored without keys, so `matchKeys()` and conflict checks by
  key never see them. Logged once per type. Declare types without keys on purpose with `keys: []`.

### Changed

- **`InMemoryStorage` no longer scans all events:** queries and conflict checks look up types and keys in an index. A
  browser app that keeps its events in memory stays fast as the log grows. Results are unchanged.

## [0.12.2] - 2026-12-25

### Fixed

- **Simultaneous appends in the browser:** `InMemoryStorage` and `SqlJsStorage` awaited between the conflict check and the
  insert. Two overlapping appends could both succeed (in-memory) or fail with "cannot start a transaction within a
  transaction" (sql.js). Exactly one wins now, the others get a regular conflict.
- **Empty reads:** an event appended while a query without results was still running could end up neither in the result nor
  cause a conflict. Affected all storages.
- **Overlapping conditions:** an event matching several conditions was returned several times by SQLite, sql.js and
  PostgreSQL, and counted several times against `limit()`. Each event is returned once now.
- **Several types with several keys:** `matchTypeAndKeys([A, B], { x, y })` failed with a syntax error in sql.js.
- **sql.js WASM file:** the default URL had no version, so a newer sql.js got a WASM file that does not fit and failed to
  start in the browser. Version and URL are pinned together now.
- **Flat query API** (`matchKeys()`, `matchTypeAndKeys()`) is back on `main` after an accidental revert. Published versions
  were not affected.

### Added

- Typed `ConsistencyConfig<Events>` with autocomplete for key paths (#97, thanks @Cobrijani)

## [0.12.1] - 2026-03-05

### Added

#### `matchTypeAndKeys()` accepts array of types

Completes the DCB QueryItem model — types (OR) combined with keys (AND) in one call:

```typescript
.matchTypeAndKeys(['CourseCreated', 'CourseCancelled'], { course: 'cs101' })
```

## [0.12.0] - 2026-03-05

### Changed (Breaking)

#### Flat query API — `matchKeys()` and `matchTypeAndKeys()`

The nested `.andKey()` chaining is replaced by flat top-level methods where AND-keys are passed as an object. Each top-level call now represents exactly one DCB QueryItem.

**Before:**
```typescript
store.query()
  .matchType('StudentSubscribed')
  .andKey('course', 'cs101')
  .andKey('student', 'alice')
```

**After:**
```typescript
store.query()
  .matchTypeAndKeys('StudentSubscribed', { course: 'cs101', student: 'alice' })
```

**New API:**
```typescript
// Key-only query
.matchKeys({ course: 'cs101' })
.matchKeys({ course: 'cs101', student: 'alice' })  // AND within

// Type + keys
.matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
.matchTypeAndKeys('StudentSubscribed', { course: 'cs101', student: 'alice' })

// Type-only (unchanged)
.matchType('CourseCreated')
.matchType('CourseCreated', 'CourseCancelled')
```

#### Removed
- `matchKey(key, value)` — use `matchKeys({ key: value })` instead
- `andKey(key, value)` — no longer needed

#### Deprecated
- `matchTypeAndKey(type, key, value)` — kept as alias, use `matchTypeAndKeys()` instead

## [0.11.0] - 2026-03-02

### Added

#### `backwards()` query

Read events in reverse order (newest first). Useful with `.limit()` to get the last N events efficiently:

```typescript
const result = await store.all().backwards().limit(100).read();
```

All 4 storage engines supported: SQLite, PostgreSQL, SqlJs, InMemory.

#### Demo UI improvements

- **Config editor:** Edit consistency config and reindex live
- **Live Query builder:** Mirrors the fluent API with `matchType` and `matchKey` blocks, plus AND-key chaining
- **Key-only queries** in Live Query (leave Type empty)
- Debug panel hidden by default (accessible via `showDebug()` in console)

## [0.10.0] - 2026-03-01

### Added

#### `mergeConditions()` and `appendCondition.mergeWith()`

Combine multiple `AppendCondition`s for multi-boundary operations:

```typescript
const cartResult = await store.query().matchKey('cart', cartId).read();
const inventoryResult = await store.query().matchKey('product', productId).read();

// Fluent
const merged = cartResult.appendCondition
  .mergeWith(inventoryResult.appendCondition);

// Or standalone
const merged = mergeConditions(
  cartResult.appendCondition,
  inventoryResult.appendCondition,
);

await store.append(allEvents, merged);
```

#### Duplicate key names per event type

The same key name can now appear multiple times with different paths. This enables the DCB spec pattern where one event carries multiple values for the same tag:

```typescript
UsernameChanged: {
  keys: [
    { name: 'username', path: 'data.oldUsername' },
    { name: 'username', path: 'data.newUsername' },
  ]
}
```

#### DCB spec examples as tests

All 6 examples from [dcb.events/examples](https://dcb.events/examples/) implemented as integration tests: Course Subscriptions, Unique Username, Invoice Number, Opt-In Token, Dynamic Product Price, Prevent Record Duplication.

## [0.9.0] - 2026-03-01

### Breaking Changes

#### Renamed: `withKey()` → `andKey()`

The chaining method for AND key constraints has been renamed to make the semantics immediately clear:

```typescript
// Before (v0.8.0)
store.query()
  .matchType('StudentSubscribed')
  .withKey('course', 'cs101')
  .withKey('student', 'alice')
  .read();

// After (v0.9.0)
store.query()
  .matchType('StudentSubscribed')
  .andKey('course', 'cs101')
  .andKey('student', 'alice')
  .read();
```

**Migration:** Find and replace `.withKey(` → `.andKey(` in your codebase.

### Added

#### Key-Only Queries: `matchKey(key, value)`

Query events by key without specifying event types. This is the DCB-native way to query — by tags, not by event type.

```typescript
// "Everything about course cs101" — no need to list event types!
const result = await store.query()
  .matchKey('course', 'cs101')
  .read();

// AND: "Alice's enrollment in cs101"
const result = await store.query()
  .matchKey('course', 'cs101')
  .andKey('student', 'alice')
  .read();
```

**Why this matters:** Previously, querying by key required listing every event type manually:

```typescript
// Before: 8 event types just to query a cart 😱
const cartEventTypes = [
  'CartCreated', 'ItemAdded', 'ItemRemoved', 'ItemArchived',
  'CartSubmitted', 'CartCleared', 'CartPublished', 'CartPublicationFailed',
];
const result = await store.read({
  conditions: cartEventTypes.map(type => ({ type, key: 'cart', value: cartId })),
});

// After: one line ✨
const result = await store.query()
  .matchKey('cart', cartId)
  .read();
```

Key-only queries work with `andKey()` for AND logic, `fromPosition()`, `limit()`, and `appendCondition`.

#### Multi-Type Queries: `matchType(...types)`

`matchType()` now accepts multiple types (variadic). Types within one call are OR:

```typescript
// "All course lifecycle events for cs101"
const result = await store.query()
  .matchType('CourseCreated', 'CourseCancelled')
  .andKey('course', 'cs101')
  .read();
```

This maps directly to the DCB spec's QueryItem, where a single item can have multiple types.

### Query API Summary

| Method | Role |
|---|---|
| `matchKey(key, value)` | Start condition by key (any event type). |
| `matchType(...types)` | Start condition by type(s). |
| `andKey(key, value)` | Add AND key constraint to last condition. |
| `matchTypeAndKey(type, key, value)` | Shorthand for `matchType(type).andKey(key, value)`. |

**Rules:**
- `matchType()` / `matchKey()` → starts a new condition (OR between conditions)
- `andKey()` → extends the last condition (AND within condition)

### DCB Spec Mapping

| DCB Spec | BoundlessDB |
|---|---|
| QueryItem.types (OR within) | `matchType('A', 'B')` |
| QueryItem.tags (AND within) | `.andKey('key', 'value')` chain |
| Tag-only QueryItem | `matchKey('key', 'value')` |
| Multiple QueryItems (OR) | Multiple `matchType()` / `matchKey()` calls |

### Tests

- **214 tests** (up from 174): +40 new tests covering key-only queries, multi-type queries, AND/OR combinations, appendCondition propagation, and error cases.

### Documentation

- README updated with new API examples throughout
- `docs/sqlite-queries.md`: New sections for key-only, key-only AND, multi-type queries. Decision logic expanded to all 8 condition variants.
- Landing page: Updated highlight section and code examples
- Issue #83: Full API documentation with all query patterns

---

## [0.8.0] - 2026-02-28

### Added

- **Exponential backoff with jitter** for PostgreSQL serialization retries. Default: 10 retries, 50ms base delay, full jitter. Configurable via `PostgresRetryOptions`.
  ```typescript
  new PostgresStorage(url, { maxRetries: 10, retryBaseMs: 50, retryJitter: true });
  ```
- **`--conflicts` flag** for benchmark scripts. Tests conflict detection overhead and concurrent writers (10 parallel writers, same/different keys).
- **Aggressive conflict benchmarks**: 50 iterations × 10 writers × 5 events per writer (~5,500 events per run).

### Fixed

- **PostgreSQL concurrent writers no longer crash** under high contention. Previously 3 retries without backoff caused failures with 10+ parallel writers.

## [0.7.0] - 2026-02-28

### Added

- **`store.all()`**: Read all events without specifying event types. Supports `.fromPosition()` and `.limit()` for pagination.
  ```typescript
  // All events, paginated
  const result = await store.all().fromPosition(lastSeen).limit(1000).read();
  
  // All events
  const result = await store.all().read();
  ```
- **`store.query()` on browser EventStore**: Was missing, now available for sql.js/in-memory usage.
- **174 tests** (up from 153).

## [0.6.0] - 2026-02-27

### Breaking Changes

- **Auto-reindex removed.** Config hash mismatch on startup now throws an error instead of silently reindexing. Run the reindex script before starting the application.

### Added

- **Reindex script** (`scripts/reindex.ts`): Production-safe batch-based reindex with live progress, crash recovery, and configurable batch size.
  ```bash
  npx tsx scripts/reindex.ts --config ./consistency.config.ts --db ./events.sqlite
  ```
- **`reindexBatch()` method** on all storage engines: cursor-based batching with `onProgress` callback and resume-from-crash support.
- **`--events` flag** for benchmark scripts: explicit named parameter for target event count.
- **`--config` flag** for benchmark and reindex scripts: load consistency config from external file.
- **`--db` / `--connection` flags** for benchmark scripts: custom database path.
- **Combined benchmark + reindex script** (`benchmark/bench-and-reindex.ts`): Runs the full workflow in one command.
- **Shared consistency config** (`benchmark/consistency.config.ts`): Single config file for benchmarks and reindex.
- **Minimal consistency config** (`benchmark/consistency.config.minimal.ts`): For testing reindex with different key configurations.
- **Benchmark + reindex workflow documentation** (`docs/benchmark-reindex-workflow.md`).
- **Multi-key AND queries in SQL docs** (`docs/sqlite-queries.md`): INTERSECT approach, MATERIALIZED variant, decision logic.

### Changed

- **Demo app overhauled**: Updated to current API (v0.5.0). Removed token-based endpoints, uses `appendCondition`. Fixed broken dependency (`@sbortz/event-store` -> `boundlessdb`).
- **Landing page**: "Auto-Reindex" renamed to "One-Command Reindex" with CLI output example.

### Reindex at Scale

| Events | Duration |
|---|---|
| 10k | < 1s |
| 100k | ~3s |
| 1M | ~13s |

## [0.5.0] - 2026-02-27

### Added

- **Multi-Key AND Queries**: Filter events that match ALL specified keys on the same event. Implements the DCB spec requirement for multi-tag QueryItems.
  ```typescript
  // Fluent API
  store.query()
    .matchType('StudentSubscribed')
    .withKey('course', 'cs101')
    .withKey('student', 'alice')  // AND: same event must have both keys
    .read();

  // Object API
  store.read({
    conditions: [{
      type: 'StudentSubscribed',
      keys: [
        { name: 'course', value: 'cs101' },
        { name: 'student', value: 'alice' }
      ]
    }]
  });
  ```
- **`.withKey(key, value)`** on QueryBuilder: adds an AND key to the last condition. Throws if called without a preceding `.matchType()` or `.matchTypeAndKey()`.
- **`MultiKeyConstrainedCondition` type**: `{ type, keys: [{ name, value }] }` for multi-key conditions.
- **`normalizeCondition()`**, **`hasKeys()`**, **`isMultiKeyCondition()`** exported as helpers.
- **AND vs OR** documentation in README.

### Changed

- **sql.js storage rewritten** to CTE-based query approach (was naive JOIN + OR). Now mirrors the SQLite/better-sqlite3 strategy.
- **Backward compatible**: `{ type, key, value }` is still accepted and normalized internally to `{ type, keys: [{ name: key, value }] }`.

### SQL Strategy

Multi-key conditions use **INTERSECT** within a CTE. Each key gets its own sub-select on `idx_key_position`; INTERSECT returns only positions with ALL keys:

```sql
SELECT position FROM event_keys WHERE key_name = 'course' AND key_value = 'cs101'
INTERSECT
SELECT position FROM event_keys WHERE key_name = 'student' AND key_value = 'alice'
```

Single-key conditions (1 key) skip INTERSECT and use the existing efficient path.

### Tests

- 140 tests (was 118), +22 new tests covering multi-key AND, mixed AND+OR, 3+ keys, backward compat, AppendCondition conflict detection, error cases.

## [0.4.0] - 2026-02-24

### Added

- **Atomic conflict detection**: `appendWithCondition()` performs conflict check and write in a single transaction. Enables safe multi-node deployments (e.g. Supabase Edge Functions).
- **PostgreSQL SERIALIZABLE isolation**: Concurrent appends with overlapping consistency keys are detected automatically. Auto-retry on serialization failure (max 3 attempts).
- **PostgreSQL 50M benchmark results** on landing page.

### Changed

- **Storage interface**: `append()` + `getEventsSince()` replaced by `appendWithCondition()`. Public API (`store.read()`, `store.append()`, `store.query()`) is unchanged.
- Conflict check logic moved from EventStore into Storage layer for atomicity.

### Performance

- **50M events (PostgreSQL 16, shuffled):**
  - Constrained (167 results): 3.73ms
  - Highly selective (10 results): 1.14ms
  - Mixed 2 types (334 results): 3.83ms
  - Full aggregate (2,004 results): 7.96ms
  - Write throughput: 3,797 evt/s (LUKS encrypted)

## [0.3.1] - 2026-02-24

### Performance

- **SQLite:** `INDEXED BY idx_key_position` forces keys-first query plan. Constrained queries up to 3,386x faster.
- **PostgreSQL:** Reversed join order (event_keys → events) with separate CTEs per key group for optimal index usage.
- **PostgreSQL:** Batch inserts — single INSERT for all events + single INSERT for all keys. Always 3 roundtrips per append() regardless of batch size.

### Benchmark results at 5M events

| Query | SQLite (disk) | PostgreSQL |
|---|---|---|
| Constrained (167 results) | 0.63ms | 2.97ms |
| Highly selective (10 results) | 0.07ms | 0.46ms |
| Full aggregate (2,004 results) | 7.22ms | 7.46ms |

Write throughput: SQLite 26,827 evt/s · PostgreSQL 6,950 evt/s

### Other

- Benchmark CLI with live progress, throughput, ETA, and p50/p99 percentiles
- Landing page: performance section with 5M benchmark results

## [0.3.0] - 2026-02-23

### Breaking Changes

#### Removed: Key-Only Queries

Key-only queries (`{ key, value }` without `type`) have been removed.

**Why?** The feature assumed that the same key name has consistent semantics and transforms across all event types. In practice, this isn't guaranteed:

```typescript
// Problem: Different transforms for the same key name
consistency: {
  CourseCreated: [{ key: 'course', path: '$.id' }],
  StudentSubscribed: [{ key: 'course', path: '$.courseId', transform: 'toLowerCase' }]
}

// Query { key: 'course', value: 'CS101' } would only match CourseCreated,
// because StudentSubscribed stores 'cs101' (lowercase).
// This is confusing and error-prone.
```

**Migration:** Replace key-only conditions with explicit type-based conditions:

```typescript
// Before
const result = await store.read({
  conditions: [{ key: 'course', value: 'cs101' }]
});

// After
const result = await store.read({
  conditions: [
    { type: 'CourseCreated', key: 'course', value: 'cs101' },
    { type: 'StudentSubscribed', key: 'course', value: 'cs101' },
    { type: 'StudentUnsubscribed', key: 'course', value: 'cs101' }
  ]
});
```

**Removed:**
- `KeyOnlyCondition` type
- `isKeyOnlyCondition()` type guard  
- `matchKey()` from QueryBuilder

## [0.2.0] - 2026-02-23

### Performance

#### Query Optimization with CTEs
- SQLite and PostgreSQL now use Common Table Expressions (CTEs) with UNION instead of OR clauses
- **~90% faster** for mixed queries (unconstrained + constrained + key-only)
- Each condition type uses optimal index independently
- Benchmarks available: `npm run benchmark` (SQLite) and `npm run benchmark:postgres` (PostgreSQL)

### Breaking Changes

#### Changed: AppendCondition now DCB Spec Compliant
- Renamed `conditions` → `failIfEventsMatch`
- Renamed `position` → `after` (now optional!)
- **Migration:**
  ```typescript
  // Before
  const condition = {
    position: 42n,
    conditions: [{ type: 'X', key: 'k', value: 'v' }]
  };
  
  // After (DCB spec compliant)
  const condition = {
    failIfEventsMatch: [{ type: 'X', key: 'k', value: 'v' }],
    after: 42n  // optional! if omitted, checks ALL events
  };
  ```
- See: https://dcb.events/specification/#append-condition

#### Removed: Token/Cryptographic Signing
- Removed `token.ts` and `token.browser.ts`
- Removed `secret` option from `EventStoreOptions`
- **Migration:** Use `appendCondition` directly (see below)

#### Removed: Decider Pattern Helpers
- Removed `src/decider.ts` with `Decider` type, `evolve()` and `decide()` helpers
- **Migration:** Use plain functions with standard `reduce`:
  ```typescript
  // Before
  const state = evolve(events, decider);
  const newEvents = decide(command, state, decider);
  
  // After
  const state = events.reduce(evolve, initialState);
  const newEvents = decide(command, state);
  ```

#### Changed: Token → AppendCondition
- `read()` now returns `appendCondition` as a plain object (not encoded token)
- `append()` accepts `AppendCondition` directly
- **Migration:**
  ```typescript
  // Before
  const { events, token } = await store.read({ conditions });
  await store.append(newEvents, token);
  
  // After  
  const { events, appendCondition } = await store.read({ conditions });
  await store.append(newEvents, appendCondition);
  ```

### Added

#### QueryResult Class
- `read()` returns a `QueryResult` with helper methods:
  - `isEmpty()`, `count`, `first()`, `last()`
  - `position`, `conditions`, `appendCondition`

#### Typed Events
- `Event<Type, Payload>` marker type for type-safe events
- `read<E>()` and `append<E>()` support generics

#### Union Types for QueryCondition
- `UnconstrainedCondition`: `{ type: 'X' }` — match all events of type
- `ConstrainedCondition`: `{ type: 'X', key: 'a', value: 'b' }` — match specific key
- Partial conditions like `{ type: 'X', key: 'a' }` are now TypeScript errors

#### Type Guard
- `isConstrainedCondition()` exported for storage implementations

#### Fluent Query API
- Chainable query builder: `store.query<E>()`
- Methods:
  - `matchType('X')` — all events of type X (unconstrained)
  - `matchTypeAndKey('X', 'k', 'v')` — events of type X where k=v (constrained)
  - `matchKey('k', 'v')` — ALL events where k=v, any type (key-only)
  - `fromPosition(n)`, `limit(n)`, `read()`
  ```typescript
  const result = await store.query<CourseEvent>()
    .matchType('CourseCreated')
    .matchTypeAndKey('StudentSubscribed', 'course', 'cs101')
    .matchKey('student', 'alice')  // all events for alice!
    .read();
  ```

#### Key-only Queries
- New `QueryCondition` type: `{ key, value }` (no type!)
- Query ALL events with a specific key, regardless of event type
- Use case: Aggregate queries ("all events for student alice")
  ```typescript
  // Get everything for a specific student
  const result = await store.query()
    .matchKey('student', 'alice')
    .read();
  // Returns: StudentEnrolled, LessonCompleted, CertificateIssued, etc.
  ```

#### AppendCondition Cases
Four patterns for consistency checks:
1. **Read → Append**: Use `result.appendCondition` from read
2. **Manual Position**: `{ failIfEventsMatch: [...], after: 42n }`
3. **Uniqueness Check**: `{ failIfEventsMatch: [...] }` (no `after` = check ALL)
4. **Blind Append**: Pass `null` (no consistency check)

### Changed

- Empty `conditions: []` now returns all events (was: error)
- `appendCondition` is a plain object: `{ position: bigint, conditions: QueryCondition[] }`

### Documentation

- Landing page redesigned with tabbed code examples
- README updated to use `decide` pattern
- Removed npm install section (package not yet published)

## [0.1.0] - 2026-02-20

### Added

- Initial release
- DCB-inspired Event Store with config-based consistency keys
- Storage backends: SQLite, PostgreSQL, sql.js (browser), In-Memory
- Auto-reindex on config change
- Conflict detection with delta
