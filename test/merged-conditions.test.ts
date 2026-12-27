/**
 * Merged append conditions: each part counts from its own read
 */

import { describe, expect, it } from 'vitest';
import { type AppendCondition, createEventStore, mergeConditions } from '../src/index.js';
import { STORAGES } from './storages.js';

const consistency = {
  eventTypes: Object.fromEntries(
    ['Cart', 'Stock'].map(type => [type, { keys: [{ name: 'id', path: 'data.id' }] }])
  ),
};
const cart = { type: 'Cart', data: { id: '1' } };
const stock = { type: 'Stock', data: { id: '1' } };

describe.each(STORAGES)('merged conditions (%s)', (_name, open) => {
  const start = async () => {
    const store = createEventStore({ storage: await open(), consistency });
    await store.append([cart, stock], null);
    return {
      store,
      read: (type: string) => store.query().matchTypeAndKeys(type, { id: '1' }).read(),
    };
  };

  it('notices what was appended between the two reads', async () => {
    const { store, read } = await start();
    const first = await read('Cart');
    await store.append([cart, stock], null);
    const second = await read('Stock');
    const result = await store.append(
      [cart],
      first.appendCondition.mergeWith(second.appendCondition)
    );
    expect(result.conflict).toBe(true);
    if (result.conflict) expect(result.conflictingEvents.map(e => e.position)).toEqual([3n]);
    // The new condition covers everything seen by now
    expect((await store.append([cart], result.appendCondition)).conflict).toBe(false);
    await store.close();
  });

  it('does not report what the second read already knew', async () => {
    const { store, read } = await start();
    const first = await read('Cart');
    await store.append([stock], null);
    const second = await read('Stock');
    const merged = mergeConditions(first.appendCondition, second.appendCondition);
    expect((await store.append([cart], merged)).conflict).toBe(false);
    await store.close();
  });

  it('still misses nothing after a trip through JSON without the parts', async () => {
    const { store, read } = await start();
    const first = await read('Cart');
    await store.append([cart], null);
    const { failIfEventsMatch, after } = mergeConditions(
      first.appendCondition,
      (await read('Stock')).appendCondition
    );
    expect((await store.append([cart], { failIfEventsMatch, after })).conflict).toBe(true);
    await store.close();
  });

  it('agrees with a simple model over many random runs', async () => {
    const { store } = await start();
    const TYPES = ['Cart', 'Stock'];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let conflicts = 0;
    for (let run = 0; run < 60; run++) {
      const reads: { type: string; id: string; seen: Set<bigint>; condition: AppendCondition }[] =
        [];
      for (let step = 0; step < 6; step++) {
        const type = TYPES[random(2)];
        const id = String(random(3));
        if (random(2)) await store.append([{ type, data: { id } }], null);
        else {
          const r = await store.query().matchTypeAndKeys(type, { id }).read();
          reads.push({
            type,
            id,
            seen: new Set(r.events.map(e => e.position)),
            condition: r.appendCondition,
          });
        }
      }
      if (reads.length === 0) continue;
      const expected = (await store.all().read()).events
        .filter(e =>
          reads.some(
            r =>
              r.type === e.type && r.id === (e.data as { id: string }).id && !r.seen.has(e.position)
          )
        )
        .map(e => e.position);
      const result = await store.append([cart], mergeConditions(...reads.map(r => r.condition)));
      expect(result.conflict ? result.conflictingEvents.map(e => e.position) : []).toEqual(
        expected
      );
      if (result.conflict) conflicts++;
    }
    expect(conflicts).toBeGreaterThan(10);
    expect(conflicts).toBeLessThan(50);
    await store.close();
  });
});
