/**
 * PostgreSQL restarts, or the network fails for a moment. In a test that is not caught, vitest reports an unhandled error,
 * in an application the process would end.
 */

import { Client } from 'pg';
import { expect, it } from 'vitest';
import { createEventStore } from '../src/index.js';
import { emptyPostgres, POSTGRES_URL } from './storages.js';

const consistency = { eventTypes: { A: { keys: [] } } };
const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

it.skipIf(!POSTGRES_URL)('a lost connection fails what is running, and nothing else', async () => {
  const storage = await emptyPostgres();
  const store = createEventStore({ storage, consistency });
  const admin = new Client(POSTGRES_URL);
  await admin.connect();
  const loseAll = () =>
    admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE pid <> pg_backend_pid() AND datname = current_database()`
    );
  const append = () => store.append([{ type: 'A', data: {} }], null);

  await append();
  await loseAll();
  await later(100);
  await append();

  await admin.query('BEGIN; LOCK TABLE append_lock IN EXCLUSIVE MODE');
  const waiting = append().then(
    () => 'stored',
    () => 'failed'
  );
  await later(200);
  await loseAll();
  expect(await waiting).toBe('failed');
  await admin.query('ROLLBACK');
  await append();

  expect((await store.all().read()).count).toBe(3);
  await admin.end();
  await storage.close();
});
