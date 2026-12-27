/**
 * Every storage, for tests that must hold on all of them. PostgreSQL only with POSTGRES_URL.
 */

import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { InMemoryStorage, SqliteStorage, SqlJsStorage } from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';

const wasmUrl = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
export const POSTGRES_URL = process.env.POSTGRES_URL;
export type AnyStorage = InMemoryStorage | SqliteStorage | SqlJsStorage | PostgresStorage;

export async function emptyPostgres(): Promise<PostgresStorage> {
  const storage = new PostgresStorage(POSTGRES_URL!);
  await storage.init();
  await storage.clear();
  await (storage as unknown as { pool: Pool }).pool.query(
    `DELETE FROM metadata WHERE key <> 'schema_version'`
  );
  return storage;
}

/** Name and a function that opens an empty one */
export const STORAGES: [string, () => Promise<AnyStorage>][] = [
  ['InMemoryStorage', async () => new InMemoryStorage()],
  ['SqliteStorage', async () => new SqliteStorage(':memory:')],
  ['SqlJsStorage', async () => new SqlJsStorage({ wasmUrl })],
];
if (POSTGRES_URL) STORAGES.push(['PostgresStorage', emptyPostgres]);
