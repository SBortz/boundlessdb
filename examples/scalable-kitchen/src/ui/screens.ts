// What can be seen on the devices. Every screen only gets its own board and the clock.

import type { Verdict, Forecast } from '../domain/automation';
import { PATTIES_AT_ONCE, type AutomationSettings, type Limits, type Station } from '../domain/events';
import type {
  ServiceView, OrderStatusView, BunsView, GrillView, StorageView, StaffDemandView, ShiftView, SalesView, AssemblyView,
} from '../domain/boards';
import { stillWaiting } from '../domain/boards';
import { duration, seconds } from '../domain/time';
import type { OrderBoard } from '../simulation/operation';
import { grillLacksSpace, situation, health } from '../simulation/situation';
import { isMine } from './my-orders';
import { burger, people as figures, safe } from './drawing';
import { words, texts, tell, stationName, whoName } from '../i18n';
import { ownWork } from './own-work';

const since = (now: string, z: string) => duration(seconds(now) - seconds(z));
const until = (now: string, z: string) => duration(seconds(z) - seconds(now));
/** When you stand at the station yourself, the buttons say what to do, not what was done. */
const PERFORM = (): Record<string, string> => ({
  RefillBuns: words.fetchBuns, TakePattiesOff: words.takeOff, DiscardPatties: words.throwAway,
  StartAssembly: words.start, FinishBurger: words.makeItS, HandOverOrder: words.handOver,
});
/** forWhom: whose task it is. Whoever stands at the station themselves can only press their own. */
const button = (id: string, text: string, kind = '', forWhom = '') => {
  const { self, running } = ownWork, elsewhere = self && forWhom && forWhom !== 'You', ofThis = self && !!running?.button && running.button === id;
  const perform = PERFORM()[id.split(':')[0]], stands = ofThis ? (running!.still > 0 ? words.secondsLeft(running!.still) : words.anySecond) : self && perform ? perform : text;
  return `<button type="button" tabindex="-1" class="button ${kind} ${elsewhere ? 'elsewhere' : ''} ${self && running ? (ofThis ? 'running' : 'on-hold') : ''}" data-button="${id}" ${elsewhere ? 'disabled' : ''} ${self && running ? 'aria-disabled="true"' : ''}>${stands}</button>`;
};
const empty = (t: string) => `<p class="empty">${t}</p>`;

function frame(title: string, people: string[], now: string, content: string) {
  return `<div class="head"><b>${title}</b><span>${people.length > 4 ? figures(people) : people.map(x => safe(whoName(x))).join(' · ') || words.nobodyHere}</span><time>${now}</time></div><div class="content">${content}</div>`;
}

/** Shorten long lists: on a kitchen monitor, what comes next is what counts. */
function list<T>(l: T[], atMost: number, row: (x: T, i: number) => string) {
  if (!l.length) return '';
  const all = l.map(row);
  // Your own stays visible, even if it is far back
  const own = all.slice(atMost).filter(z => z.includes(' mine')).slice(0, 2), left = l.length - atMost - own.length;
  return `<div class="row-list">${[...all.slice(0, atMost), ...own].join('')}${left > 0 ? `<p class="more">${words.andMore(left)}</p>` : ''}</div>`;
}

/** Finished food should not stand around: yellow from one minute on, red from two. */
function stands(now: string, sinceWhen: string) {
  const s = seconds(now) - seconds(sinceWhen);
  return `<span class="${s >= 120 ? 'waits-long' : s >= 60 ? 'waits-some' : ''}">${since(now, sinceWhen)}</span>`;
}

/** How long an order has been waiting. Yellow from three minutes on, red from five. */
function waits(now: string, at: string) {
  const s = seconds(now) - seconds(at);
  return `<span class="${s >= 300 ? 'waits-long' : s >= 180 ? 'waits-some' : ''}">${since(now, at)}</span>`;
}

const number = (l: { count: number }[]) => l.reduce((n, x) => n + x.count, 0);
const Buns = (n: number) => words.nBuns(n), Patties = (n: number) => words.nPatties(n), Burger = (n: number) => words.nBurgers(n);

/** Only amounts count here. Whose buns they are only matters at the assembly. One tap is for the whole batch. */
export function bunsScreen(t: BunsView | null, now: string) {
  if (!t) return '';
  const { self } = ownWork, open = t.toToast, n = t.stock, short = t.refill > 0;
  // Only one thing glows at a time: as long as buns are needed and there are some, they are toasted. Refill when none are left or when it is quiet.
  const pickUp = self ? (n === 0 || (!open && n <= t.target / 2)) && t.storage !== 0 : short;
  const turn = t.next.filter(x => (self ? x.person === 'You' : !short || x.person !== t.people[0])).slice(0, 2), myToaster = self && t.inTheToaster.some(l => l.by === 'You');
  const layDown = turn.map(x => button(`PutBunsInToaster:${x.count}`, self ? words.putIn(x.count) : words.putInAlready(x.count), '', x.person)).join('');
  const inside = list([...t.inTheToaster].sort((a, b) => (a.doneAt < b.doneAt ? -1 : 1)), 3, l => `<div class="row"><b>${Buns(l.count)}${forWhom(l.by, t.people)}</b><span class="inside">${now >= l.doneAt ? words.anySecond : `${words.inTime} ${until(now, l.doneAt)}`}</span></div>`);
  const supply = n === 0 ? words.noBunsLeft : `${Buns(n)} ${words.inStock}`;
  const extra = Math.min(t.target - n, t.storage ?? Infinity), emptyStorage = t.storage === 0 && n < t.target, canFetch = self ? extra > 0 : short;
  return frame('Buns', t.people, now, `
    ${open ? `<div class="card ${turn.length ? 'turn' : ''}"><div class="side-by-side"><div class="large">${open}<small>${words.toToast2}${t.waitingSince ? `, ${words.forHowLong} ${waits(now, t.waitingSince)}` : ''}</small></div><div class="two">${layDown}</div></div>${myToaster ? `<small>${words.yourToasterIsFullIt}</small>` : ''}</div>` : `<p class="stand">${words.nothingToToast}</p>`}
    <h3>${words.inTheToaster2}</h3>${inside || empty(words.empty)}
    <p class="more">${t.toasted ? words.readyAtAssembly(t.toasted) : words.noneAtAssembly}</p>
    <div class="supply"><div class="side-by-side"><span class="${n === 0 ? 'waits-long' : ''}">${supply}${emptyStorage ? `<small class="waits-long">${words.storageIsEmpty}</small>` : self && extra > 0 ? `<small>${words.fetchingTakesSAndFills(n + extra)}</small>` : ''}</span>${canFetch ? button('RefillBuns:', words.bunsRefilled(extra), pickUp ? '' : 'pale') : ''}</div>
    <div class="bar ${short ? 'red' : ''}"><i style="width:${Math.min(100, Math.round((100 * n) / t.target))}%"></i></div></div>`);
}

/** Only amounts and times here too: all patties are the same, a batch goes on with one tap and off with one. */
export function grillScreen(t: GrillView | null, now: string) {
  if (!t) return '';
  const onTop = number(t.onTheGrill), warm = number(t.keptWarm), here = onTop + warm, full = here >= t.atMost;
  // One thing at a time: only the most urgent one glows brightly
  const grill = [...t.onTheGrill].sort((a, b) => (a.doneAt < b.doneAt ? -1 : 1)), done = grill.filter(p => now >= p.doneAt).length;
  const good = (z: string) => { const s = seconds(z) - seconds(now); return `<span class="${s < 60 ? 'waits-long' : s < 120 ? 'waits-some' : ''}">${words.good} ${until(now, z)}</span>`; };
  const path = (p: { patties: string }) => button(`DiscardPatties:${p.patties}`, words.throwAway, 'red'), howMany = (p: { count: number }) => `<b>${Patties(p.count)}</b>`;
  const on = list(grill, 5, (p, i) => {
    const done = now >= p.doneAt, old = now > p.goodUntil;
    return `<div class="row ${old ? 'red' : done ? 'turn' : ''}">${howMany(p)}${old ? path(p) : done ? button(`TakePattiesOff:${p.patties}`, words.takeOff, i ? 'pale' : '') : `<span>${words.inTime} ${until(now, p.doneAt)}</span>`}</div>`;
  });
  const holder = list(t.keptWarm, 5, p => `<div class="row ${now > p.warmUntil ? 'red' : ''}">${howMany(p)}${now > p.warmUntil ? path(p) : good(p.warmUntil)}</div>`);
  const n = t.stillToPutOn, grip = Math.min(PATTIES_AT_ONCE, n), head = n
    ? `<div class="card ${done ? '' : 'turn'}"><div class="side-by-side"><div class="large">${n}<small>${words.toPutOn2}</small></div>${button(`PutPattiesOnGrill:${grip}`, ownWork.self ? words.putOn(grip) : words.on(grip), done ? 'pale' : '')}</div></div>`
    : `<p class="stand">${t.storage === 0 ? words.noPattiesLeftInStorage : !here ? words.nothingToDoYetWait : full && !warm ? words.grillFullOf(onTop, t.atMost) : words.enoughForNowOnThe(onTop, warm)}</p>${full && warm ? `<p class="empty">${words.noMoreThanAtA(t.atMost)}</p>` : ''}`;
  return frame('Grill', t.people, now, `<div class="grill-head">${head}</div>
    <div class="columns grill"><div><h3>${words.onTheGrill2}</h3>${on || empty(words.empty)}</div><div><h3>${words.keepingWarm}</h3>${holder || empty(words.empty)}</div></div>`);
}

/** Whose task it is. Alone at the station nobody needs a name. */
const forWhom = (person: string | undefined, people: string[]) => (person && people.length > 1 ? `<em class="for-whom">${safe(whoName(person))}</em>` : '');
const firstOf = <A>(l: A[], turn: (a: A) => boolean) => [...l.filter(turn), ...l.filter(a => !turn(a))];

/** group: in a large kitchen every line has a screen that only shows the people there. */
export function assemblyScreen(t: AssemblyView, now: string, group = t.people) {
  const warm = number(t.warmPatties.filter(p => now <= p.warmUntil)), patty = warm > 0, toasted = number(t.toastedBuns);
  const allHere = group === t.people, inProgress = t.inProgress.filter(b => allHere || group.includes(b.by)), many = inProgress.length > 2;
  // Only as many may start as there are warm patties
  const who = new Map(t.next.slice(0, warm).filter(n => allHere || group.includes(n.person)).map(n => [n.burger, n.person]));
  // Buns and patties last for the first ones, in order
  const row = new Map(t.queue.slice(0, 40).map((b, i) => [b.burger, i])), howManieth = (b: { burger: string }) => row.get(b.burger) ?? 40;
  const work = many
    ? `<div class="row-list brief">${inProgress.slice(0, 5).map(b => `<div class="row turn ${rowKind(b.burger)}"><b>${b.burger} ${mine(b.burger)}</b><span>${safe(whoName(b.by))}</span>${button(`FinishBurger:${b.burger}`, words.wrapped2, '', b.by)}</div>`).join('')}${inProgress.length > 5 ? `<p class="more">${words.andMoreInProgress(inProgress.length - 5)}</p>` : ''}</div>`
    : inProgress.length ? `<div class="tasks">${inProgress.map(b => `<div class="card task ${rowKind(b.burger)}"><b>${b.burger} ${mine(b.burger)}</b><small>${b.by !== 'You' ? `${safe(b.by)} ${words.isOnIt}` : ownWork.running?.button || !ownWork.self ? words.youAreOnIt : words.inFrontOfYou}</small>${button(`FinishBurger:${b.burger}`, words.wrapped2, '', b.by)}</div>`).join('')}</div>` : '';
  const capacity = many ? Math.max(1, 6 - Math.min(5, inProgress.length)) : inProgress.length ? 3 : 4;
  const line = list(firstOf(t.queue, b => who.has(b.burger)), capacity, (b, i) => {
    // If nobody has free hands right now, only what is in progress glows
    const turn = who.has(b.burger) && patty, pale = !ownWork.self && !who.size && i === 0 && toasted > 0 && patty;
    // Every row names its own reason: the warm meat only lasts for the first ones, in order
    const why = howManieth(b) >= toasted ? words.bunNotReady : howManieth(b) >= warm ? words.waitingForPatty : '';
    const time = waits(now, b.orderedAt);
    return `<div class="row ${turn ? 'turn' : ''} ${rowKind(b.burger)}"><b>${b.burger} ${mine(b.burger)}${forWhom(who.get(b.burger), t.people)}</b>${ownWork.self ? `<span class="reason">${why}</span>${time}` : why ? `<span>${why}</span>` : time}${turn || pale ? button(`StartAssembly:${b.burger}`, words.start, pale ? 'pale' : '', who.get(b.burger)) : ''}</div>`;
  });
  const open = t.queue.length, warmOnes = number(t.warmPatties), missingPatties = open && !warmOnes, missingBuns = open && !toasted;
  return frame(words.assembly, group, now, `
    <div class="material"><span class="${missingBuns ? 'red' : ''}">${Buns(toasted)} ${words.toasted}</span><span class="${missingPatties ? 'red' : ''}">${Patties(warmOnes)} ${words.warm}</span></div>
    ${work}<h3>${words.upNext}${open ? ` (${open})` : ''}${ownWork.self && open ? `<span>${words.sinceOrdered}</span>` : ''}</h3>${line || empty(words.noOpenBurgers)}`);
}

export function serviceScreen(t: ServiceView, now: string, group = t.people) {
  const allHere = group === t.people;
  // Everybody has a different order in front of them, the oldest first
  const who = new Map(t.ready.flatMap((b, i) => (t.people[i] && (allHere || group.includes(t.people[i])) ? [[b.order, t.people[i]] as const] : [])));
  const target = (b: { order: string; number: number | null; total?: number; burger?: string[] }) => `<b>${b.number === null ? words.pickup : `${words.number2} ${b.number}`}</b><small class="nr">${b.order}${b.total ?? b.burger ? ` · ${Burger(b.total ?? b.burger!.length)}` : ''}</small> ${mine(b.order)}`;
  // A guest who stands at the counter comes first
  const complaints = list(t.complaints, 2, b => `<div class="row turn ${rowKind(b.order)}"><div>${target(b)}</div>${waits(now, b.orderedAt)}${button(`CancelOrder:${b.order}`, words.payBack, 'pale')}</div>`);
  const ready = list(firstOf(t.ready, b => who.has(b.order)), complaints ? 2 : 3, (b, i) => {
    const turn = who.has(b.order), pale = !ownWork.self && !who.size && i === 0;
    return `<div class="row ${turn ? 'turn' : ''} ${rowKind(b.order)}"><div>${target(b)}${forWhom(who.get(b.order), t.people)}</div>${stands(now, b.readySince)}${turn || pale || ownWork.self ? button(`HandOverOrder:${b.order}`, words.handedOverButton, pale ? 'pale' : '') : ''}</div>`;
  });
  const quiet = new Set(t.complaints.map(b => b.order)), n = t.incomplete.length, tight = !ownWork.self && (!!complaints || t.ready.length > 1), left = tight ? `<p class="more">${n ? words.stillInTheKitchen(n) : ''}</p>`
    : list(t.incomplete, t.ready.length || complaints ? 2 : 3, b => `<div class="row dim ${rowKind(b.order)}"><div>${target(b)}</div><span>${b.done} ${words.of} ${b.total} ${words.done2}</span>${quiet.has(b.order) ? '' : button(`RecordComplaint:${b.order}`, words.complaint, 'pale')}</div>`);
  return frame(words.service, group, now, `
    ${complaints ? `<h3>${words.complaints}</h3>${complaints}` : ''}
    <h3>${words.readyToServe}</h3>${ready || empty(words.nothingToServe)}${n && !tight ? `<h3>${words.stillInTheKitchen2}</h3>` : ''}${left}`);
}

const mine = (nr: string) => (isMine(nr) ? `<em class="my-own">${words.yours}</em>` : '');
const rowKind = (nr: string) => (isMine(nr) ? 'mine' : '');

/** What the terminal knows about the stands with a number. With simulated guests there is nothing to choose. */
export interface NumberChoice {
  /** How many burgers are left. 0 means sold out, then it also says here when it goes on. */
  stillHere?: number;
  backAt?: string;
  /** The day is over. */
  closed?: boolean;
  count: number;
  free: number[];
  open: boolean;
  /** What is in the number field. */
  input: string;
  /** All numbers are out. Then it is takeaway. */
  full: boolean;
  /** What another guest has just ordered. */
  justNow: string;
  pause: boolean;
  lasts?: string;
}
/** So many numbers fit on the terminal as buttons, above that there is a number field. */
const AS_PLAN = 24;

function numberChoice(number: number | null, w: NumberChoice) {
  const head = `<div class="welcome">${words.whichNumber}</div>`, back = `<button class="self" data-number-choice="close-button">${words.back}</button>`;
  if (w.count <= AS_PLAN) {
    const plan = Array.from({ length: w.count }, (_, i) => i + 1).map(n => {
      const free = w.free.includes(n);
      return `<button data-stand="${n}" class="${n === number ? 'chosen' : ''}" ${free ? '' : 'disabled'} aria-label="${words.number2} ${n}, ${free ? words.free : words.taken}">${n}</button>`;
    }).join('');
    return `${head}<div class="table-plan ${w.count > 12 ? 'tight' : ''}">${plan}</div><p class="hint">${words.greyNumbersAreTaken}</p>${back}`;
  }
  const n = Number(w.input), exists = n >= 1 && n <= w.count, free = w.free.includes(n);
  const situation = !w.input ? words.oneTo(w.count) : !exists ? words.noSuchNumber : free ? words.free2 : words.taken2;
  const keyPress = (t: string, name: string) => `<button data-digit="${t}" aria-label="${name}">${t}</button>`;
  return `${head}<div class="input ${w.input && !free ? 'no' : ''}"><b>${w.input || '–'}</b><small role="status">${situation}</small></div>
    <div class="digits">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(z => keyPress(String(z), String(z))).join('')}${keyPress('⌫', words.erase)}${keyPress('0', '0')}<button class="ok" data-stand="${n}" ${exists && free ? '' : 'disabled'}>OK</button></div>${back}`;
}

/** takeaway: somebody chose it at the terminal. After ordering it is clear without that: no number, so takeaway. */
export function guestScreen(t: Pick<OrderBoard, 'count' | 'number' | 'order'> & { takeaway?: boolean }, w?: NumberChoice, price = 0) {
  const n = Burger(t.count), costs = price ? `<small class="price">${texts.francs(t.count * price)}</small>` : '';
  if (t.order) {
    if (!w) return `<div class="thanks"><div class="check">✓</div><p>${words.thankYouYourNumber}</p><div class="number">${t.order}</div><p>${t.number === null ? words.pickItUpWhenYour : `${words.wellBringItToNumber} ${t.number}`}</p></div>`;
    return `<div class="thanks"><div class="check">✓</div><p>${words.thankYouYourNumber2}</p><div class="number">${t.order}</div><p>${t.number === null ? words.toTakeAwayPickUp(n, t.count) : words.willComeToNumber(n, t.count, t.number)}${w?.lasts ? `, ${w.lasts}` : ''}</p>
      <p class="hint">${w?.pause ? words.theKitchenIsPaused : words.allFourStationsKnowAlready}</p>
      ${w?.pause ? `<button class="place-order" data-speed="6">${words.goOn2}</button>` : `<button class="place-order" data-watching>${words.watchMyBurger}</button>`}<button class="self" data-self>${words.orderSomethingElse}</button></div>`;
  }
  if (w?.closed) return `<div class="sold-out"><div class="sign">${words.closedSign}</div><p>${words.seeYouTomorrow}</p></div>`;
  if (w?.stillHere === 0) return `<div class="sold-out"><div class="sign">${words.soldOut}</div><p>${w.backAt ?? words.noBurgersLeftRightNow}</p></div>`;
  if (w?.open) return numberChoice(t.number, w);
  const mostly = Math.min(10, w?.stillHere ?? 10);
  return `<div class="welcome">${words.welcome}</div>${w?.justNow ? `<p class="just-now">${w.justNow}</p>` : ''}<div class="bild">${burger()}</div>
    <div class="choice"><span>${words.burgers}${costs}${t.count >= mostly ? `<small>${mostly < 10 ? words.onlyLeft(mostly) : words.tenAtMost}</small>` : ''}</span><div><button data-less="count" aria-label="${words.oneBurgerLess}" ${t.count <= 1 ? 'disabled' : ''}>−</button><b>${t.count}</b><button data-more="count" aria-label="${words.oneBurgerMore}" ${t.count >= mostly ? 'disabled' : ''}>+</button></div></div>
    ${w ? `<div class="how" role="group" aria-label="${words.eatHereOrTakeAway}"><button data-how="here" aria-pressed="${!t.takeaway}">${words.eatHere}</button><button data-how="takeaway" aria-pressed="${!!t.takeaway}">${words.takeAway}</button></div>` : ''}
    ${t.takeaway ? `<p class="full">${words.youPickItUpAt}</p>` : w?.full || t.number === null ? `<p class="full">${words.noNumberIsLeft}</p>`
      : `<button class="table-button" data-number-choice="on"><span>${words.yourNumber}</span><b>${t.number}</b><i>${words.change}</i></button>`}
    <button class="place-order" data-reorder>${words.orderButton(n, t.takeaway || w?.full ? null : t.number)}</button>`;
}

export function statusScreen(all: OrderStatusView[], now: string) {
  const open = all.filter(stillWaiting);
  // Whoever takes their bag taps nothing. So a number simply lights up for two minutes
  const justNow = all.filter(b => b.handedOverAt && seconds(now) - seconds(b.handedOverAt) < 120), pickUp = justNow.filter(b => b.number === null), here = justNow.filter(b => b.number !== null).slice(-4);
  const done = (b: OrderStatusView) => b.status === 'Ready';
  const column = (title: string, l: OrderStatusView[], kind: string, extra: (b: OrderStatusView) => string) =>
    `<div class="${kind}"><h3>${title}</h3><div class="numbers">${[...l].sort((x, y) => Number(isMine(y.order)) - Number(isMine(x.order))).slice(0, 15).map(b => `<div class="${rowKind(b.order)}" ${isMine(b.order) ? 'data-open-strip' : ''}><b>${b.order}</b><small>${extra(b)}</small></div>`).join('') || empty('–')}${l.length > 15 ? `<p class="more">${words.andMore2(l.length - 15)}</p>` : ''}</div></div>`;
  return `<div class="three">
    ${column(words.preparing, open.filter(b => !done(b)), 'preparing', b => (b.done ? words.ofDone(b.done, b.total) : b.status === 'Placed' ? words.ordered : ''))}
    ${column(words.ready, [...pickUp, ...open.filter(done)], 'on-the-way', b => (b.handedOverAt ? words.pleasePickUp : b.number === null ? words.toTheCounter : `${words.number2} ${b.number}`))}
    ${column(words.enjoy2, here, 'done', b => `${words.number2} ${b.number}`)}</div>`;
}

const MODES = () => ({ Manual: words.manual, Suggest: words.suggest, Automatic: words.automatic2 });

export interface Staff {
  demand: StaffDemandView;
  verdict: Verdict;
  /** Who was tapped just now to be moved. */
  chosen: string | null; gradient?: (number | null)[];
  /** After last orders: how many groups are still here, and whether the day can be closed. */
  evening?: { stillHere: number; ready: boolean } | null;
  /** Who changes after the current handling, and where to. */
  reservedFor?: Map<string, Station>;
  /** What the automation did last. */
  deed?: string;
  storage?: StorageView | null;
  sales?: SalesView;
  forecast?: Forecast | null;
}

function automationLine({ demand, verdict, chosen, deed }: Staff, grillFull: number) {
  const mode = demand.settings?.mode ?? 'Manual', m = verdict.measure;
  const doing = m && { CallHelp: words.callHelpFor(safe(m.data.person), duration(demand.settings!.travelSeconds)), MovePerson: `${words.move(safe(m.data.person))}${'station' in m.data ? `: ${stationName(m.data.station)}` : ''}`, ReleasePerson: words.sendHome(safe(m.data.person)) }[m.command];
  const text = chosen ? `<span>${words.moveChooseAStation(safe(whoName(chosen)))}</span>`
    : mode === 'Suggest' && m ? `<span>${safe(tell.reason(m.data.reason))}</span><button class="plus" data-suggestion>${doing}</button>`
    : grillFull ? `<span class="amber">${words.theGrillLacksSpaceNot}</span><button class="plus" data-more-space>${words.moreSpace}</button>`
    : verdict.hint && mode !== 'Manual' ? `<span class="amber">${safe(tell.reason(verdict.hint))}</span>` : mode === 'Manual' ? `<span class="tap-hint">${words.tapANameToMove}</span>`
    : mode === 'Automatic' ? `<span class="tap-hint">${safe(deed || words.stepsInAsSoonAs)}</span>` : `<span class="tap-hint">${words.noSuggestionRightNow}</span>`;
  return `<div class="auto"><div class="modes" role="group" aria-label="${words.staff}">${Object.entries(MODES()).map(([k, name]) => `<button data-mode="${k}" aria-pressed="${k === mode}">${name}</button>`).join('')}</div>${text}</div>`;
}

/** The waiting time of the last minutes as a curve, with the threshold as a line. */
export function curve(v: (number | null)[], threshold: number, ahead = '') {
  const top = Math.max(threshold * 1.25, ...v.map(x => x ?? 0)), x = (i: number) => (i / (v.length - 1)) * 200, y = (w: number) => 46 - (w / top) * 42;
  const p = v.flatMap((w, i) => (w === null ? [] : [[x(i), y(w)]])), last = v.filter(w => w !== null).at(-1);
  if (p.length < 2) return '';
  const line = p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' '), red = (last ?? 0) > threshold;
  return `<div class="curve ${red ? 'red' : ''}"><span>${ahead}${words.guestsWait} <b>${duration(last!)}</b></span>
    <div class="kv"><small style="top:${((y(threshold) / 48) * 100).toFixed(0)}%">${duration(threshold)}</small><svg viewBox="0 0 200 48" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><line x1="0" x2="200" y1="${y(threshold).toFixed(1)}" y2="${y(threshold).toFixed(1)}"/><polygon points="${p[0][0].toFixed(1)},48 ${line} ${p.at(-1)![0].toFixed(1)},48"/><polyline points="${line}"/></svg></div></div>`;
}

/** How long the goods last, what is on its way, and the button to order more. */
function storageLine({ storage: l, forecast: v, demand, evening }: Staff, now: string) {
  if (evening) return `<div class="storage yellow"><span><b>${words.lastOrders}</b>${evening.ready ? '' : `: ${evening.stillHere ? words.stillHereGroups(words.nGroups(evening.stillHere)) : words.almostDone}`}</span>${evening.ready ? `<button class="plus now" data-close-day>${words.closeTheDay}</button>` : ''}</div>`;
  if (!l || !v) return '';
  const n = l.sellable, path = n === 0, comes = l.onTheWay[0], car = demand.settings?.mode === 'Automatic', short = !!v.reorder || (v.lastsSeconds !== null && comes && seconds(comes.arrivesAt) - seconds(now) > v.lastsSeconds);
  const lasts = v.lastsSeconds === null || path ? '' : `, ${v.lastsSeconds >= 10770 ? words.lastsLong : `${words.lastsAbout} ${Math.max(1, Math.round(v.lastsSeconds / 60))} min`}`;
  const capacity = l.capacity - Math.min(l.buns, l.patties) - l.onTheWay.reduce((s, x) => s + Math.max(x.buns, x.patties), 0) >= l.capacity * 0.1;
  return `<div class="storage ${path ? 'red' : short ? 'yellow' : ''}"><span>${path ? `<b>${words.soldOut}</b>` : `${words.storage}: <b>${Burger(n)}</b>${lasts}`}</span>${comes ? `<span class="still-coming">${words.deliveryIn} ${until(now, comes.arrivesAt)}</span>` : ''}${capacity && !car ? `<button class="plus ${v.reorder ? 'now' : ''}" data-supplies>${words.reorder}</button>` : car && !comes ? `<span class="tap-hint">${words.reordersByItself}</span>` : ''}${evening === null ? `<button class="plus" data-last-orders>${words.lastOrders}</button>` : ''}</div>`;
}

export function leadScreen(s: ShiftView | null, now: string, p?: Staff) {
  if (!s) return '';
  if (s.closed) {
    const row = (what: string, value: string) => `<div><dt>${what}</dt><dd>${value}</dd></div>`;
    return `<div class="tab-head"><b>${words.dayIsClosed(s.day)}</b><time>${now}</time></div><div class="day-done"><dl>${row(words.burgersHandedOver, String(s.closed.burgers))}${p?.sales ? row(words.sales, texts.francs(p.sales.sales)) : ''}${row(words.leftForTomorrow, `${Buns(s.closed.buns)}, ${Patties(s.closed.patties)}`)}</dl><button class="plus now" data-next-day>${words.startDay(s.day + 1)}</button></div>`;
  }
  const l = situation(s, now), limit = p?.demand.settings?.backlogSeconds ?? 120;
  const longest = `<span class="longest ${l.guestTooLong ? 'red' : ''}">${words.longestWait} <b>${l.guestWaitSeconds === null ? '–' : duration(l.guestWaitSeconds)}</b></span>`;
  const line = p?.gradient ? curve(p.gradient, s.limits.warnGuestSeconds, longest) : '';
  // If burgers wait for meat while grill and warmer are full, space is missing and not hands. Then the grill glows, not the assembly
  const grillFull = grillLacksSpace(s, p?.demand, now);
  const backlogOf = (n: Station) => p?.demand.stations.find(y => y.station === n)?.backlogSeconds ?? 0, jammedAt = (x: (typeof l.stations)[number]) => (p ? health(p.demand, x.station) === 'bottleneck' : x.bottleneck) && !(grillFull && x.station === 'Assembly');
  const jams = l.stations.filter(jammedAt), firstOf = jams.length > 1 ? [...jams].sort((x, y) => Number(!y.people.length) - Number(!x.people.length) || backlogOf(y.station) - backlogOf(x.station))[0] : null;
  const cards = l.stations.map(x => {
    const b = p?.demand.stations.find(y => y.station === x.station), coming = b?.onTheWay ?? [], many = x.people.length > 3, jammed = jammedAt(x), full = grillFull && x.station === 'Grill';
    const waiting = x.waitingForMaterial ? words.waitingForPattyOrBun(x.waitingForMaterial) : '';
    const bothOf = x.toDo && x.waitingForMaterial ? words.readyToMakeWaitingFor(x.toDo, x.waitingForMaterial) : '';
    const what = !x.people.length ? words.nobodyHere2 : full ? words.ofPlacesTaken(s.limits.pattiesMaximum) : bothOf || (x.toDo ? words.toDoFor(x.toDo, duration(x.oldestSeconds)) : waiting || (x.inProgress ? words.inProgress : words.nothingToDo));
    const backlog = b ? `<div data-explain="backlog" class="backlog ${jammed ? 'red' : b.backlogSeconds > limit / 2 ? 'yellow' : ''}"><i style="width:${Math.min(100, Math.round((b.backlogSeconds / limit) * 50))}%"></i><span>${words.backlog} ${duration(b.backlogSeconds)}</span></div>` : '';
    const freeOnes = x.people.filter(n => !p?.demand.busy.includes(n)).at(-1) ?? x.people.at(-1)!;
    const people = many
      ? `<span class="many ${p?.chosen && x.people.includes(p.chosen) ? 'chosen' : ''}"><button class="name" data-choose="${safe(freeOnes)}">${figures(x.people, 0)}</button><button data-send-home="${safe(x.people.at(-1)!)}" aria-label="${words.releaseSomeone}">×</button></span>`
      : x.people.map(n => `<span class="${p?.chosen === n ? 'chosen' : ''}">${p ? `<button class="name" data-choose="${safe(n)}">${safe(whoName(n))}${p.reservedFor?.has(n) ? ` → ${stationName(p.reservedFor.get(n)!)}` : ''}</button>` : safe(whoName(n))}<button data-send-home="${safe(n)}" aria-label="${words.release(safe(n), safe(whoName(n)))}">×</button></span>`).join('');
    const help = coming.length > 2 ? `<span class="still-coming">${words.comingIn(coming.length)} ${until(now, coming[0].arrivesAt)}</span>` : coming.map(u => `<span class="still-coming">${safe(u.person)} in ${until(now, u.arrivesAt)}</span>`).join('');
    return `<div class="sk ${jammed ? 'bottleneck' : full ? 'lack-of-space' : ''}"><div class="sk-head"><b>${stationName(x.station)}</b></div><p>${jammed ? `<em>${x === firstOf ? words.hereFirst : words.stuck}</em> ` : full ? `<em>${words.full}</em> ` : ''}${what}</p>${backlog}
      <div class="team">${people}${help}</div>
      ${p?.chosen && !x.people.includes(p.chosen) ? `<button class="plus over-here" data-move="${x.station}">${words.moveHere}</button>` : `<button class="plus" data-send="${x.station}">+ Person</button>`}</div>`;
  }).join('');
  return `<div class="tab-head"><button data-tablet="team" class="active">Team</button>${p ? `<button data-tablet="automation">${words.rules}</button>` : ''}<button data-tablet="limits">${words.settings}</button>${p?.sales ? `<span class="sales" title="${words.sinceOpeningWithoutCancelledOrders}">${words.sales} <b>${texts.francs(p.sales.sales)}</b></span>` : ''}<time>${now}</time></div>
    ${line || `<div class="curve">${longest}</div>`}
    ${p ? storageLine(p, now) : ''}
    ${p ? automationLine(p, grillFull ? s.limits.pattiesMaximum : 0) : ''}
    <div class="sks">${cards}</div>`;
}

export const FIELDS: [keyof Limits, () => string, string][] = [
  ['pattiesMaximum', () => words.atMostOnTheGrill, ''],
  ['pattiesInAdvance', () => words.grillInAdvance, ''],
  ['grillSeconds', () => words.grillingTakes, 's'],
  ['keepWarmSeconds', () => words.stayGoodFor, 's'],
  ['bunsMinimum', () => words.refillBelow, ''],
  ['bunsTarget', () => words.refillUpTo, ''],
  ['storageCapacity', () => words.roomForThisManyBuns, ''],
  ['deliverySeconds', () => words.aDeliveryTakes, 's'],
  ['burgerPrice', () => words.aBurgerCosts, 'CHF'],
  ['numberStands', () => words.tables2, ''],
  ['terminals', () => words.orderTerminals, ''],
  ['warnBunsSeconds', () => words.bunsAfter, 's'],
  ['warnGrillSeconds', () => words.grillAfter, 's'],
  ['warnAssemblySeconds', () => words.assemblyAfter, 's'],
  ['warnServiceSeconds', () => words.serviceAfter, 's'],
  ['warnGuestSeconds', () => words.guestWaitsAfter, 's'],
];

const GROUPS: [() => string, (keyof Limits)[]][] = [
  [() => words.patties, ['pattiesMaximum', 'pattiesInAdvance', 'grillSeconds', 'keepWarmSeconds']], [() => words.buns, ['bunsMinimum', 'bunsTarget']], [() => words.storage, ['storageCapacity', 'deliverySeconds']], [() => words.place, ['numberStands', 'terminals', 'burgerPrice']],
  [() => words.warnAt, ['warnGuestSeconds', 'warnBunsSeconds', 'warnGrillSeconds', 'warnAssemblySeconds', 'warnServiceSeconds']],
];

export function limitsScreen(g: Limits, notice = '') {
  return `<div class="tab-head"><button data-tablet="team">Team</button><button data-tablet="automation">${words.rules}</button><button data-tablet="limits" class="active">${words.settings}</button></div>
    <form class="limits">${GROUPS.map(([title, fields]) => `<fieldset><legend>${title()}</legend>${FIELDS.filter(([k]) => fields.includes(k)).map(([k, t, e]) => `<label>${t()}<span><input name="${k}" type="number" min="0" value="${g[k]}" required>${e}</span></label>`).join('')}</fieldset>`).join('')}
    <div class="submit"><button class="plus save" type="submit">${words.save}</button><button type="button" class="standard" data-standard>${words.defaults}</button><span role="status">${safe(notice)}</span></div></form>`;
}

export const AUTOMATION_FIELDS: [Exclude<keyof AutomationSettings, 'mode'>, () => string, string][] = [
  ['backlogSeconds', () => words.getHelpWhenTheBacklog, 's'],
  ['backlogForSeconds', () => words.andHasBeenFor, 's'],
  ['guestSeconds', () => words.orWhenAGuestWaits, 's'],
  ['travelSeconds', () => words.helpTakesThisLongTo, 's'],
  ['idleSeconds', () => words.sendSomebodyHomeAfterIdling, 's'],
  ['staffMaximum', () => words.callThisManyPeopleAt, ''],
];

export function automationScreen(e: AutomationSettings, notice = '') {
  return `<div class="tab-head"><button data-tablet="team">Team</button><button data-tablet="automation" class="active">${words.rules}</button><button data-tablet="limits">${words.settings}</button></div>
    <form class="limits single-column" data-form="automation">${AUTOMATION_FIELDS.map(([k, t, x]) => `<label>${t()}<span><input name="${k}" type="number" min="0" value="${e[k]}" required>${x}</span></label>`).join('')}
    <p class="explained">${words.backlogMeansThisIsHow}</p>
    <div class="submit"><button class="plus save" type="submit">${words.save}</button><button type="button" class="standard" data-standard>${words.defaults}</button><span role="status">${safe(notice)}</span></div></form>`;
}
