// The automation: reads the read model «StaffDemand» and the clock, and suggests at most one measure.
// It decides nothing behind the ledger's back. The measure runs as an ordinary command, sent by the automation itself or by the shift lead.

import { CALLS_PER_STATION } from './commands';
import type { Station } from './events';
import type { Demand, StorageView, StaffDemandView } from './boards';
import type { Reason } from './messages';
import { seconds } from './time';

export type Measure =
  | { command: 'CallHelp'; data: { person: string; station: Station; reason: Reason } }
  | { command: 'MovePerson'; data: { person: string; station: Station; reason: Reason } }
  | { command: 'ReleasePerson'; data: { person: string; reason: Reason } };

export interface Verdict {
  measure: Measure | null;
  /** When more staff would not help: what the real cause is. */
  hint: Reason | null;
}

/** A change gets this long to take effect before the same station is judged again. */
const REST_SECONDS = 75;
/** With this many tasks at a station, one more person is not enough. */
const PILE = 16;
/** A station has to have slack for this long before it gives somebody away. */
const SLACK_FOR_SECONDS = 45;

export function judge(b: StaffDemandView, now: string, free: string | undefined): Verdict {
  const e = b.settings;
  if (!e) return { measure: null, hint: null };
  const age = (z: string | null) => (z === null ? -1 : seconds(now) - seconds(z));
  const guestLong = age(b.guestWaitingSince) > e.guestSeconds;
  const freeHands = (s: Demand) => [...s.people].reverse().find(p => !b.busy.includes(p));

  /** A whole team standing around: somebody may leave right away, even if another person has only just come. */
  const idleTeam = (s: Demand) => s.people.length > 2 && (s.tasks * s.handlingSeconds) / s.people.length < 8;
  const rests = (s: Demand) => s.lastChange === null || age(s.lastChange) >= REST_SECONDS;

  // If a guest waits too long, only stations count where hands are really missing: enough is ready that somebody could do right now.
  const handsMissing = (s: Demand) => (s.rightNow * s.handlingSeconds) / Math.max(1, s.people.length) > 40;
  // With nobody at the station the whole kitchen stands still. That comes first.
  const empty = b.stations.find(x => !x.people.length && !x.onTheWay.length);
  const jammed = b.stations
    .filter(s => age(s.overLimitSince) >= e.backlogForSeconds || (guestLong && handsMissing(s)))
    // Where nobody is on the way yet comes first. Otherwise the largest pile attracts all the help, and the next station starves
    .sort((x, y) => x.onTheWay.length / Math.max(1, x.people.length) - y.onTheWay.length / Math.max(1, y.people.length) || y.backlogSeconds - x.backlogSeconds);
  // If help is on its way or has only just arrived, wait and see. Only a whole pile of work gets several people at once.
  const withHelp = (x: Demand) => (x.tasks * x.handlingSeconds) / Math.max(1, x.people.length + x.onTheWay.length);
  const s = empty ?? jammed.find(x => (!x.onTheWay.length && rests(x)) || (b.stations.some(y => y !== x && idleTeam(y) && freeHands(y)) && age(x.lastChange) >= 10) || (x.tasks >= PILE && x.onTheWay.length < CALLS_PER_STATION && withHelp(x) > e.backlogSeconds * 1.2));
  if (s) {
    const becauseOfGuest = !empty && guestLong && s.backlogSeconds <= e.backlogSeconds;
    const why: Extract<Reason, { key: 'nobodyThere' | 'backlog' }> = empty
      ? { key: 'nobodyThere', station: s.station }
      : { key: 'backlog', station: s.station, seconds: s.backlogSeconds, ...(becauseOfGuest ? { guestWaits: age(b.guestWaitingSince) } : {}) };
    const team = b.stations.reduce((n, x) => n + x.people.length + x.onTheWay.length, 0), full = team >= e.staffMaximum || !free;
    // If the team is full, people are moved around: a station may also give somebody away if it is still much better off afterwards.
    const withoutOne = (x: Demand) => (x.tasks * x.handlingSeconds) / (x.people.length - 1);
    const giver = b.stations
      .filter(x => x !== s && x.people.length > 1 && (idleTeam(x) || (rests(x) && !x.onTheWay.length)) && freeHands(x))
      .filter(x => (idleTeam(x) && age(x.littleSince) >= 15) || age(x.littleSince) >= SLACK_FOR_SECONDS || (full && (empty || withoutOne(x) < s.backlogSeconds / 2)))
      .sort((x, y) => withoutOne(x) - withoutOne(y) || y.people.length - x.people.length)[0];
    if (giver) {
      return { measure: { command: 'MovePerson', data: { person: freeHands(giver)!, station: s.station, reason: { ...why, from: giver.station, fromIsQuiet: age(giver.littleSince) >= SLACK_FOR_SECONDS } } }, hint: null };
    }
    if (!full) return { measure: { command: 'CallHelp', data: { person: free!, station: s.station, reason: why } }, hint: null };
    return { measure: null, hint: { ...why, teamOf: team } };
  }

  if (!jammed.length) {
    const quiet = b.stations.find(x => x.people.length > 1 && !x.onTheWay.length && (rests(x) || (idleTeam(x) && x.people.length > 5 && age(x.lastChange) >= 20)) && age(x.littleSince) >= e.idleSeconds && freeHands(x));
    // If work is already piling up elsewhere, nobody goes home, they help there
    const grows = quiet && b.stations.filter(x => x !== quiet && x.backlogSeconds > e.backlogSeconds / 2 && handsMissing(x)).sort((x, y) => y.backlogSeconds - x.backlogSeconds)[0];
    if (quiet && grows) {
      if (grows.onTheWay.length || !rests(grows)) return { measure: null, hint: null };
      return { measure: { command: 'MovePerson', data: { person: freeHands(quiet)!, station: grows.station, reason: { key: 'backlog', station: grows.station, seconds: grows.backlogSeconds, from: quiet.station, fromIsQuiet: true } } }, hint: null };
    }
    if (quiet) return { measure: { command: 'ReleasePerson', data: { person: freeHands(quiet)!, reason: { key: 'littleToDo', station: quiet.station, seconds: age(quiet.littleSince) } } }, hint: null };
  }
  return { measure: null, hint: null };
}

// --- Supplies ---

export interface Forecast {
  /** Burgers sold per minute. When the crowd grows, the last three minutes count. */
  perMinute: number;
  /** Until the storage is empty, null as long as nobody buys. */
  lastsSeconds: number | null;
  /** What should be ordered now so that nothing runs out. */
  reorder: { buns: number; patties: number; reason: Reason } | null;
}
/** To be safe: whoever orders at the last minute is sold out when the next bus comes. */
const BUFFER_SECONDS = 240;

export function forecast(l: StorageView | null, now: string): Forecast | null {
  if (!l?.counted) return null;
  const age = l.sold.map(x => ({ min: (seconds(now) - seconds(`${x.minute}:00`)) / 60, burger: x.burger })).filter(x => x.min < 10);
  const sum = (min: number) => age.reduce((n, x) => n + (x.min < min ? x.burger : 0), 0), since = Math.max(3, ...age.map(x => x.min));
  const perMinute = Math.max(sum(10) / since, sum(3) / 3), lasts = (burger: number) => (perMinute ? (burger / perMinute) * 60 : Infinity);
  const comes = l.onTheWay.reduce((n, x) => ({ buns: n.buns + x.buns, patties: n.patties + x.patties }), { buns: 0, patties: 0 });
  const then = l.sellable + Math.min(comes.buns, comes.patties);
  const buns = Math.max(0, l.capacity - l.buns - comes.buns), patties = Math.max(0, l.capacity - l.patties - comes.patties);
  const needed = lasts(then) < l.deliverySeconds + BUFFER_SECONDS || then < l.capacity * 0.15, worthIt = Math.max(buns, patties) >= l.capacity * 0.2;
  const reason: Reason = l.sellable === 0 ? { key: 'stockSoldOut' }
    : perMinute ? { key: 'stockLasts', seconds: Math.round(lasts(then)), deliverySeconds: l.deliverySeconds } : { key: 'stockOnlyFor', count: then };
  return { perMinute, lastsSeconds: perMinute ? Math.round(lasts(l.sellable)) : null, reorder: needed && worthIt ? { buns, patties, reason } : null };
}
