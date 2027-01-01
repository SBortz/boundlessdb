import './style.css';
import style from './style.css?inline';
import { Rejected } from './domain/commands';
import type { Reason } from './domain/messages';
import type { AutomationSettings, Limits, Mode, Station } from './domain/events';
import { STATIONS } from './domain/events';
import { duration, seconds, time } from './domain/time';
import type { GazeName, Live } from './scene/live';
import { Operation, PATIENCE_SECONDS, SIZES, ME, type Crowd, STARTING_LIMITS, STARTING_AUTOMATION } from './simulation/operation';
import { situation as overview, waitTimes } from './simulation/situation';
import { Recorder } from './simulation/recording';
import type { ShiftSummary, Deed } from './simulation/rating';
import { list, involved, roughly, track } from './simulation/tracking';
import {
  AUTOMATION_FIELDS, serviceScreen, automationScreen, bunsScreen, FIELDS, guestScreen, limitsScreen, grillScreen, curve, leadScreen, statusScreen, assemblyScreen,
} from './ui/screens';
import { Backstage } from './ui/backstage';
import { mine } from './ui/my-orders';
import { title } from './ui/titles';
import { overviewTablet, stationCards } from './ui/overview';
import { forecast } from './domain/automation';
import { stillWaiting } from './domain/boards';
import { onTap, type Path } from './ui/tapping';
import { Hall } from './ui/hall';
import { people, counter } from './ui/counter';
import { safe, redraw } from './ui/drawing';
import { words, texts, tell, stationName, whoName, toggle, label } from './i18n';
import { ownWork } from './ui/own-work';

label();
const Burger = (n: number) => words.nBurgers(n), Groups = (n: number) => words.nGroups(n);
const $ = <T extends HTMLElement>(s: string, from: ParentNode = document) => from.querySelector<T>(s)!;
const screen = (g: string) => $(`[data-device="${g}"] .screen`);

const newOperation = () => Object.assign(new Operation(), { patienceSeconds: PATIENCE_SECONDS });
let operation: Operation = newOperation();
let recording = new Recorder(operation);
let view: 'operation' | 'restaurant' | 'backstage' | 'shift' = 'operation';
let tablet: 'team' | 'automation' | 'limits' = 'team';
/** Who was tapped on the tablet to be moved. */
let chosen: string | null = null;
const backstage = new Backstage($('#backstage'));
const hall = new Hall($('.tables'), $('.entrance'));
const figures = new Map<string, HTMLElement>();
const peopleSpot = new Map(STATIONS.map(s => [s, $(`[data-station="${s}"] .people`)] as const));

// --- The terminal: simulated guests order until a human touches it. Nobody takes their selection away. ---

/** number: on the stand you take along. order: what you have just ordered. */
const own = { count: 1, takeaway: false, number: 0, order: null as string | null, until: 0 };
const choice = { open: false, input: '' };
const terminalIsMine = () => performance.now() < own.until;
/** Which stands are still there. While somebody is at the terminal, nobody takes theirs away. */
function freeForMe() {
  const out = operation.numbersInUse();
  return operation.numbers().filter(n => !out.has(n));
}
const mayUse = (number: number) => freeForMe().includes(number);
/** As long as nobody is there, the terminal suggests a free number. */
function ready() {
  const free = freeForMe();
  own.count = 1;
  if (!free.includes(own.number)) own.number = free[0] ?? 1;
  own.order = null;
  own.takeaway = false;
  choice.open = false;
}
function takeOver(ms = 45000) {
  if (!terminalIsMine()) ready();
  own.until = performance.now() + ms;
}
/** How many burgers are left, and when it goes on after being sold out. */
function goodsSituation() {
  const here = operation.kitchen.orderTerminal.view()?.sellable ?? null, l = operation.kitchen.storage.view()?.onTheWay[0];
  if (here === null) return {};
  own.count = Math.max(1, Math.min(own.count, here));
  return { stillHere: here, backAt: l ? words.theVanArrivesIn(roughly(seconds(l.arrivesAt) - operation.now)) : undefined };
}
function terminal(): string {
  if (!terminalIsMine()) ready();
  // If the number is gone or all were out: take the next free one
  if (!own.order && !mayUse(own.number)) own.number = freeForMe()[0] ?? own.number;
  own.number = Math.max(1, Math.min(own.number, operation.numbers().length));
  operation.reserved = new Set(terminalIsMine() && !own.order && !own.takeaway ? [own.number] : []);
  const elsewhere = operation.orderBoard, lasts = own.order ? operation.estimate(own.order) : null;
  // After ordering, what the kitchen knows counts: maybe all numbers were out
  const mine = own.order ? operation.kitchen.status.of(own.order) : null;
  return guestScreen({ ...own, ...(mine ? { number: mine.number } : {}) }, {
    ...choice, count: operation.numbers().length, free: freeForMe(), full: !mayUse(own.number), lasts: lasts === null ? undefined : roughly(lasts), ...goodsSituation(), closed: operation.closed, pause: !operation.running,
    justNow: elsewhere.order ? words.justOrdered(elsewhere.order, elsewhere.number) : '',
  }, operation.kitchen.orderTerminal.view()?.burgerPrice);
}

// --- «Your burger»: stays in the picture from ordering to serving ---

interface OwnOrder { nr: string; count: number; number: number | null; servedSince: number }
let orders: OwnOrder[] = [];
/** Your earliest order that is still on its way. Otherwise the one served last, for a while. */
function current(): OwnOrder | undefined {
  orders = orders.filter(b => !b.servedSince || performance.now() - b.servedSince < 40000);
  return orders.find(b => !b.servedSince) ?? orders.at(-1);
}
const STEPS = [words.toast, words.grill, words.make, words.bring];
/** Folded up, only a button with the number and the time is left. */
let stripFor = false;
function showStrip() {
  const el = $('#my-burger'), k = operation.kitchen;
  const here = (b: OwnOrder) => (b.number === null ? words.isHereTakeYourBag : words.isOnYourTable);
  for (const b of orders) {
    if (b.servedSince || operation.staging.since(b.nr) === null) continue;
    b.servedSince = performance.now();
    // If more is coming, the first delivery would go unnoticed otherwise
    if (orders.some(x => !x.servedSince) || stripFor) report(`${b.nr} ${here(b)}. ${words.enjoy}`);
    if (!orders.some(x => !x.servedSince)) stripFor = false;
  }
  const b = current(), in3D = view === 'restaurant';
  el.hidden = !b || view === 'backstage' || view === 'shift' || (in3D && innerWidth < 960 && !$('[data-panel=terminal]').hidden);
  if (el.hidden) return;
  const time = (nr: string) => { const s = operation.estimate(nr); return s === null ? '' : roughly(s); };
  el.classList.toggle('small', stripFor && !!b);
  if (stripFor && b) return paint(el, `<button data-open-strip><b>${b.nr}</b> ${time(b.nr) || words.isHere}</button>`);
  if (!b) return;
  const state = in3D && live && replay !== null ? live.stateOf(b.nr, replay, true) : track(b.nr, operation.gaze(b.nr), true);
  if (!state) return;
  const who = state.served ? list(involved(b.nr, k.today.map(p => p.event))) : '';
  const watching = no3D ? '' : !in3D ? `<button data-watching>${words.watch}</button>` : live?.solved || live?.tracked !== b.nr ? `<button data-watching>${words.backToMyBurger}</button>` : '';
  const additional = orders.filter(x => x !== b).map(x => `<p class="mb-left"><b>${x.nr}</b> ${x.servedSince ? here(x) : `${track(x.nr, operation.gaze(x.nr), true)?.sentence ?? ''}`}<em>${x.servedSince ? '' : time(x.nr)}</em></p>`).join('');
  paint(el, `<div class="mb-head"><b>${b.nr}</b><span>${Burger(b.count)}, ${b.number !== null ? `${words.number} ${b.number}` : words.toTakeAway}</span>${state.served || replay !== null ? '' : `<em>${time(b.nr)}</em>`}<button data-close-strip aria-label="${words.collapse}">–</button></div>
    <p>${state.sentence}${who ? ` ${who} ${words.workedOnIt(who.includes(' '))}.` : ''}${!operation.running && replay === null && !state.served ? ` (${words.paused})` : ''}</p>
    <div class="mb-foot"><ol>${STEPS.map((s, i) => `<li class="${state.steps[i]}">${s}</li>`).join('')}</ol>${state.served && !no3D ? `<button data-again>${words.watchItAgain}</button>` : watching}</div>${additional}`);
}
/** For screen readers: what has just happened. */
const say = (text: string) => ($('#announcement').textContent = text);

// --- Displays ---

const shown = new WeakMap<HTMLElement, string>();
function paint(el: HTMLElement, html: string) {
  if (shown.get(el) === html) return;
  shown.set(el, html);
  redraw(el, html);
}

/** What the automation did last, and why. Without it somebody would simply disappear. */
function lastDeed() {
  const p = operation.kitchen.today;
  let i = p.length - 1;
  // Older than four minutes is of no interest any more, so stop searching
  while (i >= 0 && !(p[i].event.data.by === 'Automation' && ['HelpCalled', 'PersonAssigned', 'PersonReleased'].includes(p[i].event.type)) && operation.now - seconds(p[i].event.data.at) <= 240) i--;
  const e = p[i]?.event;
  if (!e || operation.now - seconds(e.data.at) > 240 || !('person' in e.data)) return '';
  const who = e.data.person, where = 'station' in e.data ? stationName(e.data.station) : '', reason = 'reason' in e.data && e.data.reason ? e.data.reason : (p[i - 1]?.event.data as { reason?: Reason } | undefined)?.reason;
  return `${e.data.at.slice(0, 5)} ${e.type === 'PersonReleased' ? `${whoName(who)} ${words.goesHome}` : e.type === 'PersonAssigned' ? `${whoName(who)} → ${where}` : `${whoName(who)} ${words.calledFor} ${where}`}${reason ? `: ${tell.reason(reason)}` : ''}`;
}
/** Write the starting values into the form. They only count once they are saved. */
function setDefaults(f: HTMLFormElement) {
  for (const [k, v] of Object.entries({ ...STARTING_LIMITS, ...STARTING_AUTOMATION })) {
    const e = f.elements.namedItem(k);
    if (e instanceof HTMLInputElement) e.value = String(v);
  }
  $('.submit [role=status]', f).textContent = words.defaultsFilledInNotSaved;
}

function tabletScreen(now: string) {
  const demand = operation.kitchen.demand.view();
  if (chosen && !demand?.stations.some(s => s.people.includes(chosen!))) chosen = null;
  return leadScreen(operation.kitchen.shift.view(), now, demand ? { demand, verdict: operation.verdict(), chosen, reservedFor: operation.reservedFor, storage: operation.kitchen.storage.view(), sales: operation.kitchen.sales.view(), forecast: operation.forecast(), deed: lastDeed(), gradient: waitTimes(operation.kitchen.status.view(), operation.now), evening: operation.closing ? { stillHere: operation.stillHere, ready: operation.readyToClose } : null } : undefined);
}

/** When the screens come back, they say how much they had to read. */
let wasDark = false;
function show() {
  const { dark } = operation.kitchen;
  document.body.classList.toggle('outage', dark);
  if (wasDark && !dark) report(words.screensAreBack(operation.outages.at(-1)!.lines.toLocaleString(texts.code === 'de' ? 'de-CH' : 'en')));
  wasDark = dark;
  if (dark) return void ($('#clock').textContent = time(replay ?? operation.now).slice(0, 8));
  const now = operation.clock;
  $('#clock').textContent = time(replay ?? operation.now).slice(0, 8);
  const w = operation.rating;
  $('#shift-status').hidden = !w;
  if (w) $('#shift-status').textContent = `${words.shift} ${duration(Math.max(0, w.end - operation.now))}${operation.lost ? ` · ${operation.lost} ${words.lost}` : ''}`;
  showStrip();
  showSummary();
  if (view === 'backstage') return backstage.show(operation.kitchen);
  if (view === 'restaurant') return showFields(now);
  if (view === 'shift') return showShift(now);

  const t = operation.boards();
  paint(screen('guest'), terminal());
  paint(screen('Buns'), bunsScreen(t.Buns, now));
  paint(screen('Grill'), grillScreen(t.Grill, now));
  paint(screen('Assembly'), assemblyScreen(t.Assembly, now));
  paint(screen('Service'), serviceScreen(t.Service, now));
  paint(screen('status'), statusScreen(operation.kitchen.status.view(), now));
  if (tablet === 'team') paint(screen('lead'), tabletScreen(now));
  for (const s of STATIONS) paint($(`[data-station="${s}"] .counter`), counter(s, t, operation));
  people(operation, peopleSpot, figures);
  hall.show(operation);

  // The button somebody is tapping right now
  const tapped = new Set([...operation.workers.values()].filter(a => a.phase === 'taps').map(a => a.grip!.button));
  for (const k of document.querySelectorAll<HTMLElement>('[data-button]')) k.classList.toggle('tapped', tapped.has(k.dataset.button!));
}

// --- Standing at a station yourself: only your own screen, as in a real kitchen ---

const PLACE: Record<Station, [string, string]> = {
  Buns: [words.atTheBuns, words.putInWhatIsMissing],
  Grill: [words.atTheGrill, words.putPattiesOnTakeThem],
  Assembly: [words.atAssembly, words.makeOneBurgerAfterThe],
  Service: [words.atService, words.bringFinishedOrdersToThe],
};
let shiftSince = 0;
function showShift(now: string) {
  const st = operation.self, me = operation.workers.get(ME), k = operation.kitchen;
  if (!st || !k.shift.view()?.stations.find(s => s.station === st)?.people.includes(ME)) return void endShift();
  const t = operation.boards(), screenHere = $('#shift .screen');
  const works = !!me && me.phase !== 'waits', back = !!me && !works && operation.now < me.until;
  ownWork.running = works ? { button: me!.grip!.button, still: me!.phase === 'taps' ? 0 : Math.max(0, Math.ceil(me!.until - operation.now)) } : back ? { button: '', still: 0 } : null;
  ownWork.self = true;
  paint(screenHere, st === 'Buns' ? bunsScreen(t.Buns, now) : st === 'Grill' ? grillScreen(t.Grill, now) : st === 'Assembly' ? assemblyScreen(t.Assembly, now) : serviceScreen(t.Service, now));
  ownWork.self = false;
  for (const b of screenHere.querySelectorAll<HTMLButtonElement>('.button')) b.tabIndex = 0;
  $('#shift h2').textContent = `${words.youAre} ${PLACE[st][0]}`;
  const here = overview(k.shift.view()!, now).stations.find(s => s.station === st)!, feel = me ? operation.hint(me) : null;
  // The same time as on the screen: since the order. At the grill and at service, since the task has been there
  const waitSeconds = st === 'Buns' ? (t.Buns?.waitingSince ? seconds(now) - seconds(t.Buns.waitingSince) : 0) : st === 'Service' ? Math.max(0, ...t.Service.ready.map(b => seconds(now) - seconds(b.readySince))) : here.oldestSeconds;
  $('#shift .hand p').textContent = works ? tell.yourActivity(me!.grip!.act) : back ? `${me!.hint ? `${tell.hint(me!.hint)}. ` : ''}${words.backIn} ${Math.ceil(me!.until - operation.now)}\u00a0s` : (feel && tell.hint(feel)) || (st !== 'Assembly' && here.oldestSeconds >= (st === 'Service' ? 60 : 120) ? words.theyAreWaitingForYou(duration(waitSeconds)) : queueingNow(st, t, now) || PLACE[st][1]);
  $('#shift .hand').classList.toggle('works', works);
  $('#shift .hand i').style.width = `${!works && !back ? 0 : me!.phase === 'taps' ? 100 : Math.min(100, (100 * (operation.now - me!.since)) / (me!.until - me!.since))}%`;
  const n = handlings();
  paint($('#shift .summary'), [
    `<b>${n}</b> ${words.thingsDone(n)}`, st === 'Assembly' ? `<b>${readyToMake(t, now)}</b> ${words.readyToMake}` : waitSeconds ? `${words.longestWaitHere}: <b>${duration(waitSeconds)}</b>` : words.nothingIsWaitingHere, afterwards(st, t), st === 'Assembly' ? words.numbersExplained : '',
  ].filter(Boolean).map(x => `<span>${x}</span>`).join(''));
}
const handlings = () => operation.kitchen.today.filter(p => p.event.data.by === ME && !p.event.type.startsWith('Person')).length;
/** What is up right now: finish what was started, or why there is nothing to do. Otherwise the task sounds like a reproach. */
function queueingNow(st: Station, t: ReturnType<typeof operation.boards>, now: string) {
  if (st === 'Assembly') {
    const mine = t.Assembly.inProgress.find(b => b.by === ME), n = readyToMake(t, now), open = t.Assembly.queue;
    if (mine) return words.isInFrontOfYou(mine.burger);
    if (n) return n > 1 ? words.theKitchenIsWaitingFor(n) : '';
    if (!open.length) return '';
    if (!t.Assembly.toastedBuns.length) return words.youAreWaitingForToasted;
    const from = (t.Grill?.onTheGrill ?? []).map(p => seconds(p.doneAt) - seconds(now)), s = Math.min(...from);
    return `${words.youAreWaitingForThe} ${from.length ? s > 0 ? `${words.nextPattyInAbout} ${duration(s)}` : words.theNextPattyIsAlmost : words.thereIsNothingOnIt}`;
  }
  if (st === 'Service') {
    const a = t.Service, [b] = [...a.incomplete].sort((x, y) => (x.total - x.done) - (y.total - y.done));
    return a.ready.length || !b ? '' : words.youAreWaitingForTheKitchen(b.number, b.order, b.done, b.total);
  }
  return '';
}
/** Burgers for which bun and patty are ready. */
const readyToMake = (t: ReturnType<typeof operation.boards>, now: string) =>
  Math.min(t.Assembly.queue.length, count(t.Assembly.toastedBuns), count(t.Assembly.warmPatties.filter(p => now <= p.warmUntil)));
const count = (l: { count: number }[]) => l.reduce((n, x) => n + x.count, 0);
/** Where your own work goes, and whether it is stuck there. */
function afterwards(st: Station, t: ReturnType<typeof operation.boards>) {
  const building = t.Assembly, meat = count(building.warmPatties);
  if (st === 'Buns') {
    const n = count(building.toastedBuns);
    return words.toastedAtAssembly(n, meat);
  }
  if (st === 'Grill') {
    const n = building.queue.length - meat;
    return n > 0 ? words.waitingForAPatty(n) : words.assemblyHasEnoughPatties;
  }
  return '';
}
async function beginShift(st: Station) {
  await operation.takeOver(st);
  shiftSince = operation.now;
  if (operation.speed > 6) operation.speed = 6;
  showView('shift');
  scrollTo(0, 0);
}
async function endShift(target: typeof view = 'operation') {
  const t = operation.boards(), open = t.Assembly.inProgress.find(b => b.by === ME)?.burger;
  if (view === 'shift' && handlings()) report(words.yourShiftDoneInThe(handlings(), duration(operation.now - shiftSince), open));
  showView(target);
  await operation.handOver();
}

function mark() {
  for (const b of document.querySelectorAll<HTMLElement>('[data-crowd]')) b.setAttribute('aria-pressed', String(b.dataset.crowd === operation.crowd));
  const speed = operation.running ? operation.speed : 0;
  for (const b of document.querySelectorAll<HTMLElement>('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === speed));
  for (const b of document.querySelectorAll<HTMLElement>('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === view));
}

// --- The restaurant in 3D (only loaded when you open it) ---

let live: Live | undefined;
/** The time you are looking at. null means: live. */
let replay: number | null = null;
function field(n: string, on: boolean) {
  // On small screens there is only room for one
  if (on && innerWidth < 960) for (const f of document.querySelectorAll<HTMLElement>('[data-panel]')) f.hidden = true;
  $(`[data-panel=${n}]`).hidden = !on;
}

/** The browser cannot do 3D. Then it is not offered any more either. */
let no3D = false;
async function openRestaurant() {
  if (live) return;
  try {
    const { Live: World } = await import('./scene/live');
    live ??= new World($('.stage'), style, (type, en) => title(type) ?? en, target => { if (typeof target === 'number') takeNumber(target, true); else if (target === 'terminal') field('terminal', true); }, path => {
      $('.loading').textContent = words.thisDeviceHasPausedThe;
      $('.loading').hidden = !path;
    });
    live.connect(recording);
    $('.loading').hidden = true;
  } catch (f) {
    $('.loading').textContent = words.thisBrowserCannotShowThe;
    console.error(f);
    no3D = true;
  }
}

/** Everything in view: the stations and the tablet at the bottom, on the left the desk to try things out. */
function showOverview(now: string) {
  // When rewinding, the bar and the tablet go back too
  const k = operation.kitchen, d = replay !== null && live ? live.backThen : null, buns = (d ?? k).buns.view(), grill = (d ?? k).grill.view(), demand = (d ?? k).demand.view(), l = document.querySelectorAll<HTMLElement>('.bottom-bar .ls');
  if (!buns || !grill || !demand) return;
  if (replay !== null) now = time(replay);
  const p = k.today, last = (kind: string) => { for (let i = p.length - 1; i >= Math.max(0, p.length - 400); i--) if (p[i].event.type === kind) return p[i].event; return undefined; };
  const cards = stationCards({ buns, grill, building: d ? d.building.view() : k.assembly.view(), service: (d ?? k).service.view(), demand }, now, d ? kind => d.last([kind]) : last, true);
  STATIONS.forEach((st, i) => paint(l[i], cards[st]));
  const shift = (d ?? k).shift.view()!, since = shift.oldestOpenOrderSince, waits = since ? seconds(now) - seconds(since) : null, supply = (d ?? k).storage.view(), v = forecast(supply, now);
  paint(l[4], overviewTablet(curve(waitTimes((d ?? k).status.view(), replay ?? operation.now), shift.limits.warnGuestSeconds), waits === null ? '–' : duration(waits), (waits ?? 0) > shift.limits.warnGuestSeconds, supply, !v?.lastsSeconds ? '' : v.lastsSeconds > 10800 ? words.lastsLong : `${words.lasts} ${roughly(v.lastsSeconds)}`, now, (d ?? k).sales.view()));
  if (!$('.desk').classList.contains('close-button')) paint($('.desk-content'), desk(demand.settings?.mode ?? 'Manual'));
  const root = $('#restaurant').style;
  root.setProperty('--topbar', `${$('.bottom-bar').offsetHeight}px`);
  root.setProperty('--hud', `${$('.hud').offsetHeight}px`);
  document.body.style.setProperty('--hud', `${$('.hud').offsetHeight + $('header.topbar').offsetHeight}px`);
  document.body.style.setProperty('--topbar', `${$('.bottom-bar').offsetHeight}px`);
  // The camera should not count on what is covered
  if (live) {
    const h = $('#restaurant').clientHeight, b = $('#restaurant').clientWidth, left = innerWidth > 900 && !$('.desk').classList.contains('close-button');
    live.edge = { bottom: $('.bottom-bar').offsetHeight / h + 0.01, top: ($('.hud').offsetHeight - 10) / h, left: left ? ($('.desk').offsetWidth + 14) / b : 0 };
  }
}
const size = (name: string) => ({ SnackBar: words.snackBar, Diner: words.diner, Restaurant: 'Restaurant', Hall: words.hall, Plant: words.plant } as Record<string, string>)[name];
function desk(mode: Mode) {
  const pressed = (yes: boolean) => `aria-pressed="${yes}"`, l = operation.kitchen.storage.view(), v = operation.forecast(), tables = operation.numbers().length, n = operation.busSize, gone = operation.lost, w = operation.rating;
  const storage = !l?.counted ? '' : l.sellable === 0 ? `<b class="red">${words.soldOut}</b>` : `${words.burgersLeft(l.sellable)}${v?.lastsSeconds ? `, ${v.lastsSeconds > 10800 ? words.lastsLong : `${words.lasts} ${roughly(v.lastsSeconds)}`}` : ''}`, van = l?.onTheWay[0];
  return `<div class="stack shift-line">${w ? `<p>${words.shiftOnLeft} <b>${duration(Math.max(0, w.end - operation.now))}</b></p><button data-end-shift>${words.endIt}</button>` : `<button data-start-shift>${words.startAShift}<small>${words.minutesThenTheResult}</small></button>`}</div>
    <h3>${words.guests}</h3><div class="segments">${([['none', words.none], ['quiet', words.few], ['many', words.many], ['rush', words.rush]] as const).map(([k, t]) => `<button data-crowd="${k}" ${pressed(operation.crowd === k)}>${t}</button>`).join('')}</div>
    <div class="stack"><button data-group>+ ${words.group}</button><button data-bus="1">+ ${words.bus}<small>${Groups(n)}</small></button><button data-bus="3">+ 3 ${words.buses}</button></div>
    <p class="in-line">${operation.line ? `${words.inLineTheFirstFor(operation.line, Groups(operation.line))} <b>${duration(Math.floor(operation.frontSeconds))}</b>${operation.lineFull ? words.thatIsTooLongNew : ''}` : words.nobodyIsInLine}${gone ? `. <b>${Groups(gone)} ${words.lost}</b>${w ? words.inThisShift : ''}` : ''}</p>
    <h3>${words.place}</h3><div class="sizes">${SIZES.map(g => `<button data-size="${g.tables}" ${pressed(g.tables === tables)}>${size(g.name)}<small>${g.tables} ${words.tables}</small></button>`).join('')}</div>
    <h3>${words.staff}</h3><div class="segments"><button data-mode="Manual" ${pressed(mode === 'Manual')}>${words.byHand}</button><button data-mode="Automatic" ${pressed(mode === 'Automatic')}>${words.automatic}</button></div>
    <p class="${mode === 'Automatic' ? '' : 'desk-hint'}">${mode === 'Automatic' ? safe(lastDeed() || words.callsForHelpMovesPeople) : words.plusAndMinusAtThe}</p>
    <h3>${words.storage}</h3><p>${storage}${van ? `. ${words.deliveryIn} ${duration(Math.max(0, seconds(van.arrivesAt) - operation.now))}` : ''}</p><div class="stack"><button data-supplies class="${v?.reorder && !van ? 'now' : ''}" ${van ? 'disabled' : ''}>${van ? words.onItsWay : words.reorder}</button><button data-open-panel="tablet">${words.allSettings}</button></div>
    <h3>${words.dayN(operation.kitchen.day)}</h3>${operation.closed ? `<div class="stack"><button class="now" data-next-day>${words.startDay(operation.kitchen.day + 1)}</button></div>` : operation.closing ? operation.readyToClose ? `<div class="stack"><button class="now" data-close-day>${words.closeTheDay}</button></div>` : `<p>${words.lastOrders}: ${operation.stillHere ? words.stillHereGroups(Groups(operation.stillHere)) : words.almostDone}</p>` : `<div class="stack"><button data-last-orders>${words.lastOrders}<small>${words.lastOrdersHint}</small></button><button data-screens-off>${words.screensOff}<small>${words.forTenSeconds}</small></button></div>`}`;
}

/** The last shift that was rated, to compare. Survives «Start over» too. */
let previous: ShiftSummary | null = null;
function nextShift() {
  if (operation.summary?.stars) previous = operation.summary;
  operation.startShift();
  report(words.theShiftIsOnThe);
}
/** The same place, but without backlog. */
async function freshShift() {
  const old = operation, tables = old.numbers().length, mode = old.kitchen.demand.view()?.settings?.mode ?? 'Manual';
  if (old.summary?.stars) previous = old.summary;
  old.summary = null;
  await begin();
  if (tables !== operation.numbers().length && SIZES.some(g => g.tables === tables)) await operation.setSize(tables);
  if (mode !== 'Manual') await operation.setMode(mode);
  nextShift();
}
// Reloading means a new restaurant. In the middle of a shift the browser asks first
addEventListener('beforeunload', e => { if (operation.rating) e.preventDefault(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && operation.summary) Object.assign(operation, { summary: null, running: true }); });
/** At the end of a shift: how it went, and some advice. */
function showSummary() {
  const el = $('#shift-summary'), b = operation.summary, wasClosed = el.hidden;
  el.hidden = !b;
  if (!b) return;
  const row = (what: string, value: string | number, small = false) => `<div class="${small ? 'of-these' : ''}"><dt>${what}</dt><dd>${value}</dd></div>`, ofThese = ([[words.leftAfterOrdering, b.leftFromTable], [words.leftTheLine, b.outOfLine], [words.lineTooLongWalkedOn, b.movedOn], [words.soldOut2, b.soldOut]] as const).filter(x => x[1]);
  const DEED: Record<Deed, string> = { Buns: words.oneMorePersonAtThe, Grill: words.oneMorePersonAtTheGrill, Assembly: words.oneMorePersonAtAssembly, Service: words.oneMorePersonAtService, GrillSpot: words.makeTheGrillLarger, Supplies: words.reorderNow };
  const deeds = [...(b.deed ? [b.deed] : []), ...(b.storage && b.deed !== 'Supplies' ? ['Supplies' as const] : [])], stars = (n: number) => `${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i>`;
  paint(el, `<h2>${words.theShiftIsOver}</h2>${b.stars ? `<p class="stars" role="img" aria-label="${b.stars} ${words.ofStars}">${stars(b.stars)}</p>` : ''}${b.next ? `<p class="muted">${b.next}</p>` : ''}<p class="advice">${b.advice}${b.storage ? ` ${b.storage}` : ''}</p>
    ${deeds.length ? `<div class="deeds">${deeds.map(t => `<button data-advice-deed="${t}">${DEED[t]}</button>`).join('')}</div>` : ''}
    <dl>${row(words.groupsServed, b.served)}${([[words.toTakeAway, b.takenAway], [words.noNumberLeftTakenAway, b.noNumber]] as const).filter(x => x[1]).map(([what, n]) => row(what, n, true)).join('')}${row(words.groupsLost, b.lost)}${ofThese.map(([what, n]) => row(what, n, true)).join('')}
    ${b.served ? row(words.inLineOnAverage, duration(Math.round(b.queueSeconds))) + row(words.waitedForFoodOnAverage, duration(Math.round(b.averageSeconds))) + row(words.waitedForFoodAtMost, duration(Math.round(b.longestSeconds))) : ''}${row(words.staff, words.nMinutes(b.staffMin))}${row(words.pattiesWasted, b.thrownAway)}</dl>
    ${previous ? `<p class="muted previous">${words.shiftBefore}: <span class="stars">${stars(previous.stars)}</span> ${previous.served} ${words.served}, ${previous.lost} ${words.lost}, ${duration(Math.round(previous.averageSeconds))} ${words.waited}</p>` : ''}
    <div class="stack"><button data-close-summary>${words.goOn}</button><button data-fresh>${words.startFresh}<small>${words.emptyPlaceFullStorage}</small></button><button data-start-shift>${words.anotherShift}<small>${words.theWayItIsNow}</small></button></div>`);
  if (wasClosed) { say(`${words.theShiftIsOver}. ${b.stars ? `${b.stars} ${words.ofStars}. ` : ''}${b.advice}`); $('[data-start-shift]', el).focus({ preventScroll: true }); }
}

function showFields(now: string) {
  showOverview(now);
  if (!$('[data-panel=terminal]').hidden) paint($('[data-panel=terminal] .screen'), terminal());
  if (!$('[data-panel=tablet]').hidden && tablet === 'team') paint($('[data-panel=tablet] .screen'), tabletScreen(now));
}

/** First your own order, then the other open ones in turn. */
function keepFollowing() {
  if (!live) return;
  const open = operation.kitchen.status.view().filter(stillWaiting).map(x => x.order), me = current();
  const l = [...(me && !me.servedSince ? [me.nr] : []), ...open.filter(x => !mine.has(x)).reverse()];
  if (!l.length) return report(words.noBurgerIsOnIts);
  live.follow(live.tracked && live.solved ? live.tracked : (l[l.indexOf(live.tracked ?? '') + 1] ?? l[0] ?? null));
}
/** In 3D to your own order. */
async function watch(nr = current()?.nr) {
  if (!nr) return;
  if (view !== 'restaurant') showView('restaurant');
  await openRestaurant();
  if (no3D) {
    showView('operation');
    return report(words.thisBrowserCannotShowTheRestaurant);
  }
  field('terminal', false);
  recording.take();
  live?.follow(nr);
}
function switchLight() {
  if (!live) return;
  live.dark = !live.dark;
  $('[data-light]').setAttribute('aria-pressed', String(live.dark));
  if (live.dark) live.fly('ledger');
}
/** Does the replay go on by itself, like a film? */
let plays = false;
function lookBack(t: number | null, ongoing = false) {
  replay = t;
  plays = ongoing;
  document.body.classList.toggle('replay', t !== null);
}
$<HTMLInputElement>('.rewind input').addEventListener('input', e => {
  const x = Number((e.target as HTMLInputElement).value) / 1000, a = seconds('12:00:00') + 1;
  lookBack(x >= 1 ? null : a + (operation.now - a) * x);
});

/** Which camera shot was chosen last. */
let lastGaze = 'overview';
function draw3D(realMs: number, soft: number) {
  if (!live) return;
  if (plays && replay !== null) {
    const t = replay + (Math.min(realMs, 100) / 1000) * 6, a = seconds('12:00:00') + 1;
    if (t >= operation.now) lookBack(null);
    else { replay = t; $<HTMLInputElement>('.rewind input').value = String(Math.round(((t - a) / (operation.now - a)) * 1000)); }
  }
  const t = replay ?? soft;
  live.image(t, operation.speed, realMs);
  $('.rewind output').textContent = time(t);
  if (replay === null) $<HTMLInputElement>('.rewind input').value = '1000';
  paint($('.flags'), live.flag(t).map(f => `<button class="${f.kind}" data-camera="${f.station}" style="transform:translate(${Math.round(f.x)}px,${Math.round(f.y)}px)">${f.text}</button>`).join('')  + (s => (s ? `<span class="queued ${s.sec > PATIENCE_SECONDS * 0.6 ? 'long' : s.sec > PATIENCE_SECONDS * 0.3 ? 'already' : ''}" style="transform:translate(${Math.round(s.x)}px,${Math.round(s.y)}px)">${s.number} ${words.groupsInLineUpTo} ${duration(Math.floor(s.sec / 10) * 10)}</span>` : ''))(live.line(t)) + live.farewells(t, operation.speed).map(f => `<span style="transform:translate(${Math.round(f.x)}px,${Math.round(f.y)}px)">${f.text}</span>`).join(''));
  $('[data-follow]').textContent = live.tracked ? `${mine.has(live.tracked) ? words.myBurger : live.tracked} ›` : words.followABurger;
  // Your own is in the strip, here only others
  for (const b of document.querySelectorAll<HTMLElement>('.buttons [data-camera]')) b.setAttribute('aria-pressed', String(live.isOverview ? b.dataset.camera === 'overview' : b.dataset.camera === lastGaze && !live.tracked));
  const w = live.tracked && !live.isOverview && !mine.has(live.tracked) ? live.stateOf(live.tracked, t, false)?.sentence : '';
  $('.where').textContent = w ? `${live.tracked}: ${w}` : '';
  $('.where').hidden = !w;
}

// --- Controls ---

/** Always redraw forms: what was typed or reported in them is not in «shown». */
function fresh(el: HTMLElement, html: string) {
  shown.delete(el);
  paint(el, html);
}

function showAutomation(notice = '') {
  const e = operation.kitchen.demand.view()?.settings;
  if (e) for (const el of [screen('lead'), $('[data-panel=tablet] .screen')]) fresh(el, automationScreen(e, notice));
}

function showLimits(notice = '') {
  const g = operation.kitchen.shift.view()?.limits;
  if (g) for (const el of [screen('lead'), $('[data-panel=tablet] .screen')]) fresh(el, limitsScreen(g, notice));
}

/** From the front, or with the next day of the same kitchen. */
async function begin(next?: Operation) {
  for (const el of figures.values()) el.remove();
  figures.clear();
  const before = operation;
  operation = next ?? newOperation();
  operation.speed = before.speed;
  operation.running = !!next || before.running;
  if (!next) operation.crowd = before.crowd;
  mine.clear();
  orders = [];
  stripFor = false;
  Object.assign(own, { count: 1, takeaway: false, number: 0, order: null, until: 0 });
  Object.assign(choice, { open: false, input: '' });
  recording = new Recorder(operation);
  live?.connect(recording);
  lookBack(null);
  tablet = 'team';
  backstage.fresh();
  hall.fresh();
  mark();
  if (!next) await operation.openUp();
}

/** «Start over» takes two taps, or the whole evening is gone by mistake. */
let newSince = -Infinity, newClock = 0;
async function restart() {
  const k = $('[data-restart]');
  const old = performance.now() - newSince;
  // A double click is not a yes yet
  if (old < 600) return;
  clearTimeout(newClock);
  if (old > 3500) {
    newSince = performance.now();
    k.textContent = words.reallyStartOver;
    newClock = window.setTimeout(() => (k.textContent = words.startOver), 3500);
    return;
  }
  newSince = -Infinity;
  k.textContent = words.startOver;
  await begin();
}

function showView(a: typeof view) {
  // Whoever leaves the station hands it over again
  if (view === 'shift' && a !== 'shift' && a !== 'operation') void operation.handOver();
  view = a;
  for (const n of ['operation', 'restaurant', 'backstage', 'shift']) $(`#${n}`).hidden = a !== n;
  document.body.dataset.shows = a;
  if (a === 'restaurant') void openRestaurant();
  else lookBack(null);
  mark();
}

/** Choose a number, at the terminal or by tapping a table in the hall. */
function takeNumber(nr: number, inTheHall: boolean) {
  if (inTheHall && mine.has(operation.numbersInUse().get(nr)?.order ?? '')) return report(words.youSitHere);
  if (!mayUse(nr)) return report(words.numberIsTaken(nr));
  takeOver();
  Object.assign(own, { number: nr, takeaway: false, order: null });
  choice.open = false;
  if (view === 'restaurant') field('terminal', true);
  else if (inTheHall) {
    report(words.numberIsYoursNowYou(nr));
    $('[data-device=guest]').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
}

/** One tap gets the whole kitchen going: the screens light up one after the other. */
function spark() {
  document.querySelectorAll<HTMLElement>('#operation .monitor').forEach((m, i) => {
    m.style.setProperty('--later', `${0.15 + i * 0.28}s`);
    m.classList.remove('spark');
    void m.offsetWidth;
    m.classList.add('spark');
    setTimeout(() => m.classList.remove('spark'), 2600);
  });
}

/** If a tap has replaced the buttons, the second one of a double tap would hit something else. So the device takes nothing for a moment. */
const calm = { device: undefined as HTMLElement | undefined, until: 0 };

async function operate(p: Path) {
  const d = (n: string) => p.value(n);
  const b = operation;
  const device = p.findOne('.device');
  if (device && device === calm.device && performance.now() < calm.until) return;
  if (d('move') || d('reorder') !== undefined || d('numberChoice') || (d('stand') && device)) Object.assign(calm, { device, until: performance.now() + (d('numberChoice') || d('stand') ? 250 : 450) });
  if (backstage.tap(p)) return;
  if ((p.findOne('button') as HTMLButtonElement | undefined)?.disabled) return;
  // Whoever does something in the kitchen wants to see the result: back to the present
  if (['send', 'path', 'send-home', 'move', 'mode', 'suggestion', 'crowd', 'speed', 'bus', 'group', 'size', 'supplies', 'more-space'].some(n => d(n) !== undefined)) lookBack(null);
  const others = (around: number) => {
    takeOver();
    own.count = Math.min(10, operation.kitchen.orderTerminal.view()?.sellable ?? 10, Math.max(1, own.count + around));
    say(Burger(own.count));
  };
  if (d('language') !== undefined) return toggle();
  // Only looking is possible in the dark
  if (b.kitchen.dark && !['speed', 'view', 'camera', 'light', 'live', 'desk', 'closePanel', 'closeSummary', 'follow'].some(n => d(n) !== undefined)) return report(words.waitForTheScreens);
  // Whoever lets new guests in opens the door again
  if (!b.closed && ((d('crowd') && d('crowd') !== 'none') || d('bus') || d('group') !== undefined)) b.closing = false;
  if (d('crowd')) b.setCrowd(d('crowd') as Crowd);
  else if (d('speed')) {
    const n = Number(d('speed'));
    b.running = n > 0;
    if (n) b.speed = n;
  } else if (d('view')) {
    if (view === 'shift') await operation.handOver();
    showView(d('view') as typeof view);
  } else if (d('restart') !== undefined) await restart();
  else if (d('role')) await beginShift(d('role') as Station);
  else if (d('endRole') !== undefined) await endShift();
  else if (d('button') !== undefined && view === 'shift') b.press(d('button')!);
  else if (d('less')) others(-1);
  else if (d('more')) others(1);
  else if (d('numberChoice')) {
    takeOver();
    Object.assign(choice, { open: d('numberChoice') === 'on', input: '' });
  } else if (d('digit')) {
    takeOver();
    choice.input = d('digit') === '⌫' ? choice.input.slice(0, -1) : (choice.input + d('digit')).replace(/^0+/, '').slice(0, 3);
  } else if (d('stand')) takeNumber(Number(d('stand')), !p.findOne('.terminal'));
  else if (d('self') !== undefined) {
    own.until = 0;
    takeOver();
  } else if (d('reorder') !== undefined) {
    takeOver();
    const { count } = own, number = own.takeaway || !mayUse(own.number) ? null : own.number, nr = await b.orderYourself(count, number);
    mine.add(nr);
    orders.push({ nr, count, number, servedSince: 0 });
    stripFor = false;
    Object.assign(own, { order: nr, until: performance.now() + 7000 });
    say(words.orderedNumber(nr, count, number, Burger(count)));
    if (view === 'restaurant') {
      lookBack(null);
      recording.take();
      live?.follow(current()!.nr);
      setTimeout(() => { if (own.order === nr) field('terminal', false); }, 2200);
    } else spark();
  } else if (d('watching') !== undefined) await watch();
  else if (d('again') !== undefined) {
    const me = current(), at = me && b.kitchen.status.of(me.nr)?.orderedAt;
    if (me && at) {
      me.servedSince = performance.now();
      await watch(me.nr);
      lookBack(seconds(at) - 2, true);
    }
  } else if (d('closeStrip') !== undefined) {
    // When everything is served, the strip is done. Otherwise it stays, folded up
    if (orders.every(x => x.servedSince)) orders = [];
    else stripFor = true;
  } else if (d('openStrip') !== undefined) stripFor = false;
  else if (d('how')) {
    takeOver();
    own.takeaway = d('how') === 'takeaway';
  }
  // Vor «blick»: Plus und Minus liegen auf der Karte der Station
  else if (d('send')) await b.callHelp(d('send') as Station);
  else if (d('dismiss')) await b.sendAway(d('dismiss') as Station);
  else if (d('moreSpace') !== undefined) report((n => words.thereIsRoomForPatties(n))(await b.moreGrillSpace()));
  else if (d('desk') !== undefined) {
    const collapsed = $('.desk').classList.toggle('close-button');
    $('[data-desk]').setAttribute('aria-expanded', String(!collapsed));
  } else if (d('group') !== undefined) {
    b.groupComes();
    report(b.running ? words.aGroupIsOnIts : words.aGroupWillComeAs);
  }
  else if (d('size')) {
    const g = SIZES.find(x => x.tables === Number(d('size')))!;
    if (g.tables === b.numbers().length) return report(words.thereAreTablesAlready(g.tables));
    await b.setSize(g.tables);
    if (tablet === 'limits') showLimits();
    lastGaze = 'overview';
    live?.fly('overview');
    report(words.withTablesTheTeamFor(g.name, g.tables, size(g.name)));
  }
  else if (d('lastOrders') !== undefined) { b.lastOrders(); report(words.lastOrdersCalled); }
  else if (d('closeDay') !== undefined) {
    if (b.rating) b.endShift();
    b.running = true;
    await b.closeDay();
    report(words.dayIsClosed(b.kitchen.day));
  } else if (d('nextDay') !== undefined) {
    await begin(await b.nextDay());
    report(words.aNewPage(operation.kitchen.day));
  } else if (d('screensOff') !== undefined) { b.screensOff(Math.max(6, b.speed * 5)); report(words.screensAreDark); }
  else if (d('startShift') !== undefined) nextShift();
  else if (d('fresh') !== undefined) await freshShift();
  else if (d('adviceDeed')) {
    const t = d('adviceDeed') as Deed, x = b.summary!;
    if (t === 'GrillSpot') x.advice = (n => words.doneThereIsRoomFor(n))(await b.moreGrillSpace());
    else if (t === 'Supplies') { await b.orderSupplies(); x.advice = `${words.orderedHereIn} ${roughly(b.kitchen.storage.view()!.deliverySeconds)}.`; x.storage = ''; }
    else { await b.callHelp(t); x.advice = words.helpForIsOnIts(t, stationName(t)); }
    if (x.deed === t || t === 'Supplies' && x.deed === 'Supplies') x.deed = null;
    lastShown = 0;
  } else if (d('endShift') !== undefined) b.endShift();
  else if (d('closeSummary') !== undefined) Object.assign(b, { summary: null, running: true });
  else if (d('camera')) {
    lastGaze = d('camera')!;
    live?.fly(lastGaze as GazeName);
  }
  else if (d('openPanel')) field(d('openPanel')!, $(`[data-panel=${d('openPanel')}]`).hidden);
  else if (d('closePanel')) field(d('closePanel')!, false);
  else if (d('follow') !== undefined) keepFollowing();
  else if (d('light') !== undefined) switchLight();
  else if (d('live') !== undefined) lookBack(null);
  else if (d('supplies') !== undefined) {
    await b.orderSupplies();
    report(`${words.suppliesAreOrderedAndArrive} ${roughly(b.kitchen.storage.view()!.deliverySeconds)}.`);
  } else if (d('bus') !== undefined) {
    const buses = Number(d('bus')) || 1;
    for (let i = 0; i < buses; i++) b.busComes(b.busSize);
    report(buses > 1 ? words.coachesStopGroupsWillBe(buses, buses * b.busSize) : words.aCoachStopsGroupsWill(b.busSize));
  } else if (d('explain')) report(words.backlogHowLongThePeople);
  else if (d('standard') !== undefined) setDefaults(p.findOne('form') as HTMLFormElement);
  else if (d('sendHome')) await b.releasePerson(d('sendHome')!);
  else if (d('choose')) chosen = chosen === d('choose') ? null : d('choose')!;
  else if (d('move')) {
    const who = chosen;
    if (!who) return;
    chosen = null;
    await b.movePerson(who, d('move') as Station);
  } else if (d('mode')) await b.setMode(d('mode') as Mode);
  else if (d('suggestion') !== undefined) {
    const { measure } = b.verdict();
    if (measure) await b.execute(measure, 'ShiftLead');
  }
  else if (d('tablet')) {
    tablet = d('tablet') as typeof tablet;
    if (tablet === 'limits') showLimits();
    if (tablet === 'automation') showAutomation();
  } else {
    // Otherwise: show the device large, or back again
    if (p.findOne('#restaurant')) return;
    const open = $('.device.close');
    // People order at the terminal, nothing jumps into the picture there
    if (device?.matches('.terminal')) return;
    if (open && device !== open) nearness(null);
    else if (device && !p.findOne('form, button:not(.button)')) nearness(open ? null : device);
    return;
  }
  mark();
}

function nearness(device: HTMLElement | null) {
  const before = $('.device.close');
  if (before) {
    before.classList.remove('close');
    before.nextElementSibling?.remove();
  }
  if (device) {
    // Placeholder, so that the rest of the kitchen stays where it is
    const gap = document.createElement('div');
    gap.style.height = `${device.offsetHeight}px`;
    device.after(gap);
    device.classList.add('close');
  }
  $('#close').hidden = !device;
}

/** A short notice when the kitchen turns something down. */
let noticeUntil = 0;
function report(text: string) {
  const el = $('#notice');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noticeUntil);
  noticeUntil = window.setTimeout(() => (el.hidden = true), 3200);
}
onTap(p => {
  lastShown = 0;
  operate(p).catch(f => {
    if (!(f instanceof Rejected)) throw f;
    report(tell.rejection(f.why));
  });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') nearness(null);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  lookBack(null);
  const data = new FormData(e.target as HTMLFormElement);
  const automation = (e.target as HTMLElement).dataset.form === 'automation';
  const g = Object.fromEntries(FIELDS.map(([k]) => [k, Number(data.get(k))])) as unknown as Limits;
  try {
    if (automation) {
      const x = Object.fromEntries(AUTOMATION_FIELDS.map(([k]) => [k, Number(data.get(k))])) as unknown as AutomationSettings;
      await operation.kitchen.send('ConfigureAutomation', { ...x, mode: operation.kitchen.demand.view()!.settings!.mode, at: operation.clock, by: 'ShiftLead' });
      return showAutomation(words.appliesFromNowOn);
    }
    await operation.kitchen.send('SetLimits', { ...g, at: operation.clock, by: 'ShiftLead' });
    showLimits(words.appliesFromNowOn);
  } catch (f) {
    if (!(f instanceof Rejected)) throw f;
    $('.submit [role=status]', e.target as HTMLElement).textContent = tell.rejection(f.why);
  }
});

// --- The beat ---

let before = 0;
let busy = false;
let lastFrame = 0;
const STEP_MS = 50;
/** The time before the last step. The 3D picture follows smoothly in between, one step behind the kitchen. */
let ahead = 0, lastShown = 0;
function smoothTime(now: number) {
  const k = Math.min(1, (now - before) / STEP_MS);
  return Math.min(operation.now, ahead + (operation.now - ahead) * k);
}
async function beat(now: number) {
  requestAnimationFrame(beat);
  if (view === 'restaurant') draw3D(now - lastFrame, smoothTime(now));
  lastFrame = now;
  const past = now - before;
  if (past < STEP_MS || busy) return;
  before = now;
  busy = true;
  try {
    const since = operation.now;
    // After a pause in the background do not catch up on everything
    // Whoever looks back stops the kitchen
    if (replay === null) await operation.step(Math.min(past, 200));
    ahead = since;
    recording.take();
    // Nobody reads numbers faster than five times a second
    if (now - lastShown < (view === 'restaurant' ? 190 : 0)) return;
    lastShown = now;
    show();
  } finally {
    busy = false;
  }
}

const NAME: Record<string, string> = { guest: words.orderTerminal, status: words.screenForTheGuests, lead: words.tabletOfTheShiftLead };
for (const g of document.querySelectorAll<HTMLElement>('#operation .device')) {
  if (!g.matches('.terminal')) g.tabIndex = 0;
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', NAME[g.dataset.device!] ?? `${words.screen} ${stationName(g.dataset.device as Station)}`);
}
mark();
await operation.openUp();
// Straight to a station: #role=Grill&crowd=many&speed=6
const wish = new URLSearchParams(location.hash.slice(1)), role = wish.get('role') as Station | null;
if (wish.get('crowd')) operation.setCrowd(wish.get('crowd') as Crowd);
if (Number(wish.get('speed'))) operation.speed = Number(wish.get('speed'));
if (role && STATIONS.includes(role)) await beginShift(role);
else {
  if (innerWidth <= 900) $('.desk').classList.add('close-button');
  showView((wish.get('view') as typeof view | null) ?? 'restaurant');
}
mark();
requestAnimationFrame(beat);
