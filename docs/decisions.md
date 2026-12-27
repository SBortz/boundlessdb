# Making Decisions

Read, decide, append, and what happens when somebody else was faster.

## All in One Call

`execute()` reads, decides and appends, and decides again if somebody else was faster:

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

Commands that got into each other's way take turns from then on, first come, first served. So everybody gets through, also when many want the same thing at once. Commands about something else do not wait. With PostgreSQL this works across all processes and servers, see [Multi-Node Safety](storages.md#multi-node-safety).

### Commands That May Arrive Twice

Give the command an `id`, for example from the client. If it is executed again, nothing happens a second time, and the result has `duplicate: true`:

```typescript
await store.execute({ ...command, id: request.id });
```

For a plain `append()` you can give each event an `id`. Appending it again fails with a `DuplicateEventError`.

### Decisions With a Long History

With a snapshot only the events since the last one are read:

```typescript
await store.execute({ ...command, snapshot: { name: 'course', key: 'cs101', every: 100 } });
```

A snapshot only saves reading. The append condition covers the same events as without it. Raise its `version` when `query`, `init` or `evolve` change. The state has to survive JSON.

## Step by Step

What `execute()` does for you. Do it yourself if there is something to do between reading and appending, for example to ask a person.

```typescript
// 1. Read: query by key and get an appendCondition
const { events, appendCondition } = await store.query<CourseEvent>()
  .matchKeys({ course: 'cs101' })
  .read();

// 2. Decide: build state, run business logic
const state = events.reduce(evolve, initialState);
const newEvents = decide(command, state);

// 3. Append, if nothing has changed since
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

A conflict means that the decision was made without knowing everything. So take in the new events and **decide again**. Appending the same events once more with the new condition would store a decision that may be wrong by now, for example one seat too many.

```typescript
let state = events.reduce(evolve, initialState);
let result = await store.append(decide(command, state), appendCondition);

while (result.conflict) {
  state = result.conflictingEvents.reduce(evolve, state);   // what was added since
  result = await store.append(decide(command, state), result.appendCondition);
}
```

## Testing Decisions

Given these events, when this command comes, then these events follow. `boundlessdb/testing` works with any test framework:

```typescript
import { scenarios } from 'boundlessdb/testing';

const { given } = scenarios({ consistency });

it('takes the last seat', () =>
  given(created('cs101', 2), subscribed('cs101', 'alice'))
    .when(subscribe('cs101', 'bob'))              // the same object as for store.execute()
    .then(subscribed('cs101', 'bob')));           // exactly these events

it('is full', () =>
  given(created('cs101', 1), subscribed('cs101', 'alice'))
    .when(subscribe('cs101', 'bob'))
    .thenError('Course is full'));                // part of the message, a pattern or a class

it('does nothing the second time', () =>
  given(created('cs101', 2), subscribed('cs101', 'alice'))
    .when(subscribe('cs101', 'alice'))
    .thenNothing());
```

The events go into a real store in memory with your config. So a test also fails if the query does not find what the decision needs. Give events of other courses too, and you see that they do not matter.

For read models, with the same definition as for `store.projection()`:

```typescript
given(subscribed('cs101', 'alice'), subscribed('cs102', 'alice'))
  .project(seats)
  .then({ cs101: { taken: 1 }, cs102: { taken: 1 } });
```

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
