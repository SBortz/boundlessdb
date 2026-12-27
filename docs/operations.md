# Operations

Command line, measuring, benchmarks.

## Command Line

```bash
npx boundlessdb info    --db ./events.sqlite --config ./consistency.json   # number of events, config, projections
npx boundlessdb check   --db ./events.sqlite --config ./consistency.json   # does the key index fit the events?
npx boundlessdb encrypt --db ./events.sqlite --config ./personal-data.ts  # personal data from before there was a rule
npx boundlessdb export  --db ./events.sqlite --file events.jsonl           # one event per line, as JSON
npx boundlessdb import  --connection postgresql://localhost/db --config ./consistency.json --file events.jsonl
npx boundlessdb reindex ...                                                # see "Reindex"
```

When you need a reindex, and what happens meanwhile: [Reindex](keys.md#reindex).

Export and import also move a store from SQLite to PostgreSQL or back. Ids, timestamps and metadata stay the same, positions are given anew.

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

The numbers on [boundlessdb.dev](https://boundlessdb.dev) come from this script. The database grows from one size to the next and is reused:

```bash
npx tsx benchmark/bench.ts --sqlite ./bench.sqlite --events 1m,10m

docker compose -f benchmark/docker-compose.yml up -d
npx tsx benchmark/bench.ts --postgres postgresql://postgres:bench@localhost:5433/bench --events 1m
```

It writes the events of 500 courses interleaved, so the events of one course are scattered as in a real log, asks for another random course or student each time, and shows the median and the slowest 5 and 1 percent. `--json results.jsonl` keeps the numbers, `--drop-cache <command>` also measures first reads from disk.
