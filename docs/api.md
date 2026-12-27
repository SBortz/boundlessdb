# API Reference

Everything in short. The comments in the code say more, and your editor shows them.

## Store

```typescript
const store = createEventStore(options);
```

| Option | |
|---|---|
| `storage` | `SqliteStorage`, `PostgresStorage`, `SqlJsStorage`, `InMemoryStorage` or [one of your own](storages.md#a-storage-of-your-own) |
| `consistency` | Which keys to derive from which events, see [Keys and Tags](keys.md). Optional |
| `upcast` | Brings older events into the current form, see [Older Events](long-life.md#older-events) |
| `personalData`, `subjectKeys` | What to encrypt, and where the keys are, see [Personal Data](long-life.md#personal-data) |
| `onOperation` | Called after every read and append, see [Measuring](operations.md#measuring) |

| Method | |
|---|---|
| `query<E>()` | [Build a query](queries.md#fluent-query-api), then `.read()`, `.stream()` or `.subscribe()` |
| `all<E>()` | The same for all events |
| `append(events, condition, options?)` | [Append](decisions.md#appendcondition). `condition` is `null` for no check. `options.tx`: [your own transaction](storages.md#append-together-with-other-changes) |
| `execute(command, options?)` | [Read, decide, append, retry](decisions.md#all-in-one-call) |
| `projection(definition)` | [A read model that remembers its position](live.md#projections) |
| `removeProjection(name, { below? })` | Forget a projection or its older versions |
| `removeSnapshots(name, { below? })` | The same for snapshots of commands |
| `forget(subject)` | Make the [personal data](long-life.md#personal-data) of a person unreadable. Returns `{ unencrypted }` |
| `encryptPersonalData(options?)` | Encrypt personal data in events from before there was a rule for it |
| `read(query)`, `stream(query)`, `subscribe(query, options)` | With a query as plain data, see [Query Conditions](queries.md#query-conditions) |
| `close()` | Stops projections and subscriptions, waits for running handlers, closes the storage |

## Query

| Method | |
|---|---|
| `matchKeys({ key: value })` | Events with all these keys, any type |
| `matchType(...types)` | Events of one of the types |
| `matchTypeAndKeys(type or types, { key: value })` | One of the types and all keys |
| `matchTags(...tags)` | Events with all these tags |
| `matchTypeAndTags(type or types, ...tags)` | One of the types and all tags |
| `fromPosition(position)` | Start after this position |
| `limit(count)` | Not more than this |
| `backwards()` | Newest first |

Each `match…` is one more condition. An event has to match one of them.

## Events

```typescript
// To append
{ type, data, metadata?, tags?, id? }

// When read
{ id, type, data, metadata, tags, timestamp, position }
```

## Results

```typescript
const result = await store.query<CourseEvent>().matchKeys({ course: 'cs101' }).read();
result.events;            // StoredEvent[]
result.appendCondition;   // for append()
result.position;          // bigint
result.count;             // also isEmpty(), first(), last()

const appended = await store.append(events, result.appendCondition);
if (appended.conflict) {
  appended.conflictingEvents;   // what is new since your read
} else {
  appended.position;            // of the last event
}
appended.appendCondition;       // for the next append, in both cases
```

## Errors

| | |
|---|---|
| `ConfigMismatchError` | The key index belongs to another config. [Reindex](keys.md#reindex) |
| `DuplicateEventError` | An event with this `id` is already stored |
| `TooManyConflictsError` | `execute()` gave up |
| `SchemaVersionError` | The database was used with a newer version of BoundlessDB |
| `KeyExtractionError` | An event has no value where the config expects a key, see `nullHandling` |

A conflict is not an error, but a normal result of `append()`.

## Entry Points

| Import | |
|---|---|
| `boundlessdb` | Node.js |
| `boundlessdb/browser` | Without SQLite and PostgreSQL for Node.js |
| `boundlessdb/testing` | [Checks for storages of your own](storages.md#a-storage-of-your-own) |
