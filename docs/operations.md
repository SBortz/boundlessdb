# Operations

Command line, measuring, benchmarks.

## Command Line

```bash
npx boundlessdb info    --db ./events.sqlite --config ./consistency.json   # number of events, config, projections
npx boundlessdb check   --db ./events.sqlite --config ./consistency.json   # does the key index fit the events?
npx boundlessdb encrypt --db ./events.sqlite --config ./personal-data.ts  # personal data from before there was a rule
npx boundlessdb export  --db ./events.sqlite --file events.jsonl           # one event per line, as JSON
npx boundlessdb import  --connection postgresql://localhost/db --config ./consistency.json --file events.jsonl
npx boundlessdb reindex ...                                                # see above
```

Export and import also move a store from SQLite to PostgreSQL or back. Ids, timestamps, metadata and tags stay the same, positions are given anew.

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

For a detailed walkthrough of how config changes affect the key index, see [docs/benchmark-reindex-workflow.md](benchmark-reindex-workflow.md).
