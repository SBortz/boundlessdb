// The boards. Each one listens only to the events it needs, and works out its view from them.
// No board asks another one, and none needs a clock: whatever depends on the clock is worked out when it is shown.

import type { AutomationSettings, KitchenEvent, EventName, Limits, Station } from './events';
import { opening, PATTIES_AT_ONCE, STATIONS, TOASTER_SLOTS } from './events';
import type { Reason } from './messages';
import { plus, seconds } from './time';

export interface Board<View> {
  readonly name: string;
  readonly listensTo: readonly EventName[];
  apply(e: KitchenEvent): void;
  view(): View;
  /** For long lists: the part this event can change. */
  part?(e: KitchenEvent): unknown;
}
/**
 * Works out the view again only if something has happened since. Whoever reads it must not change it.
 * And on a new day every board starts with an empty page.
 */
export function remembered<X extends Board<unknown>>(t: X): X {
  const view = t.view.bind(t), apply = t.apply.bind(t), fresh = t.constructor as new () => X, listensTo = [...new Set<EventName>([...t.listensTo, 'DayStarted'])];
  let here = false, value: unknown;
  Object.assign(t, { listensTo });
  t.apply = e => {
    here = false;
    if (e.type !== 'DayStarted') return apply(e);
    Object.assign(t, new fresh(), { listensTo });
    for (const x of [...opening(e.data), e]) if (listensTo.includes(x.type)) apply(x);
  };
  t.view = () => { if (!here) [value, here] = [view(), true]; return value; };
  return t;
}

/** Who works at which station, in the order they were assigned. */
class Staff {
  private where = new Map<string, Station>();
  apply(e: KitchenEvent) {
    if (e.type === 'PersonAssigned') this.where.set(e.data.person, e.data.station);
    if (e.type === 'PersonReleased') this.where.delete(e.data.person);
  }
  peopleAt(station: Station): string[] {
    return [...this.where].filter(([, s]) => s === station).map(([p]) => p);
  }
}

const byTime = <T>(l: T[], z: (x: T) => string) => [...l].sort((a, b) => (z(a) < z(b) ? -1 : z(a) > z(b) ? 1 : 0));

/** What is in the storage, for every board that needs to know. null: it was never counted, then it counts as endless. */
class Storage {
  buns: number | null = null;
  patties: number | null = null;
  apply(e: KitchenEvent) {
    if (e.type === 'StockCounted') [this.buns, this.patties] = [e.data.buns, e.data.patties];
    if (this.buns === null || this.patties === null) return;
    if (e.type === 'DeliveryArrived') { this.buns += e.data.buns; this.patties += e.data.patties; }
    if (e.type === 'BunsRefilled') this.buns -= e.data.count;
    if (e.type === 'PattiesPutOnGrill') this.patties -= e.data.count;
  }
  atMost(n: number, goods: 'buns' | 'patties') {
    return Math.min(n, this[goods] ?? Infinity);
  }
}
/** How many burgers can still be promised. */
class Sellable {
  private buns: number | null = null;
  private patties = 0;
  apply(e: KitchenEvent) {
    if (e.type === 'StockCounted') [this.buns, this.patties] = [e.data.buns, e.data.patties];
    if (this.buns === null) return;
    if (e.type === 'DeliveryArrived') { this.buns += e.data.buns; this.patties += e.data.patties; }
    if (e.type === 'OrderPlaced') { this.buns -= e.data.burgers; this.patties -= e.data.burgers; }
    if (e.type === 'PattiesDiscarded') this.patties -= e.data.count;
    if (e.type === 'BurgerCancelled') { this.patties++; this.buns++; }
  }
  get burger() {
    return this.buns === null ? null : Math.max(0, Math.min(this.buns, this.patties));
  }
}

/** So many grips are needed for an amount. */
const loads = (n: number, perGrip: number) => Math.ceil(n / perGrip);
const count = (l: Iterable<{ count: number }>) => [...l].reduce((n, x) => n + x.count, 0);

/** What is in the toaster and what lies toasted at the assembly, by batch. Whose bun it is gets decided when the burger is made. */
class Toaster {
  inside = new Map<string, { count: number; doneAt: string; by: string }>();
  done = new Map<string, { count: number }>();
  apply(e: KitchenEvent) {
    if (e.type === 'BunsPutInToaster') this.inside.set(e.data.buns, { count: e.data.count, doneAt: e.data.doneAt, by: e.data.by });
    if (e.type === 'BunsToasted') { this.inside.delete(e.data.buns); this.done.set(e.data.buns, { count: e.data.count }); }
    if (e.type === 'AssemblyStarted') takeOne(this.done, e.data.buns);
  }
  get toasted() { return count(this.done.values()); }
  get all() { return count(this.inside.values()) + this.toasted; }
}
/** What is on the grill and in the warmer, by batch. */
class Meat {
  grill = new Map<string, { count: number; doneAt: string }>();
  warm = new Map<string, { count: number; warmUntil: string }>();
  apply(e: KitchenEvent) {
    if (e.type === 'PattiesPutOnGrill') this.grill.set(e.data.patties, { count: e.data.count, doneAt: e.data.doneAt });
    if (e.type === 'PattiesTakenOff') { this.grill.delete(e.data.patties); this.warm.set(e.data.patties, { count: e.data.count, warmUntil: e.data.warmUntil }); }
    if (e.type === 'PattiesDiscarded') { this.grill.delete(e.data.patties); this.warm.delete(e.data.patties); }
    if (e.type === 'AssemblyStarted') takeOne(this.warm, e.data.patties);
  }
  get onTheGrill() { return count(this.grill.values()); }
  get keptWarm() { return count(this.warm.values()); }
  get all() { return this.onTheGrill + this.keptWarm; }
}
function takeOne(l: Map<string, { count: number }>, id: string) {
  const x = l.get(id);
  if (x && --x.count <= 0) l.delete(id);
}

// ---------------------------------------------------------------- Buns

export interface BunsView {
  people: string[];
  /** Untoasted buns at the station. */
  stock: number;
  minimum: number;
  target: number;
  /** Only urgent below the minimum. You may refill as soon as something is missing. */
  refill: number;
  /** What is left in the storage, null without counting. */
  storage: number | null;
  /** How many still have to go into the toaster. For whom does not matter here. */
  toToast: number;
  /** Since when the burger has been waiting that is next to lack a bun. */
  waitingSince: string | null;
  inTheToaster: { buns: string; count: number; doneAt: string; by: string }[];
  /** Lie at the assembly. */
  toasted: number;
  /** How many each free person puts in next. */
  next: { person: string; count: number }[];
}

export class BunsBoard implements Board<BunsView | null> {
  readonly name = 'BunsBoard';
  readonly listensTo = [
    'PersonAssigned', 'PersonReleased', 'LimitsSet', 'BunsRefilled', 'BurgerOrdered', 'BunsPutInToaster', 'BunsToasted', 'AssemblyStarted', 'StockCounted', 'DeliveryArrived', 'BurgerCancelled',
  ] as const;
  private storage = new Storage();
  private staff = new Staff();
  private g?: Limits;
  private stock = 0;
  private toaster = new Toaster();
  /** Burgers nobody is making yet, and since when they are ordered. */
  private waiting = new Map<string, string>();

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    this.storage.apply(e);
    if (e.type === 'LimitsSet') this.g = e.data;
    if (e.type === 'BunsRefilled') this.stock += e.data.count;
    if (e.type === 'BunsPutInToaster') this.stock -= e.data.count;
    this.toaster.apply(e);
    if (e.type === 'BurgerOrdered') this.waiting.set(e.data.burger, e.data.at);
    if (e.type === 'BurgerCancelled' || e.type === 'AssemblyStarted') this.waiting.delete(e.data.burger);
  }
  view() {
    if (!this.g) return null;
    const { bunsMinimum: minimum, bunsTarget: target } = this.g;
    const people = this.staff.peopleAt('Buns'), covered = this.toaster.all, toToast = Math.max(0, this.waiting.size - covered), inTheToaster = [...this.toaster.inside].map(([buns, l]) => ({ buns, ...l }));
    const next: { person: string; count: number }[] = [];
    let left = Math.min(toToast, this.stock);
    for (const person of people) {
      if (left <= 0) break;
      if (inTheToaster.some(l => l.by === person)) continue;
      next.push({ person, count: Math.min(TOASTER_SLOTS, left) });
      left -= TOASTER_SLOTS;
    }
    return {
      people,
      stock: this.stock,
      minimum,
      target,
      refill: this.stock < minimum ? this.storage.atMost(target - this.stock, 'buns') : 0,
      storage: this.storage.buns,
      toToast,
      waitingSince: [...this.waiting.values()][covered] ?? null,
      inTheToaster,
      toasted: this.toaster.toasted,
      next,
    };
  }
}

// ---------------------------------------------------------------- Grill

export interface WarmPatties {
  patties: string;
  count: number;
  warmUntil: string;
}
export interface GrillView {
  people: string[];
  /** So many patties may be on the grill and in the warmer together. */
  atMost: number;
  stillToPutOn: number;
  /** Raw patties in the storage, null without counting. */
  storage: number | null;
  /** goodUntil: how long it may lie there once it is done, on the grill as well. */
  onTheGrill: { patties: string; count: number; doneAt: string; goodUntil: string }[];
  keptWarm: WarmPatties[];
}

export class GrillBoard implements Board<GrillView | null> {
  readonly name = 'GrillBoard';
  readonly listensTo = [
    'PersonAssigned', 'PersonReleased', 'LimitsSet', 'BurgerOrdered',
    'PattiesPutOnGrill', 'PattiesTakenOff', 'PattiesDiscarded', 'AssemblyStarted', 'StockCounted', 'DeliveryArrived', 'BurgerCancelled',
  ] as const;
  private storage = new Storage();
  private staff = new Staff();
  private g?: Limits;
  private waitingBurgers = 0;
  private meat = new Meat();

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    this.storage.apply(e);
    this.meat.apply(e);
    switch (e.type) {
      case 'LimitsSet': this.g = e.data; break;
      case 'BurgerOrdered': this.waitingBurgers++; break;
      case 'BurgerCancelled': this.waitingBurgers--; break;
      case 'AssemblyStarted': this.waitingBurgers--; break;
    }
  }
  view() {
    if (!this.g) return null;
    const demand = Math.min(this.waitingBurgers + this.g.pattiesInAdvance, this.g.pattiesMaximum);
    return {
      people: this.staff.peopleAt('Grill'),
      atMost: this.g.pattiesMaximum,
      stillToPutOn: Math.max(0, this.storage.atMost(demand - this.meat.all, 'patties')),
      storage: this.storage.patties,
      onTheGrill: [...this.meat.grill].map(([patties, l]) => ({ patties, ...l, goodUntil: plus(l.doneAt, this.g!.keepWarmSeconds) })),
      keptWarm: byTime([...this.meat.warm].map(([patties, l]) => ({ patties, ...l })), p => p.warmUntil),
    };
  }
}

// ---------------------------------------------------------------- Assembly

/** Hands out the tasks, one after the other, to everybody whose hands are free. */
function distribute<A>(people: string[], busy: (string | undefined)[], tasks: A[]): [string, A][] {
  const hands = new Set(busy);
  return people.filter(p => !hands.has(p)).slice(0, tasks.length).map((p, i) => [p, tasks[i]]);
}

export interface AssemblyView {
  people: string[];
  queue: { burger: string; order: string; orderedAt: string }[];
  /** Every free person has their own next burger as long as there are toasted buns. Otherwise all would reach for the same one. */
  next: { person: string; burger: string; buns: string }[];
  inProgress: { burger: string; by: string }[];
  toastedBuns: { buns: string; count: number }[];
  warmPatties: WarmPatties[];
}

export class AssemblyBoard implements Board<AssemblyView> {
  readonly name = 'AssemblyBoard';
  readonly listensTo = [
    'PersonAssigned', 'PersonReleased', 'BurgerOrdered', 'BunsToasted',
    'PattiesTakenOff', 'PattiesDiscarded', 'AssemblyStarted', 'BurgerFinished', 'BurgerCancelled',
  ] as const;
  private staff = new Staff();
  private burger = new Map<string, { order: string; orderedAt: string; by?: string }>();
  private toaster = new Toaster();
  private meat = new Meat();

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    this.toaster.apply(e);
    this.meat.apply(e);
    if (e.type === 'BurgerOrdered') this.burger.set(e.data.burger, { order: e.data.order, orderedAt: e.data.at });
    if (e.type === 'AssemblyStarted') { const b = this.burger.get(e.data.burger); if (b) b.by = e.data.by; }
    if (e.type === 'BurgerFinished' || e.type === 'BurgerCancelled') this.burger.delete(e.data.burger);
  }
  view() {
    const all = [...this.burger], people = this.staff.peopleAt('Assembly');
    const queue = all.filter(([, b]) => !b.by).map(([burger, b]) => ({ burger, order: b.order, orderedAt: b.orderedAt }));
    const single = [...this.toaster.done].flatMap(([buns, l]) => Array<string>(l.count).fill(buns));
    return {
      people,
      queue,
      next: distribute(people, all.map(([, b]) => b.by), queue.slice(0, single.length)).map(([person, b], i) => ({ person, burger: b.burger, buns: single[i] })),
      inProgress: all.filter(([, b]) => b.by).map(([burger, b]) => ({ burger, by: b.by! })),
      toastedBuns: [...this.toaster.done].map(([buns, l]) => ({ buns, ...l })),
      warmPatties: byTime([...this.meat.warm].map(([patties, l]) => ({ patties, ...l })), p => p.warmUntil),
    };
  }
}

// ---------------------------------------------------------------- Service

export interface ServiceView {
  people: string[];
  /** number: where it is carried. null: takeaway, then the order lights up on the display. */
  ready: { order: string; number: number | null; burger: string[]; readySince: string }[];
  incomplete: { order: string; number: number | null; done: number; total: number }[];
  /** Who came to the counter and is still waiting. */
  complaints: { order: string; number: number | null; done: number; total: number; orderedAt: string; since: string; reason: Reason }[];
}

export class ServiceBoard implements Board<ServiceView> {
  readonly name = 'ServiceBoard';
  readonly listensTo = ['PersonAssigned', 'PersonReleased', 'OrderPlaced', 'BurgerFinished', 'GuestComplained', 'OrderHandedOver', 'OrderCancelled'] as const;
  private staff = new Staff();
  private open = new Map<string, { number: number | null; total: number; done: string[]; orderedAt: string; readySince?: string; complained?: { at: string; reason: Reason } }>();

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    if (e.type === 'OrderPlaced') this.open.set(e.data.order, { number: e.data.number, total: e.data.burgers, done: [], orderedAt: e.data.at });
    const b = 'order' in e.data ? this.open.get(e.data.order) : undefined;
    if (!b) return;
    if (e.type === 'BurgerFinished' && b.done.push(e.data.burger) === b.total) b.readySince = e.data.at;
    if (e.type === 'GuestComplained') b.complained = { at: e.data.at, reason: e.data.reason };
    // Ticked off at the counter. What happens to it after that, nobody writes down
    if (e.type === 'OrderHandedOver' || e.type === 'OrderCancelled') this.open.delete(e.data.order);
  }
  view() {
    const all = [...this.open];
    return {
      people: this.staff.peopleAt('Service'),
      ready: byTime(
        all.filter(([, b]) => b.readySince).map(([order, b]) => ({ order, number: b.number, burger: [...b.done], readySince: b.readySince! })),
        b => b.readySince
      ),
      incomplete: all.filter(([, b]) => !b.readySince).map(([order, b]) => ({ order, number: b.number, done: b.done.length, total: b.total })),
      complaints: byTime(
        all.filter(([, b]) => b.complained).map(([order, b]) => ({ order, number: b.number, done: b.done.length, total: b.total, orderedAt: b.orderedAt, since: b.complained!.at, reason: b.complained!.reason })),
        b => b.since
      ),
    };
  }
}

// ---------------------------------------------------------------- Guest

/** What the order terminals need to know. */
export interface OrderTerminalView {
  /** So many stands with a number there are. */
  numberStands: number;
  terminals: number;
  burgerPrice: number;
  /** So many burgers can still be sold, null without counting. */
  sellable: number | null;
  closed: boolean;
}

export class OrderTerminal implements Board<OrderTerminalView | null> {
  readonly name = 'OrderTerminal';
  readonly listensTo = ['LimitsSet', 'StockCounted', 'DeliveryArrived', 'OrderPlaced', 'PattiesDiscarded', 'BurgerCancelled', 'DayClosed'] as const;
  private g?: Limits;
  private closed = false;
  private free = new Sellable();

  apply(e: KitchenEvent) {
    this.free.apply(e);
    if (e.type === 'LimitsSet') this.g = e.data;
    if (e.type === 'DayClosed') this.closed = true;
  }
  view() {
    return this.g ? { numberStands: this.g.numberStands, terminals: this.g.terminals, burgerPrice: this.g.burgerPrice, sellable: this.free.burger, closed: this.closed } : null;
  }
}

export interface OrderStatusView {
  order: string;
  /** On the stand that the guest took along. null: takeaway. */
  number: number | null;
  status: 'Placed' | 'InProgress' | 'Ready' | 'HandedOver' | 'Cancelled';
  done: number;
  total: number;
  orderedAt: string;
  complainedAt: string | null;
  handedOverAt: string | null;
  cancelledAt: string | null;
}
/** Neither handed over nor cancelled: somebody is still waiting. */
export const stillWaiting = (b: OrderStatusView) => !b.handedOverAt && !b.cancelledAt;

export class OrderStatus implements Board<OrderStatusView[]> {
  readonly name = 'OrderStatus';
  readonly listensTo = ['OrderPlaced', 'AssemblyStarted', 'BurgerFinished', 'GuestComplained', 'OrderHandedOver', 'OrderCancelled'] as const;
  private all = new Map<string, OrderStatusView>();

  apply(e: KitchenEvent) {
    if (e.type === 'OrderPlaced') {
      const { order, number, burgers, at } = e.data;
      this.all.set(order, { order, number, status: 'Placed', done: 0, total: burgers, orderedAt: at, complainedAt: null, handedOverAt: null, cancelledAt: null });
      return;
    }
    const b = 'order' in e.data ? this.all.get(e.data.order) : undefined;
    if (!b) return;
    if (e.type === 'AssemblyStarted' && b.status === 'Placed') b.status = 'InProgress';
    if (e.type === 'BurgerFinished' && ++b.done === b.total && !b.cancelledAt) b.status = 'Ready';
    if (e.type === 'GuestComplained') b.complainedAt = e.data.at;
    if (e.type === 'OrderHandedOver') [b.status, b.handedOverAt] = ['HandedOver', e.data.at];
    if (e.type === 'OrderCancelled') [b.status, b.cancelledAt] = ['Cancelled', e.data.at];
  }
  view() {
    return [...this.all.values()].map(b => ({ ...b }));
  }
  part(e: KitchenEvent) {
    return 'order' in e.data ? this.of(e.data.order) : null;
  }
  of(order: string): OrderStatusView | null {
    const b = this.all.get(order);
    return b ? { ...b } : null;
  }
}

// ---------------------------------------------------------------- Shift lead

export interface StationSituation {
  station: Station;
  people: string[];
  /** For every open task: from when on somebody could have done it, or can. Oldest first. */
  tasksDueFrom: string[];
  inProgress: number;
  waitingForMaterial: number;
}
export interface ShiftView {
  stations: StationSituation[];
  grillLimitReached: boolean;
  warmPattiesUntil: string[];
  oldestOpenOrderSince: string | null;
  /** How many guests have complained so far. */
  complaints: number;
  /** Which page of the ledger this is. */
  day: number;
  /** After the last line of the day: what it says. */
  closed: { burgers: number; buns: number; patties: number } | null;
  limits: Limits;
}

export class ShiftOverview implements Board<ShiftView | null> {
  readonly name = 'ShiftOverview';
  readonly listensTo = [
    'LimitsSet', 'PersonAssigned', 'PersonReleased', 'BunsRefilled', 'OrderPlaced', 'BurgerOrdered', 'BunsPutInToaster', 'BunsToasted',
    'PattiesPutOnGrill', 'PattiesTakenOff', 'PattiesDiscarded', 'AssemblyStarted', 'BurgerFinished',
    'GuestComplained', 'OrderHandedOver', 'StockCounted', 'DeliveryArrived', 'OrderCancelled', 'BurgerCancelled', 'DayClosed', 'DayStarted',
  ] as const;
  private day = 1;
  private closed: ShiftView['closed'] = null;
  private complaints = 0;
  private storage = new Storage();
  private staff = new Staff();
  private g?: Limits;
  private buns = 0;
  private waitingBurgers = 0;
  private toaster = new Toaster();
  private meat = new Meat();
  private inTheMaking = 0;
  private open = new Map<string, { at: string; missing: number; readySince?: string }>();
  // Since when a task exists: when demand is added, the time of the event counts, when it goes away, the oldest one is dropped.
  private sinceBuns: string[] = [];
  private sinceGrill: string[] = [];
  private sinceAssembly: string[] = [];

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    this.storage.apply(e);
    this.toaster.apply(e);
    this.meat.apply(e);
    switch (e.type) {
      case 'LimitsSet': {
        const { at: _am, by: _von, ...g } = e.data;
        this.g = g;
        break;
      }
      case 'BunsRefilled': this.buns += e.data.count; break;
      case 'OrderPlaced':
        this.open.set(e.data.order, { at: e.data.at, missing: e.data.burgers }); break;
      case 'BurgerOrdered': this.waitingBurgers++; break;
      case 'BurgerCancelled': this.waitingBurgers--; break;
      case 'BunsPutInToaster': this.buns -= e.data.count; break;
      case 'AssemblyStarted': this.waitingBurgers--; this.inTheMaking++; break;
      case 'BurgerFinished': {
        this.inTheMaking--;
        const b = this.open.get(e.data.order);
        if (b && --b.missing === 0) b.readySince = e.data.at;
        break;
      }
      case 'GuestComplained': this.complaints++; break;
      case 'DayStarted': this.day = e.data.day; break;
      case 'DayClosed': this.closed = { burgers: e.data.burgers, buns: e.data.buns, patties: e.data.patties }; break;
      case 'OrderHandedOver': case 'OrderCancelled': this.open.delete(e.data.order); break;
    }
    if (!this.g) return;
    const demand = this.storage.atMost(Math.min(this.waitingBurgers + this.g.pattiesInAdvance, this.g.pattiesMaximum) - this.meat.all, 'patties');
    align(this.sinceGrill, loads(Math.max(0, demand), PATTIES_AT_ONCE), e.data.at);
    align(this.sinceAssembly, Math.min(this.waitingBurgers, this.toaster.toasted, this.meat.keptWarm), e.data.at);
    align(this.sinceBuns, (this.buns < this.g.bunsMinimum && this.storage.buns !== 0 ? 1 : 0) + loads(Math.min(Math.max(0, this.waitingBurgers - this.toaster.all), this.buns), TOASTER_SLOTS), e.data.at);
  }

  view() {
    if (!this.g) return null;
    const open = [...this.open.values()];
    const warm = [...this.meat.warm.values()].sort((a, b) => (a.warmUntil < b.warmUntil ? -1 : 1));
    const due: Record<Station, string[]> = {
      Buns: [...this.sinceBuns],
      Grill: [...this.sinceGrill, ...[...this.meat.grill.values()].map(l => l.doneAt), ...warm.map(l => l.warmUntil)].sort(),
      Assembly: [...this.sinceAssembly],
      Service: open.filter(b => b.readySince).map(b => b.readySince!).sort(),
    };
    return {
      stations: STATIONS.map(station => ({
        station,
        people: this.staff.peopleAt(station),
        tasksDueFrom: due[station],
        inProgress: station === 'Assembly' ? this.inTheMaking : 0,
        waitingForMaterial: station === 'Assembly' ? this.waitingBurgers - this.sinceAssembly.length : 0,
      })),
      grillLimitReached: this.meat.all >= this.g.pattiesMaximum,
      warmPattiesUntil: warm.flatMap(l => Array<string>(l.count).fill(l.warmUntil)),
      oldestOpenOrderSince: open.map(b => b.at).sort()[0] ?? null,
      complaints: this.complaints,
      day: this.day,
      closed: this.closed,
      limits: this.g,
    };
  }
}

// ---------------------------------------------------------------- Staff demand

export interface Demand {
  station: Station;
  people: string[];
  onTheWay: { person: string; arrivesAt: string }[];
  tasks: number;
  /** Of these, everything is ready and only hands are missing. */
  rightNow: number;
  /** Measured from the last eight handlings, as far as the ledger shows them. */
  handlingSeconds: number;
  /** How long the present team would need for everything that lies here. */
  backlogSeconds: number;
  overLimitSince: string | null;
  /** Since when it would also work with one person less. */
  littleSince: string | null;
  lastChange: string | null;
}
export interface StaffDemandView {
  settings: AutomationSettings | null;
  stations: Demand[];
  busy: string[];
  guestWaitingSince: string | null;
  grillFull: boolean;
}

/** What a good shift lead keeps in mind. The automation works with this. */
export class StaffDemand implements Board<StaffDemandView | null> {
  readonly name = 'StaffDemand';
  readonly listensTo = [
    'AutomationConfigured', 'HelpCalled', 'HelpCancelled', 'LimitsSet', 'PersonAssigned', 'PersonReleased', 'BunsRefilled',
    'OrderPlaced', 'BurgerOrdered', 'BunsPutInToaster', 'BunsToasted', 'PattiesPutOnGrill', 'PattiesTakenOff', 'PattiesDiscarded', 'AssemblyStarted',
    'BurgerFinished', 'OrderHandedOver', 'StockCounted', 'DeliveryArrived', 'OrderCancelled', 'BurgerCancelled',
  ] as const;
  private storage = new Storage();
  /** Light work: so much backlog may remain after one person leaves. Always well below the threshold for calling somebody, or people would come and go. */
  static readonly SLACK_SECONDS = 40;
  private staff = new Staff();
  private g?: Limits;
  private settings: AutomationSettings | null = null;
  private calls: { person: string; station: Station; arrivesAt: string }[] = [];
  private buns = 0;
  private waitingBurgers = 0;
  private toaster = new Toaster();
  private meat = new Meat();
  private inTheMaking = new Map<string, { by: string; at: string }>();
  private open = new Map<string, { at: string; missing: number; readySince?: string }>();
  /** When each person handed something over last. */
  private handedOver = new Map<string, string>();
  private duration: Record<Station, number[]> = { Buns: [], Grill: [], Assembly: [], Service: [] };
  private since = Object.fromEntries(
    STATIONS.map(s => [s, { over: null, little: null, change: null }])
  ) as Record<Station, { over: string | null; little: string | null; change: string | null }>;

  apply(e: KitchenEvent) {
    this.staff.apply(e);
    this.storage.apply(e);
    this.toaster.apply(e);
    this.meat.apply(e);
    const at = e.data.at;
    switch (e.type) {
      case 'AutomationConfigured': {
        const { at: _am, by: _von, ...x } = e.data;
        this.settings = x;
        break;
      }
      case 'LimitsSet': this.g = e.data; break;
      case 'HelpCalled': this.calls.push({ person: e.data.person, station: e.data.station, arrivesAt: e.data.arrivesAt }); break;
      case 'HelpCancelled': this.calls = this.calls.filter(r => r.person !== e.data.person); break;
      case 'PersonAssigned':
        this.calls = this.calls.filter(r => r.person !== e.data.person);
        this.since[e.data.station].change = at;
        break;
      case 'PersonReleased': this.since[e.data.station].change = at; break;
      case 'BunsRefilled': this.buns += e.data.count; break;
      case 'OrderPlaced': this.open.set(e.data.order, { at, missing: e.data.burgers }); break;
      case 'BurgerOrdered': this.waitingBurgers++; break;
      case 'BurgerCancelled': this.waitingBurgers--; break;
      case 'OrderCancelled': this.open.delete(e.data.order); break;
      case 'BunsPutInToaster': this.buns -= e.data.count; break;
      case 'AssemblyStarted':
        this.waitingBurgers--;
        this.inTheMaking.set(e.data.burger, { by: e.data.by, at });
        break;
      case 'BurgerFinished': {
        const b = this.inTheMaking.get(e.data.burger);
        if (b) this.measureTime('Assembly', seconds(at) - seconds(b.at) + 3);
        this.inTheMaking.delete(e.data.burger);
        const o = this.open.get(e.data.order);
        if (o && --o.missing === 0) o.readySince = at;
        break;
      }
      case 'OrderHandedOver': {
        // Nobody writes down when a person is back at the counter. But if the next order had been waiting already, they came as fast as they could
        const o = this.open.get(e.data.order), before = this.handedOver.get(e.data.by);
        if (o?.readySince && before && o.readySince <= before) this.measureTime('Service', seconds(at) - seconds(before));
        this.handedOver.set(e.data.by, at);
        this.open.delete(e.data.order);
        break;
      }
    }
    if (!this.g) return;
    const slack = Math.min(StaffDemand.SLACK_SECONDS, (this.settings?.backlogSeconds ?? Infinity) / 2);
    for (const s of STATIONS) {
      const b = this.demand(s), x = this.since[s], p = b.people.length;
      x.over = this.settings && b.backlogSeconds > this.settings.backlogSeconds ? (x.over ?? at) : null;
      x.little = p > 1 && (b.tasks * b.handlingSeconds) / (p - 1) <= slack ? (x.little ?? at) : null;
    }
  }

  private measureTime(s: Station, sec: number) {
    this.duration[s].push(sec);
    if (this.duration[s].length > 8) this.duration[s].shift();
  }
  private demand(station: Station) {
    const g = this.g!, patties = this.meat.all, grill = this.meat.onTheGrill, l = this.duration[station];
    const raw = Math.max(0, this.waitingBurgers - this.toaster.all), refilling = this.buns < g.bunsMinimum && this.storage.buns !== 0 ? 1 : 0;
    const tasks = {
      Buns: refilling + loads(raw, TOASTER_SLOTS),
      Grill: Math.max(0, this.storage.atMost(Math.min(this.waitingBurgers + g.pattiesInAdvance, g.pattiesMaximum) - patties, 'patties')) + grill,
      // Only what can really be made soon. If meat is missing, nobody extra helps here.
      Assembly: Math.min(this.waitingBurgers, patties) + this.inTheMaking.size,
      Service: [...this.open.values()].filter(o => o.missing === 0).length,
    }[station];
    const rightNow = {
      Buns: refilling + loads(Math.min(raw, this.buns), TOASTER_SLOTS), Grill: tasks - grill, Assembly: Math.min(this.waitingBurgers, this.toaster.toasted, this.meat.keptWarm),
      Service: [...this.open.values()].filter(o => o.missing === 0).length,
    }[station];
    const handlingSeconds = l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : { Buns: 32, Grill: 2, Assembly: 38, Service: 37 }[station];
    const people = this.staff.peopleAt(station);
    return { people, tasks, rightNow, handlingSeconds, backlogSeconds: Math.round((tasks * handlingSeconds) / Math.max(1, people.length)) };
  }

  view() {
    if (!this.g) return null;
    return {
      settings: this.settings,
      stations: STATIONS.map((station): Demand => {
        const { people, ...b } = this.demand(station), s = this.since[station];
        return {
          station, people, onTheWay: this.calls.filter(r => r.station === station).map(({ person, arrivesAt }) => ({ person, arrivesAt })),
          ...b, overLimitSince: s.over, littleSince: s.little, lastChange: s.change,
        };
      }),
      busy: [...this.inTheMaking.values()].map(b => b.by).sort(),
      guestWaitingSince: [...this.open.values()].map(o => o.at).sort()[0] ?? null,
      grillFull: this.meat.all >= this.g.pattiesMaximum,
    };
  }
}

// ---------------------------------------------------------------- Sales

export interface SalesView {
  /** Whole francs since the kitchen opened. */
  sales: number;
  orders: number;
}

/** Guests pay when they order. Whoever leaves before the food comes gets their money back. */
export class SalesBoard implements Board<SalesView> {
  readonly name = 'SalesBoard';
  readonly listensTo = ['OrderPlaced', 'OrderCancelled'] as const;
  private paid = new Map<string, number>();
  private sales = 0;

  apply(e: KitchenEvent) {
    if (e.type === 'OrderPlaced') { this.paid.set(e.data.order, e.data.amount); this.sales += e.data.amount; }
    if (e.type === 'OrderCancelled') { this.sales -= this.paid.get(e.data.order) ?? 0; this.paid.delete(e.data.order); }
  }
  view() {
    return { sales: this.sales, orders: this.paid.size };
  }
}

// ---------------------------------------------------------------- Storage

export interface StorageView {
  /** Only counted once somebody has counted the stock. */
  counted: boolean;
  capacity: number;
  deliverySeconds: number;
  buns: number;
  patties: number;
  sellable: number;
  onTheWay: { delivery: string; buns: number; patties: number; arrivesAt: string }[];
  /** Burgers ordered per minute, at most ten minutes back from the last order. The forecast is based on this. */
  sold: { minute: string; burger: number }[];
}

export class StorageBoard implements Board<StorageView | null> {
  readonly name = 'StorageBoard';
  readonly listensTo = [
    'LimitsSet', 'StockCounted', 'SuppliesOrdered', 'DeliveryArrived', 'BunsRefilled', 'PattiesPutOnGrill', 'PattiesDiscarded', 'OrderPlaced', 'BurgerCancelled',
  ] as const;
  private g?: Limits;
  private storage = new Storage();
  private free = new Sellable();
  private onTheWay = new Map<string, { buns: number; patties: number; arrivesAt: string }>();
  private sold: { minute: string; burger: number }[] = [];

  apply(e: KitchenEvent) {
    this.storage.apply(e);
    this.free.apply(e);
    if (e.type === 'LimitsSet') this.g = e.data;
    if (e.type === 'SuppliesOrdered') this.onTheWay.set(e.data.delivery, { buns: e.data.buns, patties: e.data.patties, arrivesAt: e.data.arrivesAt });
    if (e.type === 'DeliveryArrived') this.onTheWay.delete(e.data.delivery);
    if (e.type === 'OrderPlaced') {
      const minute = e.data.at.slice(0, 5), l = this.sold.at(-1);
      if (l?.minute === minute) l.burger += e.data.burgers;
      else this.sold.push({ minute, burger: e.data.burgers });
      this.sold = this.sold.filter(x => seconds(`${minute}:00`) - seconds(`${x.minute}:00`) < 600);
    }
  }
  view() {
    if (!this.g) return null;
    return {
      counted: this.storage.buns !== null, capacity: this.g.storageCapacity, deliverySeconds: this.g.deliverySeconds,
      buns: this.storage.buns ?? 0, patties: this.storage.patties ?? 0, sellable: this.free.burger ?? 0,
      onTheWay: [...this.onTheWay].map(([delivery, x]) => ({ delivery, ...x })),
      sold: this.sold.map(x => ({ ...x })),
    };
  }
}

function align(since: string[], count: number, at: string) {
  while (since.length < count) since.push(at);
  while (since.length > Math.max(0, count)) since.shift();
}
