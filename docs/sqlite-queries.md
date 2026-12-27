# How Queries Work Inside

For whoever wants to know why it is fast, or works on the library. SQLite, sql.js and PostgreSQL share one query builder, [`src/storage/query.ts`](../src/storage/query.ts).

## Tables

```sql
CREATE TABLE events (
  position INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  data TEXT NOT NULL,
  metadata TEXT,
  tags TEXT,               -- only tags given with the event, not those from the config
  timestamp TEXT NOT NULL
);

CREATE TABLE event_keys (
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  position INTEGER NOT NULL,
  event_type TEXT,
  PRIMARY KEY (key_name, key_value, position)
) WITHOUT ROWID;
```

`events` is the log. `event_keys` is an index that BoundlessDB keeps itself: one row per event and key, ordered by key and then by position. All events of a course are next to each other, in the order they happened.

The type is in there too. "Enrollments of cs101" finds its events without looking at the other 1800 of the course.

## From a Query to SQL

First the positions, then the events:

```typescript
store.query()
  .matchTypeAndKeys('StudentEnrolled', { course: 'cs101' })
  .matchKeys({ student: 'alice' })
  .fromPosition(100n)
  .limit(50)
```

```sql
SELECT e.* FROM (
  SELECT * FROM (SELECT k.position FROM event_keys k
    WHERE k.key_name = 'course' AND k.key_value = 'cs101' AND k.event_type IN ('StudentEnrolled')
      AND k.position > 100 ORDER BY k.position LIMIT 50)
  UNION
  SELECT * FROM (SELECT k.position FROM event_keys k
    WHERE k.key_name = 'student' AND k.key_value = 'alice'
      AND k.position > 100 ORDER BY k.position LIMIT 50)
) AS p
CROSS JOIN events e ON e.position = p.position
ORDER BY p.position LIMIT 50
```

- **Every condition is a list of positions**, already in order. With a limit each list stops early. That is what makes a projection that catches up through millions of events read only what it returns.
- **Several keys in a condition** (AND) are an `INTERSECT` of such lists.
- **Several conditions** (OR) are a `UNION`, so an event that matches two of them comes once.
- **Only types**: the events come directly from the index by type.

The check of an append condition is the same query, with `after` as the position. Usually nothing has happened since, and it looks at one place in the index per condition.

## The Order Is Fixed

A database decides by itself where to begin, using statistics about the tables. For this query there is only one good way: from the key to the position to the event. The other way round means going through all events. So the builder does not leave a choice:

- **SQLite**: `CROSS JOIN` means "from left to right".
- **PostgreSQL**: `CROSS JOIN LATERAL (SELECT ... OFFSET 0)` is not turned around by the planner.

This is not only theory. If autovacuum runs during a big append, PostgreSQL believes afterwards that the table holds one event. Before 0.14 a query for 30,000 events could then take 15 seconds instead of 30 milliseconds. Tests check the plans in SQLite for every kind of condition, and PostgreSQL with wrong statistics on purpose.

## Databases From Before 0.14

They had `event_keys` ordered by position, two more indexes by key, and no type. Up to 100,000 events are converted when the database is opened. Bigger ones keep the old table until the next reindex, so that no start of an application takes minutes. Everything works meanwhile, only slower. To convert them without changing the config, call `storage.reindex()` with the same config, see [Keys and Tags](keys.md#programmatic-reindex).

## Look for Yourself

```bash
sqlite3 events.sqlite
```

```sql
EXPLAIN QUERY PLAN
SELECT e.* FROM (
  SELECT k.position FROM event_keys k
  WHERE k.key_name = 'course' AND k.key_value = 'cs101' AND k.event_type IN ('StudentEnrolled')
) AS p CROSS JOIN events e ON e.position = p.position ORDER BY p.position;

-- SEARCH k USING PRIMARY KEY (key_name=? AND key_value=?)
-- SEARCH e USING INTEGER PRIMARY KEY (rowid=?)
```
