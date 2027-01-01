// Shared by the tests: a good random source, a whole evening in time lapse, and the books kept over the ledger.

import type { KitchenEvent, Limits, Station } from '../src/domain/events';
import { stillWaiting } from '../src/domain/boards';
import { plus, seconds } from '../src/domain/time';
import { Operation, type Crowd } from '../src/simulation/operation';

/** mulberry32: same seed, same evening. */
export const random = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** More randomness on request: SEEDS=200 npm test */
export const seeds = (n: number) => Array.from({ length: Number(process.env.SEEDS) || n }, (_, i) => i + 1);

/** How many pieces in all events of this type together. */
export const piece = (e: KitchenEvent[], kind: string) => e.reduce((n, x) => n + (x.type === kind ? (x.data as unknown as { count: number }).count : 0), 0);

export interface Evening {
  seed?: number;
  /** Starting stock. Without it nothing ever runs out. */
  storage?: number;
  helpers?: Station[];
  automatic?: boolean;
  /** Short for «large grill and 24 tables». */
  patties?: number;
  limits?: Partial<Limits>;
  plan?: [number, Crowd][];
  duration?: number;
  speed?: number;
  tapMs?: number;
  /** From when on guests complain. Without it everybody waits quietly. */
  patience?: number;
  /** Interventions by hand, with the second since the start. */
  hand?: [number, (b: Operation) => unknown][];
  /** After this no new guests, until everything is served (one hour at most). */
  fadeOut?: boolean;
  /** Share of the guests who take their food with them anyway. */
  takeaway?: number;
}

export async function evening(o: Evening) {
  const b = new Operation(o.tapMs ?? 0, random(o.seed ?? 3));
  b.crowd = 'none';
  // Whoever tests the staff does not want to fail because of an empty storage
  b.startingStock = o.storage ?? null;
  b.patienceSeconds = o.patience ?? null;
  if (o.takeaway !== undefined) b.takeawayShare = o.takeaway;
  await b.openUp();
  b.speed = o.speed ?? 1;
  const limits = { ...(o.patties ? { pattiesMaximum: o.patties, numberStands: 24 } : {}), ...o.limits };
  if (Object.keys(limits).length) await b.kitchen.send('SetLimits', { ...b.kitchen.shift.view()!.limits, ...limits, at: b.clock, by: 'Test' });
  for (const s of o.helpers ?? []) await b.dispatch(s);
  if (o.automatic) await b.setMode('Automatic');
  const plan = [...(o.plan ?? [[0, 'quiet'], [480, 'rush'], [1500, 'quiet']] as [number, Crowd][])], hand = [...(o.hand ?? [])];
  const start = b.now, end = start + (o.duration ?? 3000), step = 500 / b.speed;
  let staffSeconds = 0, teamMax = 0;
  const emptySeconds: Record<Station, number> = { Buns: 0, Grill: 0, Assembly: 0, Service: 0 };
  const beat = async () => {
    await b.step(step);
    const st = b.kitchen.demand.view()!.stations, team = st.reduce((n, s) => n + s.people.length, 0);
    for (const s of st) if (!s.people.length) emptySeconds[s.station] += 0.5;
    staffSeconds += team * 0.5;
    teamMax = Math.max(teamMax, team);
  };
  while (b.now < end && b.running) {
    while (plan.length && b.now >= start + plan[0][0]) b.setCrowd(plan.shift()![1]);
    while (hand.length && b.now >= start + hand[0][0]) await hand.shift()![1](b);
    await beat();
  }
  const open = () => b.kitchen.status.view().filter(stillWaiting).map(x => x.order);
  if (o.fadeOut) {
    b.setCrowd('none');
    while (b.now < end + 3600 && (b.line || open().length)) await beat();
  }
  const e = b.kitchen.ledger.map(p => p.event);
  const waiting = b.kitchen.status.view().filter(x => x.handedOverAt).map(x => seconds(x.handedOverAt!) - seconds(x.orderedAt)).sort((x, y) => x - y);
  return {
    b, e, waiting, teamMax, emptySeconds, open: open(), served: waiting.length, average: Math.round(waiting.reduce((x, y) => x + y, 0) / waiting.length),
    staffMin: Math.round(staffSeconds / 60), number: (t: string) => e.filter(x => x.type === t).length, withIt: (t: string, by: string) => e.filter(x => x.type === t && x.data.by === by),
  };
}

/** Goes through the ledger like an accountant. Whatever does not add up is in the list. */
export function summary(ledger: KitchenEvent[]): string[] {
  const wrong = new Set<string>();
  const patties = new Map<string, { situation: string; left: number; doneAt: string; warmUntil: string }>(), toaster = new Map<string, { by: string; situation: string; left: number; doneAt: string }>(), burger = new Map<string, string>();
  const order = new Map<string, { count: number; done: number; situation: string }>();
  const stands = new Map<string, Station>(), holds = new Map<string, string>(), callOut = new Map<string, string>();
  let closed = false, buns = 0, clock = '', g: Limits | undefined, storage: { buns: number; patties: number } | undefined, free: { buns: number; patties: number } | undefined;
  const delivery = new Map<string, { arrivesAt: string; capacity: number }>();
  const complained = new Set<string>();
  const waitingOnes = () => [...burger.values()].filter(l => l === 'ordered').length;
  for (const x of ledger) {
    const { at, by } = x.data;
    const check = (ok: unknown, what: string) => { if (!ok) wrong.add(`${at} ${x.type}: ${what}`); };
    const atStation = (s: Station) => check(stands.get(by) === s, `${by} is not at ${s}`);
    const freeHands = (p: string) => check(!holds.has(p), `${p} still holds ${holds.get(p)}`);
    check(at >= clock || x.type === 'DayStarted', `time runs backwards, before it was ${clock}`);
    check(!closed || x.type === 'DayStarted', 'written after the last line of the day');
    clock = at;
    switch (x.type) {
      case 'LimitsSet': g = x.data; break;
      case 'HelpCalled': check(!stands.has(x.data.person) && !callOut.has(x.data.person), 'is here or on the way already'); callOut.set(x.data.person, x.data.arrivesAt); break;
      case 'HelpCancelled': check(callOut.has(x.data.person), 'was never called'); callOut.delete(x.data.person); break;
      case 'PersonAssigned':
        check(!stands.has(x.data.person), `${x.data.person} at two stations`);
        freeHands(x.data.person);
        callOut.delete(x.data.person);
        stands.set(x.data.person, x.data.station);
        break;
      case 'PersonReleased': check(stands.get(x.data.person) === x.data.station, 'from the wrong station'); stands.delete(x.data.person); break;
      case 'DayClosed':
        check([...order.values()].every(o => o.situation !== 'open'), 'somebody is still waiting');
        check(!holds.size && !callOut.size && !delivery.size, 'something is still being made or on its way');
        check(x.data.burgers === [...order.values()].reduce((n, o) => n + (o.situation === 'handedOver' ? o.count : 0), 0), 'wrong number of burgers');
        closed = true;
        break;
      case 'DayStarted':
        // A new page: everything that had a number or a place is gone, only what is in the first line counts
        check(closed, 'the day before was not closed');
        for (const l of [patties, toaster, burger, order, stands, holds, callOut, delivery]) l.clear();
        complained.clear();
        [buns, closed, g, storage, free] = [0, false, { ...x.data.limits }, { buns: x.data.buns, patties: x.data.patties }, { buns: x.data.buns, patties: x.data.patties }];
        break;
      case 'StockCounted': storage = { buns: x.data.buns, patties: x.data.patties }; free = { ...storage }; break;
      case 'SuppliesOrdered': check(storage, 'never counted'); delivery.set(x.data.delivery, { arrivesAt: x.data.arrivesAt, capacity: g!.storageCapacity }); break;
      case 'DeliveryArrived': {
        const l = delivery.get(x.data.delivery);
        check(at >= (l?.arrivesAt ?? '99'), 'too early, twice or never ordered');
        delivery.delete(x.data.delivery);
        for (const l of [storage!, free!]) { l.buns += x.data.buns; l.patties += x.data.patties; }
        // The capacity counts as it was when ordering. Whoever makes the storage smaller after that has it too full for a while
        check(Math.max(storage!.buns, storage!.patties) <= Math.max(g!.storageCapacity, l?.capacity ?? 0), 'more than fits into the storage');
        break;
      }
      case 'BunsRefilled': atStation('Buns'); check(x.data.count > 0, 'nothing refilled'); if (storage) check((storage.buns -= x.data.count) >= 0, 'fetched more buns than in the storage'); buns += x.data.count; check(buns <= g!.bunsTarget, 'more than the target'); break;
      case 'OrderPlaced':
        check(!order.has(x.data.order), 'number used twice');
        check(x.data.number === null || (x.data.number >= 1 && x.data.number <= g!.numberStands), 'no such number');
        check(x.data.terminal <= g!.terminals, 'no such terminal');
        if (free) { free.buns -= x.data.burgers; free.patties -= x.data.burgers; check(Math.min(free.buns, free.patties) >= 0, 'sold more than there is'); }
        order.set(x.data.order, { count: x.data.burgers, done: 0, situation: 'open' });
        break;
      case 'GuestComplained': atStation('Service'); check(order.get(x.data.order)?.situation === 'open' && !complained.has(x.data.order), 'not waiting any more, or written down already'); complained.add(x.data.order); break;
      case 'OrderCancelled': atStation('Service'); check(order.get(x.data.order)?.situation === 'open', 'not open any more'); order.get(x.data.order)!.situation = 'cancelled'; break;
      case 'BurgerCancelled':
        check(order.get(x.data.order)?.situation === 'cancelled', 'the order still stands');
        check(burger.get(x.data.burger) === 'ordered', 'started already');
        burger.set(x.data.burger, 'cancelled');
        if (free) { free.patties++; free.buns++; }
        break;
      case 'BurgerOrdered': check(!burger.has(x.data.burger), 'burger used twice'); burger.set(x.data.burger, 'ordered'); break;
      case 'BunsPutInToaster':
        atStation('Buns');
        check(x.data.count >= 1 && x.data.count <= 4, 'does not fit into the toaster');
        check(![...toaster.values()].some(l => l.by === by && l.situation === 'inside'), 'their toaster is still full');
        check((buns -= x.data.count) >= 0, 'toasted without buns');
        check(!toaster.has(x.data.buns), 'batch used twice');
        toaster.set(x.data.buns, { by, situation: 'inside', left: x.data.count, doneAt: x.data.doneAt });
        check([...toaster.values()].reduce((n, l) => n + l.left, 0) <= waitingOnes(), 'toasted more than needed');
        break;
      case 'BunsToasted': {
        const l = toaster.get(x.data.buns)!;
        check(by === 'Toaster' && l?.situation === 'inside' && at >= l.doneAt && l.left === x.data.count, 'too early, twice or wrong count');
        l.situation = 'done';
        break;
      }
      case 'PattiesPutOnGrill':
        atStation('Grill');
        check([...patties.values()].reduce((n, p) => n + p.left, 0) + x.data.count <= g!.pattiesMaximum, 'above the maximum');
        check(!patties.has(x.data.patties), 'batch used twice');
        if (storage) check((storage.patties -= x.data.count) >= 0, 'put on more patties than in the storage');
        patties.set(x.data.patties, { situation: 'grill', left: x.data.count, doneAt: x.data.doneAt, warmUntil: '' });
        break;
      case 'PattiesTakenOff': {
        const p = patties.get(x.data.patties)!;
        atStation('Grill');
        check(p?.situation === 'grill' && at >= p.doneAt && p.left === x.data.count, `${x.data.patties} not done or wrong count`);
        Object.assign(p, { situation: 'warm', warmUntil: x.data.warmUntil });
        break;
      }
      case 'PattiesDiscarded': {
        const p = patties.get(x.data.patties)!;
        atStation('Grill');
        check((p?.situation === 'warm' && at > p.warmUntil) || (p?.situation === 'grill' && at > plus(p.doneAt, g!.keepWarmSeconds)), `${x.data.patties} was still good`);
        check(p.left === x.data.count && p.left > 0, 'threw away the wrong count');
        p.left = 0;
        if (free) free.patties -= x.data.count;
        break;
      }
      case 'AssemblyStarted': {
        const p = patties.get(x.data.patties)!, t = toaster.get(x.data.buns)!;
        atStation('Assembly');
        freeHands(by);
        check(p?.situation === 'warm' && at <= p.warmUntil && --p.left >= 0, `no warm patty left in ${x.data.patties}`);
        check(t?.situation === 'done' && --t.left >= 0, `no toasted bun left in ${x.data.buns}`);
        check(burger.get(x.data.burger) === 'ordered', `${x.data.burger} started twice`);
        burger.set(x.data.burger, 'making');
        holds.set(by, x.data.burger);
        break;
      }
      case 'BurgerFinished':
        check(holds.get(by) === x.data.burger, `${by} did not make it`);
        holds.delete(by);
        burger.set(x.data.burger, 'done');
        order.get(x.data.order)!.done++;
        break;
      case 'OrderHandedOver': {
        const b = order.get(x.data.order)!;
        atStation('Service');
        check(b.situation === 'open' && b.done === b.count, 'incomplete or gone already');
        b.situation = 'handedOver';
        break;
      }
    }
  }
  // Whoever leaves takes along everything nobody has started yet
  for (const [nr, situation] of burger) if (order.get(nr.replace(/-\d+$/, ''))?.situation === 'cancelled' && situation === 'ordered') wrong.add(`${nr} is still in the kitchen although the guest has left`);
  return [...wrong];
}
