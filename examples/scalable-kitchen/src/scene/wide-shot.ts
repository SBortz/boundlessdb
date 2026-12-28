// The shot in which everything can be seen at once: street, line, tables, kitchen, storage. From far away with a long focal length, so that front
// and back are about equally large. Works out its frame from the floor plan, so that it fits at every size.
import { LEFT, type FloorPlan } from './floor-plan';

type V = [number, number, number];
export interface Frame {
  /** So much of the picture is covered, for each edge from 0 to 1. */
  bottom?: number; top?: number; left?: number;
  tilt?: number; rotation?: number; fov?: number; street?: number; aspect?: number;
  /** In portrait format every metre counts, there the storage may stick out. */
  withoutStorage?: boolean;
}

export function wideShot(p: FloorPlan, o: Frame = {}): { from: V; to: V; focalLength: number; iris: number } {
  const { tilt = 32, rotation = -8, fov = 16, bottom = 0.25, top: head = 0.025, left: side = 0, aspect = 16 / 9 } = o, street = o.street ?? (p.plant ? 15 : 9.5);
  const r = Math.PI / 180, a = tilt * r, w = rotation * r;
  const before = [-Math.sin(w) * Math.cos(a), -Math.sin(a), -Math.cos(w) * Math.cos(a)], right = [Math.cos(w), 0, -Math.sin(w)];
  const top = [right[1] * before[2] - right[2] * before[1], right[2] * before[0] - right[0] * before[2], right[0] * before[1] - right[1] * before[0]];
  const behind = p.plant ? -40 : p.H, storage = o.withoutStorage ? 0.5 : p.plant ? 15 : 7.6, corners: number[][] = [];
  for (const x of [LEFT - 0.4, p.R + storage]) for (const [z, h] of [[behind, p.plant ? 6.5 : Math.max(5.2, p.sign.y + 0.77 * p.sign.dims)], [p.F + street, 0]]) for (const y of [0, h]) corners.push([x, y, z]);
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], th = Math.tan((fov / 2) * r), tb = th * aspect;
  const xTarget = [-0.97 + 2 * side, 0.97], yTarget = [-0.98 + 2 * bottom, 1 - 2 * head];
  let target = [(LEFT + p.R + storage) / 2, 0, (behind + p.F + street) / 2], wide = 60;
  // A few rounds: so far away that everything fits, and shifted so that it sits in the free part of the picture
  for (let i = 0; i < 40; i++) {
    const from = target.map((q, k) => q - before[k] * wide), n = corners.map(e => { const d = e.map((q, k) => q - from[k]), t = dot(d, before); return [dot(d, right) / (t * tb), dot(d, top) / (t * th)]; });
    const [l, re, u, whether] = [Math.min(...n.map(q => q[0])), Math.max(...n.map(q => q[0])), Math.min(...n.map(q => q[1])), Math.max(...n.map(q => q[1]))];
    wide *= 1 + 0.6 * (Math.max((re - l) / (xTarget[1] - xTarget[0]), (whether - u) / (yTarget[1] - yTarget[0])) - 1);
    const dx = (l + re) / 2 - (xTarget[0] + xTarget[1]) / 2, dy = (u + whether) / 2 - (yTarget[0] + yTarget[1]) / 2;
    target = target.map((q, k) => q + right[k] * dx * wide * tb * 0.7 + top[k] * dy * wide * th * 0.7);
  }
  return { from: target.map((q, k) => q - before[k] * wide) as V, to: target as V, focalLength: fov, iris: wide * 0.0006 };
}
