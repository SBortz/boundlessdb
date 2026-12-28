// Rush in fast motion: no chaos, nothing is left lying around, and more hands help.

import { describe, expect, it } from 'vitest';
import type { Station } from '../src/domain/events';
import { Operation, ME, NAMES } from '../src/simulation/operation';
import { seconds } from '../src/domain/time';
import { situation, waitTimes } from '../src/simulation/situation';
import { summary, random } from './helpers';

async function rush(orders: number, helpers: Station[], seed = 7) {
  const b = new Operation(0, random(seed));
  b.crowd = 'none';
  await b.openUp();
  b.setCrowd('none');
  b.speed = 1;
  for (const s of helpers) await b.dispatch(s);
  const bottleneck = new Set<Station>();
  let mostPatties = 0;
  const start = b.now + 60;
  let n = 0;
  for (let i = 0; i < 40000; i++) {
    await b.step(500);
    if (n < orders && b.now >= start + n * 20) { n++; await b.orderYourself(2, (n % 12) + 1); }
    for (const l of situation(b.kitchen.shift.view()!, b.clock).stations) if (l.bottleneck) bottleneck.add(l.station);
    const g = b.kitchen.grill.view()!;
    mostPatties = Math.max(mostPatties, [...g.onTheGrill, ...g.keptWarm].reduce((n, l) => n + l.count, 0));
    if (n === orders && b.kitchen.status.view().every(x => x.status === 'Served')) break;
  }
  const e = b.kitchen.ledger.map(p => p.event);
  return { b, e, bottleneck, mostPatties, duration: b.now - start, number: (t: string) => e.filter(x => x.type === t).length };
}

describe('Rush', () => {
  it('one person for each station: everything arrives, assembly becomes the bottleneck', async () => {
    const r = await rush(15, []);
    expect(r.number('OrderServed')).toBe(15);
    expect(r.number('AssemblyStarted')).toBe(30);
    expect(r.number('PattiesDiscarded')).toBe(0);
    expect(r.mostPatties).toBeLessThanOrEqual(6);
    expect(r.bottleneck).toContain('Assembly');
    expect(r.bottleneck).not.toContain('Grill');
  });

  it('burgers are started in the order they were placed', async () => {
    const r = await rush(12, ['Assembly']);
    const started = r.e.flatMap(x => (x.type === 'AssemblyStarted' ? [x.data.burger] : []));
    // Two who reach out at the same moment are in the ledger in any order
    const sorted = [...started].sort();
    started.forEach((x, i) => expect(Math.abs(sorted.indexOf(x) - i)).toBeLessThanOrEqual(1));
  });

  it('help in the right place makes it much faster', async () => {
    const alone = await rush(15, []);
    const asTwo = await rush(15, ['Assembly']);
    const wrong = await rush(15, ['Buns']);
    expect(asTwo.duration).toBeLessThan(alone.duration * 0.7);
    expect(wrong.duration).toBeGreaterThan(alone.duration * 0.9);
  }, 20000);

  it('no burger, patty or bun is used twice, even with many hands', async () => {
    const r = await rush(20, ['Assembly', 'Assembly', 'Grill', 'Service', 'Buns']);
    const building = r.e.flatMap(x => (x.type === 'AssemblyStarted' ? [x.data] : []));
    expect(new Set(building.map(x => x.burger)).size).toBe(building.length);
    expect(summary(r.e)).toEqual([]);
    expect(r.number('OrderServed')).toBe(20);
  }, 20000);

  it('whoever is released in the middle of work finishes and leaves', async () => {
    const b = new Operation(0, random(3));
    b.crowd = 'none';
    await b.openUp();
    b.setCrowd('none');
    b.speed = 1;
    await b.dispatch('Assembly');
    await b.orderYourself(3, 5);
    let released = '';
    for (let i = 0; i < 2000; i++) {
      await b.step(500);
      const work = b.kitchen.assembly.view().inProgress[0];
      if (!released && work) await b.releasePerson((released = work.by));
    }
    expect(released).not.toBe('');
    expect(b.workers.has(released)).toBe(false);
    expect(b.kitchen.status.of('O-001')?.status).toBe('Served');
  });

  it('nobody shares a table, and people order in a full house too: the terminal is free again after every guest', async () => {
    const b = new Operation(0, random(11));
    b.crowd = 'rush';
    await b.openUp();
    b.speed = 1;
    let beside = 0, fullyOrdered = 0, before = 0;
    for (let i = 0; i < 4000; i++) {
      const full = !b.freeTables().length;
      await b.step(500);
      const all = b.kitchen.status.view(), tables = [...b.ordersAtTable().values()];
      expect(tables.every(l => l.length === 1)).toBe(true);
      if (full && all.length > before) fullyOrdered++;
      before = all.length;
      beside = Math.max(beside, b.withoutTable().length);
      // Nobody stands at the terminal for long only because no table is free
      expect(b.line).toBeLessThan(5);
    }
    expect(beside).toBeGreaterThan(2);
    expect(fullyOrdered).toBeGreaterThan(5);
  }, 20000);

  it('says so when everybody is working', async () => {
    const b = new Operation(0, random(1));
    b.crowd = 'none';
    await b.openUp();
    for (let i = 4; i < NAMES.length; i++) await b.dispatch('Service');
    expect(new Set(NAMES).size).toBe(NAMES.length);
    expect(NAMES.length).toBeGreaterThan(110);
    await expect(b.dispatch('Grill')).rejects.toMatchObject({ why: { key: 'nobodyFree' } });
  });
});

it('Waiting times per minute: latest last, gaps stay empty', () => {
  const b = (orderedAt: string, servedAt: string | null) => ({ order: 'O-001', table: 1, takeaway: false, status: 'Served' as const, done: 1, total: 1, orderedAt, servedAt, cancelledAt: null });
  const v = waitTimes([b('12:00:00', '12:02:00'), b('12:01:00', '12:04:30'), b('12:01:30', '12:04:40'), b('12:04:00', null)], seconds('12:05:00'), 4);
  expect(v).toEqual([null, 120, null, 200]);
});

it('Taking over yourself: nothing happens there without tapping, with tapping it runs as for everybody, and after handing over it goes on', async () => {
  const b = new Operation(0, random(5));
  b.crowd = 'none';
  await b.openUp();
  b.setCrowd('none');
  b.speed = 1;
  await b.takeOver('Assembly');
  expect(b.kitchen.assembly.view().people).toEqual([ME]);
  await b.orderYourself(2, 5);
  const walkTo = async (s: number) => { for (let i = 0; i < s * 2; i++) await b.step(500); };
  await walkTo(300);
  expect(b.kitchen.assembly.view().inProgress).toEqual([]);
  b.press('StartAssembly:O-001-1');
  expect(() => b.press('StartAssembly:O-001-2')).toThrow('oneThingAtATime');
  await walkTo(5);
  expect(b.kitchen.assembly.view().inProgress[0].by).toBe(ME);
  b.press('FinishBurger:O-001-1');
  await walkTo(33);
  expect(b.kitchen.status.of('O-001')?.done).toBe(1);
  // «Wrapped» is enough: with that the next burger is yours already
  expect(b.kitchen.assembly.view().inProgress).toEqual([{ burger: 'O-001-2', by: ME }]);
  // Hand over in the middle of work: the burger you started is finished, then somebody else takes over
  await walkTo(5);
  await b.handOver();
  await walkTo(200);
  expect(b.kitchen.status.of('O-001')?.status).toBe('Served');
  expect(b.workers.has(ME)).toBe(false);
  expect(summary(b.kitchen.ledger.map(p => p.event))).toEqual([]);
});
