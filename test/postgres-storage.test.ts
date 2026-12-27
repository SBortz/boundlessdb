/**
 * Tests for PostgreSQL Storage implementation
 *
 * These tests require a running PostgreSQL instance.
 * Set POSTGRES_URL environment variable to run them.
 *
 * Example:
 *   POSTGRES_URL=postgresql://localhost/boundless_test npm test -- postgres-storage
 *
 * Or use Docker:
 *   docker run --name boundless-pg -e POSTGRES_PASSWORD=test -p 5432:5432 -d postgres
 *   POSTGRES_URL=postgresql://postgres:test@localhost/postgres npm test -- postgres-storage
 */

import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgresStorage } from '../src/storage/postgres.js';
import type { EventToStore } from '../src/storage/interface.js';
import type { ExtractedKey } from '../src/types.js';

const POSTGRES_URL = process.env.POSTGRES_URL;

const createTestEvent = (id: string, type: string, data: unknown): EventToStore => ({
  id,
  type,
  data,
  timestamp: new Date('2026-02-20T10:00:00Z'),
});

/** Append without a condition, returns the position of the last event */
const append = async (to: PostgresStorage, events: EventToStore[], keys: ExtractedKey[][]) =>
  (await to.appendWithCondition(events, keys, null)).position;

describe.skipIf(!POSTGRES_URL)('PostgresStorage', () => {
  let storage: PostgresStorage;

  beforeAll(async () => {
    storage = new PostgresStorage(POSTGRES_URL!);
    await storage.init();
  });

  beforeEach(async () => {
    await storage.clear();
    // clear() keeps the metadata, also between runs against the same database
    await (storage as unknown as { pool: Pool }).pool.query(
      `DELETE FROM metadata WHERE key <> 'schema_version'`
    );
  });

  afterAll(async () => {
    await storage.close();
  });

  it('returns events matching several overlapping conditions once', async () => {
    for (const [id, student] of [
      ['e1', 'alice'],
      ['e2', 'bob'],
      ['e3', 'alice'],
    ]) {
      await storage.appendWithCondition(
        [createTestEvent(id, 'Subscribed', { student })],
        [
          [
            { name: 'course', value: 'cs101' },
            { name: 'student', value: student },
          ],
        ],
        null
      );
    }
    const conditions = [
      { keys: [{ name: 'course', value: 'cs101' }] },
      { keys: [{ name: 'student', value: 'alice' }] },
      { type: 'Subscribed' },
    ];

    const ids = async (limit?: number, backwards?: boolean) =>
      (await storage.query(conditions, undefined, limit, backwards)).map(e => e.id);

    expect(await ids()).toEqual(['e1', 'e2', 'e3']);
    expect(await ids(2)).toEqual(['e1', 'e2']);
    expect(await ids(2, true)).toEqual(['e3', 'e2']);
  });

  describe('append', () => {
    it('appends single event', async () => {
      const pos = await append(
        storage,
        [createTestEvent('e1', 'TestEvent', { value: 1 })],
        [[{ name: 'key', value: 'a' }]]
      );

      expect(pos).toBe(1n);
    });

    it('appends multiple events atomically', async () => {
      const pos = await append(
        storage,
        [
          createTestEvent('e1', 'TestEvent', { value: 1 }),
          createTestEvent('e2', 'TestEvent', { value: 2 }),
          createTestEvent('e3', 'TestEvent', { value: 3 }),
        ],
        [
          [{ name: 'key', value: 'a' }],
          [{ name: 'key', value: 'b' }],
          [{ name: 'key', value: 'c' }],
        ]
      );

      expect(pos).toBe(3n);
    });

    it('increments position correctly', async () => {
      await append(
        storage,
        [createTestEvent('e1', 'TestEvent', { value: 1 })],
        [[{ name: 'key', value: 'a' }]]
      );

      const pos = await append(
        storage,
        [createTestEvent('e2', 'TestEvent', { value: 2 })],
        [[{ name: 'key', value: 'b' }]]
      );

      expect(pos).toBe(2n);
    });

    it('throws if events and keys arrays have different lengths', async () => {
      await expect(
        append(
          storage,
          [createTestEvent('e1', 'TestEvent', { value: 1 })],
          [] // Empty keys array
        )
      ).rejects.toThrow();
    });

    it('stores metadata correctly', async () => {
      await append(
        storage,
        [{ ...createTestEvent('e1', 'TestEvent', { value: 1 }), metadata: { userId: 'alice' } }],
        [[{ name: 'key', value: 'a' }]]
      );

      // Use query API instead of getAllEvents
      const events = await storage.query([]);
      expect(events[0].metadata).toEqual({ userId: 'alice' });
    });
  });

  describe('query', () => {
    beforeEach(async () => {
      // Set up test data
      await append(
        storage,
        [
          createTestEvent('e1', 'TypeA', { value: 1 }),
          createTestEvent('e2', 'TypeB', { value: 2 }),
          createTestEvent('e3', 'TypeA', { value: 3 }),
          createTestEvent('e4', 'TypeA', { value: 4 }),
        ],
        [
          [{ name: 'category', value: 'x' }],
          [{ name: 'category', value: 'y' }],
          [{ name: 'category', value: 'x' }],
          [{ name: 'category', value: 'z' }],
        ]
      );
    });

    it('queries by type and key', async () => {
      const events = await storage.query([{ type: 'TypeA', key: 'category', value: 'x' }]);

      expect(events).toHaveLength(2);
      expect(events[0].data).toEqual({ value: 1 });
      expect(events[1].data).toEqual({ value: 3 });
    });

    it('queries with OR conditions', async () => {
      const events = await storage.query([
        { type: 'TypeA', key: 'category', value: 'x' },
        { type: 'TypeB', key: 'category', value: 'y' },
      ]);

      expect(events).toHaveLength(3);
    });

    it('respects fromPosition', async () => {
      const events = await storage.query(
        [{ type: 'TypeA', key: 'category', value: 'x' }],
        1n // Skip first event
      );

      expect(events).toHaveLength(1);
      expect(events[0].data).toEqual({ value: 3 });
    });

    it('respects limit', async () => {
      const events = await storage.query(
        [{ type: 'TypeA', key: 'category', value: 'x' }],
        undefined,
        1
      );

      expect(events).toHaveLength(1);
    });

    it('returns empty for no matches', async () => {
      const events = await storage.query([{ type: 'TypeC', key: 'category', value: 'x' }]);

      expect(events).toEqual([]);
    });

    it('returns all events for empty conditions', async () => {
      const events = await storage.query([]);
      expect(events.map(e => e.position)).toEqual([1n, 2n, 3n, 4n]);
    });

    it('orders by position', async () => {
      const events = await storage.query([
        { type: 'TypeA', key: 'category', value: 'x' },
        { type: 'TypeA', key: 'category', value: 'z' },
      ]);

      expect(events[0].position).toBe(1n);
      expect(events[1].position).toBe(3n);
      expect(events[2].position).toBe(4n);
    });
  });

  describe('query from a position', () => {
    beforeEach(async () => {
      await append(
        storage,
        [
          createTestEvent('e1', 'TestEvent', { value: 1 }),
          createTestEvent('e2', 'TestEvent', { value: 2 }),
          createTestEvent('e3', 'TestEvent', { value: 3 }),
        ],
        [
          [{ name: 'key', value: 'a' }],
          [{ name: 'key', value: 'a' }],
          [{ name: 'key', value: 'a' }],
        ]
      );
    });

    it('returns events after position', async () => {
      const events = await storage.query([{ type: 'TestEvent', key: 'key', value: 'a' }], 1n);

      expect(events).toHaveLength(2);
      expect(events[0].position).toBe(2n);
      expect(events[1].position).toBe(3n);
    });

    it('returns empty when no events since position', async () => {
      const events = await storage.query([{ type: 'TestEvent', key: 'key', value: 'a' }], 3n);

      expect(events).toEqual([]);
    });
  });

  describe('getLatestPosition', () => {
    it('returns 0 for empty store', async () => {
      const pos = await storage.getLatestPosition();
      expect(pos).toBe(0n);
    });

    it('returns latest position after appends', async () => {
      await append(storage, [createTestEvent('e1', 'TestEvent', {})], [[]]);
      await append(storage, [createTestEvent('e2', 'TestEvent', {})], [[]]);

      const pos = await storage.getLatestPosition();
      expect(pos).toBe(2n);
    });
  });

  describe('multiple keys per event', () => {
    it('indexes all keys for an event', async () => {
      await append(
        storage,
        [createTestEvent('e1', 'MultiKey', { a: 1, b: 2 })],
        [
          [
            { name: 'keyA', value: 'x' },
            { name: 'keyB', value: 'y' },
          ],
        ]
      );

      // Should find by either key
      const byA = await storage.query([{ type: 'MultiKey', key: 'keyA', value: 'x' }]);
      const byB = await storage.query([{ type: 'MultiKey', key: 'keyB', value: 'y' }]);

      expect(byA).toHaveLength(1);
      expect(byB).toHaveLength(1);
      expect(byA[0].id).toBe(byB[0].id);
    });
  });

  describe('metadata methods', () => {
    it('stores and retrieves config hash', async () => {
      await storage.setConfigHash('abc123');
      const hash = await storage.getConfigHash();
      expect(hash).toBe('abc123');
    });

    it('returns null for missing config hash', async () => {
      const hash = await storage.getConfigHash();
      expect(hash).toBeNull();
    });

    it('updates existing config hash', async () => {
      await storage.setConfigHash('abc123');
      await storage.setConfigHash('xyz789');
      const hash = await storage.getConfigHash();
      expect(hash).toBe('xyz789');
    });
  });

  describe('reindex', () => {
    it('reindexes all events with new keys', async () => {
      // Add events with original keys
      await append(
        storage,
        [
          createTestEvent('e1', 'TestEvent', { newKey: 'value1' }),
          createTestEvent('e2', 'TestEvent', { newKey: 'value2' }),
        ],
        [[{ name: 'oldKey', value: 'old1' }], [{ name: 'oldKey', value: 'old2' }]]
      );

      // Reindex with new key extractor
      await storage.reindex(event => [
        { name: 'newKey', value: (event.data as { newKey: string }).newKey },
      ]);

      // Old keys should not work
      const oldResults = await storage.query([{ type: 'TestEvent', key: 'oldKey', value: 'old1' }]);
      expect(oldResults).toHaveLength(0);

      // New keys should work
      const newResults = await storage.query([
        { type: 'TestEvent', key: 'newKey', value: 'value1' },
      ]);
      expect(newResults).toHaveLength(1);
      expect(newResults[0].id).toBe('e1');
    });
  });

  describe('query with no conditions (get all events)', () => {
    it('returns all events in order', async () => {
      await append(
        storage,
        [
          createTestEvent('e1', 'TypeA', { value: 1 }),
          createTestEvent('e2', 'TypeB', { value: 2 }),
        ],
        [[{ name: 'key', value: 'a' }], [{ name: 'key', value: 'b' }]]
      );

      // Use query API with empty conditions to get all events
      const events = await storage.query([]);
      expect(events).toHaveLength(2);
      expect(events[0].id).toBe('e1');
      expect(events[1].id).toBe('e2');
    });
  });

  describe('clear', () => {
    it('removes all data', async () => {
      await append(
        storage,
        [createTestEvent('e1', 'TestEvent', {})],
        [[{ name: 'key', value: 'a' }]]
      );

      await storage.clear();

      // Use query API to verify all data is cleared
      const events = await storage.query([]);
      const pos = await storage.getLatestPosition();

      expect(events).toEqual([]);
      expect(pos).toBe(0n);
    });

    it('resets position sequence', async () => {
      await append(storage, [createTestEvent('e1', 'TestEvent', {})], [[]]);
      await storage.clear();

      const pos = await append(storage, [createTestEvent('e2', 'TestEvent', {})], [[]]);

      expect(pos).toBe(1n);
    });
  });

  describe('simultaneous appends', () => {
    const event = (n: number) => createTestEvent(`e${n}`, 'TestEvent', { n });
    const key = [[{ name: 'key', value: 'a' }]];

    it('never makes a later position visible before an earlier one', async () => {
      // A slow append holds the lock and has its position, but has not committed yet
      const slow = await (storage as unknown as { pool: Pool }).pool.connect();
      let finished = false;
      try {
        await slow.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        await slow.query('LOCK TABLE append_lock IN EXCLUSIVE MODE');
        await slow.query(
          `INSERT INTO events (event_id, event_type, data, timestamp) VALUES ('slow', 'TestEvent', '{}', now())`
        );
        await slow.query(
          `INSERT INTO event_keys (position, key_name, key_value) SELECT max(position), 'key', 'a' FROM events`
        );

        const fast = append(storage, [event(1)], key).then(position => {
          finished = true;
          return position;
        });
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(finished).toBe(false);
        // Reading does not wait
        expect(await storage.query([])).toEqual([]);

        await slow.query('COMMIT');
        expect(await fast).toBe(2n);
        expect((await storage.query([])).map(e => e.id)).toEqual(['slow', 'e1']);
      } finally {
        slow.release();
      }
    });

    it('a reader that remembers its position misses nothing', async () => {
      const seen: string[] = [];
      let position = 0n;
      const catchUp = async () => {
        for (const e of await storage.query([], position)) {
          seen.push(e.id);
          position = e.position;
        }
      };
      let writing = true;
      const reader = (async () => {
        while (writing) await catchUp();
      })();
      await Promise.all(
        Array.from({ length: 8 }, async (_, w) => {
          for (let i = 0; i < 40; i++) await append(storage, [event(w * 100 + i)], key);
        })
      );
      writing = false;
      await reader;
      await catchUp();
      expect(seen).toHaveLength(320);
      expect(new Set(seen).size).toBe(320);
    });

    it('lets exactly one of several identical conditional appends win', async () => {
      const condition = {
        failIfEventsMatch: [{ type: 'TestEvent', key: 'key', value: 'a' }],
        after: 0n,
      };
      const results = await Promise.all(
        Array.from({ length: 12 }, (_, n) =>
          storage.appendWithCondition([event(n)], key, condition)
        )
      );
      expect(results.filter(r => !r.conflicting)).toHaveLength(1);
      expect(await storage.query([])).toHaveLength(1);
    });
  });

  it('is fast even if PostgreSQL has wrong numbers about the tables', async () => {
    // What an autovacuum during a big append leaves behind
    const pool = (storage as unknown as { pool: Pool }).pool;
    const n = 20_000;
    await append(
      storage,
      Array.from({ length: n }, (_, i) =>
        createTestEvent(`e${i}`, i % 2 ? 'A' : 'B', { text: 'x'.repeat(200) })
      ),
      Array.from({ length: n }, () => [
        { name: 'a', value: '1' },
        { name: 'b', value: '1' },
      ])
    );
    await pool.query(
      "UPDATE pg_class SET reltuples = 1 WHERE relname IN ('events', 'events_pkey')"
    );
    await pool.query("UPDATE pg_class SET reltuples = 0 WHERE relname LIKE 'event_keys%'");
    // Only the primary key may offer a way to an event by its position
    const { rows } = await pool.query(
      `SELECT indexrelid::regclass::text AS name FROM pg_index
       WHERE indrelid = 'events'::regclass
         AND (SELECT attnum FROM pg_attribute WHERE attrelid = 'events'::regclass AND attname = 'position') = ANY(indkey)`
    );
    expect(rows).toEqual([{ name: 'events_pkey' }]);
    const a = { name: 'a', value: '1' };
    const both = [a, { name: 'b', value: '1' }];
    const started = performance.now();
    for (const condition of [
      { keys: [a] },
      { keys: both },
      { type: 'A', keys: [a] },
      { type: 'A', keys: both },
      { types: ['A', 'B'], keys: [a] },
      { types: ['A', 'B'], keys: both },
    ]) {
      expect((await storage.query([condition])).length).toBe('type' in condition ? n / 2 : n);
    }
    expect(performance.now() - started).toBeLessThan(4000);
    await pool.query('ANALYZE events, event_keys');
  });

  describe('initialization', () => {
    it('throws if not initialized', async () => {
      const uninitStorage = new PostgresStorage(POSTGRES_URL!);

      await expect(
        append(uninitStorage, [createTestEvent('e1', 'Test', {})], [[]])
      ).rejects.toThrow('not initialized');

      await uninitStorage.close();
    });

    it('can be initialized multiple times safely', async () => {
      const newStorage = new PostgresStorage(POSTGRES_URL!);
      await newStorage.init();
      await newStorage.init(); // Should not throw
      await newStorage.close();
    });
  });
});
