// The running operation: clock, staff and guests. Everything that happens here goes to the kitchen as a command.

import { Rejected } from '../domain/commands';
import type { Outcome, Rejection } from '../domain/messages';
import { judge, forecast, type Measure, type Verdict } from '../domain/automation';
import { STATIONS, type AutomationSettings, type Limits, type Mode, type Station } from '../domain/events';
import { Kitchen } from '../domain/kitchen';
import { stillWaiting, type OrderStatusView } from '../domain/boards';
import { grillLacksSpace, health } from './situation';
import { belongsTo, estimate, type BoardGaze } from './tracking';
import { evaluate, type ShiftSummary, type Losses, type Rating } from './rating';
import { seconds, time } from '../domain/time';
import { EATING_SECONDS, Staging, TO_COUNTER_SECONDS } from './staging';
import { carry, outcome, handlingFor, listenTo, nextHandling, payBack, WAY, type Carry, type Handling, type StationBoards } from './worker';

export const STARTING_LIMITS: Limits = {
  bunsMinimum: 4, bunsTarget: 12, pattiesInAdvance: 0, pattiesMaximum: 6, grillSeconds: 90, keepWarmSeconds: 600,
  warnBunsSeconds: 90, warnGrillSeconds: 60, warnAssemblySeconds: 60, warnServiceSeconds: 60, warnGuestSeconds: 300,
  numberStands: 12, terminals: 1, storageCapacity: 160, deliverySeconds: 600, burgerPrice: 12,
};
/** The sizes of the place. team: buns, grill, assembly, service. */
export const SIZES: { tables: number; name: string; atMost: number; team: [number, number, number, number]; limits: Pick<Limits, 'terminals' | 'pattiesMaximum' | 'pattiesInAdvance' | 'bunsMinimum' | 'bunsTarget' | 'storageCapacity'> }[] = [
  { tables: 4, name: 'SnackBar', atMost: 8, team: [1, 1, 1, 1], limits: { terminals: 1, pattiesMaximum: 6, pattiesInAdvance: 0, bunsMinimum: 4, bunsTarget: 12, storageCapacity: 160 } },
  { tables: 12, name: 'Diner', atMost: 12, team: [1, 1, 1, 1], limits: { terminals: 1, pattiesMaximum: 6, pattiesInAdvance: 0, bunsMinimum: 4, bunsTarget: 12, storageCapacity: 160 } },
  { tables: 40, name: 'Restaurant', atMost: 45, team: [2, 2, 6, 3], limits: { terminals: 6, pattiesMaximum: 45, pattiesInAdvance: 6, bunsMinimum: 20, bunsTarget: 80, storageCapacity: 500 } },
  { tables: 150, name: 'Hall', atMost: 125, team: [5, 4, 20, 9], limits: { terminals: 15, pattiesMaximum: 150, pattiesInAdvance: 20, bunsMinimum: 120, bunsTarget: 400, storageCapacity: 1500 } },
  { tables: 600, name: 'Plant', atMost: 440, team: [26, 24, 90, 55], limits: { terminals: 40, pattiesMaximum: 800, pattiesInAdvance: 60, bunsMinimum: 600, bunsTarget: 2000, storageCapacity: 9000 } },
];
export const STARTING_AUTOMATION: AutomationSettings = {
  mode: 'Manual', backlogSeconds: 120, backlogForSeconds: 45, guestSeconds: 300, idleSeconds: 120, travelSeconds: 180, staffMaximum: 12,
};
const FIRST_NAMES = ('Mia Ben Kim Ali Noa Lea Eva Tim Sam Zoe Max Ida Jan Pia Leo Ria ' +
  'Amy Ann Ada Art Bea Bob Cem Cleo Dan Dea Don Edda Efe Eli Ella Emil Enzo Eric Esra Ewa Fay Finn Flo Fred Gabi Gil Gina Greta Gus Hana Hans Hugo Ina Ines Ira Isa Ivo ' +
  'Jack Jana Jim Joe Jola Juri Kai Karl Kaya Kira Klea Kurt Lars Lena Levi Lia Lino Lisa Lola Lou Luca Lutz Maja Marc Mats Mena Milo Mira Nele Nick Nico Nils Nina Nora Olaf ' +
  'Olga Omar Oona Otto Paul Pepe Petra Phil Rafi Rita Rob Rosa Ruth Selma Sina Sven Tara Tess Theo Till Tom Uli Una Urs Uwe Vera Vito Wim Yara Yves Zita').split(' ');
/** If the first names are not enough, there is «Mia 2». */
export const NAMES = [1, 2, 3, 4].flatMap(n => FIRST_NAMES.map(v => (n === 1 ? v : `${v} ${n}`)));

/** The human in front of the screen, when they take over a station themselves. */
export const ME = 'You';

export type Crowd = 'none' | 'quiet' | 'many' | 'rush';
export const GAP_SECONDS: Record<Crowd, number> = { none: Infinity, quiet: 80, many: 40, rush: 18 };

/** A larger place attracts more people. */
const pulls = (tables: number) => Math.min(1, 24 / Math.max(1, tables));
/** You see guests coming so long before. */
const WALK_IN_SECONDS = 9;

/** In the game, guests wait about this long for their food. Then they go to the counter. */
export const PATIENCE_SECONDS = 720;
/** Not everybody is equally patient: between 0.75 and 1.25, always the same for the same number. */
const mood = (n: number) => 0.75 + 0.5 * ((Math.abs(n) * 0.618034) % 1);

/** So many take their food with them anyway. */
export const TAKEAWAY_SHARE = 1 / 3;

export interface Worker {
  name: string;
  station: Station;
  phase: 'waits' | 'works' | 'taps';
  grip: Handling | Carry | null;
  since: number;
  until: number;
  /** Reaches out without looking at the screen again. For «The last patty», and when a guest is standing there. */
  blind?: boolean;
  /** Has just turned to a guest. Before the next one, food that is ready goes out, or it would lie there for ever. */
  listened?: boolean;
  /** Shown briefly when somebody else was faster. */
  hint: Rejection | Outcome | null;
  hintUntil: number;
}

export interface OrderBoard {
  count: number;
  /** On the stand the guest takes along. null: takeaway. */
  number: number | null;
  /** The order that was just placed. */
  order: string | null;
  orderUntil: number;
}

export class Operation {
  now = seconds('12:00:00');
  /** Announces when the next guests are at the entrance, so that you see them coming. */
  onArrival: (t: number, terminal: number, bus?: number) => void = () => {};
  /** Who can be seen already, but is not at the terminal yet. */
  private upcoming: { t: number; terminal: number }[] = [];
  /** Who turns around at the sign «Sold out». */
  onReturn: (t: number, terminal: number) => void = () => {};
  /** stop: when the bus stands and the doors open. */
  atBus: (t: number, stop: number) => void = () => {};
  private buses = 0;
  private lastStop = -Infinity;
  reversed = 0;
  /** What goes on in the room without a tap. */
  readonly staging = new Staging();
  /** From when on guests go to the counter who are waiting for their food. In line a little earlier. null: everybody stays, however long it takes. */
  patienceSeconds: number | null = null;
  /** Who did not want to wait any longer after ordering, and who left the line. */
  leftFromTable = 0;
  outOfLine = 0;
  /** Who wanted to stay, but no number stand was left. */
  noNumber = 0;
  private noNumberBefore = 0;
  /** Who sees the long line and walks on. */
  movedOn = 0;
  /** The counters at the start of the last shift. */
  private sinceShift: Losses = { reversed: 0, leftFromTable: 0, outOfLine: 0, movedOn: 0 };
  /** All lost groups since the start of the last shift, otherwise since opening. */
  get lost() {
    return (Object.keys(this.sinceShift) as (keyof Losses)[]).reduce((n, k) => n + this[k] - this.sinceShift[k], 0);
  }
  /** What a human ordered is never cancelled by itself. */
  private own = new Set<string>();
  /** What is in the storage when opening. null: no stock is kept, then nothing ever runs out. */
  startingStock: number | null = 120;
  takeawayShare = TAKEAWAY_SHARE;
  /** No simulated guest takes these numbers. */
  reserved = new Set<number>();
  /** For demonstrations: your own gap between two groups in seconds. */
  gapSeconds: number | null = null;
  speed = 6;
  running = true;
  crowd: Crowd = 'quiet';
  workers = new Map<string, Worker>();
  orderBoard: OrderBoard = { count: 1, number: 4, order: null, orderUntil: 0 };
  /** Real time in milliseconds, only for short movements like tapping. */
  private real = 0;
  private nextGuest = Infinity;
  /** Guests waiting at each terminal until it is their turn. */
  get lines() {
    return this.queueing.map(x => x.length);
  }
  /** How long the first group has been in line, in seconds. */
  get frontSeconds() {
    return Math.max(0, ...this.queueing.map(x => (x.length ? this.now - x[0] : 0)));
  }
  /** How long everybody whose turn came had been in line before. */
  private queued: number[] = [];
  /** For each terminal, since when each group is in line. The first one is in front. */
  private queueing: number[][] = [[]];
  private terminalFreeFrom: number[] = [];
  private nextVerdict = 0;

  constructor(private tapMs = 380, private random: () => number = Math.random, readonly kitchen = new Kitchen()) {}

  get clock() {
    return time(this.now);
  }

  async openUp() {
    const s = { at: this.clock, by: 'ShiftLead' };
    await this.kitchen.send('SetLimits', { ...STARTING_LIMITS, ...s });
    await this.kitchen.send('ConfigureAutomation', { ...STARTING_AUTOMATION, ...s });
    if (this.startingStock !== null) await this.kitchen.send('CountStock', { buns: this.startingStock, patties: this.startingStock, ...s });
    for (const station of STATIONS) await this.dispatch(station);
    this.setCrowd(this.crowd);
    this.nextGuest = this.now + 12;
  }

  // --- Closing time, and the next morning ---

  /** The door is closed. Whoever is here still gets their food. */
  closing = false;
  get closed() {
    return !!this.kitchen.shift.view()?.closed;
  }
  private closedSince = Infinity;
  lastOrders() {
    this.closing = true;
    this.setCrowd('none');
  }
  /** How many groups still have to order or are waiting for their food. */
  get stillHere() {
    return this.line + this.upcoming.length + this.kitchen.status.view().filter(stillWaiting).length;
  }
  /** Nobody is waiting, and neither supplies nor help are on their way. */
  get readyToClose() {
    return this.closing && !this.closed && !this.stillHere && !this.kitchen.assembly.view().inProgress.length && ![...this.workers.values()].some(a => a.grip?.command === 'Carry') && !this.kitchen.storage.view()?.onTheWay.length
      && !this.kitchen.demand.view()?.stations.some(s => s.onTheWay.length);
  }
  /** The shift lead counts what is left, in the storage and at the station, and writes the last line of the day. */
  async closeDay() {
    const stock = this.kitchen.storage.view()!;
    await this.kitchen.send('CloseDay', { buns: stock.buns + this.kitchen.buns.view()!.stock, patties: stock.patties, at: this.clock, by: 'ShiftLead' });
    this.closedSince = this.now;
    this.self = null;
    this.reservedFor.clear();
    this.workers.clear();
  }
  /** The same kitchen with a new page. Everybody who works or eats here comes anew, and the clock starts from the front. */
  async nextDay(): Promise<Operation> {
    this.running = false;
    const next = new Operation(this.tapMs, this.random, this.kitchen), s = { at: next.clock, by: 'ShiftLead' };
    Object.assign(next, { speed: this.speed, patienceSeconds: this.patienceSeconds, takeawayShare: this.takeawayShare, startingStock: this.startingStock });
    await this.kitchen.send('StartDay', s);
    const team = SIZES.find(x => x.tables === next.numbers().length)?.team ?? [1, 1, 1, 1];
    for (const [i, station] of STATIONS.entries()) for (let n = 0; n < team[i]; n++) await next.dispatch(station);
    next.setCrowd('quiet');
    next.nextGuest = next.now + 12;
    return next;
  }

  // --- All screens go dark ---

  /** When it was dark, and how many lines the screens had to read after that. */
  readonly outages: { from: number; until: number; lines: number }[] = [];
  /** Who has finished something in the dark and can only tap it when the screens are back. */
  private tapLater = new Map<Worker, Handling>();
  screensOff(duration: number) {
    if (this.kitchen.dark || this.closed) return;
    this.outages.push({ from: this.now, until: this.now + duration, lines: 0 });
    this.kitchen.loseScreens();
  }
  /** Hands go on working without a screen, and food that is on its way arrives. Only the taps have to wait. */
  private async inTheDark() {
    for (const a of this.workers.values()) {
      if (a.grip?.command === 'Carry') { if (this.now >= a.until) this.arrive(a, a.grip, a.name === ME && !!this.self); continue; }
      if (a.phase !== 'taps' && !(a.phase === 'works' && this.now >= a.until)) continue;
      this.tapLater.set(a, a.grip as Handling);
      Object.assign(a, { phase: 'waits', grip: null, since: this.now, until: this.now });
    }
    this.staging.step(this.now);
    const outage = this.outages.at(-1)!;
    if (this.now < outage.until) return;
    outage.lines = await this.kitchen.readAgain();
    for (const [a, grip] of this.tapLater) Object.assign(a, { phase: 'taps', grip, until: this.real });
    this.tapLater.clear();
  }

  boards(): StationBoards {
    const k = this.kitchen;
    return { Buns: k.buns.view(), Grill: k.grill.view(), Assembly: k.assembly.view(), Service: k.service.view() };
  }

  // --- What the shift lead does ---

  async dispatch(station: Station, who = this.free()) {
    const free = who;
    if (!free) throw new Rejected({ key: 'nobodyFree' });
    await this.kitchen.send('AssignPerson', { person: free, station, at: this.clock, by: 'ShiftLead' });
    this.alignStaff();
  }
  async releasePerson(person: string) {
    await this.kitchen.send('ReleasePerson', { person, at: this.clock, by: 'ShiftLead' });
  }
  /** Call help, just as the automation does: they need time to come, and count towards the planned team. */
  async callHelp(station: Station) {
    const person = this.free();
    if (!person) throw new Rejected({ key: 'nobodyFree' });
    await this.kitchen.send('CallHelp', { person, station, reason: { key: 'calledByShiftLead' }, at: this.clock, by: 'ShiftLead' });
  }
  /** One person less: first whoever is still on the way, then whoever has nothing in hand. */
  async sendAway(station: Station) {
    const b = this.kitchen.demand.view()!, s = b.stations.find(x => x.station === station)!, callOut = s.onTheWay.at(-1);
    if (callOut) return void (await this.kitchen.send('CancelHelp', { person: callOut.person, at: this.clock, by: 'ShiftLead' }));
    const who = [...s.people].reverse().find(p => p !== ME && !b.busy.includes(p)) ?? s.people.at(-1);
    if (who) await this.releasePerson(who);
  }
  /** Enlarge the grill by half, at least by six spots. */
  async moreGrillSpace() {
    const g = this.kitchen.shift.view()!.limits, fresh = Math.min(1500, g.pattiesMaximum + Math.max(6, Math.round(g.pattiesMaximum / 2)));
    await this.kitchen.send('SetLimits', { ...g, pattiesMaximum: fresh, at: this.clock, by: 'ShiftLead' });
    return fresh;
  }
  /** Whoever is holding something finishes it and changes after that. */
  reservedFor = new Map<string, Station>();
  private async redeemReservations() {
    for (const [person, station] of this.reservedFor) {
      if (this.kitchen.demand.view()?.busy.includes(person)) continue;
      this.reservedFor.delete(person);
      if (this.assigned().get(person) && this.assigned().get(person) !== station) await this.movePerson(person, station);
    }
  }
  async movePerson(person: string, station: Station) {
    if (this.kitchen.demand.view()?.busy.includes(person)) return void this.reservedFor.set(person, station);
    await this.kitchen.send('MovePerson', { person, station, at: this.clock, by: 'ShiftLead' });
  }
  async setMode(mode: Mode) {
    const e = this.kitchen.demand.view()?.settings ?? STARTING_AUTOMATION;
    await this.kitchen.send('ConfigureAutomation', { ...e, mode, at: this.clock, by: 'ShiftLead' });
  }
  /** Rebuild the place: number stands and tables, terminals, grill and storage, and as many staff as an ordinary day takes. An opening delivery comes along. */
  async setSize(tables: number) {
    const g = SIZES.find(x => x.tables === tables), now = this.kitchen.shift.view()?.limits;
    if (!g || !now) throw new Rejected({ key: 'noSuchSize' });
    const s = { at: this.clock, by: 'ShiftLead' }, fresh = { ...now, ...g.limits, numberStands: g.tables };
    await this.kitchen.send('SetLimits', { ...fresh, deliverySeconds: 60, ...s });
    if (g.limits.storageCapacity > now.storageCapacity) await this.orderSupplies('Opening').catch(f => { if (!(f instanceof Rejected)) throw f; });
    await this.kitchen.send('SetLimits', { ...fresh, ...s });
    const e = this.kitchen.demand.view()?.settings ?? STARTING_AUTOMATION;
    await this.kitchen.send('ConfigureAutomation', { ...e, staffMaximum: g.atMost, ...s });
    for (const [i, station] of STATIONS.entries()) {
      const here = () => this.kitchen.demand.view()!.stations[i];
      while (here().people.length < g.team[i] && this.free()) await this.dispatch(station);
      // Whoever is holding something finishes it and leaves after that
      for (const p of here().people.filter(x => x !== ME).slice(Math.max(1, g.team[i]))) await this.releasePerson(p);
    }
  }
  /** The next one who neither works nor is on the way. */
  private free() {
    const onTheWay = this.kitchen.demand.view()?.stations.flatMap(s => s.onTheWay.map(u => u.person)) ?? [];
    const here = this.assigned();
    return NAMES.find(n => !this.workers.has(n) && !here.has(n) && !onTheWay.includes(n));
  }

  // --- Standing at a station yourself ---

  /** Which station a human is working at. Nobody presses anything for them there. */
  self: Station | null = null;
  /** Takes over from somebody: they go home, you stand in their place. */
  async takeOver(station: Station) {
    if (this.self) await this.handOver();
    const s = { at: this.clock, by: 'ShiftLead' }, here = this.kitchen.demand.view(), people = here?.stations.find(x => x.station === station)?.people ?? [];
    const who = people.find(p => !here!.busy.includes(p)) ?? people[0];
    await this.kitchen.send('AssignPerson', { person: ME, station, ...s });
    this.self = station;
    if (who) await this.kitchen.send('ReleasePerson', { person: who, reason: { key: 'youTakeOver' }, ...s });
    this.alignStaff();
  }
  /** Back to the simulated people. What you hold will still be finished. */
  async handOver() {
    const station = this.self;
    this.self = null;
    if (!station || !this.assigned().has(ME)) return;
    await this.kitchen.send('ReleasePerson', { person: ME, at: this.clock, by: 'ShiftLead' });
    await this.dispatch(station);
  }
  /** A tap on your own screen. The handling takes as long as for everybody else. */
  press(button: string) {
    const me = this.workers.get(ME);
    if (!me || !this.self) throw new Rejected({ key: 'youHaveNoStation' });
    if (me.phase !== 'waits') throw new Rejected({ key: 'oneThingAtATime', doing: me.grip!.act });
    if (this.now < me.until) throw new Rejected({ key: 'onTheWayBack' });
    const grip = handlingFor(button, this.boards(), this.clock);
    // Nobody complains who is sitting at their table
    if (!grip || (grip.act.key === 'listening' && !this.atCounter.has(grip.act.order))) throw new Rejected({ key: 'notPossibleNow' });
    Object.assign(me, { phase: 'works', grip, since: this.now, until: this.now + grip.workSeconds, hint: null });
  }

  // --- Supplies ---

  forecast() {
    return forecast(this.kitchen.storage.view(), this.clock);
  }
  /** Fills up the storage again. */
  async orderSupplies(by = 'ShiftLead') {
    const l = this.kitchen.storage.view();
    if (!l) return;
    const free = (goods: 'buns' | 'patties') => Math.max(0, l.capacity - l[goods] - l.onTheWay.reduce((n, x) => n + x[goods], 0));
    if (free('buns') + free('patties') < 1) throw new Rejected({ key: l.onTheWay.length ? 'deliveryFillsStorage' : 'storageFull' });
    const reason = this.forecast()?.reorder?.reason;
    await this.kitchen.send('OrderSupplies', { buns: free('buns'), patties: free('patties'), ...(reason ? { reason } : {}), at: this.clock, by });
  }

  // --- The automation ---

  verdict(): Verdict {
    const b = this.kitchen.demand.view();
    // Whoever takes part themselves is not moved by the automation
    return b ? judge(this.self ? { ...b, busy: [...b.busy, ME] } : b, this.clock, this.free()) : { measure: null, hint: null };
  }
  async execute(m: Measure, by: string) {
    await this.kitchen.send(m.command, { ...m.data, at: this.clock, by } as never);
  }
  private async automaton() {
    if (this.now < this.nextVerdict) return;
    this.nextVerdict = this.now + 1;
    const b = this.kitchen.demand.view();
    if (!b) return;
    // Whoever was called signs in on arrival, whatever the mode
    for (const s of b.stations) {
      for (const u of s.onTheWay) if (u.arrivesAt <= this.clock) await this.kitchen.send('AssignPerson', { person: u.person, station: s.station, at: this.clock, by: u.person });
    }
    // After closing time nobody else has to come
    if (this.closing) for (const s of b.stations) for (const u of s.onTheWay) if (u.arrivesAt > this.clock) await this.kitchen.send('CancelHelp', { person: u.person, at: this.clock, by: 'ShiftLead' });
    for (const x of this.kitchen.buns.view()?.inTheToaster ?? []) if (x.doneAt <= this.clock) await this.kitchen.send('ReportBunsToasted', { buns: x.buns, at: this.clock, by: 'Toaster' });
    for (const x of this.kitchen.storage.view()?.onTheWay ?? []) if (x.arrivesAt <= this.clock) await this.kitchen.send('ReceiveDelivery', { delivery: x.delivery, at: this.clock, by: 'Delivery' });
    if (b.settings?.mode !== 'Automatic' || this.closing) return;
    if (this.forecast()?.reorder) await this.orderSupplies('Automation');
    const { measure } = this.verdict();
    if (measure) await this.execute(measure, 'Automation').catch(f => { if (!(f instanceof Rejected)) throw f; });
  }
  setCrowd(a: Crowd) {
    this.crowd = a;
    this.nextGuest = a === 'none' ? Infinity : this.now + 10;
  }

  // --- What the guests do ---

  /** A bus brings so many groups. In a small place even ten are an event. */
  get busSize() {
    return Math.max(8, Math.min(45, Math.round(this.numbers().length * 0.17) + 8));
  }
  /** A group comes on foot. */
  groupComes() {
    const n = Math.max(1, this.lines.length), long = this.lines.map((x, i) => x + this.upcoming.filter(k => k.terminal === i + 1).length), k = { t: this.now + WALK_IN_SECONDS, terminal: Math.min(n, long.indexOf(Math.min(...long)) + 1) };
    this.upcoming.push(k);
    this.upcoming.sort((a, b) => a.t - b.t);
    this.onArrival(k.t, k.terminal);
  }
  /** A coach stops: so many groups get off within a minute, however long the line already is. */
  busComes(groups: number) {
    // Several buses come one after the other, not at the same time
    const stop = (this.lastStop = Math.max(this.now + 10, this.lastStop + 2.5)), bus = this.buses++;
    this.atBus(this.now, stop);
    const n = Math.max(1, this.lines.length);
    for (let i = 0; i < groups; i++) {
      const k = { t: stop + WALK_IN_SECONDS + 0.5 + (i * 50) / groups, terminal: (i % n) + 1 };
      this.upcoming.push(k);
      this.onArrival(k.t, k.terminal, bus);
    }
    this.upcoming.sort((a, b) => a.t - b.t);
  }

  /** If the line is too long, new guests walk on. Only buses stop anyway. */
  get lineFull() {
    const n = this.kitchen.orderTerminal.view()?.terminals ?? 1;
    return this.line + this.upcoming.length >= (n === 1 ? 10 : n * 20);
  }
  get line() {
    return this.lines.reduce((a, b) => a + b, 0);
  }

  /** Returns the order, such as «O-012». */
  private async placeOrder(count: number, number: number | null, terminal: number): Promise<string> {
    const [b] = await this.kitchen.send('PlaceOrder', { terminal, number, burgers: count, at: this.clock, by: 'Guest' });
    if (b.type !== 'OrderPlaced') throw new Error(`Unexpected: ${b.type}`);
    return b.data.order;
  }
  /** A human orders, in place of the first guests in line. number: on the stand they take along, null: takeaway. */
  async orderYourself(count: number, number: number | null): Promise<string> {
    const order = await this.placeOrder(count, number, 1);
    this.own.add(order);
    this.queueing[0].shift();
    return order;
  }
  /** What the boards know about an order, and about how long it will still take. */
  gaze(id: string): BoardGaze {
    const k = this.kitchen;
    return { buns: k.buns.view(), building: k.assembly.view(), service: k.service.view(), status: k.status.of(id), carriedBy: [...this.workers.values()].find(a => a.grip?.command === 'Carry' && a.grip.data.order === id)?.name ?? null, arrivedAt: this.staging.since(id) };
  }
  estimate(id: string) {
    const g = this.kitchen.shift.view()?.limits;
    return g ? estimate(id, this.gaze(id), g) : null;
  }
  /** Which number stands are out in the room, and with which order. They come back when the guests have eaten. */
  numbersInUse() {
    const at = new Map<number, OrderStatusView & { arrivedAt: number | null }>();
    for (const b of this.kitchen.status.view()) {
      const arrivedAt = this.staging.since(b.order);
      if (b.number === null || b.cancelledAt || (arrivedAt !== null && this.now - arrivedAt > EATING_SECONDS)) continue;
      at.set(b.number, { ...b, arrivedAt });
    }
    return at;
  }
  /** As many stands as tables. */
  numbers() {
    return Array.from({ length: this.kitchen.orderTerminal.view()?.numberStands ?? 0 }, (_, i) => i + 1);
  }
  freeNumbers() {
    const out = this.numbersInUse();
    return this.numbers().filter(n => !out.has(n) && !this.reserved.has(n));
  }

  /** Who stands at the counter because it takes too long, and since when. */
  private atCounter = new Map<string, { since: number; attended: boolean }>();
  /** Who already went there once and decided to keep waiting. */
  private decided = new Set<string>();
  /** Whoever waits too long goes to the counter. If everything is ready, they stay where they are. */
  private async patience() {
    if (this.now < this.nextPatience) return;
    this.nextPatience = this.now + 1;
    for (const [order] of this.atCounter) if (!stillWaiting(this.kitchen.status.of(order)!)) this.leaveCounter(order);
    if (this.patienceSeconds === null) return;
    for (const b of this.kitchen.status.view()) {
      if (!stillWaiting(b) || b.status === 'Ready' || this.own.has(b.order) || this.decided.has(b.order)) continue;
      if (this.now - seconds(b.orderedAt) < this.patienceSeconds * mood(Number(b.order.slice(2)))) continue;
      this.decided.add(b.order);
      this.atCounter.set(b.order, { since: this.now, attended: false });
      this.staging.add(this.now, b.order, 'complains');
    }
  }
  private leaveCounter(order: string) {
    this.atCounter.delete(order);
    if (!this.kitchen.status.of(order)?.cancelledAt) this.staging.add(this.now, order, 'staysAfterAll');
  }
  /** Whoever is free at service turns to the guest who is standing there. */
  private complaint(): Handling | null {
    for (const [order, x] of this.atCounter) {
      if (x.attended || this.now - x.since < TO_COUNTER_SECONDS) continue;
      x.attended = true;
      return this.kitchen.status.of(order)?.complainedAt ? payBack(order) : listenTo(order);
    }
    return null;
  }
  /** As long as part of it has not even been started, they would rather have their money back. */
  private wantsMoneyBack(order: string) {
    return this.kitchen.assembly.view().queue.some(b => belongsTo(b.burger, order));
  }
  private nextPatience = 0;

  // --- A shift on the clock ---

  rating: Rating | null = null;
  summary: ShiftSummary | null = null;
  private nextProbe = 0;
  startShift(minutes = 30) {
    this.summary = null;
    this.running = true;
    this.nextProbe = this.now;
    this.queued = [];
    this.noNumberBefore = this.noNumber;
    this.rating = { start: this.now, end: this.now + minutes * 60, bottleneck: { Buns: 0, Grill: 0, Assembly: 0, Service: 0 }, grillSeconds: 0, automatic: false };
    this.sinceShift = { reversed: this.reversed, leftFromTable: this.leftFromTable, outOfLine: this.outOfLine, movedOn: this.movedOn };
  }
  /** Sums up and stops the clock, so that you can read it in peace. */
  endShift() {
    if (!this.rating) return;
    this.summary = evaluate(this.rating, this.now, this.kitchen.today.map(p => p.event), {
      reversed: this.reversed - this.sinceShift.reversed, outOfLine: this.outOfLine - this.sinceShift.outOfLine, movedOn: this.movedOn - this.sinceShift.movedOn,
      noNumber: this.noNumber - this.noNumberBefore, queued: this.queued, waiting: this.line + this.kitchen.status.view().filter(stillWaiting).length, stillHere: this.kitchen.orderTerminal.view()?.sellable ?? null, onTheWay: !!this.kitchen.storage.view()?.onTheWay.length,
    });
    this.rating = null;
    this.running = false;
  }
  private values() {
    const w = this.rating, b = this.kitchen.demand.view(), s = this.kitchen.shift.view();
    if (!w || !b || !s) return;
    for (; this.nextProbe <= this.now; this.nextProbe++) {
      for (const st of STATIONS) if (health(b, st) === 'bottleneck') w.bottleneck[st]++;
      if (grillLacksSpace(s, b, this.clock)) w.grillSeconds++;
    }
    if (b.settings?.mode === 'Automatic') w.automatic = true;
    if (this.now >= w.end) this.endShift();
  }

  // --- The beat ---

  async step(realMs: number) {
    this.real += realMs;
    if (this.running) this.now += (realMs / 1000) * this.speed;
    if (this.orderBoard.order && this.real > this.orderBoard.orderUntil) this.orderBoard.order = null;
    if (!this.running) return;
    if (this.kitchen.dark) return this.inTheDark();
    if (this.closed) {
      // The last guests finish eating, and everybody goes home
      this.staging.step(this.now);
      if (this.now > this.closedSince + 150) this.running = false;
      return;
    }
    await this.redeemReservations();
    await this.automaton();
    this.alignStaff();
    const boards = this.boards();
    const work = [...this.workers.values()].map(a => this.move(a, boards));
    this.staging.step(this.now);
    await Promise.all([this.guest(), ...work]);
    await this.patience();
    this.values();
  }

  private async guest() {
    const plan = this.kitchen.orderTerminal.view();
    if (!plan) return;
    const { queueing, upcoming } = this;
    while (queueing.length < plan.terminals) queueing.push([]);
    // If a terminal goes away, its guests line up at the first one
    while (queueing.length > plan.terminals && queueing.length > 1) { const x = queueing.pop()!; queueing[0].push(...x); queueing[0].sort((a, b) => a - b); }

    const distance = () => (this.gapSeconds ?? GAP_SECONDS[this.crowd] * pulls(plan.numberStands)) * (0.6 + this.random() * 0.8);
    while (this.now >= this.nextGuest - WALK_IN_SECONDS) {
      if (this.lineFull) {
        this.movedOn++;
        this.nextGuest = Math.max(this.now + WALK_IN_SECONDS, this.nextGuest) + distance();
        continue;
      }
      // Whoever comes joins the shortest line
      const long = queueing.map((x, i) => x.length + upcoming.filter(k => k.terminal === i + 1).length);
      const k = { t: Math.max(this.now, this.nextGuest), terminal: long.indexOf(Math.min(...long)) + 1 };
      upcoming.push(k);
      this.onArrival(k.t, k.terminal);
      this.nextGuest = k.t + distance();
    }
    // Everybody needs a few seconds at the terminal to choose
    while (upcoming[0]?.t <= this.now) {
      const i = Math.min(upcoming.shift()!.terminal, queueing.length) - 1;
      if (queueing[i].push(this.now) === 1) this.terminalFreeFrom[i] = Math.max(this.terminalFreeFrom[i] ?? 0, this.now + 5);
    }

    // Whoever finds it takes too long in front leaves again
    for (const [i, x] of queueing.entries()) {
      if (!x.length || this.patienceSeconds === null || this.now - x[0] < this.patienceSeconds * 0.8 * mood(Math.round(x[0]))) continue;
      x.shift();
      this.outOfLine++;
      this.onReturn(this.now, i + 1);
    }
    for (const [i, waiting] of queueing.entries()) {
      if (!waiting.length || this.now < (this.terminalFreeFrom[i] ?? 0)) continue;
      const here = this.kitchen.orderTerminal.view()?.sellable ?? Infinity;
      if (here <= 0) {
        // Whoever reads the sign turns around, one after the other
        waiting.shift();
        this.reversed++;
        this.terminalFreeFrom[i] = this.now + 3;
        this.onReturn(this.now, i + 1);
        continue;
      }
      this.queued.push(this.now - waiting.shift()!);
      this.terminalFreeFrom[i] = this.now + 6;
      const count = Math.min(here, [1, 1, 2, 2, 2, 3][Math.floor(this.random() * 6)]), takeaway = this.random() < this.takeawayShare, free = takeaway ? [] : this.freeNumbers();
      // No stand left: then it is takeaway
      const number = free[Math.floor(this.random() * free.length)] ?? null;
      if (!takeaway && number === null) this.noNumber++;
      const order = await this.placeOrder(count, number, i + 1);
      if (i === 0) Object.assign(this.orderBoard, { count, number, order, orderUntil: this.real + 1600 });
    }
  }

  private async move(a: Worker, boards: StationBoards) {
    const plan = () => nextHandling(a.station, boards[a.station], a.name, this.clock), me = a.name === ME && !!this.self;
    if (me && a.phase === 'waits') return;

    if (a.phase === 'waits') {
      if (this.now < a.until) return;
      const task = plan(), guest = a.station === 'Service' && this.assigned().has(a.name) && !(a.listened && task) ? this.complaint() : null, g = guest ?? task;
      a.blind = a.listened = !!guest;
      if (g) Object.assign(a, { phase: 'works', grip: g, since: this.now, until: this.now + g.workSeconds * (0.9 + this.random() * 0.2) });
      else if (!this.assigned().has(a.name)) this.workers.delete(a.name);
      return;
    }
    if (a.phase === 'works') {
      if (this.now < a.until) return;
      if (a.grip?.command === 'Carry') return this.arrive(a, a.grip, me);
      // One more look at the board: is the task still there?
      const g = me || a.blind ? a.grip : plan();
      if (g?.command !== a.grip?.command) return this.wait(a);
      Object.assign(a, { phase: 'taps', grip: g, until: this.real + this.brief(this.tapMs, 0.4) });
      return;
    }
    if (this.real < a.until) return;
    const g = a.grip as Handling;
    this.wait(a);
    a.blind = false;
    if (me) a.until = this.now;
    try {
      await this.kitchen.send(g.command, { ...g.data, at: this.clock, by: a.name } as never);
      if (me) Object.assign(a, { hint: outcome(g), hintUntil: this.real + 3000 });
      if (g.command === 'FinishBurger') await this.alreadyNext(a.name);
      // The tap is done. Now the food has to get to the guest
      if (g.act.key === 'takingTray') this.go(a, carry(g.act.order, g.act.number));
      if (g.command === 'RecordComplaint') this.answer(a, g.act as { order: string }, me);
      if (g.command === 'CancelOrder') this.leftFromTable++;
    } catch (error) {
      if (!(error instanceof Rejected)) throw error;
      // Left the station in the meantime: somebody else turns to the guest
      const guest = g.command === 'RecordComplaint' || g.command === 'CancelOrder' ? this.atCounter.get((g.data as { order: string }).order) : undefined;
      if (guest) guest.attended = false;
      Object.assign(a, { hint: error.why, hintUntil: this.real + 3000 });
    }
  }

  private go(a: Worker, grip: Handling | Carry) {
    Object.assign(a, { phase: 'works', grip, since: this.now, until: this.now + grip.workSeconds * (0.9 + this.random() * 0.2) });
  }
  /** The food is there. Nobody taps anything for that, and the way back takes time as well. */
  private arrive(a: Worker, { data: { order }, act }: Carry, me: boolean) {
    const takeaway = act.key === 'toDisplay';
    if (takeaway) this.staging.putDown(this.now, order);
    else this.staging.add(this.now, order, 'served');
    this.wait(a);
    if (me) a.until = this.now;
    a.until += WAY[takeaway ? 'display' : 'number'][1];
  }
  /** The guest says what they want. */
  private answer(a: Worker, { order }: { order: string }, me: boolean) {
    const back = this.wantsMoneyBack(order);
    this.decided.add(order);
    if (me) Object.assign(a, { hint: { key: back ? 'wantsMoneyBack' : 'keepsWaiting', order }, hintUntil: this.real + 6000 });
    if (!back) return this.leaveCounter(order);
    if (me) return;
    a.blind = true;
    this.go(a, payBack(order));
  }

  /** Whoever has wrapped a burger gets the next one from the screen right away. You only have to «Start» after a break. */
  private async alreadyNext(person: string) {
    // Whoever is about to change starts nothing new
    if (this.reservedFor.has(person)) return;
    const h = nextHandling('Assembly', this.kitchen.assembly.view(), person, this.clock);
    if (h?.command !== 'StartAssembly') return;
    // If somebody was faster, you tap «Start» yourself
    await this.kitchen.send(h.command, { ...h.data, at: this.clock, by: person } as never).catch(f => { if (!(f instanceof Rejected)) throw f; });
  }

  /**
   * Demonstration: two people see the same last warm patty and reach for it at the same moment. Both commands really go to the kitchen, the core decides.
   * Returns the two and their burgers, or null if the situation does not fit right now.
   */
  lastPatty(): { people: [string, string]; burger: [string, string]; patties: string } | null {
    const t = this.kitchen.assembly.view(), buns = t.toastedBuns.flatMap(l => Array<string>(l.count).fill(l.buns)), free = t.people.map(p => this.workers.get(p)).filter(a => a?.phase === 'waits' && !t.inProgress.some(b => b.by === a.name)) as Worker[];
    if (t.warmPatties.reduce((n, l) => n + l.count, 0) !== 1 || t.queue.length < 2 || buns.length < 2 || free.length < 2) return null;
    const [x, y] = free, [p] = t.warmPatties, burger: [string, string] = [t.queue[0].burger, t.queue[1].burger];
    for (const [i, a] of [x, y].entries()) Object.assign(a, { phase: 'works', blind: true, since: this.now, until: this.now + 2, grip: { command: 'StartAssembly', data: { burger: burger[i], buns: buns[i], patties: p.patties }, workSeconds: 2, act: { key: 'gettingParts', burger: burger[i] }, button: `StartAssembly:${burger[i]}` } });
    return { people: [x.name, y.name], burger, patties: p.patties };
  }

  /** Visible movements take real time. In time lapse only so long that they do not slow down the kitchen. */
  private brief(ms: number, mostSeconds: number) {
    return Math.min(ms, (mostSeconds * 1000) / this.speed);
  }
  private wait(a: Worker) {
    Object.assign(a, { phase: 'waits', grip: null, since: this.now, until: this.now + 1 + this.random() * 1.5 });
  }
  hint(a: Worker) {
    return this.real < a.hintUntil ? a.hint : null;
  }

  private assignment: { view: unknown; map: Map<string, Station> } = { view: null, map: new Map() };
  /** Who stands where. The board returns the same thing as long as nothing has happened, then the list still holds too. */
  private assigned(): Map<string, Station> {
    const s = this.kitchen.shift.view();
    if (this.assignment.view !== s) this.assignment = { view: s, map: new Map(s?.stations.flatMap(x => x.people.map(p => [p, x.station] as const)) ?? []) };
    return this.assignment.map;
  }
  private alignStaff() {
    for (const [name, station] of this.assigned()) {
      const a = this.workers.get(name);
      if (!a) {
        this.workers.set(name, {
          name, station, phase: 'waits', grip: null, since: this.now, until: this.now + 2, hint: null, hintUntil: 0,
        });
      } else if (a.station !== station && a.phase === 'waits') Object.assign(a, { station, until: this.now + 5 }); // walk over
    }
  }
}
