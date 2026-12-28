# Storages

SQLite, PostgreSQL, the browser, memory, and one of your own.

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

If the database restarts or the network fails for a moment, what is running fails with an error, and the next call opens a new connection. A pool of your own needs a listener for this, otherwise `pg` ends the process: `pool.on('error', log)`.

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

## Multi-Node Safety

BoundlessDB supports concurrent access from multiple processes (e.g. [serverless functions](stacks.md#serverless-with-vercel-and-supabase), multiple server instances) when using PostgreSQL.

The conflict check and write happen **atomically in a single SERIALIZABLE transaction**. If PostgreSQL aborts it because of other activity in the database, the library retries automatically.

```typescript
// Two servers do this at the same time, for the same course. PostgreSQL ensures that only one of them stores its
// decision. The other one takes in what is new, and decides again.
await store.execute(subscribe('cs101', 'alice'));
```

**Key behavior:**
- Appends with **different keys** both succeed (no conflict)
- Appends with **overlapping keys**: one wins, the other gets a conflict. `execute()` then [decides again](decisions.md#handle-conflicts)
- Commands of several servers that are after the same thing **line up in the database** after the first conflicts, so nobody loses again and again. While they wait, each needs a connection, for that at most half of the pool is used
- Reads never wait

**What more servers do not give you:** a higher total of writes. All appends to one database **take turns** for the short moment of checking and writing, also if they are about different things. That is why positions become visible in order, and whoever remembers the last position and reads on from there misses nothing. Appends of one process that arrive at the same time share a turn, so with many clients much more fits through than with one. See [Benchmarks](operations.md#benchmarks). If that is not enough, and parts of your application never decide about each other, for example the customers of a platform, give each its own [`schema`](#your-own-pool-your-own-schema). Each has its own line then.

**No configuration needed** — atomic conflict detection is built into all storage engines.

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
# → ui/public/boundless.browser.js (~165 KB, plus the sql.js WASM file)
```

## A Storage of Your Own

Implement `EventStorage`. `onAppend`, `hasEvent`, `takeTurn`, `projections`, `subjectKeys` and `replaceData` are optional, the features that need them say so if they are missing.

What BoundlessDB relies on comes as a list of checks, for any test framework:

```typescript
import { storageChecks } from 'boundlessdb/testing';

for (const { name, run } of storageChecks) {
  it(name, () => run(async () => new MyStorage()));
}
```

The two that are easy to get wrong: the check for conflicts and the writing have to be one step, and positions have to become visible in order.
