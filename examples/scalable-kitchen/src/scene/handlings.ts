// What the hands do. Every handling runs from 0 to 1 and says where the hands reach and what they carry.
// Because everything depends only on the progress, it is right at any speed, in time lapse and backwards.
import * as T from 'three';
import type { Pose } from './figures';
import type { Block } from './floor-plan';
import { BEHIND } from './floor-plan';
import type { Swarm } from './swarm';

export interface Things {
  bun: Swarm; patty: Swarm; bag: Swarm; metal: Swarm; embers: Swarm; spatula: Swarm; cloth: Swarm; paper: Swarm;
  bottom: Swarm; cheese: Swarm; lettuce: Swarm; tomato: Swarm; lid: Swarm;
}
type P = T.Vector3;
const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
const soft = (x: number) => { const y = Math.min(1, Math.max(0, x)); return y * y * (3 - 2 * y); };
/** From a to b in a small arc. */
const arc = (a: P, b: P, q: number, high = 0.16) => { const k = soft(q), v = a.clone().lerp(b, k); v.y += Math.sin(k * Math.PI) * high; return v; };
/** Path through points with times. */
function path(p: number, l: [number, P][], high = 0.14): P {
  if (p <= l[0][0]) return l[0][1].clone();
  for (let i = 1; i < l.length; i++) if (p <= l[i][0]) return arc(l[i - 1][1], l[i][1], (p - l[i - 1][0]) / (l[i][0] - l[i - 1][0]), l[i][1].distanceTo(l[i - 1][1]) < 0.02 ? 0 : high);
  return l.at(-1)![1].clone();
}
export const RAW = new T.Color('#e0857c'), COOKED = new T.Color('#6b3b22');

/** Fixed places on the worktops, measured from the middle of the block. */
export const TOP = 0.935;
const behind = (b: Block) => b.z + BEHIND + 0.42;
export const toaster = (b: Block) => V(b.x + 0.78, 1.2, behind(b));
const crate = (b: Block) => V(b.x - 1.02, TOP + 0.13, behind(b) + 0.1);
/** First the middle of the plate, then outwards. */
const ROUND_ROBIN = [7, 8, 12, 6, 13, 11, 2, 3, 1, 9, 5, 14, 10, 4, 0];
export const grillField = (b: Block, q: number) => { const f = ROUND_ROBIN[q % 15]; return V(b.x - 0.82 + (f % 5) * 0.2, 1.003, behind(b) - 0.19 + Math.floor(f / 5) * 0.2); };
export const warmField = (b: Block, q: number) => V(b.x + 0.34 + (q % 4) * 0.2, 0.985 + Math.floor(q / 8) * 0.036, behind(b) - 0.1 + (Math.floor(q / 4) % 2) * 0.22);

export interface Doing { pose: Pose; before: number; /** Step to the side, so that the hands can reach it. */ since?: number; /** On tiptoe, in metres. */ high?: number }
/** One step over and back again. */
const step = (p: number, from: number, there: number, leave: number, back: number) => soft((p - from) / (there - from)) * (1 - soft((p - leave) / (back - leave)));
/** How close somebody steps to the worktop to reach for something. */
const CLOSE = 0.36;

export function toasts(p: number, b: Block, x: number, d: Things): Doing {
  const metal = V(b.x - 0.35 + Math.min(0.3, Math.max(-0.3, x - b.x)), TOP + 0.1, behind(b) + 0.12), slot = toaster(b), lever = V(b.x + 1.06, 1.12, behind(b) + 0.16), done = V(b.x + 1.02, TOP + 0.04, behind(b) + 0.3);
  const hand = path(p, [[0, V(x + 0.2, 1.0, behind(b) + 0.55)], [0.12, metal], [0.3, slot.clone().add(V(0, 0.12, 0))], [0.38, lever], [0.44, lever.clone().add(V(0, -0.1, 0))], [0.55, V(x + 0.25, 1.0, behind(b) + 0.5)], [0.76, V(x + 0.25, 1.0, behind(b) + 0.5)], [0.84, slot.clone().add(V(0, 0.2, 0))], [0.95, done], [1, V(x + 0.2, 1.0, behind(b) + 0.55)]]);
  if (p > 0.12 && p < 0.33) d.bun.putAt(hand.x, hand.y - 0.05, hand.z, 0.4, 0.95);
  else if (p >= 0.33 && p < 0.84) {
    const bottom = soft((p - 0.4) / 0.05), high = p > 0.77 ? Math.sin(Math.min(1, (p - 0.77) / 0.05) * Math.PI) * 0.1 + 0.08 : 0;
    d.bun.putAt(slot.x, slot.y + 0.02 - bottom * 0.1 + high, slot.z, 0.4, 0.95);
    if (p > 0.44 && p < 0.77) d.embers.putAt(slot.x, 1.232, slot.z);
  } else if (p >= 0.84) d.bun.putAt(...(p < 0.95 ? [hand.x, hand.y - 0.05, hand.z] : [done.x, TOP, done.z]) as [number, number, number], 0.4, 0.95);
  const looks = p > 0.55 && p < 0.77;
  return { before: CLOSE, since: Math.max(0, b.x + 0.5 - x) * step(p, 0.1, 0.28, 0.93, 1), pose: { targetR: hand, armL: looks ? -0.2 : -0.55, nod: looks ? 0.3 : 0.24, before: looks ? 0.05 : 0.14 } };
}

/** Buns in and the lever down. After that it toasts by itself. */
export const putsIn = (p: number, b: Block, x: number, d: Things): Doing => toasts(p * 0.55, b, x, d);
/** The toaster works even if nobody stands in front of it. */
export function toasterRunning(b: Block, count: number, d: Things) {
  const o = toaster(b);
  d.embers.putAt(o.x, 1.232, o.z);
  for (let i = 0; i < Math.min(2, count); i++) d.bun.putAt(o.x + (i - 0.5) * 0.09, o.y - 0.08, o.z, 0.4, 0.95);
}

export function putsOn(p: number, b: Block, x: number, field: number, d: Things): Doing {
  const target = grillField(b, field), hand = path(p, [[0, V(b.x - 0.6, 1.05, behind(b) + 0.5)], [0.3, crate(b)], [0.78, target.clone().add(V(0, 0.06, 0))], [1, V(b.x - 0.5, 1.1, behind(b) + 0.5)]]);
  if (p > 0.28 && p < 0.82) d.patty.putAt(hand.x, hand.y - 0.04, hand.z, 0, 1.02, RAW);
  else if (p >= 0.82) d.patty.putAt(target.x, target.y, target.z, 0, 1.02, RAW);
  return { before: CLOSE, since: (b.x - 0.55 - x) * step(p, 0, 0.25, 0.8, 1), pose: { targetR: hand, armL: -0.5, nod: 0.3, before: 0.16 } };
}
/** With the spatula in hand: do nothing, flip, take off. */
export function withSpatula(target: P, d: Things, tilt = 0): Pose {
  const spin = new T.Quaternion().setFromEuler(new T.Euler(tilt, 0, 0)), grip = V(0, 0.15, 0.34).applyQuaternion(spin).add(target);
  d.spatula.put(new T.Matrix4().compose(target, spin, V(1, 1, 1)));
  return { targetR: grip, armL: -0.35, nod: 0.28, before: 0.14 };
}
export function takesOff(p: number, b: Block, x: number, from: P, to: P, d: Things): Doing {
  const s = path(p, [[0, from.clone().add(V(0, 0.12, 0.3))], [0.28, from], [0.4, from.clone().add(V(0, 0.08, 0))], [0.85, to.clone().add(V(0, 0.05, 0))], [1, to.clone().add(V(0, 0.1, 0.3))]], 0.1);
  if (p > 0.28 && p < 0.88) d.patty.putAt(s.x, s.y + 0.012, s.z, 0, 1, COOKED);
  else if (p <= 0.28) d.patty.putAt(from.x, from.y, from.z, 0, 1.02, COOKED);
  else d.patty.putAt(to.x, to.y, to.z, 0, 0.92, COOKED);
  return { before: CLOSE, since: (b.x + 0.05 - x) * step(p, 0, 0.2, 0.85, 1), pose: withSpatula(s, d) };
}
export function throwsAway(p: number, b: Block, x: number, from: P, d: Things): Doing {
  const bin = V(b.x + 1.3, 0.62, behind(b) + 0.62), s = path(p, [[0, from.clone().add(V(0, 0.1, 0.3))], [0.3, from], [0.75, bin.clone().add(V(0, 0.35, 0))], [1, V(b.x + 0.6, 1.1, behind(b) + 0.5)]]);
  if (p > 0.3 && p < 0.75) d.patty.putAt(s.x, s.y + 0.01, s.z, 0, 0.92, COOKED);
  else if (p >= 0.75 && p < 0.9) d.patty.putAt(bin.x, bin.y + 0.35 - soft((p - 0.75) / 0.15) * 0.4, bin.z, p * 9, 0.92, COOKED);
  return { before: CLOSE, since: (b.x + 0.7 - x) * step(p, 0, 0.3, 0.8, 1), pose: withSpatula(s, d) };
}

/** Ingredients at the back in their bowls, from left to right above the spot. */
const PARTS = [
  { name: 'patty', from: 0.08, dx: -0.42, y: 0.047 }, { name: 'cheese', from: 0.24, dx: -0.2, y: 0.083 }, { name: 'lettuce', from: 0.38, dx: 0.06, y: 0.094 }, { name: 'tomato', from: 0.52, dx: 0.3, y: 0.108 }, { name: 'lid', from: 0.66, dx: 0.46, y: 0.12 },
] as const;
/** The burger is made layer by layer, then it is wrapped and pushed on. */
export function makes(p: number, b: Block, x: number, d: Things): Doing {
  const capacity = V(x, TOP, behind(b) + 0.2), shell = behind(b) - 0.22, DURATION = 0.13;
  const put = (name: (typeof PARTS)[number]['name'], q: P, spin = 0) => { if (name === 'patty') d.patty.putAt(q.x, q.y, q.z, spin, 1.2, COOKED); else d[name].putAt(q.x, q.y, q.z, spin, 1.08); };
  const pushes = soft((p - 0.93) / 0.07), at = capacity.clone().add(V(pushes * 0.34, 0, 0));
  let hand = null as P | null, side = 'R' as 'R' | 'L';
  if (p < 0.84) {
    d.bottom.putAt(capacity.x, capacity.y, capacity.z, 0, 1.08);
    PARTS.forEach((t, i) => {
      const q = (p - t.from) / DURATION, here = capacity.clone().add(V(0, t.y * 1.08, 0));
      if (q >= 1) return put(t.name, here, i);
      if (q <= -0.35) return;
      // First reach there, then carry it here
      const pick = V(x + t.dx, TOP + 0.16, shell), h = q < 0 ? arc(capacity.clone().add(V(0, 0.2, 0.1)), pick, (q + 0.35) / 0.35, 0.05) : arc(pick, here.clone().add(V(0, 0.05, 0)), q, 0.1);
      hand = h.clone().add(V(0, 0.05, 0.02)); side = t.dx < 0 ? 'L' : 'R';
      if (q > 0) put(t.name, h, i);
    });
  } else {
    // Paper around it, folded twice
    const on = soft((p - 0.84) / 0.07);
    d.paper.putAt(at.x, at.y, at.z, 0, 0.75 + on * 0.35);
    hand = at.clone().add(V(0.12 * (1 - on * 0.6), 0.14, 0.04));
  }
  const calm = capacity.clone().add(V(0, 0.1, 0.06)), both = p >= 0.84;
  const L = both ? at.clone().add(V(-0.12, 0.13, 0.04)) : side === 'L' && hand ? hand : calm.clone().add(V(-0.13, 0, 0)), R = both ? hand! : side === 'R' && hand ? hand : calm.clone().add(V(0.13, 0, 0));
  return { before: CLOSE, pose: { targetL: L, targetR: R, nod: 0.34, before: 0.18 } };
}
export function begins(p: number, b: Block, x: number, d: Things): Doing {
  const capacity = V(x, TOP, behind(b) + 0.2), pick = V(b.x - (b.large ? 2.6 : 1.5), TOP + 0.05, behind(b)), close = V(Math.max(pick.x, x - 0.7), pick.y, pick.z), h = path(p, [[0, capacity.clone().add(V(0.1, 0.12, 0.1))], [0.4, close], [1, capacity.clone().add(V(0, 0.06, 0))]]);
  if (p > 0.4) d.bottom.putAt(h.x, h.y - 0.05, h.z, 0, 1.08);
  return { before: CLOSE, pose: { targetL: h, armR: -0.6, nod: 0.28, before: 0.16 } };
}
export function takesBag(p: number, b: Block, x: number, putAt: (x: number, y: number, z: number) => void): Doing {
  const shelf = V(b.x + Math.min(0.7, Math.max(-0.7, x - b.x)), TOP + 0.14, behind(b) + 0.05), h = path(p, [[0, V(x, 1.05, behind(b) + 0.55)], [0.45, shelf], [1, V(x, 1.02, behind(b) + 0.62)]]);
  if (p > 0.45) putAt(h.x, h.y - 0.14, h.z);
  return { before: CLOSE, pose: { targetL: h.clone().add(V(-0.11, 0, 0)), targetR: h.clone().add(V(0.11, 0, 0)), nod: 0.2, before: 0.12 } };
}
/** Whoever has nothing to do wipes, looks at the screen or just stands there. */
export function rests(beat: number, kind: number, b: Block, x: number, station: string, d: Things): Doing {
  const what = Math.floor(beat / 6 + kind * 1.7) % 3, u = (beat / 6 + kind * 1.7) % 1;
  if (station === 'Grill' && what !== 1) return { before: 0.3, pose: withSpatula(V(b.x - 0.1 + Math.sin(beat * 0.8 + kind) * 0.12, 1.06, behind(b) + 0.32), d) };
  if (what === 0 && station !== 'Service') {
    const h = V(x + Math.sin(beat * 3.4) * 0.24, TOP + 0.02, behind(b) + 0.3 + Math.cos(beat * 1.7) * 0.05);
    d.cloth.putAt(h.x, TOP, h.z, beat * 0.4);
    return { before: 0.3, pose: { targetR: h.clone().add(V(0, 0.05, 0)), armL: -0.3, nod: 0.22, before: 0.1 } };
  }
  if (what === 1) return { before: 0, pose: { armL: -0.15, armR: -0.15, nod: -0.3 * soft(Math.sin(u * Math.PI) * 2) } };
  return { before: 0, pose: { armL: -0.75, armR: -0.75, nod: 0.02 } };
}
