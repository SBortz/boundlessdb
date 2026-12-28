// What the role tests found: shift lead and guest.
import { describe, expect, it } from 'vitest';
import { Operation } from '../src/simulation/operation';
import { seconds } from '../src/domain/time';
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
  it('orders right away in a full house and gets the next table, in order', async () => {
    const { b, until } = await running(5, 'rush');
    expect(await until(() => !b.freeTables().length && b.withoutTable().length >= 2)).toBe(true);
    const aheadOfMe = b.withoutTable().map(x => x.order), nr = await b.orderYourself(2, null);
    expect(b.kitchen.status.of(nr)).toMatchObject({ table: null, takeaway: false });
    expect(await until(() => b.kitchen.status.of(nr)!.table !== null || !!b.kitchen.status.of(nr)!.servedAt)).toBe(true);
    // Whoever was before me has one already too, or their food was at the counter before that
    for (const x of aheadOfMe) expect(b.withoutTable().map(y => y.order)).not.toContain(x);
  }, 60000);

  it('takes away: the food is on the pickup counter, nobody carries it to a table', async () => {
    const { b, until } = await running(3, 'none');
    const nr = await b.orderYourself(2, null, true);
    expect(await until(() => b.kitchen.status.of(nr)!.status === 'ReadyForPickup')).toBe(true);
    expect(b.kitchen.service.view().pickupCounter.map(x => x.order)).toEqual([nr]);
    expect(await until(() => b.kitchen.status.of(nr)!.status === 'PickedUp')).toBe(true);
    expect(b.kitchen.ledger.some(p => p.event.type === 'OrderServed' || p.event.type === 'TableTaken')).toBe(false);
  }, 60000);

  it('the estimated waiting time is about right, alone and in a rush', async () => {
    const error: number[] = [], examples: string[] = [];
    for (const [seed, crowd] of [[1, 'none'], [2, 'rush'], [3, 'rush'], [4, 'rush']] as const) {
      const { b, until } = await running(seed, crowd);
      await until(() => false, crowd === 'none' ? 5 : 240 * seed);
      const nr = await b.orderYourself(2, 3), t = b.now, s = b.estimate(nr)!;
      await until(() => !!b.kitchen.status.of(nr)?.servedAt);
      const real = seconds(b.kitchen.status.of(nr)!.servedAt!) - t;
      error.push(Math.abs(s - real) / real);
      examples.push(`${crowd}: estimated ${Math.round(s)}, real ${Math.round(real)}`);
      expect(b.estimate(nr)).toBeNull();
    }
    expect(Math.max(...error), examples.join('; ')).toBeLessThan(0.35);
  }, 120000);
});
