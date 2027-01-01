// Where is this order? Works out one sentence and four steps from the boards. The same for the operation and for the 3D view.

import type { KitchenEvent, Limits } from '../domain/events';
import { stillWaiting, type ServiceView, type OrderStatusView, type BunsView, type AssemblyView } from '../domain/boards';
import { duration, seconds } from '../domain/time';
import { words, whoName } from '../i18n';

export interface BoardGaze {
  buns: BunsView | null;
  building: AssemblyView;
  service: ServiceView;
  status: OrderStatusView | null;
  /** After the tap at the counter the boards know nothing more. Who carries it, and whether it has arrived, can only be seen in the room. */
  carriedBy: string | null;
  arrivedAt: number | null;
}
export type Step = 'open' | 'running' | 'done';
export interface State {
  sentence: string;
  /** Toast, grill, make, bring. */
  steps: [Step, Step, Step, Step];
  served: boolean;
}

const GRILL_SPACE = 6;
/** One burger takes this long at the assembly, from reaching out to the bag. */
const ASSEMBLY_SECONDS = 35;
export const belongsTo = (burger: string, order: string) => burger.startsWith(`${order}-`);

export function track(id: string, t: BoardGaze, own: boolean): State | null {
  const s = t.status;
  if (!s) return null;
  if (s.cancelledAt) return { sentence: (min => words.leftAfterMinutesItTook(min))(duration(seconds(s.cancelledAt) - seconds(s.orderedAt))), steps: ['open', 'open', 'open', 'open'], served: false };
  const mine = (b: { burger: string }) => belongsTo(b.burger, id), which = (burger: string) => Number(burger.split('-').at(-1));
  const whom = own ? words.yourBurger : words.aBurgerOf(id), maybe = (nr: number) => (s.total > 1 ? ` (${nr} ${words.of} ${s.total})` : '');
  const waiting = t.building.queue.filter(mine), makes = t.building.inProgress.find(mine), ahead = Math.max(0, t.building.queue.findIndex(mine)), number = (l: { count: number }[]) => l.reduce((n, x) => n + x.count, 0), patties = number(t.building.warmPatties);
  // Buns and patties have no name. They last for the first ones in line, in order
  const toasted = number(t.building.toastedBuns), inTheToaster = number(t.buns?.inTheToaster ?? []);
  const ready = t.service.ready.some(b => b.order === id);

  const served = t.arrivedAt !== null, handedOver = !!s.handedOverAt, built = handedOver || ready;
  const steps: State['steps'] = [
    built || !waiting.length || toasted > ahead ? 'done' : toasted + inTheToaster > ahead ? 'running' : 'open',
    built || !waiting.length || patties > ahead ? 'done' : ahead < GRILL_SPACE ? 'running' : 'open',
    built ? 'done' : makes || s.done ? 'running' : 'open',
    served ? 'done' : handedOver ? 'running' : 'open',
  ];
  const sentence = served ? (min => words.enjoyAfterMinutes(min, s.number))(duration(t.arrivedAt! - seconds(s.orderedAt)))
    : t.carriedBy ? words.takesTo(t.carriedBy, own, id, s.number, whoName(t.carriedBy))
    : handedOver ? words.pleasePickUpIsOn(id)
    : ready ? words.allDone(s.number)
    : makes ? `${whoName(makes.by)} ${words.isMaking(makes.by)} ${whom}${maybe(which(makes.burger))}`
    : ahead > 0 ? words.ahead(ahead)
    : s.done ? words.ofAreDoneTheNext(s.done, s.total)
    : toasted && patties ? words.isNext(own, id)
    : toasted ? words.theBunsAreThereThe : patties ? words.thePattyIsThereThe : inTheToaster ? words.upNextBunsAndPatty : words.theKitchenKnows;
  return { sentence, steps, served };
}

/** About how long it will still take, in seconds. The slowest place counts: hands at the assembly, space on the grill or the buns. */
export function estimate(id: string, t: BoardGaze, g: Limits): number | null {
  if (!t.status || t.arrivedAt !== null) return null;
  if (t.status.handedOverAt) return t.status.number === null ? 5 : 15;
  if (!stillWaiting(t.status)) return null;
  const path = t.status.number === null ? 15 : 30;
  const couriers = Math.max(1, t.service.people.length), ready = t.service.ready.findIndex(b => b.order === id);
  if (ready >= 0) return path + Math.floor(ready / couriers) * 38;
  const last = t.building.queue.map(b => belongsTo(b.burger, id)).lastIndexOf(true);
  // If nobody stands there, nobody knows either
  if (last >= 0 && !t.building.people.length) return null;
  const bring = path + (t.service.ready.length / couriers) * 19;
  if (last < 0) return ASSEMBLY_SECONDS / 2 + bring;
  const beat = Math.max(ASSEMBLY_SECONDS / Math.max(1, t.building.people.length), (g.grillSeconds + 12) / g.pattiesMaximum, 8 / Math.max(1, t.buns?.people.length ?? 1));
  const fry = t.building.warmPatties.reduce((n, x) => n + x.count, 0) > last ? 0 : g.grillSeconds + 12;
  return Math.max(fry, (last + (t.building.inProgress.length ? 0.5 : 0)) * beat) + ASSEMBLY_SECONDS + bring;
}
/** To read, not to check the sums. */
export const roughly = (sec: number) => (sec < 50 ? words.anyMoment : `${words.about} ${Math.max(1, Math.round(sec / 60))} min`);

/** Who worked on this order, one after the other. It is all in the ledger, for buns and patties the way goes through their batch. */
export function involved(id: string, ledger: KitchenEvent[]): string[] {
  const loads = new Set(ledger.flatMap(e => (e.type === 'AssemblyStarted' && e.data.order === id ? [e.data.buns, e.data.patties] : [])));
  const l = ledger.flatMap(e => {
    if (e.type === 'BunsPutInToaster') return loads.has(e.data.buns) ? [e.data.by] : [];
    if (e.type === 'PattiesPutOnGrill' || e.type === 'PattiesTakenOff') return loads.has(e.data.patties) ? [e.data.by] : [];
    if (e.type === 'AssemblyStarted' || e.type === 'OrderHandedOver') return e.data.order === id ? [e.data.by] : [];
    return [];
  });
  return [...new Set(l)];
}
export const list = (l: string[]) => (l.length < 2 ? l.map(whoName).join('') : `${l.slice(0, -1).map(whoName).join(', ')} ${words.and} ${whoName(l.at(-1)!)}`);
