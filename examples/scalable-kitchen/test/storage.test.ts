// Supplies: whoever orders too late is sold out. The forecast orders in time.
import { expect, it } from 'vitest';
import { forecast } from '../src/domain/automation';
import type { StorageView } from '../src/domain/boards';
import { Recorder } from '../src/simulation/recording';
import { Operation, SIZES } from '../src/simulation/operation';
import { Motion } from '../src/scene/motion';
import { evening, summary, seeds, piece, random } from './helpers';

const rush = { patties: 14, plan: [[0, 'many'], [600, 'rush']] as [number, 'many' | 'rush'][], duration: 3000 };

it('by hand and without reordering it is sold out at some point, but every order that was taken still arrives', async () => {
  const r = await evening({ ...rush, storage: 80, fadeOut: true });
  expect(summary(r.e)).toEqual([]);
  expect(r.open).toEqual([]);
  expect(r.b.kitchen.orderTerminal.view()!.sellable).toBe(0);
  expect(r.b.reversed).toBeGreaterThan(5);
  expect(r.number('BurgerOrdered') + piece(r.e, 'PattiesDiscarded')).toBe(80);
  await expect(r.b.orderYourself(1, 3)).rejects.toMatchObject({ why: { key: 'soldOut' } });
}, 60000);

it('the forecast orders in time, even through a rush and a bus: almost nobody has to turn around', async () => {
  for (const seed of seeds(5)) {
    const r = await evening({ ...rush, seed, automatic: true, storage: 160, hand: [[1500, b => b.busComes(12)]], fadeOut: true });
    expect(summary(r.e), `seed ${seed}`).toEqual([]);
    expect(r.number('DeliveryArrived')).toBeGreaterThan(0);
    expect(r.b.reversed / r.number('OrderPlaced'), `seed ${seed}`).toBeLessThan(0.05);
    expect(r.open).toEqual([]);
  }
}, 120000);

it('after the delivery the kitchen sells again', async () => {
  const r = await evening({ ...rush, duration: 4200, storage: 60, hand: [[1700, b => b.orderSupplies()]] });
  const here = r.e.findIndex(x => x.type === 'DeliveryArrived'), before = r.e.slice(0, here).filter(x => x.type === 'OrderPlaced').at(-1)!;
  expect(before.data.at < r.e[here].data.at).toBe(true);
  expect(r.e.slice(here).some(x => x.type === 'OrderPlaced')).toBe(true);
}, 60000);

it('uses the faster pace as soon as the crowd grows, and counts what is on its way', () => {
  const l: StorageView = { counted: true, capacity: 200, deliverySeconds: 600, buns: 110, patties: 100, sellable: 100, onTheWay: [], sold: [{ minute: '12:01', burger: 2 }, { minute: '12:08', burger: 12 }, { minute: '12:09', burger: 12 }, { minute: '12:10', burger: 12 }] };
  const v = forecast(l, '12:10:30')!;
  expect(v.perMinute).toBeCloseTo(12, 0);
  expect(v.reorder).toMatchObject({ buns: 90, patties: 100 });
  expect(v.reorder!.reason).toEqual({ key: 'stockLasts', seconds: 500, deliverySeconds: 600 });
  expect(forecast({ ...l, onTheWay: [{ delivery: 'D-001', buns: 90, patties: 100, arrivesAt: '12:15:00' }] }, '12:10:30')!.reorder).toBeNull();
  expect(forecast({ ...l, sold: [] }, '12:10:30')).toMatchObject({ lastsSeconds: null, reorder: null });
  expect(forecast({ ...l, counted: false }, '12:10:30')).toBeNull();
});

it('a bus brings everybody within a minute, and whoever turns around leaves the line in the recording too', async () => {
  const b = new Operation(0, random(4));
  b.crowd = 'none';
  b.startingStock = 6;
  await b.openUp();
  b.setCrowd('none');
  b.speed = 1;
  const m = new Recorder(b);
  b.busComes(12);
  for (let i = 0; i < 160; i++) { await b.step(500); m.take(); }
  expect(m.a.arrival).toHaveLength(12);
  expect(Math.max(...m.a.arrival) - Math.min(...m.a.arrival)).toBeLessThan(60);
  for (let i = 0; i < 400; i++) { await b.step(500); m.take(); }
  const g = new Motion(m.a).groups;
  expect(b.reversed).toBeGreaterThan(3);
  expect(g.filter(x => x.turnsBack < Infinity)).toHaveLength(b.reversed);
  expect(g.every(x => (x.turnsBack < Infinity) !== (x.ordered < Infinity))).toBe(true);
  expect(b.line).toBe(0);
});

it('Rebuilding while it is running, up and down again: the team fits, nobody has to turn around, the books add up', async () => {
  const b = new Operation(0, random(9));
  b.crowd = 'many';
  await b.openUp();
  b.speed = 1;
  const walkTo = async (sec: number) => { for (let i = 0; i < sec * 2; i++) await b.step(500); }, team = () => b.kitchen.demand.view()!.stations.map(s => s.people.length);
  for (const g of [SIZES[2], SIZES[3], SIZES[1], SIZES[0]]) {
    await b.setSize(g.tables);
    expect(team()).toEqual(g.team);
    expect(b.numbers()).toHaveLength(g.tables);
    b.busComes(b.busSize);
    await walkTo(400);
  }
  b.setCrowd('none');
  // Four tables for everybody who is still in line: that takes a while, but everybody gets their turn
  for (let i = 0; i < 90 && (b.line || b.kitchen.status.view().some(x => !x.handedOverAt)); i++) await walkTo(120);
  expect(b.reversed).toBe(0);
  expect(b.kitchen.status.view().filter(x => !x.handedOverAt)).toEqual([]);
  expect(summary(b.kitchen.ledger.map(p => p.event))).toEqual([]);
}, 120000);
