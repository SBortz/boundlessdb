/**
 * Benchmark for SQLite and PostgreSQL
 *
 *   npx tsx benchmark/bench.ts --sqlite ./bench.sqlite --events 1m,10m
 *   npx tsx benchmark/bench.ts --postgres postgresql://localhost/bench --events 1m,10m
 *
 * Options:
 *   --events <list>     Sizes to measure, ascending. The database grows from one to the next and is reused.
 *   --json <file>       Append one JSON line per size
 *   --drop-cache <cmd>  Shell command that empties the page cache, to measure first reads from disk
 *   --seconds <n>       Duration of each throughput measurement (default 10)
 *
 * What makes the numbers comparable to a real application:
 * - Events of 500 courses are written interleaved, so the events of one course are spread over a million others.
 * - Every single query asks for another, random course or student.
 * - Percentiles over many samples instead of an average.
 */

import { execSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { cpus, loadavg, platform, release, totalmem } from 'node:os';
import { EventStore } from '../src/event-store.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { SqliteStorage } from '../src/storage/sqlite.js';
import type { AppendCondition } from '../src/types.js';
import consistency from './consistency.config.js';

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const sqlitePath = option('sqlite');
const postgresUrl = option('postgres');
const dropCache = option('drop-cache');
const SECONDS = Number(option('seconds') ?? 10);
const sizes = (option('events') ?? '1m')
  .split(',')
  .map(s => Number.parseFloat(s) * ({ k: 1e3, m: 1e6 }[s.slice(-1).toLowerCase()] ?? 1))
  .sort((a, b) => a - b);
if (!sqlitePath === !postgresUrl) {
  console.error('Use either --sqlite <file> or --postgres <url>');
  process.exit(1);
}

// --- Dataset: 167 students per course, each enrolls, completes 10 lessons and gets a certificate ---

const STUDENTS = 167;
const PER_STUDENT = 12;
const PER_COURSE = 1 + STUDENTS * PER_STUDENT;
const COHORT = 500;

function eventOf(course: number, step: number) {
  const courseId = `course-${course}`;
  if (step === 0) return { type: 'CourseCreated', data: { courseId, title: `Course ${course}` } };
  const studentId = `student-${course}-${Math.floor((step - 1) / PER_STUDENT)}`;
  const part = (step - 1) % PER_STUDENT;
  if (part === 0) return { type: 'StudentEnrolled', data: { courseId, studentId } };
  if (part === PER_STUDENT - 1) return { type: 'CertificateIssued', data: { courseId, studentId } };
  return { type: 'LessonCompleted', data: { courseId, studentId, lessonId: `lesson-${part}` } };
}

/** Writes whole cohorts, so an interrupted run continues where it stopped */
async function grow(store: EventStore, from: number, to: number) {
  const started = performance.now();
  let written = 0;
  let shown = started;
  for (let first = from; first < to; first += COHORT) {
    let batch: ReturnType<typeof eventOf>[] = [];
    for (let step = 0; step < PER_COURSE; step++) {
      for (let c = first; c < first + COHORT; c++) batch.push(eventOf(c, step));
      if (batch.length >= 1000 || step === PER_COURSE - 1) {
        await store.append(batch, null);
        written += batch.length;
        batch = [];
      }
    }
    if (performance.now() - shown > 5000) {
      shown = performance.now();
      const rate = written / ((shown - started) / 1000);
      console.log(`load ${first + COHORT}/${to} courses, ${Math.round(rate)} events/s`);
    }
  }
  return written ? Math.round(written / ((performance.now() - started) / 1000)) : null;
}

// --- Measuring ---

let seed = 42;
const random = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);

function summary(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number) =>
    +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(3);
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), samples: sorted.length };
}

type Operation = { name: string; samples: number; run: () => Promise<number> };

/** All operations in random order, so none profits from running in a row. Returns milliseconds. */
async function measure(operations: Operation[]) {
  const plan = operations.flatMap((o, i) => Array.from({ length: o.samples }, () => i));
  for (let i = plan.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [plan[i], plan[j]] = [plan[j], plan[i]];
  }
  const times: number[][] = operations.map(() => []);
  const events: number[] = operations.map(() => 0);
  for (const i of plan) {
    const start = performance.now();
    const count = await operations[i].run();
    times[i].push(performance.now() - start);
    events[i] += count;
  }
  return Object.fromEntries(
    operations.map((o, i) => [
      o.name,
      { ...summary(times[i]), events: Math.round(events[i] / times[i].length) },
    ])
  );
}

/** Runs as many as possible with n clients for a fixed time. Returns successful ones per second. */
async function throughput(
  clients: number,
  run: (client: number) => Promise<{ done: number; conflicts?: number }>
) {
  const start = performance.now();
  const end = start + SECONDS * 1000;
  let done = 0;
  let conflicts = 0;
  const times: number[] = [];
  await Promise.all(
    Array.from({ length: clients }, async (_, client) => {
      while (performance.now() < end) {
        const t = performance.now();
        const result = await run(client);
        times.push(performance.now() - t);
        done += result.done;
        conflicts += result.conflicts ?? 0;
      }
    })
  );
  const seconds = (performance.now() - start) / 1000;
  return {
    perSecond: Math.round(done / seconds),
    conflictsPerSecond: Math.round(conflicts / seconds),
    ...summary(times),
  };
}

// --- Main ---

const MAX_CLIENTS = 20;
let retries = 0;
const open = async () => {
  const storage = postgresUrl
    ? new PostgresStorage(
        { connectionString: postgresUrl, max: MAX_CLIENTS },
        { onRetry: () => retries++ }
      )
    : new SqliteStorage(sqlitePath!);
  if (storage instanceof PostgresStorage) await storage.init();
  return { storage, store: new EventStore({ storage, consistency }) };
};
let { storage, store } = await open();

const databaseVersion = async () => {
  const raw = storage as unknown as {
    db?: { prepare(sql: string): { get(): Record<string, string> } };
    pool?: { query(sql: string): Promise<{ rows: Record<string, string>[] }> };
  };
  if (raw.db) return `SQLite ${raw.db.prepare('SELECT sqlite_version() AS v').get().v}`;
  return `PostgreSQL ${(await raw.pool!.query('SHOW server_version')).rows[0].server_version}`;
};

let unique = 0;
const run = Date.now().toString(36);
const lesson = (course: number) => ({
  type: 'LessonCompleted',
  data: {
    courseId: `course-${course}`,
    studentId: `bench-${run}-${unique++}`,
    lessonId: 'lesson-1',
  },
});

for (const size of sizes) {
  const courses = Math.max(COHORT, Math.round(size / PER_COURSE / COHORT) * COHORT);
  const existing = (await store.query().matchType('CourseCreated').read()).count;
  const loadRate = await grow(store, existing, courses);
  // Autovacuum would do this a little later. Without statistics PostgreSQL picks bad plans
  if (storage instanceof PostgresStorage) {
    await (storage as unknown as { pool: { query(sql: string): Promise<unknown> } }).pool.query(
      'VACUUM ANALYZE'
    );
  }
  const events = Number(await storage.getLatestPosition());
  const course = () => random(courses);
  const student = (c: number) => `student-${c}-${random(STUDENTS)}`;
  console.log(`\n${events.toLocaleString('en-US')} events in ${courses} courses`);

  const reads = (samples: number): Operation[] => [
    {
      name: 'one student (key)',
      samples,
      run: async () =>
        (
          await store
            .query()
            .matchKeys({ student: student(course()) })
            .read()
        ).count,
    },
    {
      name: 'student in course (two keys)',
      samples,
      run: async () => {
        const c = course();
        return (
          await store
            .query()
            .matchKeys({ course: `course-${c}`, student: student(c) })
            .read()
        ).count;
      },
    },
    {
      name: 'enrollments of a course (type + key)',
      samples,
      run: async () =>
        (
          await store
            .query()
            .matchTypeAndKeys('StudentEnrolled', { course: `course-${course()}` })
            .read()
        ).count,
    },
    {
      name: 'everything about a course (key)',
      samples: Math.ceil(samples / 4),
      run: async () =>
        (
          await store
            .query()
            .matchKeys({ course: `course-${course()}` })
            .read()
        ).count,
    },
  ];

  let firstReads = null;
  if (dropCache) {
    await store.close();
    execSync(dropCache, { stdio: 'inherit', shell: '/bin/bash' });
    ({ storage, store } = await open());
    firstReads = await measure(reads(100));
  }

  const load = loadavg()[0];
  await measure(reads(300)); // warm up
  const latency = await measure([
    ...reads(1000),
    {
      name: 'append one event',
      samples: 1000,
      run: async () => {
        await store.append([lesson(course())], null);
        return 1;
      },
    },
    {
      name: 'command: read student, append with condition',
      samples: 1000,
      run: async () => {
        const c = course();
        const read = await store
          .query()
          .matchKeys({ student: student(c) })
          .read();
        await store.append([lesson(c)], read.appendCondition);
        return 1;
      },
    },
  ]);

  const conflictTimes: number[] = [];
  for (let i = 0; i < 300; i++) {
    const c = course();
    const { appendCondition } = await store
      .query()
      .matchKeys({ course: `course-${c}` })
      .read();
    await store.append([lesson(c)], null);
    const start = performance.now();
    const result = await store.append([lesson(c)], appendCondition);
    conflictTimes.push(performance.now() - start);
    if (!result.conflict) throw new Error('Expected a conflict');
  }

  const command = async () => {
    const c = course();
    const read = await store
      .query()
      .matchKeys({ student: student(c) })
      .read();
    const result = await store.append([lesson(c)], read.appendCondition);
    return result.conflict ? { done: 0, conflicts: 1 } : { done: 1 };
  };
  // Everybody books the same course: append, and after a conflict again with the fresh condition
  const conditions = new Map<number, AppendCondition>();
  const hot = `course-hot-${run}-${size}`;
  const contended = async (client: number) => {
    const booked = store.query().matchTypeAndKeys('StudentEnrolled', { course: hot });
    let condition = conditions.get(client) ?? (await booked.read()).appendCondition;
    for (let conflicts = 0; ; conflicts++) {
      const result = await store.append(
        [{ type: 'StudentEnrolled', data: { courseId: hot, studentId: `hot-${unique++}` } }],
        condition
      );
      condition = result.appendCondition;
      conditions.set(client, condition);
      if (!result.conflict) return { done: 1, conflicts };
    }
  };
  const batch = async () => {
    await store.append(
      Array.from({ length: 100 }, () => lesson(course())),
      null
    );
    return { done: 100 };
  };

  retries = 0;
  const perSecond: Record<string, Awaited<ReturnType<typeof throughput>>> = {
    'single events, 1 client': await throughput(
      1,
      async () => (await store.append([lesson(course())], null), { done: 1 })
    ),
    'events in batches of 100, 1 client': await throughput(1, batch),
    'commands, 1 client': await throughput(1, command),
  };
  // SQLite works synchronously in this process, more clients would only queue up
  if (postgresUrl) {
    perSecond[`commands, ${MAX_CLIENTS} clients`] = await throughput(MAX_CLIENTS, command);
    perSecond[`commands on the same key, ${MAX_CLIENTS} clients`] = await throughput(
      MAX_CLIENTS,
      contended
    );
  }

  const result = {
    database: await databaseVersion(),
    boundlessdb: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
      .version,
    machine: `${cpus()[0].model.trim()}, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()} ${release()}, Node ${process.version}`,
    at: new Date().toISOString(),
    loadBefore: +load.toFixed(2),
    events,
    loadEventsPerSecond: loadRate,
    firstReads,
    latency,
    conflict: summary(conflictTimes),
    throughput: perSecond,
    serializationRetries: retries,
  };
  if (firstReads) (console.log('\nFirst reads, empty cache (ms)'), console.table(firstReads));
  console.log('\nLatency (ms)');
  console.table({ ...latency, 'detect a conflict': { ...result.conflict, events: 1 } });
  console.log('\nThroughput');
  console.table(perSecond);
  if (option('json')) appendFileSync(option('json')!, JSON.stringify(result) + '\n');
}
await store.close();
