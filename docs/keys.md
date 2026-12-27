# Keys and Tags

What connects events to the things they are about, and how to change that later.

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

## Tags

A key and a tag are the same thing: the key `course` with the value `cs101` is the tag `course:cs101`. There are two ways to get them on an event, and you can mix them:

```typescript
// 1. From the config: StudentSubscribed has the key course = data.courseId
// 2. With the event:
await store.append([{
  type: 'StudentSubscribed',
  data: { courseId: 'cs101' },
  tags: ['student:alice', 'vip']
}], appendCondition);

const { events } = await store.query().matchTags('course:cs101', 'student:alice').read();
events[0].tags;   // ['course:cs101', 'student:alice', 'vip']
```

The config is optional. Without it, `createEventStore({ storage })` works with the tags you give.

| | From the config | With the event |
|---|---|---|
| Change it later | Yes, for old events too, with a reindex | No, it is part of the event |
| Several applications write | All need the same config | Nothing to share |
| Data is encrypted or binary | Not possible | Works |
| Forgotten | Warning for unknown event types | Nobody notices |

A reindex keeps the tags given with the event and derives the others anew. Queries can also be written as in the specification:

```typescript
await store.read({ conditions: [{ types: ['StudentSubscribed'], tags: ['course:cs101'] }] });
```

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
