# Queries

Which events to read: by type and key.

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
| `stream(options?)` | Go through any number of events, see [Streams and Subscriptions](live.md#streams-and-subscriptions) |
| `subscribe(options)` | Read what is there, then receive new events |

**Rules:**
- Each top-level call (`matchKeys()`, `matchType()`, `matchTypeAndKeys()`) starts a **new condition** (OR between conditions)
- Keys within a single call's object are **AND** — the same event must match all
- A key that no event can have according to the [config](keys.md) is an `UnknownKeyError`. Otherwise a typo like `matchKeys({ curse: 'cs101' })` would find nothing, and the decision and its append condition would not notice. If only some of the given types have the key, there is a warning
- With `store.query<CourseEvent>()` TypeScript checks the names of the types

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
