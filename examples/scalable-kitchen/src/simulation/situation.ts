// How serious is it? Works out from the shift overview and the clock what the shift lead should see.

import type { Station } from '../domain/events';
import type { OrderStatusView, StaffDemandView, ShiftView } from '../domain/boards';
import { seconds } from '../domain/time';

export interface Situation {
  station: Station;
  people: string[];
  toDo: number;
  oldestSeconds: number;
  inProgress: number;
  waitingForMaterial: number;
  bottleneck: boolean;
}

export function situation(sight: ShiftView, now: string): { stations: Situation[]; guestWaitSeconds: number | null; guestTooLong: boolean } {
  const g = sight.limits;
  const stillGood = sight.warmPattiesUntil.filter(until => now <= until).length;
  const stations = sight.stations.map(s => {
    let due = s.tasksDueFrom.filter(from => from <= now);
    // Only the clock knows which patties are too old: without warm meat the assembly can do nothing.
    if (s.station === 'Assembly') due = due.slice(0, stillGood);
    const oldestSeconds = due.length ? seconds(now) - seconds(due[0]) : 0;
    return {
      station: s.station, people: s.people, toDo: due.length, oldestSeconds, inProgress: s.inProgress,
      waitingForMaterial: s.waitingForMaterial, bottleneck: oldestSeconds > g[`warn${s.station}Seconds`],
    };
  });
  const since = sight.oldestOpenOrderSince;
  const guestWaitSeconds = since ? seconds(now) - seconds(since) : null;
  return { stations, guestWaitSeconds, guestTooLong: (guestWaitSeconds ?? 0) > g.warnGuestSeconds };
}

/** By whole minutes of the clock, or the values would drift although nothing is handed over any more. How long guests had to wait in each of the last minutes, the latest one last. null: nothing was served then. */
export function waitTimes(orders: OrderStatusView[], now: number, minutes = 20): (number | null)[] {
  const sum = Array<number>(minutes).fill(0), number = Array<number>(minutes).fill(0);
  for (const b of orders) {
    if (!b.handedOverAt) continue;
    const at = seconds(b.handedOverAt), i = minutes - 1 - (Math.floor((now - 1) / 60) - Math.floor(at / 60));
    if (i < 0 || i >= minutes) continue;
    sum[i] += at - seconds(b.orderedAt);
    number[i]++;
  }
  return sum.map((s, i) => (number[i] ? s / number[i] : null));
}

/** Grill and warmer are full, and the assembly waits for meat: space is missing there, not staff. */
export function grillLacksSpace(s: ShiftView, b: StaffDemandView | undefined, now: string): boolean {
  const building = situation(s, now).stations.find(x => x.station === 'Assembly')!, withoutBun = b?.stations.find(x => x.station === 'Buns')?.tasks ?? 0;
  return s.grillLimitReached && building.waitingForMaterial - withoutBun >= 2 && !building.bottleneck;
}
/** How a station is doing, one rule for all displays: flags, bar, small and large tablet. */
export function health(b: StaffDemandView, station: Station): 'running' | 'tight' | 'bottleneck' {
  const s = b.stations.find(x => x.station === station)!, backlog = s.backlogSeconds / (b.settings?.backlogSeconds ?? 120);
  return !s.people.length || backlog > 1 ? 'bottleneck' : backlog > 0.5 ? 'tight' : 'running';
}
