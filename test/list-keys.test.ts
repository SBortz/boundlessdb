/**
 * List keys and interrupted reindexes on every storage
 */

import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  type ConsistencyConfig,
  createEventStore,
  hashConfig,
  InMemoryStorage,
  KeyExtractor,
  SqliteStorage,
  SqlJsStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';

const wasmUrl = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const POSTGRES_URL = process.env.POSTGRES_URL;
type Storage = InMemoryStorage | SqliteStorage | SqlJsStorage | PostgresStorage;
const STORAGES: [string, () => Promise<Storage>][] = [
  ['InMemoryStorage', async () => new InMemoryStorage()],
  ['SqliteStorage', async () => new SqliteStorage(':memory:')],
  ['SqlJsStorage', async () => new SqlJsStorage({ wasmUrl })],
];
if (POSTGRES_URL) {
  STORAGES.push([
    'PostgresStorage',
    async () => {
      const storage = new PostgresStorage(POSTGRES_URL);
      await storage.init();
      await storage.clear();
      await (storage as unknown as { pool: Pool }).pool.query('DELETE FROM metadata');
      return storage;
    },
  ]);
}
type Events = { OrderPlaced: { items: { sku: string }[]; customer: string } };
const bySku: ConsistencyConfig<Events> = {
  eventTypes: { OrderPlaced: { keys: [{ name: 'sku', path: 'data.items.sku' }] } },
};
const order = (customer: string, ...skus: string[]) => ({
  type: 'OrderPlaced',
  data: { customer, items: skus.map(sku => ({ sku })) },
});

describe.each(STORAGES)('%s', (_name, open) => {
  it('finds an event by any entry and detects conflicts on it', async () => {
    const store = createEventStore({
      storage: await open(),
      consistency: bySku as ConsistencyConfig,
    });
    const read = await store.query().matchKeys({ sku: 'b' }).read();
    await store.append([order('x', 'a', 'b', 'b'), order('y', 'c')], null);
    expect((await store.query().matchKeys({ sku: 'a' }).read()).count).toBe(1);
    expect((await store.query().matchKeys({ sku: 'a' }).matchKeys({ sku: 'b' }).read()).count).toBe(
      1
    );
    expect((await store.append([order('z', 'b')], read.appendCondition)).conflict).toBe(true);
    await store.close();
  });

  it('starts an interrupted reindex over if the config is another one by now', async () => {
    const storage = await open();
    const store = createEventStore({ storage, consistency: bySku as ConsistencyConfig });
    await store.append(
      Array.from({ length: 6 }, (_, i) => order(`c${i}`, 'a')),
      null
    );

    const wrong: ConsistencyConfig = {
      eventTypes: { OrderPlaced: { keys: [{ name: 'wrong', path: 'data.customer' }] } },
    };
    const right: ConsistencyConfig = {
      eventTypes: { OrderPlaced: { keys: [{ name: 'customer', path: 'data.customer' }] } },
    };
    const reindex = async (config: ConsistencyConfig, stopAfter = Infinity) => {
      const extractor = new KeyExtractor(config);
      let n = 0;
      return storage.reindexBatch(
        event => {
          if (++n > stopAfter) throw new Error('stopped');
          return extractor.extract(event);
        },
        { batchSize: 2, configHash: hashConfig(config) }
      );
    };
    await expect(reindex(wrong, 4)).rejects.toThrow('stopped');
    await reindex(right);
    const count = async (name: string) =>
      (
        await storage.query(
          Array.from({ length: 6 }, (_, i) => ({ keys: [{ name, value: `c${i}` }] }))
        )
      ).length;
    expect(await count('customer')).toBe(6);
    expect(await count('wrong')).toBe(0);
    await store.close();
  });
});
