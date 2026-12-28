# BoundlessDB

<img src="https://raw.githubusercontent.com/SBortz/boundlessdb/main/ui/public/images/art-band.webp" alt="One picture in two halves: patches like the coat of a giraffe, and shapes that lie freely around several dots" width="100%">

A **DCB-inspired** event store library for TypeScript. Reading, conflict detection and append conditions work as in the [DCB specification](https://dcb.events/specification/). The difference: tags are not written with the event, they are derived from its data by configuration.

> *BoundlessDB* — because consistency boundaries should be dynamic, not fixed.

What connects an event to a course, a student or an order comes from this configuration. So you can change your consistency boundaries later, for old events too, while the application runs.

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

// A command: read what matters for this decision, decide, append. If somebody else was faster, decide again.
await store.execute<CourseEvent, boolean>({
  query: q => q.matchTypeAndKeys('CourseCreated', { course: 'cs101' }),
  init: () => false,
  evolve: () => true,
  decide: exists =>
    exists ? [] : [{ type: 'CourseCreated', data: { courseId: 'cs101', capacity: 30 } }]
});

const { events } = await store.execute<CourseEvent, { capacity: number; students: string[] }>({
  query: q => q.matchKeys({ course: 'cs101' }),
  init: () => ({ capacity: 0, students: [] }),
  evolve: (state, event) =>
    event.type === 'CourseCreated'
      ? { ...state, capacity: event.data.capacity }
      : { ...state, students: [...state.students, event.data.studentId] },
  decide: ({ capacity, students }) => {
    if (students.includes('alice')) return []; // nothing to do, she is in already
    if (students.length >= capacity) throw new Error('Course is full!');
    return [{ type: 'StudentSubscribed', data: { courseId: 'cs101', studentId: 'alice' } }];
  }
});

console.log(events.length > 0 ? 'Welcome, Alice!' : 'Alice has already subscribed.');
await store.close();
```

Run it twice: the second time nothing is stored, because the events say that it has already happened.

There are no streams. The query decides what belongs together: this one looks at a course, the next one at a student, and one that needs both asks for both.

**A bigger example:** [a kitchen](https://github.com/SBortz/boundlessdb/tree/main/examples/kitchen), from the command over the event to the screen. Two people reach for the last patty, for different orders, and only one gets it. And a whole restaurant to play with: [Scalable Kitchen](https://boundlessdb.dev/kitchen), with [its code](https://github.com/SBortz/boundlessdb/tree/main/examples/scalable-kitchen).

## What It Can Do

| | |
|---|---|
| **[All pages, in reading order](https://boundlessdb.dev/docs/)** | Where to begin |
| **[Making decisions](https://boundlessdb.dev/docs/decisions)** | Read, decide, append. Conflicts, commands that arrive twice, snapshots, tests with given, when, then |
| **[Queries](https://boundlessdb.dev/docs/queries)** | By type and key, with AND and OR, typed |
| **[Keys](https://boundlessdb.dev/docs/keys)** | What connects events, by configuration. Change the config and reindex while the application runs |
| **[Subscriptions and projections](https://boundlessdb.dev/docs/live)** | Catch up, then live. Read models that survive a restart, exactly once per event |
| **[A log that lives for years](https://boundlessdb.dev/docs/long-life)** | Older forms of events, and forgetting persons |
| **[Stacks](https://boundlessdb.dev/docs/stacks)** | One server, serverless with Vercel and Supabase, or only the browser |
| **[Storages](https://boundlessdb.dev/docs/storages)** | SQLite, PostgreSQL, the browser (sql.js), memory, or one of your own |
| **[Operations](https://boundlessdb.dev/docs/operations)** | `npx boundlessdb info, reindex, check, export, import`, measuring, benchmarks |
| **[API reference](https://boundlessdb.dev/docs/api)** | The functions in short |

BoundlessDB is a library and runs in your process. Durability, replication and backups come from SQLite or PostgreSQL. A server, a cluster or a query language of its own are not planned.

## Design It With Giraflow

[Giraflow](https://giraflow.dev) is the sister project: Event Modeling in a readable JSON file. What you model there has its place here.

| In the model | In the code |
|---|---|
| ● Event | an event type and its keys |
| ▶ Command | `store.execute()` |
| ◆ State view | `store.projection()` |
| Given, when, then | `scenarios()` from `boundlessdb/testing` |

The kitchen has [a model too](https://github.com/SBortz/boundlessdb/blob/main/examples/kitchen/kitchen.giraflow.json), and a test that plays it through with the real code. More: [From Model to Code](https://boundlessdb.dev/docs/from-model-to-code).

## Development

```bash
npm install
npm test                 # with POSTGRES_URL also against PostgreSQL
npm run build
npm run build:browser    # the bundle for the demo
```

How queries become SQL, and why they are fast: [How Queries Work Inside](https://boundlessdb.dev/docs/sqlite-queries).

## Related

- [Giraflow](https://giraflow.dev): design the system before you build it
- [dcb.events](https://dcb.events): the idea of Dynamic Consistency Boundaries
