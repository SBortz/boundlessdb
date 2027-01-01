// The state of the restaurant at any moment, from the recording alone. Works backwards too.

import type { KitchenEvent, Station } from '../domain/events';
import { remembered, ServiceBoard, OrderStatus, BunsBoard, GrillBoard, StorageBoard, StaffDemand, ShiftOverview, SalesBoard, AssemblyBoard, type Board } from '../domain/boards';
import { seconds } from '../domain/time';
import { EATING_SECONDS, type Stage } from '../simulation/staging';

export interface Handling { t: number; name: string; station: Station; phase: 'waits' | 'works' | 'taps' | 'gone'; command: string | null; data: Record<string, string> | null; until: number;
  /** When the person came in last. Added while reading. */
  here?: number }
export interface Recorded {
  start: number; end: number; conflicts: number; arrival: number[]; terminalArrival?: number[]; turnaround?: { t: number; terminal: number }[]; buses?: number[];
  /** When each bus stands, and which one each arrival gets off (-1: on foot). Missing in old recordings. */
  busStop?: number[]; busArrival?: number[]; people: Handling[];
  /** What nobody taps, so it is not in the ledger: when the food arrives, and who goes to the counter to complain. */
  staging: Stage[];
  /** When all screens were dark, and how many lines they had to read after that. */
  outages?: { from: number; until: number; lines: number }[];
  events: ({ t: number; changed: string[] } & KitchenEvent)[];
}
export interface Group { nr: number; arrivedAt: number; terminal: number; ordered: number; table: number; count: number; heads: number; served: number; goes: number; order: string; turnsBack: number;
  /** table: with the number of their stand, 0 for takeaway. Then: where they stand until their bag is there, and when they took it. */
  takeaway: boolean; waitingSpot: number; onCounter: number; fetched: number;
  /** When they went to the counter to complain, and when they decided to keep waiting. */
  complains: number; stays: number }

export class Motion {
  readonly groups: Group[] = [];
  readonly tableCount: { t: number; n: number; terminals: number }[] = [];
  private state = 0;
  private until = -1;
  private seen = { events: 0, people: 0, turnaround: 0, staging: 0 };
  private byName = new Map<string, Handling[]>();
  private perOrder = new Map<string, Group>();
  private assignment: { t: number; name: string; station: Station; here: boolean; capacity: number }[] = [];
  private perAssignment = new Map<string, Motion['assignment']>();
  private byType: Record<string, number[]> = {};
  private taken: Record<string, (string | undefined)[]> = {};
  buns = remembered(new BunsBoard()); grill = remembered(new GrillBoard()); building = remembered(new AssemblyBoard()); service = remembered(new ServiceBoard()); status = remembered(new OrderStatus()); shift = remembered(new ShiftOverview()); demand = remembered(new StaffDemand()); storage = remembered(new StorageBoard()); sales = remembered(new SalesBoard());
  /** Which patty of the evening is the first of a batch. This gives its field on the grill. */
  readonly firstNumber = new Map<string, number>();
  private putOn = 0;
  /** Deliveries that arrived, and what they brought. The van is on its way before that, so from the order on. */
  readonly deliveries: { delivery: string; here: number; buns: number; patties: number }[] = [];
  /** Help that was called: from when until when it is on its way. */
  readonly calls: { person: string; station: Station; t: number; here: number }[] = [];

  constructor(readonly a: Recorded) { this.query(); }

  /** Reads what was added since the last time. */
  query() {
    const { events, people, arrival } = this.a;
    while (this.groups.length < arrival.length) this.groups.push({ nr: this.groups.length, arrivedAt: arrival[this.groups.length], terminal: this.a.terminalArrival?.[this.groups.length] ?? 1, ordered: Infinity, table: 0, count: 1, heads: 1, served: Infinity, goes: Infinity, order: '', turnsBack: Infinity, takeaway: false, waitingSpot: -1, onCounter: Infinity, fetched: Infinity, complains: Infinity, stays: Infinity });
    for (; this.seen.events < events.length; this.seen.events++) {
      const e = events[this.seen.events];
      this.turnBack(e.t);
      this.stage(e.t);
      (this.byType[e.type] ??= []).push(e.t);
      if (e.type === 'LimitsSet') this.tableCount.push({ t: e.t, n: e.data.numberStands, terminals: e.data.terminals ?? 1 });
      if (e.type === 'DayStarted') this.tableCount.push({ t: e.t, n: e.data.limits.numberStands, terminals: e.data.limits.terminals });
      if (e.type === 'PersonAssigned' || e.type === 'PersonReleased') {
        // Whoever comes takes the first free spot at the station and keeps it
        const here = e.type === 'PersonAssigned', name = e.data.person, l = (this.taken[e.data.station] ??= []);
        let capacity = here ? l.findIndex(x => !x) : l.indexOf(name);
        if (capacity < 0) capacity = here ? l.length : 0;
        l[capacity] = here ? name : undefined;
        const x = { t: e.t, name, station: e.data.station, here, capacity }, mine = this.perAssignment.get(name);
        this.assignment.push(x);
        if (mine) mine.push(x); else this.perAssignment.set(name, [x]);
      }
      if (e.type === 'PattiesPutOnGrill') { this.firstNumber.set(e.data.patties, this.putOn); this.putOn += e.data.count; }
      if (e.type === 'SuppliesOrdered') this.deliveries.push({ delivery: e.data.delivery, here: e.t + seconds(e.data.arrivesAt) - seconds(e.data.at), buns: e.data.buns, patties: e.data.patties });
      if (e.type === 'HelpCalled') this.calls.push({ person: e.data.person, station: e.data.station, t: e.t, here: e.t + seconds(e.data.arrivesAt) - seconds(e.data.at) });
      if (e.type === 'HelpCancelled') { const r = this.calls.filter(x => x.person === e.data.person).at(-1); if (r) r.here = e.t; }
      if (e.type === 'OrderCancelled') { const g = this.perOrder.get(e.data.order)!; g.goes = e.t; this.release(g); }
      if (e.type === 'OrderPlaced') {
        const terminal = e.data.terminal ?? 1, waits = this.groups.filter(x => x.ordered === Infinity && x.turnsBack === Infinity && x.arrivedAt <= e.t + 0.5);
        let g = waits.find(x => x.terminal === terminal) ?? waits[0];
        if (!g) this.groups.push((g = { nr: this.groups.length, arrivedAt: e.t - 6, turnsBack: Infinity } as Group));
        Object.assign(g, { terminal, ordered: e.t, table: e.data.number ?? 0, takeaway: e.data.number === null, waitingSpot: e.data.number === null ? this.takeSeat() : -1, onCounter: Infinity, fetched: Infinity, complains: Infinity, stays: Infinity, count: e.data.burgers, heads: Math.min(3, e.data.burgers), served: Infinity, goes: Infinity, order: e.data.order });
        this.perOrder.set(e.data.order, g);
      }
    }
    this.turnBack(Infinity);
    this.stage(Infinity);
    for (; this.seen.people < people.length; this.seen.people++) {
      const h = people[this.seen.people], l = this.byName.get(h.name), ahead = l?.at(-1);
      h.here = ahead && ahead.phase !== 'gone' ? ahead.here : h.t;
      if (l) l.push(h); else this.byName.set(h.name, [h]);
    }
  }

  /** The stage directions, read in order with the events. */
  private stage(before: number) {
    for (const l = this.a.staging; this.seen.staging < l.length && l[this.seen.staging].t < before; this.seen.staging++) {
      const { t, order, what } = l[this.seen.staging], g = this.perOrder.get(order);
      if (!g) continue;
      if (what === 'served') { g.served = t; g.goes = t + EATING_SECONDS; }
      if (what === 'onCounter') g.onCounter = t;
      if (what === 'fetched') { g.fetched = g.served = t; g.goes = t + 3; this.release(g); }
      if (what === 'complains') g.complains = t;
      if (what === 'staysAfterAll') g.stays = t;
    }
  }

  /** Whoever ordered takeaway takes the first free spot beside the pickup counter. */
  private occupied: boolean[] = [];
  private takeSeat() { let i = this.occupied.indexOf(false); if (i < 0) i = this.occupied.length; this.occupied[i] = true; return i; }
  private release(g: Group) { if (g.waitingSpot >= 0) this.occupied[g.waitingSpot] = false; }

  /** Sold out: whoever is in front turns around. Read in order with the orders, or they would still get one. */
  private turnBack(until: number) {
    for (const l = this.a.turnaround ?? []; this.seen.turnaround < l.length && l[this.seen.turnaround].t <= until; this.seen.turnaround++) {
      const { t, terminal } = l[this.seen.turnaround], waits = this.groups.filter(x => x.ordered === Infinity && x.turnsBack === Infinity && x.arrivedAt <= t + 0.5), g = waits.find(x => x.terminal === terminal) ?? waits[0];
      if (g) g.turnsBack = t;
    }
  }

  /** Who stands where? The spot is the running number at the station. */
  stand(t: number): { name: string; station: Station; capacity: number }[] {
    const l = new Map<string, { name: string; station: Station; capacity: number }>();
    for (const e of this.assignment) {
      if (e.t > t) break;
      if (e.here) l.set(e.name, e); else l.delete(e.name);
    }
    return [...l.values()];
  }
  /** Whether at least so many people are at a station, and since when. */
  atLeast(station: Station, number: number, t: number): { yes: boolean; since: number } {
    let n = 0, yes = false, since = -Infinity;
    for (const e of this.assignment) {
      if (e.t > t) break;
      if (e.station !== station) continue;
      n += e.here ? 1 : -1;
      if (n >= number !== yes) [yes, since] = [!yes, e.t];
    }
    return { yes, since };
  }
  /** A person's last spot, even if they were released and are only finishing. And where they were moved from last. */
  spotOf(name: string, t: number): { station: Station; capacity: number; t: number; before: { station: Station; capacity: number } | null } | null {
    const l = this.perAssignment.get(name) ?? [];
    for (let i = l.length - 1; i >= 0; i--) {
      if (l[i].t > t || !l[i].here) continue;
      const v = l[i - 1];
      return { ...l[i], before: v && !v.here && v.t === l[i].t ? v : null };
    }
    return null;
  }
  /** When an event of this type happened between from and until. */
  between(kind: KitchenEvent['type'], from: number, until: number): number[] {
    const l = this.byType[kind] ?? [];
    let i = 0;
    for (let b = l.length; i < b; ) { const m = (i + b) >> 1; if (l[m] < from) i = m + 1; else b = m; }
    const match: number[] = [];
    for (; i < l.length && l[i] <= until; i++) match.push(l[i]);
    return match;
  }
  /** The last event of one of these types, as far as the boards have read. */
  last(kinds: readonly string[]): (Recorded['events'][number]) | undefined {
    for (let i = this.state - 1; i >= Math.max(0, this.state - 600); i--) if (kinds.includes(this.a.events[i].type)) return this.a.events[i];
    return undefined;
  }
  /** How often this happened up to this moment. */
  count(kind: KitchenEvent['type'], until: number): number {
    const l = this.byType[kind] ?? [];
    let i = 0;
    for (let b = l.length; i < b; ) { const m = (i + b) >> 1; if (l[m] <= until) i = m + 1; else b = m; }
    return i;
  }
  /** How many patties were put on up to this moment. */
  pattiesUntil(t: number): number { const n = this.count('PattiesPutOnGrill', t); return [...this.firstNumber.values()][n] ?? this.putOn; }
  order(nr: string): Group | undefined { return this.perOrder.get(nr); }
  lastOrder(t: number, terminal: number): Group | undefined {
    let l: Group | undefined;
    for (const g of this.groups) if (g.terminal === terminal && g.ordered <= t && (!l || g.ordered > l.ordered)) l = g;
    return l;
  }

  /** Take the boards to the time t. Backwards means: read from the start. */
  go(t: number) {
    if (t < this.until) {
      this.state = 0;
      [this.buns, this.grill, this.building, this.service, this.status, this.shift, this.demand, this.storage, this.sales] = [remembered(new BunsBoard()), remembered(new GrillBoard()), remembered(new AssemblyBoard()), remembered(new ServiceBoard()), remembered(new OrderStatus()), remembered(new ShiftOverview()), remembered(new StaffDemand()), remembered(new StorageBoard()), remembered(new SalesBoard())];
    }
    this.until = t;
    const boards: Board<unknown>[] = [this.buns, this.grill, this.building, this.service, this.status, this.shift, this.demand, this.storage, this.sales];
    for (; this.state < this.a.events.length && this.a.events[this.state].t <= t; this.state++) {
      const e = this.a.events[this.state];
      for (const x of boards) if ((x.listensTo as readonly string[]).includes(e.type)) x.apply(e);
    }
  }

  /** Who is here, and what are they doing? */
  workers(t: number): { name: string; now: Handling; before?: Handling; since: number }[] {
    const here = [];
    for (const [name, l] of this.byName) {
      let i = 0;
      for (let b = l.length; i < b; ) { const m = (i + b) >> 1; if (l[m].t > t) b = m; else i = m + 1; }
      i--;
      if (i < 0 || l[i].phase === 'gone') continue;
      here.push({ name, now: l[i], before: l[i - 1], since: l[i].here! });
    }
    return here;
  }

  /** Who has just finished work and is still on the way out. */
  leaving(t: number, sec: number): { name: string; since: number }[] {
    const l = [];
    for (const [name, h] of this.byName) {
      let i = 0;
      for (let b = h.length; i < b; ) { const m = (i + b) >> 1; if (h[m].t > t) b = m; else i = m + 1; }
      const x = h[i - 1];
      if (x?.phase === 'gone' && t - x.t < sec) l.push({ name, since: x.t });
    }
    return l;
  }

  /** How many groups are in line, and since when the one that has stood longest. */
  inLine(t: number): { number: number; since: number } {
    let number = 0, since = t;
    for (const g of this.groups) if (g.arrivedAt <= t && g.ordered > t && g.turnsBack > t) { number++; since = Math.min(since, g.arrivedAt); }
    return { number, since };
  }

  /** Place in the line, 0 is at the terminal. Averaged, so that everybody moves up smoothly. */
  capacity(g: Group, t: number): number {
    let s = 0;
    for (let k = 0; k < 8; k++) { const z = t - k * 0.3; for (let j = g.nr - 1; j >= 0; j--) if (this.groups[j].terminal !== g.terminal) continue; else if (Math.min(this.groups[j].ordered, this.groups[j].turnsBack) + 1 > z) s++; else if (g.nr - j > 24 * g.terminal) break; }
    return s / 8;
  }
}
