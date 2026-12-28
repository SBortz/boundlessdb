// Where the people in line stand, computed without 3D.
import type { FloorPlan, Place } from './floor-plan';

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** The path of the line, beginning in front. It stays on the pavement: at the kerb it turns and comes back in rows. */
const linePaths = new WeakMap<FloorPlan, Map<number, { w: Place[]; l: number[] }>>();
export function linePath(plan: FloorPlan, terminal: number) {
  let m = linePaths.get(plan);
  if (!m) linePaths.set(plan, (m = new Map()));
  const here = m.get(terminal);
  if (here) return here;
  const edge = Math.max(plan.shelfBoard - 2.7, plan.F + 0.7), w: Place[] = [];
  if (!plan.open) {
    w.push([-5.45, 1.32], [-5.2, 2.3], [-5.2, edge]);
    // Beside the small place the pavement is wide enough for several rows
    const more = edge - 1.1 > plan.F + 1.2;
    let right = true;
    for (let z = edge; w.length < 5 || (more && z > edge - 1.5); z -= 1.1, right = !right) { if (w.length > 3) w.push([w[w.length - 1][0], z]); w.push([right ? plan.R + (more ? 2 : 40) : -4, z]); if (!more) break; }
  } else {
    // Every terminal has its strip, the line goes back and forth in it
    const o = plan.terminals[terminal - 1] ?? plan.terminals[0], n = plan.terminals[1], b = Math.min(0.9, (n ? Math.abs(n.x - plan.terminals[0].x) : 2.7) / 3), top = o.z + 2.4;
    w.push([o.x, o.z + 0.95], [o.x, edge]);
    [1, 2, 1.5, 0.5, 0.25, 1.25, 1.75].forEach((q, i) => { const [from, until] = i % 2 ? [top + i * 0.08, edge - i * 0.08] : [edge - i * 0.08, top + i * 0.08]; w.push([o.x + q * b, from], [o.x + q * b, until]); });
  }
  const l = [0];
  for (let i = 1; i < w.length; i++) l.push(l[i - 1] + Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]));
  const fresh = { w, l };
  m.set(terminal, fresh);
  return fresh;
}
/** Place and direction at p, 0 is in front. */
export function placeInLine(plan: FloorPlan, terminal: number, p: number): [number, number, number] {
  const { w, l } = linePath(plan, terminal), s = Math.min(l[l.length - 1] - 0.01, p * 0.98);
  let i = 1;
  while (i < l.length - 1 && l[i] <= s) i++;
  const k = (s - l[i - 1]) / Math.max(1e-6, l[i] - l[i - 1]), [a, b] = [w[i - 1], w[i]], path = p > 1 ? Math.sin(p * 2.3 + terminal) * 0.1 : 0;
  return [mix(a[0], b[0], k) + path, mix(a[1], b[1], k) + path * 0.5, Math.atan2(a[0] - b[0], a[1] - b[1])];
}

/** The pickup counter: in front of the house in the small place, otherwise on the right, because the terminals are in front. */
export const pickupCounter = (plan: FloorPlan) => ({ x: plan.open ? plan.R + 1.6 : plan.R - 3, z: plan.F + 0.75 });
/** Where people wait for a bag or a table: in front of it, in rows to the right, never in the way of the line. */
export function waitingSpot(plan: FloorPlan, nr: number): Place {
  const o = pickupCounter(plan), from = plan.F + 2, until = Math.max(plan.shelfBoard - 2.7, plan.F + 0.7) - (plan.open ? 0.4 : 2), rows = Math.max(1, Math.floor((until - from) / 1.25) + 1);
  return [o.x - 1 + Math.floor(nr / rows) * 1.35 + (nr % rows % 2) * 0.4, from + (nr % rows) * 1.25];
}
