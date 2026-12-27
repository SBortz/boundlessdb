# Subscriptions and Projections

Following the log, and read models that remember how far they are.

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

- **If `onEvents` fails,** the subscription ends, and its position still points before those events. The error goes to `onError`, or to whoever waits for `done`, otherwise to the console. `subscription.error` says it later, for example for a health check. Deliver at least once: after a restart you may see the last batch again, unless you store the position together with your result.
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

- **Exactly once:** state and position are stored in the same transaction, as JSON in the same database as the events. If `evolve` fails, nothing changes and the projection ends. As with a subscription, the error goes to `onError`, to `done` or to the console, and stays in `seats.error`. After the fix it goes on with the same event.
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
