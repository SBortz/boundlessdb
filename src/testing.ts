/**
 * Checks for storages of your own: `import { storageChecks } from 'boundlessdb/testing'`
 *
 * They say what BoundlessDB relies on. They do not depend on a test framework:
 *
 * ```typescript
 * for (const { name, run } of storageChecks) {
 *   it(name, () => run(async () => new MyStorage()));
 * }
 * ```
 */

import { DuplicateEventError } from './errors.js';
import type { EventStorage, EventToStore, StorageAppendCondition } from './storage/interface.js';
import type { ExtractedKey, QueryCondition } from './types.js';

export interface StorageCheck {
  name: string;
  /** @param open Opens an empty storage. The check closes it. */
  run(open: () => Promise<EventStorage>): Promise<void>;
}

let ids = 0;
const event = (
  type: string,
  data: unknown = {},
  more: Partial<EventToStore> = {}
): EventToStore => ({
  id: `check-${Date.now()}-${ids++}`,
  type,
  data,
  timestamp: new Date('2026-01-01T12:00:00.123Z'),
  ...more,
});
const key = (name: string, value = '1'): ExtractedKey => ({ name, value });

/** As text, without caring about the order of properties: databases may change it */
const text = (value: unknown): string =>
  JSON.stringify(value, (_, v) => {
    if (typeof v === 'bigint') return `${v}n`;
    if (v === undefined) return null;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
  });

function same(actual: unknown, expected: unknown, what: string): void {
  if (text(actual) !== text(expected)) {
    throw new Error(`${what}: expected ${text(expected)}, got ${text(actual)}`);
  }
}

async function fails(work: Promise<unknown>, what: string): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error(`${what}: expected an error`);
}

const check = (name: string, work: (storage: EventStorage) => Promise<void>): StorageCheck => ({
  name,
  run: async open => {
    const storage = await open();
    try {
      await work(storage);
    } finally {
      await storage.close();
    }
  },
});

/** Positions of what a query finds */
const positions = async (
  storage: EventStorage,
  conditions: QueryCondition[],
  ...rest: [from?: bigint, limit?: number, backwards?: boolean]
) => (await storage.query(conditions, ...rest)).map(e => e.position);

/** A1(a) B2(a,b) A3(b) B4() A5(a) */
const five = (storage: EventStorage) =>
  storage.appendWithCondition(
    [event('A'), event('B'), event('A'), event('B'), event('A')],
    [[key('a')], [key('a'), key('b')], [key('b')], [], [key('a')]],
    null
  );

export const storageChecks: StorageCheck[] = [
  check('an empty storage has no events and the position 0', async storage => {
    same(await storage.query([]), [], 'query');
    same(await storage.getLatestPosition(), 0n, 'position');
  }),

  check('gives back what was stored, with increasing positions', async storage => {
    const first = event(
      'A',
      { text: 'ä "quoted" \'single\'  ', list: [1, { deep: null }] },
      {
        metadata: { user: 'alice' },
        tags: ['vip', "it's:odd"],
      }
    );
    const { position } = await storage.appendWithCondition(
      [first, event('B')],
      [[key('a')], []],
      null
    );
    const [a, b] = await storage.query([]);
    same(
      { id: a.id, type: a.type, data: a.data, metadata: a.metadata, tags: a.tags },
      { id: first.id, type: 'A', data: first.data, metadata: first.metadata, tags: first.tags },
      'event'
    );
    same(new Date(a.timestamp).toISOString(), first.timestamp.toISOString(), 'timestamp');
    if (!(a.position < b.position)) throw new Error('Positions have to increase');
    same(position, b.position, 'returned position');
    same(await storage.getLatestPosition(), b.position, 'latest position');
    same(b.tags ?? [], [], 'tags of an event without tags');
  }),

  check(
    'finds by type and key: AND within a condition, OR between them, each event once',
    async storage => {
      await five(storage);
      const cases: [string, QueryCondition[], number[]][] = [
        ['no conditions', [], [1, 2, 3, 4, 5]],
        ['type', [{ type: 'A' }], [1, 3, 5]],
        ['types', [{ types: ['A', 'B'] }], [1, 2, 3, 4, 5]],
        ['key', [{ keys: [key('a')] }], [1, 2, 5]],
        ['keys', [{ keys: [key('a'), key('b')] }], [2]],
        ['type and key', [{ type: 'A', keys: [key('a')] }], [1, 5]],
        ['types and keys', [{ types: ['A', 'B'], keys: [key('b')] }], [2, 3]],
        ['tags', [{ tags: ['a:1'] }], [1, 2, 5]],
        ['several', [{ type: 'B' }, { keys: [key('b')] }], [2, 3, 4]],
        ['other value', [{ keys: [key('a', '2')] }], []],
        ['unknown type', [{ type: 'X' }], []],
      ];
      const all = await positions(storage, []);
      for (const [name, conditions, expected] of cases) {
        same(
          await positions(storage, conditions),
          expected.map(n => all[n - 1]),
          name
        );
      }
    }
  ),

  check('reads after a position, backwards before it, and up to a limit', async storage => {
    await five(storage);
    const p = await positions(storage, []);
    for (const conditions of [
      [],
      [{ types: ['A', 'B'] }],
      [{ keys: [key('a')] }, { type: 'A' }, { type: 'B' }],
    ]) {
      same(await positions(storage, conditions, p[2]), [p[3], p[4]], 'after');
      same(await positions(storage, conditions, p[2], undefined, true), [p[1], p[0]], 'backwards');
      same(await positions(storage, conditions, undefined, 2), [p[0], p[1]], 'limit');
      same(
        await positions(storage, conditions, undefined, 2, true),
        [p[4], p[3]],
        'backwards with limit'
      );
    }
  }),

  check('refuses an append if there is a match after the position', async storage => {
    await five(storage);
    const p = await positions(storage, []);
    const append = (condition: StorageAppendCondition) =>
      storage.appendWithCondition([event('C')], [[]], condition);
    const failIfEventsMatch = [{ keys: [key('b')] }];
    const refused = await append({ failIfEventsMatch, after: p[1] });
    same(
      refused.conflicting?.map(e => e.position),
      [p[2]],
      'conflicting events'
    );
    same((await positions(storage, [])).length, 5, 'nothing is stored after a conflict');
    same(
      (await append({ failIfEventsMatch, after: p[2] })).conflicting,
      undefined,
      'no match afterwards'
    );
    same(
      (await append({ failIfEventsMatch: [], after: p[0] })).conflicting?.length,
      5,
      'no conditions mean all'
    );
  }),

  check('checks each part of a merged condition from its own position', async storage => {
    await five(storage);
    const p = await positions(storage, []);
    const parts = [
      { failIfEventsMatch: [{ keys: [key('b')] }], after: p[2] },
      { failIfEventsMatch: [{ keys: [key('a')] }, { type: 'B' }], after: p[0] },
    ];
    const condition = {
      failIfEventsMatch: parts.flatMap(x => x.failIfEventsMatch),
      after: p[0],
      parts,
    };
    const { conflicting } = await storage.appendWithCondition([event('C')], [[]], condition);
    same(
      conflicting?.map(e => e.position),
      [p[1], p[3], p[4]],
      'conflicts, each once and in order'
    );
  }),

  check('of many conditional appends at once exactly one wins', async storage => {
    const condition = { failIfEventsMatch: [{ keys: [key('seat')] }], after: 0n };
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        storage.appendWithCondition([event('A')], [[key('seat')]], condition)
      )
    );
    same(results.filter(r => !r.conflicting).length, 1, 'winners');
    same((await positions(storage, [])).length, 1, 'stored events');
  }),

  check('stores all events of an append or none', async storage => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await fails(
      storage.appendWithCondition([event('A'), event('B', circular)], [[key('a')], []], null),
      'data that cannot be stored'
    );
    const twice = event('A');
    await storage.appendWithCondition([twice], [[]], null);
    const error = await fails(
      storage.appendWithCondition(
        [event('B'), { ...event('C'), id: twice.id }],
        [[key('a')], []],
        null
      ),
      'an id that is already stored'
    );
    if (!(error instanceof DuplicateEventError))
      throw new Error('The same id has to be a DuplicateEventError');
    same((await positions(storage, [])).length, 1, 'stored events');
    same(await positions(storage, [{ keys: [key('a')] }]), [], 'keys of what was not stored');
  }),

  check('a reader that remembers its position misses nothing while others write', async storage => {
    const seen: string[] = [];
    let position = 0n;
    const read = async () => {
      for (const e of await storage.query([], position)) {
        seen.push(e.id);
        position = e.position;
      }
    };
    let writing = true;
    const reader = (async () => {
      while (writing) {
        await read();
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    })();
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let i = 0; i < 20; i++)
          await storage.appendWithCondition([event('A')], [[key('a')]], null);
      })
    );
    writing = false;
    await reader;
    await read();
    same([seen.length, new Set(seen).size], [120, 120], 'events seen, and different ones');
  }),

  check('optional: onAppend() tells of appends until it is stopped', async storage => {
    if (!storage.onAppend) return;
    let told = 0;
    const stop = storage.onAppend(() => void told++);
    await storage.appendWithCondition([event('A')], [[]], null);
    for (let i = 0; told === 0 && i < 200; i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    if (told === 0) throw new Error('onAppend() has not told of the append');
    stop();
    await new Promise(resolve => setTimeout(resolve, 50));
    const before = told;
    await storage.appendWithCondition([event('A')], [[]], null);
    await new Promise(resolve => setTimeout(resolve, 50));
    same(told, before, 'calls after stopping');
  }),

  check('optional: hasEvent() knows the ids', async storage => {
    if (!storage.hasEvent) return;
    const stored = event('A');
    await storage.appendWithCondition([stored], [[]], null);
    same(
      [await storage.hasEvent(stored.id), await storage.hasEvent('other')],
      [true, false],
      'hasEvent'
    );
  }),

  check('optional: projections keep state and position together', async storage => {
    const { projections } = storage;
    if (!projections) return;
    const save = (from: bigint, to: bigint, states: [string, unknown][], handle?: () => void) =>
      projections.save({ name: 'check', version: 1, from, to, states: new Map(states), handle });
    same(await projections.loadPosition('check', 1), 0n, 'position at the beginning');
    same(
      await save(0n, 5n, [
        ['x', { n: 1 }],
        ['y', 2],
      ]),
      true,
      'first save'
    );
    same(await save(0n, 9n, [['x', 'wrong']]), false, 'save from another position');
    await fails(
      save(5n, 6n, [['x', 'wrong']], () => {
        throw new Error('handler');
      }),
      'a failing handler'
    );
    same(await projections.loadPosition('check', 1), 5n, 'position afterwards');
    same(
      [...(await projections.loadStates('check', 1))],
      [
        ['x', { n: 1 }],
        ['y', 2],
      ],
      'states'
    );
    same(await save(5n, 6n, [['x', undefined]]), true, 'second save');
    same(
      [...(await projections.loadStates('check', 1, ['x', 'y']))],
      [['y', 2]],
      'states after removing one'
    );
    same([...(await projections.loadStates('check', 2))], [], 'states of another version');
    await projections.remove('check');
    same(await projections.loadPosition('check', 1), 0n, 'position after removing');
  }),

  check('optional: keys for personal data', async storage => {
    const { subjectKeys } = storage;
    if (!subjectKeys) return;
    const one = { id: '1', key: 'a' };
    same(await subjectKeys.create('p', one), one, 'first key');
    same(await subjectKeys.create('p', { id: '2', key: 'b' }), one, 'the first key stays');
    same([...(await subjectKeys.load(['p', 'q']))], [['p', one]], 'load');
    await subjectKeys.remove('p');
    same((await subjectKeys.load(['p'])).size, 0, 'keys after removing');
  }),

  check(
    'optional: replaceData() changes the data of these events and nothing else',
    async storage => {
      if (!storage.replaceData) return;
      await five(storage);
      const before = await storage.query([]);
      await storage.replaceData([
        { position: before[3].position, data: { text: "it's", list: [null] } },
        { position: before[1].position, data: { n: 2 } },
      ]);
      const expected = before.map((e, i) => ({
        ...e,
        data: i === 3 ? { text: "it's", list: [null] } : i === 1 ? { n: 2 } : e.data,
      }));
      same(await storage.query([]), expected, 'events');
      same(
        await positions(storage, [{ keys: [key('a')] }]),
        [1, 2, 5].map(i => before[i - 1].position),
        'by key'
      );
    }
  ),
];
