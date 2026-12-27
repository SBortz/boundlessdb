/**
 * Tests for batch reindex and config mismatch behavior
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { EventStore, InMemoryStorage, SqliteStorage } from '../src/index.js';
import { KeyExtractor } from '../src/config/extractor.js';
import type { ConsistencyConfig, ExtractedKey, StoredEvent } from '../src/types.js';

const CONFIG_A: ConsistencyConfig = {
  eventTypes: {
    TestEvent: {
      keys: [{ name: 'key', path: 'data.value' }],
    },
  },
};

const CONFIG_B: ConsistencyConfig = {
  eventTypes: {
    TestEvent: {
      keys: [
        { name: 'key', path: 'data.value' },
        { name: 'extra', path: 'data.extra' },
      ],
    },
  },
};

function makeExtractor(config: ConsistencyConfig) {
  const extractor = new KeyExtractor(config);
  return (event: StoredEvent): ExtractedKey[] =>
    extractor.extract({ type: event.type, data: event.data, metadata: event.metadata });
}

describe('reindexBatch', () => {
  describe('SqliteStorage', () => {
    let storage: SqliteStorage;

    beforeEach(() => {
      storage = new SqliteStorage(':memory:');
    });

    it('reindexes all events in batches', async () => {
      // Insert events using store with CONFIG_A
      const store = new EventStore({ storage, consistency: CONFIG_A });
      for (let i = 0; i < 25; i++) {
        await store.append([{ type: 'TestEvent', data: { value: `v${i}`, extra: `e${i}` } }], null);
      }

      // Reindex with CONFIG_B's key extraction (adds 'extra' key)
      const result = storage.reindexBatch(makeExtractor(CONFIG_B), {
        batchSize: 10,
      });

      expect(result.events).toBe(25);
      // CONFIG_B extracts 2 keys per event
      expect(result.keys).toBe(50);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('calls onProgress after each batch', async () => {
      const store = new EventStore({ storage, consistency: CONFIG_A });
      for (let i = 0; i < 30; i++) {
        await store.append([{ type: 'TestEvent', data: { value: `v${i}`, extra: `e${i}` } }], null);
      }

      const progressCalls: Array<[number, number]> = [];
      storage.reindexBatch(makeExtractor(CONFIG_B), {
        batchSize: 10,
        onProgress: (done, total) => {
          progressCalls.push([done, total]);
        },
      });

      // 30 events with batch size 10 = 3 batches
      expect(progressCalls).toHaveLength(3);
      expect(progressCalls[0]).toEqual([10, 30]);
      expect(progressCalls[1]).toEqual([20, 30]);
      expect(progressCalls[2]).toEqual([30, 30]);
    });

    it('handles empty store', () => {
      const result = storage.reindexBatch(makeExtractor(CONFIG_A));
      expect(result.events).toBe(0);
      expect(result.keys).toBe(0);
    });

    it('updates keys correctly (verifiable via query)', async () => {
      // Store events with CONFIG_A (only 'key' extracted)
      const store = new EventStore({ storage, consistency: CONFIG_A });
      await store.append([{ type: 'TestEvent', data: { value: 'hello', extra: 'world' } }], null);

      // Query by 'extra' key should find nothing (not indexed with CONFIG_A)
      const beforeReindex = await storage.query([
        { type: 'TestEvent', key: 'extra', value: 'world' },
      ]);
      expect(beforeReindex).toHaveLength(0);

      // Reindex with CONFIG_B (adds 'extra' key)
      storage.reindexBatch(makeExtractor(CONFIG_B), { batchSize: 5 });

      // Now query by 'extra' key should find the event
      const afterReindex = await storage.query([
        { type: 'TestEvent', key: 'extra', value: 'world' },
      ]);
      expect(afterReindex).toHaveLength(1);
      expect(afterReindex[0].data).toEqual({ value: 'hello', extra: 'world' });
    });

    it('continues after an interruption', async () => {
      const store = new EventStore({ storage, consistency: CONFIG_A });
      for (let i = 0; i < 20; i++) {
        await store.append([{ type: 'TestEvent', data: { value: `v${i}`, extra: `e${i}` } }], null);
      }
      const options = { batchSize: 5, configHash: 'b' };
      let seen = 0;
      expect(() =>
        storage.reindexBatch(event => {
          if (++seen > 12) throw new Error('power cut');
          return makeExtractor(CONFIG_B)(event);
        }, options)
      ).toThrow('power cut');
      // Until the switch the old index is in use
      expect(await storage.query([{ keys: [{ name: 'extra', value: 'e1' }] }])).toHaveLength(0);
      expect(await storage.query([{ keys: [{ name: 'key', value: 'v1' }] }])).toHaveLength(1);

      const progress: [number, number][] = [];
      const result = storage.reindexBatch(makeExtractor(CONFIG_B), {
        ...options,
        onProgress: (done, total) => void progress.push([done, total]),
      });
      expect(progress[0]).toEqual([15, 20]);
      expect(result.events).toBe(20);
      expect(result.keys).toBe(20); // the other ten events were done before
      for (const i of [1, 9, 10, 19]) {
        expect(await storage.query([{ keys: [{ name: 'extra', value: `e${i}` }] }])).toHaveLength(
          1
        );
      }
    });
  });

  describe('InMemoryStorage', () => {
    let storage: InMemoryStorage;

    beforeEach(() => {
      storage = new InMemoryStorage();
    });

    it('reindexes all events', async () => {
      // Insert events with simple append (via EventStore)
      const store = new EventStore({ storage, consistency: CONFIG_A });
      for (let i = 0; i < 10; i++) {
        await store.append([{ type: 'TestEvent', data: { value: `v${i}`, extra: `e${i}` } }], null);
      }

      const result = storage.reindexBatch(makeExtractor(CONFIG_B));

      expect(result.events).toBe(10);
      expect(result.keys).toBe(20); // 2 keys per event with CONFIG_B
    });

    it('calls onProgress', async () => {
      const store = new EventStore({ storage, consistency: CONFIG_A });
      for (let i = 0; i < 5; i++) {
        await store.append([{ type: 'TestEvent', data: { value: `v${i}`, extra: `e${i}` } }], null);
      }

      const progressCalls: Array<[number, number]> = [];
      storage.reindexBatch(makeExtractor(CONFIG_B), {
        onProgress: (done, total) => {
          progressCalls.push([done, total]);
        },
      });

      // Called once per event
      expect(progressCalls).toHaveLength(5);
      expect(progressCalls[4]).toEqual([5, 5]);
    });

    it('handles empty store', () => {
      const result = storage.reindexBatch(makeExtractor(CONFIG_A));
      expect(result.events).toBe(0);
      expect(result.keys).toBe(0);
    });
  });
});

describe('EventStore throws on config hash mismatch', () => {
  it('throws when SqliteStorage has different config hash', async () => {
    const storage = new SqliteStorage(':memory:');

    // Create store with CONFIG_A (stores hash)
    const store1 = new EventStore({ storage, consistency: CONFIG_A });
    await store1.append([{ type: 'TestEvent', data: { value: 'test' } }], null);

    // Try to create store with CONFIG_B (different hash) — should throw
    expect(() => {
      new EventStore({ storage, consistency: CONFIG_B });
    }).toThrow('Config hash mismatch');
  });

  it('does not throw on first run (no stored hash)', () => {
    const storage = new SqliteStorage(':memory:');
    expect(() => {
      new EventStore({ storage, consistency: CONFIG_A });
    }).not.toThrow();
  });

  it('does not throw when config matches stored hash', () => {
    const storage = new SqliteStorage(':memory:');

    // Create store, store hash
    new EventStore({ storage, consistency: CONFIG_A });

    // Create again with same config — should not throw
    expect(() => {
      new EventStore({ storage, consistency: CONFIG_A });
    }).not.toThrow();
  });

  it('works after explicit reindexBatch + hash update', async () => {
    const storage = new SqliteStorage(':memory:');

    // Create store with CONFIG_A
    const store1 = new EventStore({ storage, consistency: CONFIG_A });
    await store1.append([{ type: 'TestEvent', data: { value: 'test', extra: 'data' } }], null);

    // Manually reindex with CONFIG_B
    storage.reindexBatch(makeExtractor(CONFIG_B));

    // Compute and store new hash (FNV-1a, same as EventStore)
    function sortObjectKeys(obj: unknown): unknown {
      if (obj === null || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(sortObjectKeys);
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(obj).sort()) {
        sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
      }
      return sorted;
    }

    const normalized = JSON.stringify(sortObjectKeys(CONFIG_B));
    let hash = 0x811c9dc5;
    for (let i = 0; i < normalized.length; i++) {
      hash ^= normalized.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    const newHash = (hash >>> 0).toString(16).padStart(8, '0');
    storage.setConfigHash(newHash);

    // Now creating store with CONFIG_B should work
    expect(() => {
      new EventStore({ storage, consistency: CONFIG_B });
    }).not.toThrow();
  });
});

describe('scripts/reindex.ts', () => {
  const run = (...args: string[]) =>
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/reindex.ts', ...args], {
      encoding: 'utf8',
    });

  it('lets the store start again with the new config', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'boundless-reindex-'));
    try {
      const db = join(dir, 'events.sqlite');
      const configFile = join(dir, 'config.mjs');
      writeFileSync(configFile, `export default ${JSON.stringify(CONFIG_B)};`);

      const before = new EventStore({ storage: new SqliteStorage(db), consistency: CONFIG_A });
      await before.append(
        [{ type: 'TestEvent', data: { value: 'v', extra: 'e' }, tags: ['vip'] }],
        null
      );
      await before.close();
      expect(
        () => new EventStore({ storage: new SqliteStorage(db), consistency: CONFIG_B })
      ).toThrow('Config hash mismatch');

      run('--config', configFile, '--db', db);

      const after = new EventStore({ storage: new SqliteStorage(db), consistency: CONFIG_B });
      expect((await after.query().matchKeys({ extra: 'e' }).read()).count).toBe(1);
      expect((await after.query().matchTags('vip').read()).count).toBe(1);
      await after.close();
      expect(run('--config', configFile, '--db', db)).toContain('No reindex needed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
