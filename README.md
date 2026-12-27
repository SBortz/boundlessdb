# BoundlessDB

An event store library for TypeScript that implements the [DCB specification](https://dcb.events/specification/) (Dynamic Consistency Boundaries), requirement by requirement in [`test/dcb-spec.test.ts`](https://github.com/SBortz/boundlessdb/blob/main/test/dcb-spec.test.ts).

> *BoundlessDB* — because consistency boundaries should be dynamic, not fixed.

Its speciality: what connects an event to a course, a student or an order can be derived from the event data by configuration. So you can change your consistency boundaries later, for old events too, while the application runs.

**[Try it in your browser](https://boundlessdb.dev/demo.html)**, without installing anything.

## Quick Start

```bash
npm install boundlessdb
```

```typescript
import { createEventStore, SqliteStorage, type Event } from 'boundlessdb';

type CourseEvent =
  | Event<'CourseCreated', { courseId: string; capacity: number }>
  | Event<'StudentSubscribed', { courseId: string; studentId: string }>;

const store = createEventStore({
  storage: new SqliteStorage('./events.sqlite'),
  consistency: {
    eventTypes: {
      CourseCreated: { keys: [{ name: 'course', path: 'data.courseId' }] },
      StudentSubscribed: {
        keys: [
          { name: 'course', path: 'data.courseId' },
          { name: 'student', path: 'data.studentId' }
        ]
      }
    }
  }
});

await store.append([{ type: 'CourseCreated', data: { courseId: 'cs101', capacity: 30 } }], null);

// Read what matters for this decision, decide, append. If somebody else was faster, decide again.
await store.execute<CourseEvent, { capacity: number; enrolled: number }>({
  query: q => q.matchKeys({ course: 'cs101' }),
  init: () => ({ capacity: 0, enrolled: 0 }),
  evolve: (state, event) =>
    event.type === 'CourseCreated'
      ? { ...state, capacity: event.data.capacity }
      : { ...state, enrolled: state.enrolled + 1 },
  decide: state => {
    if (state.enrolled >= state.capacity) throw new Error('Course is full!');
    return [{ type: 'StudentSubscribed', data: { courseId: 'cs101', studentId: 'alice' } }];
  }
});
```

There are no streams. The query decides what belongs together: this one looks at a course, the next one at a student, and one that needs both asks for both.

## What It Can Do

| | |
|---|---|
| **[Making decisions](https://github.com/SBortz/boundlessdb/blob/main/docs/decisions.md)** | Read, decide, append. Conflicts, commands that arrive twice, snapshots, decisions that need several reads |
| **[Queries](https://github.com/SBortz/boundlessdb/blob/main/docs/queries.md)** | By type, key and tag, with AND and OR, typed |
| **[Keys and tags](https://github.com/SBortz/boundlessdb/blob/main/docs/keys.md)** | From the config or given with the event. Change the config and reindex while the application runs |
| **[Subscriptions and projections](https://github.com/SBortz/boundlessdb/blob/main/docs/live.md)** | Catch up, then live. Read models that survive a restart, exactly once per event |
| **[A log that lives for years](https://github.com/SBortz/boundlessdb/blob/main/docs/long-life.md)** | Older forms of events, and forgetting persons |
| **[Storages](https://github.com/SBortz/boundlessdb/blob/main/docs/storages.md)** | SQLite, PostgreSQL, the browser (sql.js), memory, or one of your own |
| **[Operations](https://github.com/SBortz/boundlessdb/blob/main/docs/operations.md)** | `npx boundlessdb info, reindex, check, export, import`, measuring, benchmarks |
| **[API reference](https://github.com/SBortz/boundlessdb/blob/main/docs/api.md)** | The functions in short |

BoundlessDB is a library and runs in your process. Durability, replication and backups come from SQLite or PostgreSQL. A server, a cluster or a query language of its own are not planned.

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

## Development

```bash
npm install
npm test                 # with POSTGRES_URL also against PostgreSQL
npm run build
npm run build:browser    # the bundle for the demo
```

How queries become SQL, and why they are fast: [How Queries Work Inside](https://github.com/SBortz/boundlessdb/blob/main/docs/sqlite-queries.md).

## Related
- [dcb.events](https://dcb.events) — Dynamic Consistency Boundaries
- [Giraflow](https://giraflow.dev) — Event Modeling visualization

---

Built with ❤️ for Event Sourcing
