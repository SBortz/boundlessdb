/**
 * The checks for storages of your own: ours pass them, and broken ones do not
 */

import { describe, expect, it } from 'vitest';
import { InMemoryStorage } from '../src/index.js';
import { storageChecks } from '../src/testing.js';
import { STORAGES } from './storages.js';

describe.each(STORAGES)('%s', (_name, open) => {
  for (const { name, run } of storageChecks) it(name, () => run(open));
});

describe('notice what is broken', () => {
  type Query = InMemoryStorage['query'];
  type Append = InMemoryStorage['appendWithCondition'];
  const failed = async (create: () => InMemoryStorage) => {
    const names: string[] = [];
    for (const { name, run } of storageChecks)
      await run(async () => create()).catch(() => names.push(name));
    return names;
  };

  it('nothing with a storage that works', async () => {
    expect(await failed(() => new InMemoryStorage())).toEqual([]);
  });

  it.each<[string, () => InMemoryStorage]>([
    [
      'conditions are ignored',
      () => {
        const s = new InMemoryStorage();
        const append: Append = s.appendWithCondition.bind(s);
        return Object.assign(s, { appendWithCondition: ((e, k) => append(e, k, null)) as Append });
      },
    ],
    [
      'the check and the write are not one step',
      () => {
        const s = new InMemoryStorage();
        const append: Append = s.appendWithCondition.bind(s);
        const slow: Append = async (e, k, c) => {
          const conflicting = c ? await s.query(c.failIfEventsMatch, c.after) : [];
          await new Promise(resolve => setTimeout(resolve, 1));
          return conflicting.length > 0 ? { conflicting } : append(e, k, null);
        };
        return Object.assign(s, { appendWithCondition: slow });
      },
    ],
    [
      'backwards is ignored',
      () => {
        const s = new InMemoryStorage();
        const query: Query = s.query.bind(s);
        return Object.assign(s, { query: ((c, f, l) => query(c, f, l)) as Query });
      },
    ],
    [
      'metadata is lost',
      () => {
        const s = new InMemoryStorage();
        const query: Query = s.query.bind(s);
        const without: Query = async (...q) =>
          (await query(...q)).map(({ metadata: _, ...e }) => e);
        return Object.assign(s, { query: without });
      },
    ],
  ])('%s', async (_name, create) => {
    expect((await failed(create)).length).toBeGreaterThan(0);
  });
});
