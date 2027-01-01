// Every command names what it reads for its decision (query), and decides only from that (decide).
// Exactly this is its consistency boundary: if something that matches was added in the meantime, BoundlessDB reports a conflict.

import type { EventStore } from 'boundlessdb/browser';
import type { AutomationSettings, EventName, KitchenEvent, Limits, Stamp, Station } from './events';
import { consistency, opening, PATTIES_AT_ONCE, TOASTER_SLOTS, TOAST_SECONDS } from './events';
import type { Reason, Rejection } from './messages';
import { plus } from './time';

/** The answer is no. why says what stands in the way, without choosing a language. */
export class Rejected extends Error {
  constructor(readonly why: Rejection) {
    super(JSON.stringify(why));
  }
}

export interface Commands {
  SetLimits: Limits & Stamp;
  ConfigureAutomation: AutomationSettings & Stamp;
  AssignPerson: { person: string; station: Station; reason?: Reason } & Stamp;
  ReleasePerson: { person: string; reason?: Reason } & Stamp;
  MovePerson: { person: string; station: Station; reason?: Reason } & Stamp;
  CallHelp: { person: string; station: Station; reason: Reason } & Stamp;
  CancelHelp: { person: string } & Stamp;
  CountStock: { buns: number; patties: number } & Stamp;
  OrderSupplies: { buns: number; patties: number; reason?: Reason } & Stamp;
  ReceiveDelivery: { delivery: string } & Stamp;
  RefillBuns: Stamp;
  PutBunsInToaster: { count: number } & Stamp;
  ReportBunsToasted: { buns: string } & Stamp;
  /** number: on the stand that the guest took along. null: takeaway. */
  PlaceOrder: { terminal: number; number: number | null; burgers: number } & Stamp;
  RecordComplaint: { order: string; reason: Reason } & Stamp;
  CancelOrder: { order: string; reason: Reason } & Stamp;
  PutPattiesOnGrill: { count: number } & Stamp;
  TakePattiesOff: { patties: string } & Stamp;
  DiscardPatties: { patties: string } & Stamp;
  StartAssembly: { burger: string; buns: string; patties: string } & Stamp;
  FinishBurger: { burger: string } & Stamp;
  HandOverOrder: { order: string } & Stamp;
  /** buns and patties: what the shift lead has counted. */
  CloseDay: { buns: number; patties: number } & Stamp;
  StartDay: Stamp;
}
export type CommandName = keyof Commands;

type Query = ReturnType<EventStore['query']>;
interface Command<D> {
  query(q: Query, d: D): Query;
  decide(events: KitchenEvent[], d: D): KitchenEvent[];
}

// --- Small helpers over the events that were read ---

type Of<N extends EventName> = Extract<KitchenEvent, { type: N }>;
const all = <N extends EventName>(events: KitchenEvent[], ...names: N[]) =>
  events.filter((e): e is Of<N> => (names as string[]).includes(e.type));
const last = <N extends EventName>(events: KitchenEvent[], ...names: N[]) => all(events, ...names).at(-1);
const sum = (events: { data: { count: number } }[]) => events.reduce((n, e) => n + e.data.count, 0);

function check(condition: unknown, otherwise: Rejection): asserts condition {
  if (!condition) throw new Rejected(otherwise);
}
const checkWhole = (values: object) =>
  check(Object.values(values).every(v => typeof v !== 'number' || Number.isInteger(v)), { key: 'wholeNumbersOnly' });

/** No more than this many people are on their way to one station, or they get in each other's way. */
export const CALLS_PER_STATION = 8;

function limitsOf(events: KitchenEvent[]): Limits {
  const set = last(events, 'LimitsSet');
  check(set, { key: 'kitchenNotOpen' });
  return set.data;
}

function stationOf(events: KitchenEvent[], person: string): Station | undefined {
  const e = all(events, 'PersonAssigned', 'PersonReleased').filter(x => x.data.person === person).at(-1);
  return e?.type === 'PersonAssigned' ? e.data.station : undefined;
}

function checkStation(events: KitchenEvent[], person: string, station: Station) {
  check(stationOf(events, person) === station, { key: 'notAtStation', person, station });
}

/** Whoever has started something finishes it first. */
function checkFreeHands(events: KitchenEvent[], person: string) {
  const finished = new Set(all(events, 'BurgerFinished').map(e => e.data.burger));
  const making = all(events, 'AssemblyStarted').find(e => e.data.by === person && !finished.has(e.data.burger));
  if (making) throw new Rejected({ key: 'stillMaking', person, burger: making.data.burger });
}

const id = (prefix: string, n: number) => `${prefix}-${String(n).padStart(3, '0')}`;

// --- The commands ---

const RULES: { [N in CommandName]: Command<Commands[N]> } = {
  SetLimits: {
    query: q => q.matchType('LimitsSet'),
    decide(_, d) {
      check(d.bunsMinimum <= d.bunsTarget, { key: 'minimumAboveTarget' });
      check(d.bunsMinimum >= 1, { key: 'minimumTooLow' });
      check(d.pattiesMaximum >= 1, { key: 'pattiesMaximumTooLow' });
      check(d.bunsTarget <= 5000, { key: 'noRoomForMoreThan', count: 5000, goods: 'buns' });
      check(d.pattiesMaximum <= 1500, { key: 'noRoomForMoreThan', count: 1500, goods: 'patties' });
      check(d.numberStands >= 1 && d.numberStands <= 600, { key: 'numberStandsOutOfRange', most: 600 });
      check(d.terminals >= 1 && d.terminals <= 40, { key: 'terminalsOutOfRange', most: 40 });
      check(d.pattiesInAdvance >= 0 && d.pattiesInAdvance <= d.pattiesMaximum, { key: 'pattiesInAdvanceOutOfRange' });
      checkSeconds(d);
      // A patty that never gets done would block the grill forever
      check(d.grillSeconds >= 30, { key: 'grillTimeTooShort' });
      check(d.grillSeconds <= 600, { key: 'grillTimeTooLong' });
      check(d.keepWarmSeconds >= 30, { key: 'keepWarmTooShort' });
      check(d.keepWarmSeconds <= 7200, { key: 'keepWarmTooLong' });
      check(d.storageCapacity >= 10 && d.storageCapacity <= 20000, { key: 'storageOutOfRange' });
      check(d.deliverySeconds >= 60 && d.deliverySeconds <= 3600, { key: 'deliveryTimeOutOfRange' });
      check(d.burgerPrice >= 1 && d.burgerPrice <= 100, { key: 'priceOutOfRange' });
      checkWhole(d);
      return [{ type: 'LimitsSet', data: d }];
    },
  },

  AssignPerson: {
    query: (q, d) => q.matchKeys({ person: d.person }),
    decide(events, d) {
      const station = stationOf(events, d.person);
      if (station) throw new Rejected({ key: 'alreadyAtStation', person: d.person, station });
      checkFreeHands(events, d.person);
      return [{ type: 'PersonAssigned', data: d }];
    },
  },

  ReleasePerson: {
    query: (q, d) => q.matchKeys({ person: d.person }),
    decide(events, { person, reason, at, by }) {
      const station = stationOf(events, person);
      check(station, { key: 'notWorking', person });
      return [{ type: 'PersonReleased', data: { person, station, ...(reason ? { reason } : {}), at, by } }];
    },
  },

  // Release and assign in one go: the person is never lost in between
  MovePerson: {
    query: (q, d) => q.matchKeys({ person: d.person }),
    decide(events, { person, station, reason, at, by }) {
      const from = stationOf(events, person);
      check(from, { key: 'notWorking', person });
      check(from !== station, { key: 'alreadyAtStation', person, station });
      checkFreeHands(events, person);
      const rest = { ...(reason ? { reason } : {}), at, by };
      return [
        { type: 'PersonReleased', data: { person, station: from, ...rest } },
        { type: 'PersonAssigned', data: { person, station, ...rest } },
      ];
    },
  },

  ConfigureAutomation: {
    query: q => q.matchType('AutomationConfigured'),
    decide(_, d) {
      check(['Manual', 'Suggest', 'Automatic'].includes(d.mode), { key: 'noSuchMode' });
      checkSeconds(d);
      check(d.travelSeconds <= 600, { key: 'travelTooLong' });
      check(d.staffMaximum >= 4, { key: 'staffTooSmall' });
      checkWhole(d);
      return [{ type: 'AutomationConfigured', data: d }];
    },
  },

  // Reads all assignments and open calls: so the budget holds even if two people call at the same time
  CallHelp: {
    query: (q, d) =>
      q.matchKeys({ person: d.person }).matchType('AutomationConfigured', 'HelpCalled', 'HelpCancelled', 'PersonAssigned', 'PersonReleased'),
    decide(events, { person, station, reason, at, by }) {
      const settings = last(events, 'AutomationConfigured')?.data;
      check(settings, { key: 'automationNotConfigured' });
      const here = new Map<string, Station>(), onTheWay = new Map<string, Station>();
      for (const e of events) {
        if (e.type === 'HelpCalled') onTheWay.set(e.data.person, e.data.station);
        if (e.type === 'HelpCancelled') onTheWay.delete(e.data.person);
        if (e.type === 'PersonAssigned') { onTheWay.delete(e.data.person); here.set(e.data.person, e.data.station); }
        if (e.type === 'PersonReleased') here.delete(e.data.person);
      }
      const current = here.get(person);
      if (current) throw new Rejected({ key: 'alreadyAtStation', person, station: current });
      check(!onTheWay.has(person), { key: 'alreadyOnTheWay', person });
      check([...onTheWay.values()].filter(s => s === station).length < CALLS_PER_STATION, { key: 'enoughOnTheWay', station, count: CALLS_PER_STATION });
      check(here.size + onTheWay.size < settings.staffMaximum, { key: 'teamFull', most: settings.staffMaximum });
      checkFreeHands(events, person);
      return [{ type: 'HelpCalled', data: { person, station, reason, arrivesAt: plus(at, settings.travelSeconds), at, by } }];
    },
  },

  CancelHelp: {
    query: (q, d) => q.matchKeys({ person: d.person }),
    decide(events, { person, at, by }) {
      const e = all(events, 'HelpCalled', 'HelpCancelled', 'PersonAssigned').filter(x => x.data.person === person).at(-1);
      check(e?.type === 'HelpCalled', { key: 'notOnTheWay', person });
      return [{ type: 'HelpCancelled', data: { person, station: e.data.station, at, by } }];
    },
  },

  // Once, before opening. After that the kitchen keeps count: what is sold, spoiled or delivered is all in the ledger
  CountStock: {
    query: q => q.matchType('LimitsSet', 'OrderPlaced', 'StockCounted'),
    decide(events, d) {
      const limits = limitsOf(events);
      check(!last(events, 'StockCounted'), { key: 'stockAlreadyCounted' });
      check(!last(events, 'OrderPlaced'), { key: 'countBeforeOpening' });
      check(d.buns >= 0 && d.patties >= 0, { key: 'lessThanNothing' });
      check(d.buns <= limits.storageCapacity && d.patties <= limits.storageCapacity, { key: 'storageHoldsOnly', count: limits.storageCapacity });
      checkWhole(d);
      return [{ type: 'StockCounted', data: d }];
    },
  },

  OrderSupplies: {
    query: q => q.matchType('LimitsSet', 'StockCounted', 'SuppliesOrdered', 'DeliveryArrived', 'BunsRefilled', 'PattiesPutOnGrill'),
    decide(events, { buns, patties, reason, at, by }) {
      const limits = limitsOf(events), stock = stockOf(events);
      check(stock, { key: 'stockNotCounted' });
      check(buns >= 0 && patties >= 0 && buns + patties >= 1, { key: 'orderAtLeastOne' });
      checkWhole({ buns, patties });
      const arrived = new Set(all(events, 'DeliveryArrived').map(e => e.data.delivery));
      const ordered = all(events, 'SuppliesOrdered'), onTheWay = ordered.filter(e => !arrived.has(e.data.delivery));
      const room = (goods: 'buns' | 'patties') => Math.max(0, limits.storageCapacity - stock[goods] - onTheWay.reduce((n, e) => n + e.data[goods], 0));
      check(buns <= room('buns'), { key: 'storageHasRoomFor', count: room('buns'), goods: 'buns' });
      check(patties <= room('patties'), { key: 'storageHasRoomFor', count: room('patties'), goods: 'patties' });
      const delivery = id('D', ordered.length + 1), arrivesAt = plus(at, limits.deliverySeconds);
      return [{ type: 'SuppliesOrdered', data: { delivery, buns, patties, arrivesAt, ...(reason ? { reason } : {}), at, by } }];
    },
  },

  ReceiveDelivery: {
    query: (q, d) => q.matchKeys({ delivery: d.delivery }),
    decide(events, { delivery, at, by }) {
      const ordered = last(events, 'SuppliesOrdered');
      check(ordered, { key: 'notOrdered', id: delivery });
      check(!last(events, 'DeliveryArrived'), { key: 'deliveryAlreadyIn', delivery });
      check(at >= ordered.data.arrivesAt, { key: 'deliveryArrivesAt', delivery, at: ordered.data.arrivesAt });
      return [{ type: 'DeliveryArrived', data: { delivery, buns: ordered.data.buns, patties: ordered.data.patties, at, by } }];
    },
  },

  RefillBuns: {
    query: (q, d) =>
      q.matchKeys({ person: d.by }).matchType('LimitsSet', 'BunsRefilled', 'BunsPutInToaster', 'StockCounted', 'DeliveryArrived'),
    decide(events, { at, by }) {
      checkStation(events, by, 'Buns');
      const limits = limitsOf(events), here = bunsAtStation(events);
      check(here < limits.bunsTarget, { key: 'bunsFull' });
      const stock = stockOf(events)?.buns ?? Infinity;
      check(stock >= 1, { key: 'storageEmpty', goods: 'buns' });
      return [{ type: 'BunsRefilled', data: { count: Math.min(limits.bunsTarget - here, stock), at, by } }];
    },
  },

  // Buns are toasted while the meat is still on the grill. Whose bun it is does not matter, only how many are missing
  PutBunsInToaster: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchType('BunsRefilled', 'BunsPutInToaster', 'BunsToasted', 'BurgerOrdered', 'BurgerCancelled'),
    decide(events, { count, at, by }) {
      checkStation(events, by, 'Buns');
      check(count >= 1, { key: 'atLeastOneBun' });
      check(count <= TOASTER_SLOTS, { key: 'toasterHoldsFour' });
      checkWhole({ count });
      const batches = all(events, 'BunsPutInToaster'), done = new Set(all(events, 'BunsToasted').map(e => e.data.buns));
      check(!batches.some(e => e.data.by === by && !done.has(e.data.buns)), { key: 'toasterBusy', person: by });
      const missing = Math.max(0, all(events, 'BurgerOrdered').length - all(events, 'BurgerCancelled').length - sum(batches));
      check(count <= missing, missing ? { key: 'onlyMoreNeeded', count: missing } : { key: 'enoughBuns' });
      const here = bunsAtStation(events);
      check(count <= here, here ? { key: 'bunsLeftHere', count: here } : { key: 'noBunsHere' });
      return [{ type: 'BunsPutInToaster', data: { buns: id('T', batches.length + 1), count, doneAt: plus(at, TOAST_SECONDS), at, by } }];
    },
  },

  // The toaster knows this by itself, nobody has to confirm it
  ReportBunsToasted: {
    query: (q, d) => q.matchKeys({ buns: d.buns }),
    decide(events, { buns, at, by }) {
      const batch = last(events, 'BunsPutInToaster');
      check(batch, { key: 'noSuchBatch' });
      check(!last(events, 'BunsToasted'), { key: 'alreadyReported' });
      check(at >= batch.data.doneAt, { key: 'notDoneBefore', at: batch.data.doneAt });
      return [{ type: 'BunsToasted', data: { buns, count: batch.data.count, at, by } }];
    },
  },

  PlaceOrder: {
    // Sold is what was ordered, not what is on the grill. So nobody holds a number for which there is no patty any more
    query: q => q.matchType('OrderPlaced', 'LimitsSet', 'StockCounted', 'DeliveryArrived', 'PattiesDiscarded', 'BurgerCancelled'),
    decide(events, { terminal, number, burgers, at, by }) {
      const limits = limitsOf(events);
      check(burgers >= 1, { key: 'atLeastOneBurger' });
      check(burgers <= 10, { key: 'atMostTenBurgers' });
      if (number !== null) check(number >= 1 && number <= limits.numberStands, { key: 'noSuchNumber', number });
      check(terminal >= 1 && terminal <= limits.terminals, { key: 'noSuchTerminal', terminal });
      checkWhole({ terminal, number: number ?? 1, burgers });
      const left = burgersLeft(events);
      check(left > 0, { key: 'soldOut' });
      check(burgers <= left, { key: 'burgersLeft', count: left });
      const order = id('O', all(events, 'OrderPlaced').length + 1);
      return [
        { type: 'OrderPlaced', data: { order, terminal, number, burgers, amount: burgers * limits.burgerPrice, at, by } },
        ...Array.from({ length: burgers }, (_, i): KitchenEvent => ({ type: 'BurgerOrdered', data: { burger: `${order}-${i + 1}`, order, at, by } })),
      ];
    },
  },

  // It takes too long, and the guest comes to the counter. Whoever stands there writes it down and looks how far the order is
  RecordComplaint: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ order: d.order }),
    decide(events, { order, reason, at, by }) {
      checkStation(events, by, 'Service');
      checkOpen(events, order);
      check(!all(events, 'GuestComplained').some(e => e.data.order === order), { key: 'alreadyComplained', order });
      return [{ type: 'GuestComplained', data: { order, reason, at, by } }];
    },
  },

  // Only if the guest wants it. What was started gets finished, the rest is dropped
  CancelOrder: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ order: d.order }),
    decide(events, { order, reason, at, by }) {
      checkStation(events, by, 'Service');
      checkOpen(events, order);
      const started = new Set(all(events, 'AssemblyStarted').map(e => e.data.burger));
      const dropped = all(events, 'BurgerOrdered').filter(e => e.data.order === order).map(e => e.data.burger).filter(burger => !started.has(burger));
      return [
        { type: 'OrderCancelled', data: { order, reason, at, by } },
        ...dropped.map((burger): KitchenEvent => ({ type: 'BurgerCancelled', data: { burger, order, at, by } })),
      ];
    },
  },

  PutPattiesOnGrill: {
    query: (q, d) =>
      q.matchKeys({ person: d.by }).matchType('LimitsSet', 'BurgerOrdered', 'PattiesPutOnGrill', 'AssemblyStarted', 'StockCounted', 'DeliveryArrived', 'PattiesDiscarded', 'BurgerCancelled'),
    decide(events, { count, at, by }) {
      checkStation(events, by, 'Grill');
      const limits = limitsOf(events);
      check(count >= 1, { key: 'atLeastOnePatty' });
      check(count <= PATTIES_AT_ONCE, { key: 'atMostEightPatties' });
      checkWhole({ count });
      const batches = all(events, 'PattiesPutOnGrill'), used = all(events, 'AssemblyStarted').length;
      const here = sum(batches) - used - sum(all(events, 'PattiesDiscarded'));
      const waiting = all(events, 'BurgerOrdered').length - used - all(events, 'BurgerCancelled').length;
      check(here + count <= limits.pattiesMaximum, { key: 'pattiesMaximumReached', most: limits.pattiesMaximum });
      const missing = Math.max(0, waiting + limits.pattiesInAdvance - here);
      check(count <= missing, missing ? { key: 'onlyMoreNeeded', count: missing } : { key: 'enoughPatties' });
      const stock = stockOf(events)?.patties ?? Infinity;
      check(count <= stock, stock ? { key: 'storageLeft', count: stock } : { key: 'storageEmpty', goods: 'patties' });
      return [{ type: 'PattiesPutOnGrill', data: { patties: id('P', batches.length + 1), count, doneAt: plus(at, limits.grillSeconds), at, by } }];
    },
  },

  // The grill knows when they are done, but not whether somebody took them off. So there is a tap for the whole batch
  TakePattiesOff: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ patties: d.patties }).matchType('LimitsSet'),
    decide(events, { patties, at, by }) {
      checkStation(events, by, 'Grill');
      const batch = batchOf(events, patties);
      check(batch.place === 'grill' && batch.left, { key: 'notOnTheGrill' });
      check(at >= batch.doneAt, { key: 'notDoneBefore', at: batch.doneAt });
      return [{ type: 'PattiesTakenOff', data: { patties, count: batch.left, warmUntil: plus(batch.doneAt, limitsOf(events).keepWarmSeconds), at, by } }];
    },
  },

  DiscardPatties: {
    // On the grill the clock is ticking too, from the moment they were done. What gets too old there goes straight into the bin
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ patties: d.patties }).matchType('LimitsSet'),
    decide(events, { patties, at, by }) {
      checkStation(events, by, 'Grill');
      const batch = batchOf(events, patties);
      check(batch.left, { key: 'batchEmpty' });
      const goodUntil = batch.place === 'warm' ? batch.warmUntil : plus(batch.doneAt, limitsOf(events).keepWarmSeconds);
      check(at > goodUntil, { key: 'stillGoodUntil', at: goodUntil });
      return [{ type: 'PattiesDiscarded', data: { patties, count: batch.left, reason: { key: 'keptWarmTooLong' }, at, by } }];
    },
  },

  // Three things in one decision: this burger, a batch of buns and a batch of patties.
  // Different burgers from different batches do not get in each other's way
  StartAssembly: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ burger: d.burger }).matchKeys({ buns: d.buns }).matchKeys({ patties: d.patties }),
    decide(events, { burger, buns, patties, at, by }) {
      checkStation(events, by, 'Assembly');
      checkFreeHands(events.filter(e => e.data.by === by), by);
      const ordered = all(events, 'BurgerOrdered').find(e => e.data.burger === burger);
      check(ordered, { key: 'notOrdered', id: burger });
      check(!all(events, 'BurgerCancelled').some(e => e.data.burger === burger), { key: 'cancelled', id: burger });
      const started = all(events, 'AssemblyStarted'), taken = started.find(e => e.data.burger === burger);
      if (taken) throw new Rejected({ key: 'alreadyTaken', id: burger, person: taken.data.by });
      const batch = batchOf(events, patties);
      check(batch.place === 'warm' && batch.left, { key: 'noWarmPattyLeft' });
      check(at <= batch.warmUntil, { key: 'pattiesTooOld', until: batch.warmUntil });
      const toasted = all(events, 'BunsToasted').find(e => e.data.buns === buns);
      check(toasted, { key: 'bunsNotToasted' });
      check(toasted.data.count > started.filter(e => e.data.buns === buns).length, { key: 'noToastedBunLeft' });
      return [{ type: 'AssemblyStarted', data: { burger, order: ordered.data.order, buns, patties, at, by } }];
    },
  },

  FinishBurger: {
    query: (q, d) => q.matchKeys({ burger: d.burger }),
    decide(events, { burger, at, by }) {
      const started = last(events, 'AssemblyStarted');
      check(started, { key: 'notMadeYet', burger });
      check(!last(events, 'BurgerFinished'), { key: 'alreadyFinished', burger });
      check(started.data.by === by, { key: 'madeBySomeoneElse', burger, person: started.data.by });
      return [{ type: 'BurgerFinished', data: { burger, order: started.data.order, at, by } }];
    },
  },

  // One tap at the counter, for both: what is carried to a number, and what is picked up
  HandOverOrder: {
    query: (q, d) => q.matchKeys({ person: d.by }).matchKeys({ order: d.order }),
    decide(events, { order, at, by }) {
      checkStation(events, by, 'Service');
      const { burgers: total } = checkOpen(events, order);
      const ready = all(events, 'BurgerFinished').filter(e => e.data.order === order).length;
      check(ready === total, { key: 'orderIncomplete', order, ready, total });
      return [{ type: 'OrderHandedOver', data: { order, at, by } }];
    },
  },

  // Nobody is left waiting, and nothing is on its way any more. What lies toasted or warm is thrown away, only raw goods count
  CloseDay: {
    query: q => q.matchType(...(Object.keys(consistency.eventTypes) as EventName[])),
    decide(events, d) {
      const limits = limitsOf(events);
      check(last(events, 'StockCounted'), { key: 'stockNotCounted' });
      const handedOver = new Set(all(events, 'OrderHandedOver').map(e => e.data.order)), done = new Set([...handedOver, ...all(events, 'OrderCancelled').map(e => e.data.order)]);
      const orders = all(events, 'OrderPlaced'), open = orders.filter(e => !done.has(e.data.order)).length;
      check(!open, { key: 'ordersStillOpen', count: open });
      const finished = new Set(all(events, 'BurgerFinished').map(e => e.data.burger)), making = all(events, 'AssemblyStarted').find(e => !finished.has(e.data.burger));
      if (making) throw new Rejected({ key: 'stillMaking', person: making.data.by, burger: making.data.burger });
      const arrived = new Set(all(events, 'DeliveryArrived').map(e => e.data.delivery)), van = all(events, 'SuppliesOrdered').find(e => !arrived.has(e.data.delivery));
      if (van) throw new Rejected({ key: 'deliveryOnTheWay', delivery: van.data.delivery });
      const help = all(events, 'HelpCalled').find(e => all(events, 'HelpCalled', 'HelpCancelled', 'PersonAssigned').filter(x => x.data.person === e.data.person).at(-1)?.type === 'HelpCalled');
      if (help) throw new Rejected({ key: 'helpOnTheWay', person: help.data.person });
      check(d.buns >= 0 && d.patties >= 0, { key: 'lessThanNothing' });
      // Buns at the station are counted as well, so there may be more than fit into the storage
      check(d.buns <= limits.storageCapacity + limits.bunsTarget && d.patties <= limits.storageCapacity, { key: 'storageHoldsOnly', count: limits.storageCapacity });
      checkWhole(d);
      const burgers = orders.reduce((n, e) => n + (handedOver.has(e.data.order) ? e.data.burgers : 0), 0);
      return [{ type: 'DayClosed', data: { day: last(events, 'DayStarted')?.data.day ?? 1, burgers, buns: d.buns, patties: d.patties, at: d.at, by: d.by } }];
    },
  },

  StartDay: {
    query: q => q.matchType('LimitsSet', 'AutomationConfigured'),
    decide(events, d) {
      const closed = last(events, 'DayClosed');
      if (!closed) throw new Rejected({ key: 'dayStillOpen' });
      const { at: _at, by: _by, ...limits } = last(events, 'LimitsSet')!.data, configured = last(events, 'AutomationConfigured')?.data;
      const automation = configured ? (({ at: _a, by: _b, ...x }) => x)(configured) : null;
      return [{ type: 'DayStarted', data: { day: closed.data.day + 1, buns: closed.data.buns, patties: closed.data.patties, limits, automation, at: d.at, by: d.by } }];
    },
  },
};

/**
 * Every command only reads the page of today, and the first line stands for everything before it.
 * It also reads whether the day is closed. So somebody who closes it and somebody who orders at the same moment cannot both be right.
 */
function today<D>(name: string, rule: Command<D>): Command<D> {
  return {
    query: (q, d) => rule.query(q, d).matchType('DayStarted', 'DayClosed'),
    decide(events, d) {
      const start = last(events, 'DayStarted'), i = start ? events.lastIndexOf(start) : -1;
      const page = start ? [start, ...opening(start.data), ...events.slice(i + 1)] : events;
      check(name === 'StartDay' || !last(page, 'DayClosed'), { key: 'dayClosed' });
      return rule.decide(page, d);
    },
  };
}
export const COMMANDS = Object.fromEntries(Object.entries(RULES).map(([name, rule]) => [name, today(name, rule as Command<never>)])) as unknown as typeof RULES;

function checkSeconds(values: object) {
  check(Object.entries(values).every(([name, v]) => !name.endsWith('Seconds') || Number(v) >= 1), { key: 'timesTooShort' });
}

/** The guest is still waiting for it. Everything the person at the counter has done was read as well, so only this order counts. */
function checkOpen(events: KitchenEvent[], order: string) {
  const ofThis = <N extends EventName>(name: N) => all(events, name).find(e => 'order' in e.data && e.data.order === order);
  const placed = ofThis('OrderPlaced'), gone = ofThis('OrderHandedOver');
  check(placed, { key: 'noSuchOrder', order });
  check(!ofThis('OrderCancelled'), { key: 'cancelled', id: order });
  if (gone) throw new Rejected({ key: 'alreadyHandedOver', order, person: gone.data.by });
  return placed.data;
}

/** What is in the storage. Without counting there is none. */
function stockOf(events: KitchenEvent[]): { buns: number; patties: number } | null {
  const counted = last(events, 'StockCounted')?.data;
  if (!counted) return null;
  const arrived = all(events, 'DeliveryArrived'), received = (goods: 'buns' | 'patties') => arrived.reduce((n, e) => n + e.data[goods], counted[goods]);
  return { buns: received('buns') - sum(all(events, 'BunsRefilled')), patties: received('patties') - sum(all(events, 'PattiesPutOnGrill')) };
}

/** So many burgers can still be promised: everything that was ever there, minus everything that was ordered or spoiled. */
function burgersLeft(events: KitchenEvent[]): number {
  const counted = last(events, 'StockCounted')?.data;
  if (!counted) return Infinity;
  const arrived = all(events, 'DeliveryArrived'), ordered = all(events, 'OrderPlaced').reduce((n, e) => n + e.data.burgers, 0);
  const buns = arrived.reduce((n, e) => n + e.data.buns, counted.buns);
  const patties = arrived.reduce((n, e) => n + e.data.patties, counted.patties) - sum(all(events, 'PattiesDiscarded'));
  // What was cancelled can be sold again, even if the bun is toasted already
  return Math.min(buns, patties) + all(events, 'BurgerCancelled').length - ordered;
}

const bunsAtStation = (events: KitchenEvent[]) => sum(all(events, 'BunsRefilled')) - sum(all(events, 'BunsPutInToaster'));

/** What is left of a batch of patties, and where it is. */
function batchOf(events: KitchenEvent[], patties: string) {
  const batch = { place: 'unknown' as 'unknown' | 'grill' | 'warm', left: 0, doneAt: '', warmUntil: '' };
  for (const e of events) {
    if (!('patties' in e.data) || e.data.patties !== patties) continue;
    if (e.type === 'PattiesPutOnGrill') Object.assign(batch, { place: 'grill', left: e.data.count, doneAt: e.data.doneAt });
    if (e.type === 'PattiesTakenOff') Object.assign(batch, { place: 'warm', warmUntil: e.data.warmUntil });
    if (e.type === 'PattiesDiscarded') batch.left -= e.data.count;
    if (e.type === 'AssemblyStarted') batch.left--;
  }
  return batch;
}
