# BoundlessDB

A **DCB-inspired** event store library for TypeScript. Reading, conflict detection and append conditions work as in the [DCB specification](https://dcb.events/specification/). The difference: tags are not written with the event, they are derived from its data by configuration.

> *BoundlessDB* — because consistency boundaries should be dynamic, not fixed.

## Installation

```bash
npm install boundlessdb
```

## 🎉 Try it Live!

**[Interactive Browser Demo](https://boundlessdb.dev/demo.html)** — No installation required!

The entire event store runs client-side in your browser using WebAssembly SQLite.

## Features

- 🚀 **Works in Browser** — Full client-side event sourcing via sql.js (WASM)
- 🔑 **No Streams** — Events organized via configurable consistency keys
- ⚙️ **Config-based Key Extraction** — Events remain pure business data
- 🎟️ **AppendCondition** — Simple, transparent optimistic concurrency control
- ⚡ **Conflict Detection with Delta** — Get exactly what changed since your read
- 🔄 **Reindex** — Change your config, run one command, keys are rebuilt while the application runs
- 💾 **SQLite, PostgreSQL & In-Memory** — Multiple storage backends
- 📡 **Subscriptions** — Catch up, then live, with the same queries
- 📊 **Projections** — Read models that survive a restart, exactly once per event
- 🕊️ **Forgetting** — Personal data encrypted per person, unreadable after `forget()`
- 📦 **Embedded Library** — No separate server, runs in your process

## Quick Start

```typescript
import { createEventStore, SqliteStorage } from 'boundlessdb';

const store = createEventStore({
  storage: new SqliteStorage(':memory:'),
  consistency: {
    eventTypes: {
      CourseCreated: {
        keys: [{ name: 'course', path: 'data.courseId' }]
      },
      StudentSubscribed: {
        keys: [
          { name: 'course', path: 'data.courseId' },
          { name: 'student', path: 'data.studentId' }
        ]
      }
    }
  }
});
```

## How It Works

### 1️⃣ Event Appended
You append an event with business data:
```typescript
await store.append([{ 
  type: 'StudentSubscribed', 
  data: { courseId: 'cs101', studentId: 'alice' } 
}], result.appendCondition);
```

### 2️⃣ Keys Extracted
Your config tells BoundlessDB which fields are consistency keys:
```typescript
consistency: {
  eventTypes: {
    StudentSubscribed: {
      keys: [
        { name: 'course', path: 'data.courseId' },
        { name: 'student', path: 'data.studentId' }
      ]
    }
  }
}
// → Extracts: course='cs101', student='alice'
```

### 3️⃣ Index Updated
Keys are stored in a separate table, which is itself the index:
```
event_keys: [course, cs101, pos:1], [student, alice, pos:1]
```

### 4️⃣ Query by Keys
Find all events matching key conditions — no need to list event types:
```typescript
const result = await store.query()
  .matchKeys({ course: 'cs101' })
  .read();
// result.appendCondition captures: "I read all matching events up to position X"
```

## The DCB Pattern: Read → Decide → Write

```typescript
// 1️⃣ READ — Query by key and get an appendCondition
const { events, appendCondition } = await store.query<CourseEvent>()
  .matchKeys({ course: 'cs101' })
  .read();

// 2️⃣ DECIDE — Build state, run business logic
const state = events.reduce(evolve, initialState);
const newEvents = decide(command, state);

// 3️⃣ WRITE — Append with optimistic concurrency
const result = await store.append(newEvents, appendCondition);
```

### Define Your Functions

```typescript
const initialState = { enrolled: 0, capacity: 30 };

// evolve: (state, event) → new state
const evolve = (state, event) => {
  switch (event.type) {
    case 'StudentSubscribed':
      return { ...state, enrolled: state.enrolled + 1 };
    default:
      return state;
  }
};

// decide: (command, state) → events[]
const decide = (command, state) => {
  if (state.enrolled >= state.capacity) {
    throw new Error('Course is full!');
  }
  return [{ type: 'StudentSubscribed', data: command }];
};
```

### Handle Conflicts

```typescript
if (result.conflict) {
  // Someone else wrote while you were deciding
  console.log('Events since your read:', result.conflictingEvents);
  // Retry with result.appendCondition
} else {
  console.log('Success at position', result.position);
}
```

### All in One Call

`execute()` does all of this, including the retry:

```typescript
const result = await store.execute<CourseEvent, { enrolled: number }>({
  query: q => q.matchKeys({ course: 'cs101' }),
  init: () => ({ enrolled: 0 }),
  evolve: (state, event) =>
    event.type === 'StudentSubscribed' ? { enrolled: state.enrolled + 1 } : state,
  decide: state => {
    if (state.enrolled >= 30) throw new Error('Course is full!');
    return [{ type: 'StudentSubscribed', data: { courseId: 'cs101', studentId: 'alice' } }];
  }
});
```

After a conflict it does not read again: the conflict says which events are new, they go through `evolve`, and `decide` is called with the new state. After `maxAttempts` (default 10) it gives up with a `TooManyConflictsError`.

**Commands that may arrive twice.** Give the command an `id`, for example from the client. If it is executed again, nothing happens a second time, and the result has `duplicate: true`:

```typescript
await store.execute({ ...command, id: request.id });
```

For a plain `append()` you can give each event an `id`. Appending it again fails with a `DuplicateEventError`.

**Decisions with a long history.** With a snapshot only the events since the last one are read:

```typescript
await store.execute({ ...command, snapshot: { name: 'course', key: 'cs101', every: 100 } });
```

A snapshot only saves reading. The append condition covers the same events as without it. Raise its `version` when `query`, `init` or `evolve` change. The state has to survive JSON.

## Fluent Query API

Build queries with a chainable API:

```typescript
// Key-only: everything about course cs101 (any event type!)
const { events, appendCondition } = await store.query<CourseEvent>()
  .matchKeys({ course: 'cs101' })
  .read();

// Multi-key AND: Alice's enrollment in cs101
const enrollment = await store.query<CourseEvent>()
  .matchKeys({ course: 'cs101', student: 'alice' })
  .read();

// Multi-type + key: course lifecycle events for cs101 (OR between types)
const lifecycle = await store.query<CourseEvent>()
  .matchTypeAndKeys('CourseCreated', { course: 'cs101' })
  .matchTypeAndKeys('CourseCancelled', { course: 'cs101' })
  .read();

// Type + key
const enrollments = await store.query<CourseEvent>()
  .matchTypeAndKeys('StudentSubscribed', { course: 'cs101' })
  .fromPosition(100n)
  .limit(50)
  .read();
```

### Methods

| Method | Description |
|--------|-------------|
| `matchKeys({ key: value, ... })` | Match events by key(s), any type. Keys within = AND. Each call = new condition (OR). |
| `matchType(...types)` | Match events of one or more types. Each call = new condition (OR). |
| `matchTypeAndKeys(type, { key: value, ... })` | Match events by type and key(s). Keys within = AND. Each call = new condition (OR). |
| `fromPosition(bigint)` | Start reading after this position |
| `limit(number)` | Limit number of results |
| `backwards()` | Newest first. With `fromPosition()`, continues before that position |
| `read()` | Execute query, returns `QueryResult` |
| `stream(options?)` | Go through any number of events, see [Streams and Subscriptions](#streams-and-subscriptions) |
| `subscribe(options)` | Read what is there, then receive new events |

**Rules:**
- Each top-level call (`matchKeys()`, `matchType()`, `matchTypeAndKeys()`) starts a **new condition** (OR between conditions)
- Keys within a single call's object are **AND** — the same event must match all

## AppendCondition

The `AppendCondition` controls optimistic concurrency. It follows the [DCB specification](https://dcb.events/specification/#append-condition):

```typescript
interface AppendCondition {
  failIfEventsMatch: QueryCondition[];  // What constitutes a conflict?
  after?: bigint;                        // From which position to check? (optional)
}
```

### Case 1: Read → Append (Standard Flow)

```typescript
const result = await store.query()
  .matchKeys({ course: 'cs101' })
  .read();

// appendCondition = { failIfEventsMatch: [...], after: <last_position> }
await store.append(newEvents, result.appendCondition);
```

**Checks:** Were there NEW events (after my read) that match my query?
- ✅ No conflict if nothing new was written
- ❌ Conflict if someone else wrote matching events

### Case 2: Manual with Position

```typescript
await store.append(newEvents, {
  failIfEventsMatch: [{ type: 'StudentSubscribed', key: 'course', value: 'cs101' }],
  after: 42n
});
```

**Checks:** Events AFTER position 42 only.
**Use case:** Custom retry logic, or when you know the position.

### Case 3: Check ALL Events (Uniqueness)

```typescript
await store.append(newEvents, {
  failIfEventsMatch: [{ type: 'UserCreated', key: 'username', value: 'alice' }]
  // no 'after' → checks from position 0
});
```

**Checks:** ALL events from the beginning.
**Use case:** Uniqueness checks without reading first.
- ❌ Fails if ANY matching event exists
- "Username 'alice' must not exist yet"

### Case 4: No Check (Blind Append)

```typescript
await store.append(newEvents, null);
```

**Checks:** Nothing.
**Use case:** First write, or events where conflicts don't matter.

### Case 5: Several Reads, One Decision

```typescript
const cart = await store.query().matchKeys({ cart: 'cart-42' }).read();
const stock = await store.query().matchKeys({ product: 'shoe-xl' }).read();

await store.append(newEvents, cart.appendCondition.mergeWith(stock.appendCondition));
```

**Checks:** Each query from the position of its own read. An event for the cart that was appended between the two reads is a conflict.

### Summary

| Case | `after` | Checks |
|------|---------|--------|
| Read → Append | From read position | Events AFTER read |
| Manual | Explicit position | Events AFTER position |
| Uniqueness | Omitted | ALL events |
| Merged | From each read position | Events AFTER the read they belong to |
| Blind | `null` condition | Nothing |

## Streams and Subscriptions

`read()` returns everything at once. For many events, go through them one by one:

```typescript
for await (const event of store.query().matchType('OrderPlaced').stream()) {
  // reads 1000 at a time, ends at the last event the store had at the beginning
}
```

To stay up to date, subscribe. The same query first catches up, then receives new events as they are appended:

```typescript
const subscription = store.query<CourseEvent>()
  .matchKeys({ course: 'cs101' })
  .fromPosition(remembered)               // optional
  .subscribe({
    onEvents: async (events, position) => {
      // in order, never twice at the same time
    },
    onCaughtUp: position => {
      // everything read for now: draw, or remember the position
    }
  });

subscription.position;                    // everything up to here is handled
await subscription.stop();
await subscription.done;                  // rejects if onEvents failed
```

You do not have to read the log again and again: remember the position, and continue after it. The position also moves when nothing matched.

- **If `onEvents` fails,** the subscription ends, and its position still points before those events. Deliver at least once: after a restart you may see the last batch again, unless you store the position together with your result.
- **If the database is not reachable,** it tries again by itself.

| Storage | Learns of new events |
|---|---|
| `InMemoryStorage`, `SqlJsStorage` | at once |
| `SqliteStorage` | at once in the same process, from other processes within `pollInterval` (1 second) |
| `PostgresStorage` | at once from all processes (`LISTEN/NOTIFY`, one extra connection). Behind a transaction pooler like PgBouncer within `pollInterval` |

## Projections

A projection is a read model that remembers how far it is. After a restart it only looks at new events.

```typescript
const seats = store.projection<CourseEvent, { taken: number }>({
  name: 'seats',
  query: q => q.matchType('StudentSubscribed', 'StudentUnsubscribed'),
  key: event => event.data.courseId,           // one state per course, leave it out for a single one
  init: () => ({ taken: 0 }),
  evolve: (state, event) => ({
    taken: state.taken + (event.type === 'StudentSubscribed' ? 1 : -1)
  })
}).start();

const result = await store.append(events, appendCondition);
if (!result.conflict) await seats.waitFor(result.position);   // read your own writes

await seats.get('cs101');     // { taken: 12 }
await seats.getAll();         // Map by course
```

- **Exactly once:** state and position are stored in the same transaction, as JSON in the same database as the events. If `evolve` fails, nothing changes and `done` rejects.
- **Several processes** can start the same projection. Whoever comes first writes, the others notice it and go on from there. Reading works everywhere, also without `start()`.
- **Changed the logic?** Raise `version`. The projection is built again next to the old one, which old processes can still read. Afterwards: `store.removeProjection('seats', { below: 2 })`.
- Return `undefined` from `evolve` to remove a state.

For your own tables, write with the given transaction instead. What you write and the position change together or not at all:

```typescript
store.projection<OrderEvent, PoolClient>({
  name: 'order-list',
  query: q => q.matchType('OrderPlaced'),
  handle: async (events, tx) => {
    for (const e of events) await tx.query('INSERT INTO orders ...', [e.data.orderId]);
  }
}).start();
```

`tx` is a `PoolClient` of `pg`, or the `Database` of better-sqlite3 or sql.js. With SQLite `handle` has to be synchronous.

## Query Across Multiple Dimensions

Traditional streams give you ONE boundary. DCB lets you query ANY combination:

```typescript
// Key-only: "Everything about course cs101"
store.query().matchKeys({ course: 'cs101' }).read()

// Multi-key AND: "Alice's enrollment in cs101"
store.query()
  .matchKeys({ course: 'cs101', student: 'alice' })
  .read()

// Multi-type + key: "Course lifecycle events for cs101"
store.query()
  .matchTypeAndKeys('CourseCreated', { course: 'cs101' })
  .matchTypeAndKeys('CourseCancelled', { course: 'cs101' })
  .read()

// OR: "All cancellations OR everything about Alice"
store.query()
  .matchType('CourseCancelled')            // condition 1
  .matchKeys({ student: 'alice' })         // condition 2 (OR)
  .read()
```

### AND vs OR

- **Keys within a single call** = **AND** — keys passed in `matchKeys({})` / `matchTypeAndKeys()` must all match the same event
- **Multiple top-level calls** = **OR** — each call starts a new condition (events matching either)

```typescript
// AND: Events where course='cs101' AND student='alice' (same event)
store.query()
  .matchKeys({ course: 'cs101', student: 'alice' })
  .read();

// OR: Events where course='cs101' OR student='alice' (different events)
store.query()
  .matchKeys({ course: 'cs101' })
  .matchKeys({ student: 'alice' })
  .read();
```

## Config-based Key Extraction

Keys are extracted from event payloads via configuration — events stay pure:

```typescript
const consistency = {
  eventTypes: {
    OrderPlaced: {
      keys: [
        { name: 'order', path: 'data.orderId' },
        { name: 'customer', path: 'data.customer.id' },
        { name: 'month', path: 'data.timestamp', transform: 'MONTH' }
      ]
    }
  }
};
```

### Key Options

| Option | Description |
|--------|-------------|
| `name` | Key name for queries |
| `path` | Dot-notation path in event (e.g., `data.customer.id`). Lists give one key per entry (see below). Several paths: the first one with a value counts |
| `transform` | Transform the extracted value (see below) |
| `nullHandling` | `error` (default), `skip`, `default` |
| `defaultValue` | Value when `nullHandling: 'default'` |

### Lists

A path that ends in a list, or leads through one, gives one key per entry:

```typescript
OrderPlaced: { keys: [{ name: 'sku', path: 'data.items.sku' }] }

// Event: { type: 'OrderPlaced', data: { items: [{ sku: 'bun' }, { sku: 'patty' }] } }
// Extracted keys: sku="bun", sku="patty"
```

The event is found by each of them. An empty list gives no key.

### Transforms

Transforms modify the extracted value before indexing:

| Transform | Input | Output | Use Case |
|-----------|-------|--------|----------|
| `LOWER` | `"Alice@Email.COM"` | `"alice@email.com"` | Case-insensitive matching |
| `UPPER` | `"alice"` | `"ALICE"` | Normalized codes |
| `MONTH` | `"2026-02-20T14:30:00Z"` | `"2026-02"` | Monthly partitioning |
| `YEAR` | `"2026-02-20T14:30:00Z"` | `"2026"` | Yearly aggregation |
| `DATE` | `"2026-02-20T14:30:00Z"` | `"2026-02-20"` | Daily partitioning |

**Example: Time-based partitioning**

```typescript
const consistency = {
  eventTypes: {
    OrderPlaced: {
      keys: [
        { name: 'order', path: 'data.orderId' },
        { name: 'month', path: 'data.placedAt', transform: 'MONTH' }
      ]
    }
  }
};

// Event: { type: 'OrderPlaced', data: { orderId: 'ORD-123', placedAt: '2026-02-20T14:30:00Z' } }
// Extracted keys: order="ORD-123", month="2026-02"

// Query all orders from February 2026:
const { events } = await store.query()
  .matchTypeAndKeys('OrderPlaced', { month: '2026-02' })
  .read();
```

This is great for **Close the Books** patterns — query all events in a time period efficiently!

## Older Events

Events stay as they were written, but your application goes on. Two things help:

**`upcast`** brings the data of older events into the current form when they are read. Everything downstream only knows the current form:

```typescript
const store = createEventStore({
  storage,
  consistency,
  upcast: {
    PersonRegistered: data =>
      'name' in data ? { personId: data.personId, last: data.name } : data
  }
});
```

**Several paths for a key**, if older events have it elsewhere. The first one with a value counts:

```typescript
{ name: 'customer', path: ['data.customer.id', 'data.customerId'] }
```

Keys come from what is stored, not from what `upcast` returns. So this belongs in the config, and needs a reindex.

## Personal Data

A log that never changes, and a person who wants to be forgotten: both are possible, if personal data is encrypted with a key per person.

```typescript
const store = createEventStore({
  storage,
  consistency,
  personalData: {
    // Whose data it is, and what to encrypt. With "?" if a field may be missing
    PersonRegistered: { subject: 'data.personId', fields: ['data.name', 'data.address', 'data.phone?'] }
  }
});

await store.append([{ type: 'PersonRegistered', data: { personId: 'p1', name: 'Alice', address: '...' } }], null);
// In the database: { personId: 'p1', name: { $encrypted: '...', key: '...', subject: 'p1' }, ... }
// Through the store: as you wrote it

await store.forget('p1');
// From now on: { personId: 'p1', name: null, address: null }
```

What happened stays, counts and sums still fit, only nobody can read whose it was.

**The keys** take care of themselves. With the first event of a person the store creates a random key and keeps it in the table `boundless_subject_keys` of the same database, one per person. Reading loads it from there, `forget()` deletes it. Whoever comes back gets a new key, and the old data stays unreadable. To keep the keys elsewhere, for example so that they are not in the backups of the events, give the store `subjectKeys`:

```typescript
createEventStore({
  storage,
  consistency,
  personalData,
  subjectKeys: {
    load: subjects => vault.getMany(subjects),                 // Map of subject → { id, key }
    create: (subject, key) => vault.putIfAbsent(subject, key), // returns the key that counts
    remove: subject => vault.delete(subject)
  }
});
```

**Changing the rules.** They only decide what is encrypted when an event is written. Reading does not need them: an encrypted value says itself whose it is. So you can change them at any time, and nothing becomes unreadable. But events that are already stored stay as they are:

```typescript
const { unencrypted } = await store.forget('p1');
// Not 0? Then that many events of p1 are still readable, from before there was a rule for a field.

await store.encryptPersonalData();   // encrypts them, for everybody
await store.forget('p1');
```

`encryptPersonalData()` is the only thing that changes stored events, so it only happens when you call it, or `npx boundlessdb encrypt --config ./personal-data.ts --db ./events.sqlite`. The application can keep running. Start all processes with the new rules first. The readable data can stay in unused parts of the database files until you run `VACUUM` (SQLite) or `VACUUM FULL events` (PostgreSQL), and in old backups.

What else you should know:

- **The subject stays readable.** Use a meaningless id, not an email address. Fields that are keys of the consistency config cannot be encrypted, the store refuses that.
- **Projections and snapshots** that contain personal data have to be built again after `forget()`, see `version`. The same goes for your own tables.
- **Backups** contain the keys as well, unless you keep them elsewhere. Forgetting is complete when the last backup with the key is gone.
- **How long `forget()` takes:** if the subject is also a key in the consistency config, it looks only at the events of this person. Otherwise it goes through all events of the types with rules.

AES-256-GCM, with what Node.js and browsers have built in. This is a tool for data protection, not legal advice.

## Reindex on Config Change

The consistency config is hashed and stored in the database. When you change your config (add/remove keys, change paths or transforms), the key index must be rebuilt.

**On startup, BoundlessDB detects config changes:**

```
stored_hash:  "a1b2c3..."  (from last run)
current_hash: "x9y8z7..."  (from your config)

→ Error: Config hash mismatch. Run the reindex script before starting the application.
```

This is intentional — reindexing millions of events should be an explicit step, not a surprise on startup.

SQLite throws in the `EventStore` constructor. PostgreSQL and sql.js answer asynchronously, so there the first `read()` or `append()` fails with the same `ConfigMismatchError`.

**Event types missing in the config** are stored without keys: `matchKeys()` and conflict checks by key never see them. BoundlessDB logs a warning once per type. If a type has no keys on purpose, declare it with `keys: []`. Like any config change, that needs one reindex run.

### Reindex

Run it as part of your deployment, before the new version starts (like a database migration):

```bash
npx boundlessdb reindex --config ./consistency.config.ts --db ./events.sqlite
npx boundlessdb reindex --config ./consistency.config.ts --connection postgresql://user:pass@localhost/db
```

The `--config` file is `.json`, or default-exports a `ConsistencyConfig` (see `benchmark/consistency.config.ts` for an example). Node.js reads `.ts` files since 22.18.

- **Checks the hash first** — if unchanged, exits immediately ("No reindex needed"), so it is safe to run on every deploy
- **The application can keep running meanwhile.** The new index is built next to the current one, and replaces it at the end in one short transaction
- **Processes in batches** (`--batch-size`, default 10,000), and continues where it stopped after a crash

From the switch on the old config is refused: a process that still uses it gets a `ConfigMismatchError` from its next `append()` and from its subscriptions, and nothing wrong is written.

### Programmatic Reindex

The same from your own code:

```typescript
import { hashConfig, KeyExtractor, SqliteStorage } from 'boundlessdb';

const storage = new SqliteStorage('./events.sqlite');
const extractor = new KeyExtractor(consistency);

await storage.reindex(event => extractor.extract(event), {
  batchSize: 10_000,
  configHash: hashConfig(consistency),  // stored with the switch, the store now accepts the new config
  onProgress: (done, total) => {
    console.log(`${done}/${total}`);
  }
});
```

## Command Line

```bash
npx boundlessdb info    --db ./events.sqlite --config ./consistency.json   # number of events, config, projections
npx boundlessdb check   --db ./events.sqlite --config ./consistency.json   # does the key index fit the events?
npx boundlessdb encrypt --db ./events.sqlite --config ./personal-data.ts  # personal data from before there was a rule
npx boundlessdb export  --db ./events.sqlite --file events.jsonl           # one event per line, as JSON
npx boundlessdb import  --connection postgresql://localhost/db --config ./consistency.json --file events.jsonl
npx boundlessdb reindex ...                                                # see above
```

Export and import also move a store from SQLite to PostgreSQL or back. Ids, timestamps and metadata stay the same, positions are given anew.

## Browser Usage

BoundlessDB works **entirely in the browser** with no server required:

```html
<script type="module">
  import { createEventStore, SqlJsStorage } from './boundless.browser.js';

  const store = createEventStore({
    storage: new SqlJsStorage(),
    consistency: {
      eventTypes: {
        TodoAdded: { keys: [{ name: 'list', path: 'data.listId' }] }
      }
    }
  });

  // Everything runs client-side!
</script>
```

### Build Browser Bundle

```bash
npm run build:browser
# → ui/public/boundless.browser.js (~125 KB, plus the sql.js WASM file)
```

## Multi-Node Safety

BoundlessDB supports concurrent access from multiple processes (e.g. Supabase Edge Functions, multiple server instances) when using PostgreSQL.

The conflict check and write happen **atomically in a single SERIALIZABLE transaction**. If PostgreSQL aborts it because of other activity in the database, the library retries automatically.

```typescript
// Edge Function A and B run simultaneously:
// Both read, both decide, both try to append.
// PostgreSQL ensures only one succeeds — the other gets a conflict result.

const result = await store.append(newEvents, appendCondition);
if (result.conflict) {
  // Retry with fresh state
}
```

**Key behavior:**
- Appends with **different keys** both succeed (no conflict)
- Appends with **overlapping keys**: one wins, the other gets a conflict
- Appends **take turns** for the short moment of checking and writing. So positions become visible in order, and whoever remembers the last position and reads on from there misses nothing
- Reads never wait

**No configuration needed** — atomic conflict detection is built into all storage engines.

## Storage Backends

| Backend | Environment | Persistence |
|---------|-------------|-------------|
| `SqliteStorage` | Node.js | File or `:memory:` |
| `SqlJsStorage` | Browser | In-memory (WASM) |
| `PostgresStorage` | Node.js | PostgreSQL database |
| `InMemoryStorage` | Any | None (testing) |

### PostgreSQL Storage

For production deployments with PostgreSQL:

```typescript
import { createEventStore, PostgresStorage } from 'boundlessdb';

const storage = new PostgresStorage('postgresql://user:pass@localhost/mydb');
await storage.init();  // Required: creates tables if they don't exist

const store = createEventStore({
  storage,
  consistency: { /* ... */ }
});
```

**Note:** PostgreSQL support uses the `pg` package. npm installs it along as an optional dependency, so there is nothing to do unless you install with `--omit=optional`.

#### Your own pool, your own schema

```typescript
new PostgresStorage(pool);                                        // a Pool of your application, close() leaves it open
new PostgresStorage('postgresql://...', { schema: 'my_events' }); // tables in this schema, created by init()
```

#### Append together with other changes

Give `append()` an open transaction, and events are stored together with whatever else you write in it, or not at all:

```typescript
const tx = await pool.connect();
try {
  await tx.query('BEGIN');
  await tx.query('INSERT INTO invoices ...');
  const result = await store.append(events, appendCondition, { tx });
  await tx.query(result.conflict ? 'ROLLBACK' : 'COMMIT');
} catch (error) {
  await tx.query('ROLLBACK');
  throw error;
} finally {
  tx.release();
}
```

It has to be a normal `READ COMMITTED` transaction. All other appends wait until you commit, so append as late as possible.

## Measuring

```typescript
const store = createEventStore({
  storage,
  consistency,
  onOperation: ({ kind, durationMs, events, conflict, error }) => {
    histogram.record(durationMs, { kind, conflict });   // e.g. OpenTelemetry
  }
});
```

Called after every `read()` and `append()`. PostgreSQL retries are reported by `new PostgresStorage(url, { onRetry })`.

## Typed Events

Define type-safe events using the `Event` marker type:

```typescript
import { Event, EventStore } from 'boundlessdb';

// Define your events
type ProductItemAdded = Event<'ProductItemAdded', {
  cartId: string;
  productId: string;
  quantity: number;
}>;

type ProductItemRemoved = Event<'ProductItemRemoved', {
  cartId: string;
  productId: string;
}>;

// Create a union type for all cart events
type CartEvents = ProductItemAdded | ProductItemRemoved;

// Read with type safety
const result = await store.query<CartEvents>()
  .matchKeys({ cart: 'cart-123' })
  .read();

// TypeScript knows the event types!
for (const event of result.events) {
  if (event.type === 'ProductItemAdded') {
    console.log(event.data.quantity);  // ✅ typed as number
  }
}
```

## Query Conditions

The fluent query builder is the recommended API. For advanced use, conditions can also be passed directly to `store.read()`:

```typescript
// Key-only: events with key, regardless of type
{ keys: [{ name: 'course', value: 'cs101' }] }

// Type-only: all events of type
{ type: 'CourseCreated' }

// Type + single key
{ type: 'ProductItemAdded', key: 'cart', value: 'cart-123' }

// Type + multi-key AND
{ type: 'StudentSubscribed', keys: [
  { name: 'course', value: 'cs101' },
  { name: 'student', value: 'alice' }
]}

// Multi-type
{ types: ['CourseCreated', 'CourseCancelled'] }

// Multi-type + keys
{ types: ['CourseCreated', 'CourseCancelled'], keys: [{ name: 'course', value: 'cs101' }] }
```

### All Events

```typescript
// Get ALL events (useful for admin/debug/export)
const result = await store.all().read();
```

## API Reference

### `createEventStore(options)`

```typescript
const store = createEventStore({
  storage: SqliteStorage | SqlJsStorage | PostgresStorage | InMemoryStorage,
  consistency: ConsistencyConfig,  // Which keys to derive from which events
});
```

### `store.query<E>()`

Fluent query builder:

```typescript
const result = await store.query<CourseEvent>()
  .matchKeys({ course: 'cs101' })                          // key-only (any event type)
  .read();

const result = await store.query<CourseEvent>()
  .matchTypeAndKeys('CourseCreated', { course: 'cs101' })  // type + key
  .matchTypeAndKeys('CourseCancelled', { course: 'cs101' }) // OR type + key
  .fromPosition(100n)                                       // start from position
  .limit(50)                                                // limit results
  .read();                                                  // execute, returns QueryResult
```

| Method | Description |
|--------|-------------|
| `matchKeys({ key: value, ... })` | Match events by key(s), any type. Keys within = AND. Each call = new condition (OR). |
| `matchType(...types)` | Match events of type(s). Each call = new condition (OR). |
| `matchTypeAndKeys(type, { key: value, ... })` | Match events by type and key(s). Keys within = AND. Each call = new condition (OR). |
| `fromPosition(bigint)` | Start reading after this position |
| `limit(number)` | Limit number of results |
| `backwards()` | Newest first. With `fromPosition()`, continues before that position |
| `read()` | Execute query, returns `QueryResult` |
| `stream(options?)` | Go through any number of events, see [Streams and Subscriptions](#streams-and-subscriptions) |
| `subscribe(options)` | Read what is there, then receive new events |

### `store.read<E>(query)`

```typescript
const result = await store.read<CartEvents>({
  conditions: [
    { type: string }                                            // unconstrained
    | { type: string, key: string, value: string }              // single key
    | { type: string, keys: { name: string, value: string }[] } // multi-key AND
  ],
  fromPosition?: bigint,
  limit?: number,
});

result.events           // StoredEvent<E>[]
result.position         // bigint
result.conditions       // QueryCondition[]
result.appendCondition  // AppendCondition (for store.append)
result.count            // number
result.isEmpty()        // boolean
result.first()          // StoredEvent<E> | undefined
result.last()           // StoredEvent<E> | undefined
```

### `store.append<E>(events, condition)`

```typescript
// With appendCondition from read()
const readResult = await store.read<CartEvents>({ conditions });
const result = await store.append<CartEvents>([newEvent], readResult.appendCondition);

// With manual AppendCondition
const result = await store.append<CartEvents>([newEvent], {
  failIfEventsMatch: [{ type: 'UserCreated', key: 'username', value: 'alice' }],
  after: 42n  // optional
});

// Without consistency check
const result = await store.append<CartEvents>([newEvent], null);

// Result handling
if (result.conflict) {
  result.conflictingEvents;  // StoredEvent<E>[] - what changed since your read
  result.appendCondition;    // Fresh condition for retry
} else {
  result.position;           // Position of last appended event
  result.appendCondition;    // Condition for next operation
}
```

## Benchmarks

Run benchmarks against SQLite or PostgreSQL:

```bash
# SQLite (in-memory)
npx tsx benchmark/sqlite-query.ts --events 1m

# SQLite (on-disk, shuffled by default)
npx tsx benchmark/sqlite-query.ts --events 1m --disk

# PostgreSQL
npx tsx benchmark/postgres-query.ts --events 1m
```

### Custom Config

Benchmarks and reindex share the same config file format:

```bash
# Run benchmark with custom config
npx tsx benchmark/sqlite-query.ts --events 1m --disk --config ./my-config.ts

# Two configs are included:
#   benchmark/consistency.config.ts          — full (course + student + lesson keys)
#   benchmark/consistency.config.minimal.ts  — minimal (course key only)
```

### Switching Configs Requires Reindex

Changing the consistency config changes the key index. BoundlessDB enforces this:

```bash
# 1. Benchmark with full config
npx tsx benchmark/sqlite-query.ts --events 1m --disk

# 2. Switch to minimal config → reindex first!
npx tsx scripts/reindex.ts --config ./benchmark/consistency.config.minimal.ts \
  --db ./benchmark/boundless-bench.sqlite

# 3. Benchmark with minimal config
npx tsx benchmark/sqlite-query.ts --events 1m --disk \
  --config ./benchmark/consistency.config.minimal.ts

# 4. Switch back → reindex again
npx tsx scripts/reindex.ts --config ./benchmark/consistency.config.ts \
  --db ./benchmark/boundless-bench.sqlite
```

Skipping the reindex step will throw an error — just like in production.

For a detailed walkthrough of how config changes affect the key index, see [docs/benchmark-reindex-workflow.md](docs/benchmark-reindex-workflow.md).

## Development

```bash
npm install
npm test
npm run build
npm run build:browser
```

For detailed SQL query plans and optimization notes, see [docs/sqlite-queries.md](docs/sqlite-queries.md).

## Related

- [dcb.events](https://dcb.events) — Dynamic Consistency Boundaries
- [Giraflow](https://giraflow.dev) — Event Modeling visualization

---

Built with ❤️ for Event Sourcing
