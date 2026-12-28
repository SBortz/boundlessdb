// The bus stop in front of the house, computed without 3D: who stands and drives where and when. Nobody drives through anybody else, test/street.test.ts checks it.
import type { Motion } from './motion';
import { LEFT, type FloorPlan } from './floor-plan';

const soft = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const ROLLS = 10;
/** Roll up, stand, drive off: place in x. Comes from the right and leaves to the left. */
export function rolls(x: number, arrivedAt: number, from: number, t: number): number | null {
  if (t < arrivedAt - ROLLS || t > from + 12) return null;
  return x + 110 * (1 - soft(arrivedAt - ROLLS, arrivedAt, t)) ** 1.6 - 95 * soft(from, from + 12, t) ** 1.8;
}
/** They drive in the outer lane and stop at the kerb. Before and after that a vehicle pulls in and out. */
const EDGE = 2.1, LANE = 5.5;
export function lane(x: number, stop: number, shelfBoard: number, outside = true): { z: number; spin: number } {
  const z = (x: number) => shelfBoard + EDGE + (outside || x < stop ? LANE - EDGE : 0) * soft(0.5, 9, Math.abs(x - stop));
  return { z: z(x), spin: -Math.atan(z(x + 0.5) - z(x - 0.5)) };
}
export const UNLOADING = 44;
const BUS_STANDS = 62, BUS_GAP = 11.5;
export interface Ride { arrivedAt: number; from: number; row: number }

/** Middle of the storage. It is to the right of the house, the van stops in front of it. */
export const storagePlace = (p: FloorPlan) => { const k = p.plant ? 2.2 : 1; return { x: p.R + 1.4 + 3.2 * k, z: p.plant ? -2 : -1.6, k }; };
/** The stop begins at the entrance and grows to the right. In front of the storage there is room for the van. */
export function poseOf(p: FloorPlan, row: number) {
  const storage = storagePlace(p).x;
  let x = LEFT + 9;
  for (;; x += BUS_GAP) { if (Math.abs(x - storage) < 13.2) x = storage + 13.2; if (!row--) return x; }
}
/** Whoever is still standing has the next one behind them. Only when the stop is empty somebody drives to the very front again. */
export function planNext(a: Motion['a'], f: Ride[]) {
  const arrivedAt = a.busStop ?? (a.buses ?? []).map(t => t + 6);
  if (f.length > arrivedAt.length || (f.length && f[f.length - 1].arrivedAt !== arrivedAt[f.length - 1])) f.length = 0;
  while (f.length < arrivedAt.length) {
    const h = arrivedAt[f.length], ahead = f.filter(b => b.from + 6 > h).map(b => b.row);
    f.push({ arrivedAt: h, from: h + BUS_STANDS, row: ahead.length ? Math.max(...ahead) + 1 : 0 });
  }
}
/** The van only leaves when no bus is rolling in the lane beside it. */
export function vanDeparture(here: number, schedule: Ride[]) {
  let from = here + UNLOADING + 4;
  // After every shift once more from the start: the next bus could be in the way now
  for (let free = false; !free; ) { free = true; for (const b of schedule) for (const [start, end] of [[b.arrivedAt - ROLLS, b.arrivedAt], [b.from, b.from + 12]]) if (from + 10 > start && from < end) { from = end + 0.5; free = false; } }
  return from;
}
