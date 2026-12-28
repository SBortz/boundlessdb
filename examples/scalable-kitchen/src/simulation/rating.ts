// A shift on the clock: what is on the card at the end. Except for the people in line, everything comes from the ledger.

import { STATIONS, type KitchenEvent, type Station } from '../domain/events';
import { seconds } from '../domain/time';
import { words } from '../i18n';

export interface Rating {
  start: number;
  end: number;
  /** How long each station was a bottleneck, in seconds. */
  bottleneck: Record<Station, number>;
  /** How long the grill lacked space, not staff. */
  grillSeconds: number;
  /** The automation was on, at least for a while. */
  automatic: boolean;
}
export interface Losses { reversed: number; leftFromTable: number; outOfLine: number; movedOn: number }
/** What is not in the ledger: whoever never ordered has no number. */
export interface Aside { reversed: number; outOfLine: number; movedOn: number; queued: number[]; waiting: number; stillHere: number | null; onTheWay: boolean }
/** Shorter than this, nothing sensible can be said. */
export const RATING_FROM_SECONDS = 600;
/** What you can do right away. */
export type Deed = Station | 'GrillSpot' | 'Supplies';
export interface ShiftSummary {
  served: number;
  /** Of these ordered to take away, and how many had to because no table was free. */
  takenAway: number;
  noTable: number;
  leftFromTable: number;
  outOfLine: number;
  soldOut: number;
  movedOn: number;
  lost: number;
  averageSeconds: number;
  longestSeconds: number;
  /** In line, before they could order. */
  queueSeconds: number;
  staffMin: number;
  thrownAway: number;
  /** 0: too short, or nobody there. */
  stars: number;
  advice: string;
  deed: Deed | null;
  /** What is missing for the next star. */
  next: string;
  /** If the storage does not last for the next shift. */
  storage: string;
}

export function evaluate(w: Rating, until: number, ledger: KitchenEvent[], beside: Aside): ShiftSummary {
  const ordered = new Map<string, number>(), cancelled = new Set<string>(), since = new Map<string, number>(), waiting: number[] = [], done = new Map<string, number>();
  const takesAlong = new Set<string>();
  let takenAway = 0, noTable = 0;
  let leftFromTable = 0, thrownAway = 0, staffSeconds = 0;
  for (const e of ledger) {
    const t = seconds(e.data.at), counts = t >= w.start && t <= until;
    if (t > until) break;
    if (e.type === 'OrderPlaced') { ordered.set(e.data.order, t); if (e.data.takeaway) takesAlong.add(e.data.order); }
    else if (e.type === 'OrderServed' || e.type === 'OrderPickedUp') {
      if (!counts) continue;
      waiting.push(t - ordered.get(e.data.order)!);
      if (e.type === 'OrderPickedUp') { if (takesAlong.has(e.data.order)) takenAway++; else noTable++; }
    }
    else if (e.type === 'OrderCancelled') {
      // What was ready already took no work. What is still being made counts once it is done
      cancelled.add(e.data.order);
      if (counts) { leftFromTable++; thrownAway += done.get(e.data.order) ?? 0; }
    } else if (e.type === 'BurgerFinished') {
      done.set(e.data.order, (done.get(e.data.order) ?? 0) + 1);
      if (counts && cancelled.has(e.data.order)) thrownAway++;
    } else if (e.type === 'PattiesDiscarded') { if (counts) thrownAway += e.data.count; }
    else if (e.type === 'PersonAssigned') since.set(e.data.person, t);
    else if (e.type === 'PersonReleased') { staffSeconds += Math.max(0, t - Math.max(w.start, since.get(e.data.person) ?? t)); since.delete(e.data.person); }
  }
  for (const t of since.values()) staffSeconds += until - Math.max(w.start, t);
  const served = waiting.length, { reversed: soldOut, outOfLine, movedOn } = beside, lost = leftFromTable + outOfLine + soldOut + movedOn;
  const averageSeconds = served ? waiting.reduce((a, b) => a + b, 0) / served : 0, all = lost + served, outflow = averageSeconds > 480 ? 2 : averageSeconds > 300 ? 1 : 0;
  // At most so many groups may be lost for 5, 4, 3 and 2 stars
  const atMost = [0, 0.05, 0.15, 0.3].map(x => Math.floor(x * all)), level = [5, 4, 3, 2][atMost.findIndex(n => lost <= n)] ?? 1, brief = until - w.start < RATING_FROM_SECONDS;
  const stars = !all || brief ? 0 : Math.max(1, level - outflow);
  const next = !stars || stars === 5 ? '' : outflow && level > 1 ? words.forTheNextStarKeep(outflow === 2 ? 8 : 5)
    : words.forTheNextStarLose(level, atMost[4 - level], all);
  // Does the storage not last for as many again?
  const sold = ledger.reduce((n, e) => n + (e.type === 'BurgerOrdered' && seconds(e.data.at) >= w.start ? 1 : 0), 0), short = beside.stillHere !== null && !beside.onTheWay && !brief && beside.stillHere < sold * 0.5;
  const b = { served, takenAway, noTable, leftFromTable, outOfLine, soldOut, movedOn, lost, averageSeconds, longestSeconds: Math.max(0, ...waiting), queueSeconds: beside.queued.reduce((a, x) => a + x, 0) / Math.max(1, beside.queued.length), staffMin: Math.round(staffSeconds / 60), thrownAway, stars, next, storage: short ? words.theStorageOnlyHasEnough(beside.stillHere) : '' };
  const [sentence, deed] = brief ? [words.tooShortForARating, null] as const : advice(b, w, beside);
  return { ...b, advice: sentence, deed };
}

/** One sentence on what helps most next time, and what you can start with right away. */
function advice(b: Omit<ShiftSummary, 'advice' | 'deed'>, w: Rating, beside: Aside): readonly [string, Deed | null] {
  const st = [...STATIONS].sort((x, y) => w.bottleneck[y] - w.bottleneck[x])[0], min = Math.round(w.bottleneck[st] / 60), WHERE = { Buns: words.atTheBuns, Grill: words.atTheGrill, Assembly: words.atAssembly, Service: words.atService }, atTheDoor = b.outOfLine + b.movedOn;
  if (!b.stars) return beside.waiting ? [words.nobodyGotAnythingAlthoughGuests, null] : [words.nobodyWasHereSendA, null];
  if (b.stars === 5) return [words.everybodyIsFullAndNobody, null];
  if (b.soldOut && b.soldOut >= b.leftFromTable + atTheDoor) return [words.theStorageWasEmptyReorder, beside.onTheWay ? null : 'Supplies'];
  // Whoever ordered got their food quickly, but people left all the same: terminals or tables were missing, not hands
  if (atTheDoor > b.leftFromTable && b.averageSeconds <= 300) return [words.theKitchenKeptUpBut, null];
  if (b.noTable > b.served * 0.25 && b.averageSeconds <= 300) return [words.theKitchenKeptUpButThere, null];
  if (w.grillSeconds > 120 && w.grillSeconds > w.bottleneck[st]) return [words.theGrillWasFullMore, 'GrillSpot'];
  if (min >= 2 && w.automatic) return [words.theAutomationDidNotKeep(WHERE[st], min), st];
  if (min >= 2) return [words.itWasStuckLongestFor(WHERE[st], min), st];
  if (b.thrownAway > 3) return [words.pattiesWentToWasteKeep(b.thrownAway), null];
  return [words.almostPerfectWithAFew, null];
}
