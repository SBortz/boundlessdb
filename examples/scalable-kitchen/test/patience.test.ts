// Whoever waits too long leaves. And at the end of the shift it honestly says how it went.
import { expect, it } from 'vitest';
import { Recorder } from '../src/simulation/recording';
import { Operation, PATIENCE_SECONDS } from '../src/simulation/operation';
import { evaluate } from '../src/simulation/rating';
import { Motion } from '../src/scene/motion';
import { evening, summary, seeds, piece, random } from './helpers';

it('With few staff and a large crowd guests complain, some want their money back, their number becomes free, and the books add up', async () => {
  for (const seed of seeds(4)) {
    const r = await evening({ seed, patience: PATIENCE_SECONDS, storage: 160, patties: 6, plan: [[0, 'rush']], duration: 3600, fadeOut: true });
    expect(summary(r.e), `seed ${seed}`).toEqual([]);
    expect(r.open).toEqual([]);
    expect(r.b.leftFromTable).toBeGreaterThan(3);
    expect(r.number('OrderCancelled')).toBe(r.b.leftFromTable);
    // Nobody gets their money back without having complained, and some keep waiting
    const complained = new Set(r.e.flatMap(x => (x.type === 'GuestComplained' ? [x.data.order] : [])));
    for (const x of r.e) if (x.type === 'OrderCancelled') expect(complained).toContain(x.data.order);
    expect(complained.size, `seed ${seed}`).toBeGreaterThan(r.b.leftFromTable);
    // Nobody stays much longer than the most patient ones can stand, unless the food is on its way already
    expect(Math.max(...r.waiting)).toBeLessThan(PATIENCE_SECONDS * 1.25 + 600);
    expect(r.b.freeNumbers()).toHaveLength(24 - r.b.numbersInUse().size);
  }
}, 120000);

it('With the automation and few guests nobody leaves', async () => {
  for (const seed of seeds(4)) {
    const r = await evening({ seed, patience: PATIENCE_SECONDS, automatic: true, storage: 160, plan: [[0, 'quiet']], duration: 3600, fadeOut: true });
    expect(r.b.leftFromTable + r.b.outOfLine, `seed ${seed}`).toBe(0);
  }
}, 120000);

it('An order placed by a human is never cancelled by itself', async () => {
  const r = await evening({ patience: 60, plan: [[0, 'rush']], duration: 1500, hand: [[300, b => b.orderYourself(3, 12).catch(() => b.orderYourself(3, 11))]], fadeOut: true });
  const mine = r.e.find(x => x.type === 'OrderPlaced' && x.data.burgers === 3 && x.data.at >= '12:05:00')!;
  expect(r.number('OrderCancelled')).toBeGreaterThan(0);
  expect(r.e.some(x => x.type === 'OrderHandedOver' && x.data.order === (mine.data as { order: string }).order)).toBe(true);
}, 60000);

it('People lose patience in line too, and the recording shows who leaves', async () => {
  const b = new Operation(0, random(4));
  b.crowd = 'none';
  b.patienceSeconds = 120;
  await b.openUp();
  b.setCrowd('none');
  b.speed = 1;
  const m = new Recorder(b);
  b.busComes(30);
  for (let i = 0; i < 3000; i++) { await b.step(500); m.take(); }
  const g = new Motion(m.a).groups;
  expect(b.outOfLine).toBeGreaterThan(2);
  expect(b.leftFromTable).toBeGreaterThan(0);
  expect(b.line).toBe(0);
  expect(g.filter(x => x.turnsBack < Infinity)).toHaveLength(b.outOfLine);
  expect(g.filter(x => x.ordered < Infinity && x.served === Infinity && x.goes < Infinity)).toHaveLength(b.leftFromTable);
}, 60000);

it('The summary only counts the shift and matches the ledger', async () => {
  const r = await evening({ patience: PATIENCE_SECONDS, storage: 160, plan: [[0, 'many']], duration: 2600, hand: [[600, b => b.startShift(30)]] });
  const x = r.b.summary!, in30 = (t: string) => r.e.filter(e => e.type === t && e.data.at >= '12:10:00' && e.data.at <= '12:40:01').length;
  expect(x.served).toBe(in30('OrderHandedOver'));
  expect(x.takenAway).toBeGreaterThan(0);
  expect(x.leftFromTable).toBe(in30('OrderCancelled'));
  expect(x.staffMin).toBe(120);
  expect(x.stars).toBeGreaterThan(0);
  expect(x.advice).toMatch(/\.$/);
  // The clock stands still until somebody plays on
  expect(r.b.running).toBe(false);
}, 60000);

it('The advice fits the situation: too few tables, too few hands, empty storage, all good', async () => {
  const shift = async (o: Parameters<typeof evening>[0]) => (await evening({ patience: PATIENCE_SECONDS, duration: 3000, hand: [[0, b => b.startShift(30)]], ...o })).b.summary!;
  const tight = await evening({ automatic: true, duration: 1800, takeaway: 0, limits: { numberStands: 2, pattiesMaximum: 14 }, plan: [[0, 'many']] });
  const w = { start: tight.b.now - 1800, end: tight.b.now, bottleneck: { Buns: 0, Grill: 0, Assembly: 0, Service: 0 }, grillSeconds: 0, automatic: true };
  const beside = { reversed: 0, outOfLine: 0, movedOn: 0, noNumber: tight.b.noNumber, queued: [], waiting: 0, stillHere: null, onTheWay: false };
  expect(evaluate(w, tight.b.now, tight.e, beside)).toMatchObject({ stars: 5  });
  expect(evaluate(w, tight.b.now, [...tight.e, ...['O-990'].flatMap(order => [{ type: 'OrderCancelled', data: { order, reason: { key: 'waitedTooLong' }, at: tight.b.clock, by: 'Ali' } } as const])], beside)).toMatchObject({ advice: expect.stringContaining('not enough numbers') });
  expect(await shift({ patties: 14, plan: [[0, 'rush']] })).toMatchObject({ advice: expect.stringContaining('Call for help earlier') });
  expect(await shift({ automatic: false, storage: 10, helpers: ['Assembly'], plan: [[0, 'many']] })).toMatchObject({ advice: expect.stringContaining('storage was empty') });
  expect(await shift({ automatic: true, plan: [[0, 'quiet']] })).toMatchObject({ stars: 5, advice: expect.stringContaining('Everybody is full') });
}, 60000);

it('Too short means too short, and whoever walks on or leaves finished food counts', async () => {
  const brief = await evening({ patience: PATIENCE_SECONDS, plan: [[0, 'many']], duration: 500, hand: [[0, b => b.startShift(30)], [300, b => b.endShift()]] });
  expect(brief.b.summary).toMatchObject({ stars: 0, advice: expect.stringContaining('Too short') });
  const full = await evening({ patience: 300, plan: [[0, 'rush']], duration: 3000, limits: { numberStands: 60 }, hand: [[0, b => b.startShift(30)], [1, b => b.busComes(12)]] }), x = full.b.summary!;
  expect(x.movedOn).toBeGreaterThan(0);
  expect(x.lost).toBe(x.leftFromTable + x.outOfLine + x.movedOn + x.soldOut);
  expect(full.b.lost).toBe(x.lost);
  const path = new Set(full.e.flatMap(e => (e.type === 'OrderCancelled' ? [e.data.order] : [])));
  expect(x.thrownAway).toBe(full.e.filter(e => e.type === 'BurgerFinished' && path.has(e.data.order)).length + piece(full.e, 'PattiesDiscarded'));
}, 60000);

it('Standing at service yourself: a guest comes to the counter, you write it down, and only then they say what they want', async () => {
  const b = new Operation(0, random(4));
  b.crowd = 'none';
  b.gapSeconds = 20;
  b.patienceSeconds = 200;
  await b.openUp();
  b.setCrowd('rush');
  b.speed = 1;
  await b.takeOver('Service');
  const complains = () => b.staging.all.find(x => x.what === 'complains');
  for (let i = 0; i < 2400 && !complains(); i++) await b.step(500);
  const { order } = complains()!, number = (type: string) => b.kitchen.ledger.filter(p => p.event.type === type).length;
  const walkTo = async (s: number) => { for (let i = 0; i < s * 2; i++) await b.step(500); };
  // Nobody does it for you
  await walkTo(60);
  expect(number('GuestComplained')).toBe(0);
  expect(() => b.press('RecordComplaint:O-999')).toThrow('notPossibleNow');
  b.press(`RecordComplaint:${order}`);
  await walkTo(8);
  expect(b.kitchen.service.view().complaints.map(x => x.order)).toEqual([order]);
  expect(b.hint(b.workers.get('You')!)).toEqual({ key: 'wantsMoneyBack', order });
  await walkTo(30);
  expect(number('OrderCancelled')).toBe(0);
  b.press(`CancelOrder:${order}`);
  await walkTo(10);
  expect(b.kitchen.status.of(order)?.status).toBe('Cancelled');
  expect(b.leftFromTable).toBe(1);
}, 60000);
