// What the role tests found: shift lead and guest.
import { describe, expect, it } from 'vitest';
import { Operation } from '../src/simulation/operation';
import { evening, random } from './helpers';

async function running(seed: number, crowd: 'none' | 'rush') {
  const b = new Operation(0, random(seed));
  b.crowd = crowd;
  await b.openUp();
  b.speed = 1;
  return { b, until: async (done: () => boolean, sec = 3600) => { for (let i = 0; i < sec * 2 && !done(); i++) await b.step(500); return done(); } };
}
const where = (b: Operation, p: string) => b.kitchen.shift.view()!.stations.find(s => s.people.includes(p))?.station;

describe('Shift lead', () => {
  it('help called by hand takes as long as with the automation and counts towards the same team', async () => {
    const { b, until } = await running(1, 'none'), t = b.now;
    await b.callHelp('Grill');
    expect(b.kitchen.shift.view()!.stations.find(s => s.station === 'Grill')!.people).toHaveLength(1);
    await until(() => b.kitchen.shift.view()!.stations.find(s => s.station === 'Grill')!.people.length === 2);
    expect(b.now - t).toBeGreaterThanOrEqual(179);
    expect(b.now - t).toBeLessThan(184);
    for (let i = 0; i < 7; i++) await b.callHelp('Buns');
    await expect(b.callHelp('Service')).rejects.toMatchObject({ why: { key: 'teamFull', most: 12 } });
  });

  it('whoever is in the middle of a burger finishes it and changes after that', async () => {
    const { b, until } = await running(3, 'none');
    await b.dispatch('Assembly');
    await b.orderYourself(2, 5);
    const makes = () => b.kitchen.assembly.view().inProgress[0];
    expect(await until(() => !!makes())).toBe(true);
    const { by, burger } = makes();
    await b.movePerson(by, 'Service');
    expect(where(b, by)).toBe('Assembly');
    expect(await until(() => where(b, by) === 'Service', 60)).toBe(true);
    expect(b.kitchen.ledger.some(p => p.event.type === 'BurgerFinished' && p.event.data.burger === burger)).toBe(true);
    expect(b.reservedFor.size).toBe(0);
  });

  it('the automation names the waiting guest when it steps in below its backlog limit', async () => {
    const r = await evening({ automatic: true, patties: 14 });
    const reasons = r.e.flatMap(x => (x.type === 'HelpCalled' ? [x.data.reason] : []));
    expect(reasons.length).toBeGreaterThan(0);
    for (const x of reasons) if (x.key === 'backlog' && x.seconds <= 120) expect(x.guestWaits).toBeGreaterThan(0);
  }, 60000);
});

describe('Guest', () => {
  it('orders right away in a full house: when all numbers are out it is takeaway', async () => {
    const { b, until } = await running(5, 'rush');
    expect(await until(() => !b.freeNumbers().length && b.noNumber >= 2)).toBe(true);
    // As many stands as tables, and none is out twice
    expect(b.numbersInUse().size).toBe(b.numbers().length);
    // When somebody has eaten, their number can be taken again
    expect(await until(() => b.freeNumbers().length > 0)).toBe(true);
  }, 60000);

  it('takes away: one tap at the counter, then the bag is fetched, and nobody writes that down', async () => {
    const { b, until } = await running(3, 'none');
    const nr = await b.orderYourself(2, null);
    expect(await until(() => b.kitchen.status.of(nr)!.status === 'HandedOver')).toBe(true);
    const lines = b.kitchen.ledger.length;
    expect(b.staging.since(nr)).toBeNull();
    expect(await until(() => b.staging.since(nr) !== null, 30)).toBe(true);
    expect(b.staging.all.map(x => x.what)).toEqual(['onCounter', 'fetched']);
    expect(b.kitchen.ledger).toHaveLength(lines);
  }, 60000);

  it('eats here: the same tap, then it is carried to the number', async () => {
    const { b, until } = await running(3, 'none');
    const nr = await b.orderYourself(1, 7);
    expect(await until(() => b.kitchen.status.of(nr)!.status === 'HandedOver')).toBe(true);
    const carrier = [...b.workers.values()].find(a => a.grip?.command === 'Carry')!;
    expect(carrier.grip!.act).toEqual({ key: 'toNumber', order: nr, number: 7 });
    expect(await until(() => b.staging.since(nr) !== null, 60)).toBe(true);
    // The stand comes back when they have eaten
    expect(b.freeNumbers()).not.toContain(7);
    expect(await until(() => b.freeNumbers().includes(7), 120)).toBe(true);
    expect(b.kitchen.ledger.filter(p => p.event.type === 'OrderHandedOver' && p.event.data.order === nr)).toHaveLength(1);
  }, 60000);

  it('the estimated waiting time is about right, alone and in a rush', async () => {
    const error: number[] = [], examples: string[] = [];
    for (const [seed, crowd] of [[1, 'none'], [2, 'rush'], [3, 'rush'], [4, 'rush']] as const) {
      const { b, until } = await running(seed, crowd);
      await until(() => false, crowd === 'none' ? 5 : 240 * seed);
      const nr = await b.orderYourself(2, 3), t = b.now, s = b.estimate(nr)!;
      await until(() => b.staging.since(nr) !== null);
      const real = b.staging.since(nr)! - t;
      error.push(Math.abs(s - real) / real);
      examples.push(`${crowd}: estimated ${Math.round(s)}, real ${Math.round(real)}`);
      expect(b.estimate(nr)).toBeNull();
    }
    expect(Math.max(...error), examples.join('; ')).toBeLessThan(0.35);
  }, 120000);
});
