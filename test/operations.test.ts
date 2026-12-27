/**
 * Command line, own pools and schemas, appending in a transaction of the application, measuring
 */

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../src/cli.js';
import {
  type ConsistencyConfig,
  createEventStore,
  type Event,
  InMemoryStorage,
  type Operation,
  SqliteStorage,
} from '../src/index.js';
import { PostgresStorage } from '../src/storage/postgres.js';
import { emptyPostgres, POSTGRES_URL } from './storages.js';

const consistency: ConsistencyConfig = {
  eventTypes: { A: { keys: [{ name: 'id', path: 'data.id' }] } },
};
const a = (id: string) => ({ type: 'A', data: { id } });

describe('npx boundlessdb', () => {
  const dir = mkdtempSync(join(tmpdir(), 'boundless-cli-'));
  const file = (name: string) => join(dir, name);
  const config = file('config.json');
  const other = file('other.mjs');
  writeFileSync(config, JSON.stringify(consistency));
  writeFileSync(
    other,
    `export default { eventTypes: { A: { keys: [{ name: 'other', path: 'data.id' }] } } };`
  );
  const cli = async (...args: string[]) => {
    let out = '';
    let log = '';
    await main(args, { out: t => void (out += t), log: t => void (log += t) });
    return { out, log };
  };
  const db = file('events.sqlite');

  beforeAll(async () => {
    const store = createEventStore({ storage: new SqliteStorage(db), consistency });
    await store.append(
      Array.from({ length: 2500 }, (_, i) => ({
        ...a(`e${i % 7}`),
        metadata: { i },
        ...(i % 2 && { tags: ['odd'] }),
      })),
      null
    );
    await store
      .projection<Event, number>({ name: 'n', init: () => 0, evolve: n => n + 1 })
      .start()
      .waitFor();
    await store.append([a('last')], null);
    await store.close();
  });

  it('info shows what is there and whether the config fits', async () => {
    const { out } = await cli('info', '--db', db, '--config', config);
    expect(out).toContain('Events         2,501');
    expect(out).toContain('the same as yours');
    expect(out).toMatch(/Projection {5}n v1: (1 behind|up to date)/);
    expect((await cli('info', '--db', db, '--config', other)).out).toContain('reindex needed');
  });

  it('encrypt changes only what the rules want encrypted', async () => {
    const path = file('personal.sqlite');
    const store = createEventStore({ storage: new SqliteStorage(path), consistency });
    await store.append([{ type: 'A', data: { id: 'p1', name: 'Alice' } }, a('p2')], null);
    await store.close();
    const rules = file('personal.mjs');
    const personalData = { A: { subject: 'data.id', fields: ['data.name'] } };
    writeFileSync(rules, `export const personalData = ${JSON.stringify(personalData)};`);
    expect((await cli('encrypt', '--db', path, '--config', rules)).out).toContain(
      '1 events encrypted'
    );
    expect(readFileSync(path, 'latin1')).not.toContain('Alice');
    await expect(cli('encrypt', '--db', path, '--config', config)).rejects.toThrow(
      'has to contain personalData'
    );
    const after = createEventStore({ storage: new SqliteStorage(path), consistency });
    expect((await after.all().read()).events[0].data).toEqual({ id: 'p1', name: 'Alice' });
    await after.close();
  });

  it('export and import give the same events, tags and keys', async () => {
    const lines = file('events.jsonl');
    expect((await cli('export', '--db', db, '--file', lines)).log).toContain(
      '2,501 events exported'
    );
    expect((await cli('export', '--db', db)).out).toBe(readFileSync(lines, 'utf8'));

    const copy = file('copy.sqlite');
    await cli('import', '--db', copy, '--config', config, '--file', lines);
    const [one, two] = [db, copy].map(path =>
      createEventStore({ storage: new SqliteStorage(path), consistency })
    );
    expect((await two.all().read()).events).toEqual((await one.all().read()).events);
    expect((await two.query().matchTags('id:e3', 'odd').read()).count).toBe(
      (await one.query().matchTags('id:e3', 'odd').read()).count
    );
    await one.close();
    await two.close();
    expect((await cli('check', '--db', copy, '--config', config)).out).toContain(
      'OK: 2,501 events'
    );
    await expect(cli('import', '--db', copy, '--file', lines)).rejects.toThrow(
      'already contains events'
    );
  });

  it('reindex changes the config, and check notices a damaged index', async () => {
    const path = file('reindex.sqlite');
    await cli('import', '--db', path, '--config', config, '--file', file('events.jsonl'));
    await expect(cli('check', '--db', path, '--config', other)).rejects.toThrow(
      'Run reindex first'
    );
    const { out } = await cli('reindex', '--db', path, '--config', other, '--batch-size', '400');
    expect(out).toContain('Reindex complete: 2,501 events');
    expect((await cli('reindex', '--db', path, '--config', other)).out).toContain(
      'No reindex needed'
    );
    await cli('check', '--db', path, '--config', other);

    const storage = new SqliteStorage(path);
    (storage as unknown as { db: { exec(sql: string): void } }).db.exec(
      "DELETE FROM event_keys WHERE key_name = 'other' AND key_value = 'e3'"
    );
    await storage.close();
    await expect(cli('check', '--db', path, '--config', other)).rejects.toThrow('does not fit');
  });

  it('explains what is wrong with a call', async () => {
    await expect(cli('nonsense')).rejects.toThrow('Unknown command');
    await expect(cli('info')).rejects.toThrow('either --db or --connection');
    await expect(cli('info', '--db', file('typo.sqlite'))).rejects.toThrow('There is no file');
    await expect(cli('info', '--db')).rejects.toThrow('needs a value');
    await expect(cli('info', '--bd', 'x')).rejects.toThrow('Unknown option');
    await expect(cli('reindex', '--db', db)).rejects.toThrow('--config is needed');
    expect((await cli()).out).toContain('Commands');
    writeFileSync(file('broken.jsonl'), '{"type":"A"}\n');
    await expect(
      cli('import', '--db', file('new.sqlite'), '--file', file('broken.jsonl'))
    ).rejects.toThrow('Line 1 is not an exported event');
  });
});

describe('onOperation', () => {
  it('reports reads, appends, conflicts and errors, and cannot break anything', async () => {
    const seen: Operation[] = [];
    const storage = new InMemoryStorage();
    const store = createEventStore({
      storage,
      consistency,
      onOperation: operation => {
        seen.push(operation);
        throw new Error('metrics are down');
      },
    });
    const { appendCondition } = await store.query().matchKeys({ id: '1' }).read();
    await store.append([a('1'), a('1')], appendCondition);
    await store.append([a('1')], appendCondition);
    await store.all().read();
    vi.spyOn(storage, 'query').mockRejectedValueOnce(new Error('broken'));
    await expect(store.all().read()).rejects.toThrow('broken');
    expect(
      seen.map(({ kind, events, conflict, error }) => [kind, events, conflict, !!error])
    ).toEqual([
      ['read', 0, false, false],
      ['append', 2, false, false],
      ['append', 0, true, false],
      ['read', 2, false, false],
      ['read', 0, false, true],
    ]);
    for (const { durationMs } of seen) expect(durationMs).toBeGreaterThanOrEqual(0);
  });
});

it('storages without this feature refuse a transaction', async () => {
  for (const storage of [new InMemoryStorage(), new SqliteStorage(':memory:')]) {
    const store = createEventStore({ storage, consistency });
    await expect(store.append([a('1')], null, { tx: {} })).rejects.toThrow(
      'cannot append in a transaction'
    );
  }
});

describe.skipIf(!POSTGRES_URL)('PostgreSQL', () => {
  let pool: Pool;
  beforeAll(async () => {
    await (await emptyPostgres()).close();
    pool = new Pool({ connectionString: POSTGRES_URL });
    await pool.query('DROP SCHEMA IF EXISTS other_events CASCADE');
    await pool.query('DROP TABLE IF EXISTS orders');
    await pool.query('CREATE TABLE orders (id TEXT PRIMARY KEY)');
  });
  afterAll(async () => {
    await pool.query('DROP SCHEMA IF EXISTS other_events CASCADE');
    await pool.query('DROP TABLE IF EXISTS orders');
    await pool.end();
  });
  const open = async (storage: PostgresStorage) => {
    await storage.init();
    return createEventStore({ storage, consistency });
  };
  const inTransaction = async <T>(work: (tx: PoolClient) => Promise<T>, begin = 'BEGIN') => {
    const tx = await pool.connect();
    try {
      await tx.query(begin);
      const result = await work(tx);
      await tx.query('COMMIT');
      return result;
    } catch (error) {
      await tx.query('ROLLBACK');
      throw error;
    } finally {
      tx.release();
    }
  };

  it('uses a pool of the application and leaves it open', async () => {
    const store = await open(new PostgresStorage(pool));
    const seen: string[] = [];
    store
      .all()
      .subscribe({ onEvents: e => void seen.push(...e.map(x => x.type)), pollInterval: 600_000 });
    await store.append([a('pool')], null);
    await vi.waitFor(() => expect(seen).toEqual(['A']));
    await store.close();
    expect((await pool.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);
    expect(() => new PostgresStorage(pool, { schema: 'x' })).toThrow('set the schema there');
  });

  it('keeps separate stores in separate schemas', async () => {
    const store = await open(new PostgresStorage(POSTGRES_URL!, { schema: 'other_events' }));
    expect((await store.all().read()).count).toBe(0);
    await store.append([a('schema')], null);
    expect((await store.query().matchKeys({ id: 'schema' }).read()).count).toBe(1);
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM other_events.events');
    expect(rows[0].n).toBe(1);
    await store.close();
    const normal = await open(new PostgresStorage(POSTGRES_URL!));
    expect((await normal.query().matchKeys({ id: 'schema' }).read()).count).toBe(0);
    await normal.close();
    expect(() => new PostgresStorage(POSTGRES_URL!, { schema: 'a; drop table x' })).toThrow(
      'lower case'
    );
  });

  it('appends together with other changes, or not at all', async () => {
    const store = await open(new PostgresStorage(pool));
    const query = () => store.query().matchKeys({ id: 'order-1' });
    const { appendCondition } = await query().read();
    const place = (fail: boolean) =>
      inTransaction(async tx => {
        await tx.query("INSERT INTO orders VALUES ('order-1')");
        const result = await store.append([a('order-1')], appendCondition, { tx });
        if (fail) throw new Error('payment failed');
        return result;
      });
    await expect(place(true)).rejects.toThrow('payment failed');
    expect((await query().read()).count).toBe(0);
    expect((await place(false)).conflict).toBe(false);
    expect((await query().read()).count).toBe(1);
    expect((await pool.query('SELECT id FROM orders')).rows).toEqual([{ id: 'order-1' }]);

    // The same condition again is a conflict, and the transaction can go on
    const again = await inTransaction(async tx => {
      const result = await store.append([a('order-1')], appendCondition, { tx });
      await tx.query("INSERT INTO orders VALUES ('refused')");
      return result;
    });
    expect(again.conflict).toBe(true);
    expect((await query().read()).count).toBe(1);
    await store.close();
  });

  it('refuses a transaction in which it could miss conflicts', async () => {
    const store = await open(new PostgresStorage(pool));
    for (const level of ['REPEATABLE READ', 'SERIALIZABLE']) {
      await expect(
        inTransaction(tx => store.append([a('x')], null, { tx }), `BEGIN ISOLATION LEVEL ${level}`)
      ).rejects.toThrow(`READ COMMITTED, not ${level}`);
    }
    const client = await pool.connect();
    await expect(store.append([a('x')], null, { tx: client })).rejects.toThrow('transaction block');
    client.release();
    await store.close();
  });

  it('several transactions of the application and normal appends: exactly one wins', async () => {
    const store = await open(new PostgresStorage(pool));
    const { appendCondition } = await store.query().matchKeys({ id: 'seat' }).read();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        i % 2
          ? store.append([a('seat')], appendCondition)
          : inTransaction(tx => store.append([a('seat')], appendCondition, { tx }))
      )
    );
    expect(results.filter(r => !r.conflict)).toHaveLength(1);
    await store.close();
  });

  it('takes many events in one append, in their order', async () => {
    const store = await open(new PostgresStorage(pool));
    const many = Array.from({ length: 30_000 }, (_, n) => ({ type: 'A', data: { id: 'many', n } }));
    const { appendCondition } = await store.query().matchKeys({ id: 'many' }).read();
    await store.append(many, appendCondition);
    const { events } = await store.query().matchKeys({ id: 'many' }).read();
    expect(events.map(e => e.data.n)).toEqual(many.map(e => e.data.n));
    await store.close();
  });
});
