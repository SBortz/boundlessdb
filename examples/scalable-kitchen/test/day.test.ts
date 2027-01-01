// Closing the day, the next morning, and screens that lose everything.
import { expect, it } from 'vitest';
import { COMMANDS, type CommandName } from '../src/domain/commands';
import { Kitchen } from '../src/domain/kitchen';
import { Motion } from '../src/scene/motion';
import { Operation } from '../src/simulation/operation';
import { Recorder } from '../src/simulation/recording';
import { summary, random } from './helpers';

async function running(crowd: 'none' | 'many' | 'rush' = 'none', seed = 3) {
  const b = new Operation(0, random(seed));
  b.crowd = 'none';
  await b.openUp();
  b.setCrowd(crowd);
  b.speed = 1;
  return b;
}
const until = async (b: Operation, done: () => boolean, seconds = 7200) => { for (let i = 0; i < seconds * 2 && !done(); i++) await b.step(500); return done(); };
const views = (k: Kitchen) => structuredClone(k.boards.map(t => [t.name, t.view()]));

it('last orders: everybody still gets their food, then the shift lead counts and writes the last line', async () => {
  const b = await running('many'), k = b.kitchen;
  await until(b, () => false, 900);
  b.lastOrders();
  expect(b.stillHere).toBeGreaterThan(0);
  await expect(b.closeDay()).rejects.toMatchObject({ why: { key: 'ordersStillOpen' } });
  expect(await until(b, () => b.readyToClose)).toBe(true);
  const stock = k.storage.view()!, station = k.buns.view()!.stock;
  await b.closeDay();
  const burgers = k.ledger.filter(p => p.event.type === 'BurgerOrdered').length;
  expect(k.ledger.at(-1)!.event).toMatchObject({ type: 'DayClosed', data: { day: 1, burgers, buns: stock.buns + station, patties: stock.patties, by: 'ShiftLead' } });
  // Raw goods add up: what was there, minus what was put on the grill
  const putOn = k.ledger.reduce((n, p) => n + (p.event.type === 'PattiesPutOnGrill' ? p.event.data.count : 0), 0);
  expect(stock.patties).toBe(b.startingStock! - putOn);
  expect(summary(k.ledger.map(p => p.event))).toEqual([]);
  // Nobody works on, the last guests may finish eating
  const lines = k.ledger.length;
  await until(b, () => !b.running);
  expect(b.running).toBe(false);
  expect(k.ledger).toHaveLength(lines);
}, 60000);

it('after the last line nobody writes on the old page any more, and only one of two can start the new one', async () => {
  const b = await running(), k = b.kitchen;
  await until(b, () => false, 30);
  await until(b, () => !b.stillHere);
  await b.closeDay();
  const n = k.ledger.length;
  for (const name of Object.keys(COMMANDS) as CommandName[]) {
    if (name === 'StartDay') continue;
    await expect(k.send(name, { at: b.clock, by: 'Mara', person: 'Kim', order: 'O-001', buns: 'T-001', patties: 'P-001', burger: 'O-001-1', delivery: 'D-001' } as never), name).rejects.toMatchObject({ why: { key: 'dayClosed' } });
  }
  expect(k.ledger).toHaveLength(n);
  const start = () => k.send('StartDay', { at: '12:00:00', by: 'ShiftLead' });
  const both = await Promise.allSettled([start(), start()]);
  expect(both.filter(x => x.status === 'fulfilled')).toHaveLength(1);
  expect(k.ledger).toHaveLength(n + 1);
  await expect(start()).rejects.toMatchObject({ why: { key: 'dayStillOpen' } });
});

it('an order and the last line at the same moment: only one of them is right', async () => {
  for (const first of ['order', 'close'] as const) {
    const b = await running(), k = b.kitchen;
    await until(b, () => false, 30);
    await until(b, () => !b.stillHere);
    const order = () => k.send('PlaceOrder', { terminal: 1, number: 2, burgers: 1, at: b.clock, by: 'Guest' }), close = () => k.send('CloseDay', { buns: 100, patties: 100, at: b.clock, by: 'ShiftLead' });
    const both = await Promise.allSettled(first === 'order' ? [order(), close()] : [close(), order()]);
    expect(both.filter(x => x.status === 'fulfilled'), first).toHaveLength(1);
  }
});

it('the next morning: a new page with what matters from yesterday, and the old one is still there', async () => {
  const b = await running('many'), k = b.kitchen;
  await until(b, () => false, 600);
  b.lastOrders();
  await until(b, () => b.readyToClose);
  await b.closeDay();
  const old = structuredClone(k.ledger), closed = k.shift.view()!.closed!, mode = k.demand.view()!.settings;
  const c = await b.nextDay();
  c.setCrowd('none');
  expect(c.clock).toBe('12:00:00');
  expect(k.day).toBe(2);
  expect(k.storage.view()).toMatchObject({ buns: closed.buns, patties: closed.patties });
  expect(k.sales.view()).toEqual({ sales: 0, orders: 0 });
  expect(k.status.view()).toEqual([]);
  expect(k.demand.view()!.settings).toEqual(mode);
  expect(k.shift.view()).toMatchObject({ day: 2, closed: null });
  const m = new Recorder(c);
  // The numbers begin at one again
  expect(await c.orderYourself(1, 4)).toBe('O-001');
  for (let i = 0; i < 800; i++) { await c.step(500); m.take(); }
  expect(k.status.of('O-001')).toMatchObject({ status: 'HandedOver', number: 4 });
  expect(k.ledger.slice(0, old.length)).toEqual(old);
  expect(k.today[0].event.type).toBe('DayStarted');
  // The picture of this day knows nothing of yesterday, forwards and backwards
  const a = new Motion(m.a);
  for (const t of [c.now, seconds30(c), c.now]) a.go(t);
  expect(a.status.view()).toEqual(k.status.view());
  expect(a.groups.filter(g => g.order)).toHaveLength(k.status.view().length);
  expect(a.tableCount.at(0)).toMatchObject({ n: 12 });
}, 60000);
const seconds30 = (b: Operation) => b.now - 300;

it('all screens go dark in a rush: everything on them comes back from the ledger, and the kitchen carries on', async () => {
  const b = await running('rush', 5), k = b.kitchen;
  await until(b, () => false, 600);
  const before = views(k), lines = k.ledger.length;
  b.screensOff(8);
  expect(k.status.view()).toEqual([]);
  await until(b, () => !k.dark, 60);
  expect(b.outages).toEqual([{ from: expect.any(Number), until: expect.any(Number), lines }]);
  // Nobody can tap in the dark, so nothing was added either
  expect(k.ledger).toHaveLength(lines);
  expect(views(k)).toEqual(before);
  b.setCrowd('none');
  expect(await until(b, () => !b.stillHere)).toBe(true);
  expect(summary(k.ledger.map(p => p.event))).toEqual([]);
}, 60000);

it('on the second day the screens only read the page of today', async () => {
  const b = await running(), k = b.kitchen;
  await until(b, () => false, 30);
  await until(b, () => !b.stillHere);
  await b.closeDay();
  const c = await b.nextDay();
  c.speed = 1;
  await c.orderYourself(2, null);
  await until(c, () => false, 60);
  const before = views(k);
  c.screensOff(6);
  await until(c, () => !k.dark, 60);
  expect(c.outages[0].lines).toBe(k.today.length);
  expect(c.outages[0].lines).toBeLessThan(k.ledger.length);
  expect(views(k)).toEqual(before);
});
