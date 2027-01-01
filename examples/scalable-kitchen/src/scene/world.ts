// The 3D world of the restaurant. setWorld(t) builds the moment t from the recording alone.
import * as T from 'three';
import type { Station } from '../domain/events';
import { pickupCounter, placeInLine, waitingSpot } from './line';
import { forecast } from '../domain/automation';
import { time } from '../domain/time';
import { TO_COUNTER_SECONDS } from '../simulation/staging';
import { waitTimes } from '../simulation/situation';
import { serviceScreen, bunsScreen, guestScreen, grillScreen, leadScreen, statusScreen, assemblyScreen, type NumberChoice } from '../ui/screens';
import type { Motion, Group, Handling } from './motion';
import { Builder, canvas, glows, MATT, isFabric, fabric } from './construction';
import { Figure, LEAD, type Pose } from './figures';
import { WORK_LINE, between, GAIT, floorPlan, BEHIND, LEFT, capacity, type Block, type FloorPlan, type Place } from './floor-plan';
import { withLamps, setLamps } from './light';
import { Site, sky, Furniture, Room, Surroundings } from './room';
import { Screen } from './screens-3d';
import { Sticker } from './stickers';
import { Swarm } from './swarm';
import { makes, begins, COOKED, grillField, putsOn, putsIn, toasterRunning, withSpatula, takesOff, takesBag, RAW, rests, warmField, throwsAway, type Things, type Doing } from './handlings';
import { Kerb } from './street';
import { G_METAL, G_BUN, G_BURGER, G_LID, G_EMBERS, G_CHEESE, G_PAPER, G_PATTY, G_LETTUCE, G_PLATE, G_TOMATO, G_CLOTH, G_BAG, G_BOTTOM, G_SPATULA, monitor, tablet, terminal } from './goods';

export const world = new T.Scene();
export const room = new Room();
const surroundings = new Surroundings(), site = new Site();
world.add(room, surroundings, site, sky());
site.fresh = m => { if (isFabric(m)) withLamps(m); else remember(m, 0.16); };

/** Values set from outside. */
export const situation = {
  /** Seconds of real time since a moment of the evening, negative: not yet. */
  since: (() => 99) as (u: number) => number,
  /** Beat for movements that repeat. Runs at normal speed in time lapse too. */
  beat: 0,
  /** 1: the shift lead holds the tablet up to the camera. */
  tabletClose: 0,
  light: 1,
  skyLight: 1,
  /** From high above the lampshades look like hats on the guests. Then they are left out, the light stays. */
  withoutScreens: false,
  /** Place of the camera, and from which distance figures are drawn more coarsely. */
  eye: new T.Vector3(0, 5, 15),
  coarseFrom: 14,
};
/** How exactly something is drawn at this distance. */
const level = (wide: number): 0 | 1 | 2 => (wide <= situation.coarseFrom ? 0 : wide < 45 ? 1 : 2);
/** Counts the frames. In the wide shot, seated people only move in every sixth one, in turn. */
let frameNo = 0;
/** Where table lamps and kitchen lamps are lit right now. */
export let lamps: T.Vector3[] = [];
export let ceilingLamps: T.Vector3[] = [];
let A: Motion;
export function setMotion(a: Motion) { A = a; }

/** The floor plan at this moment, and during a rebuild: from which one to which, and how far. */
export let plan: FloorPlan = floorPlan(4, 1);
const rebuild = { old: plan, fresh: plan, k: 1, since: 99 };
export function replan(t: number): FloorPlan {
  let p: FloorPlan | undefined;
  const beginning = floorPlan(4, 1);
  Object.assign(rebuild, { old: beginning, fresh: beginning, k: 1, since: 99 });
  for (const x of A.tableCount) {
    if (x.t > t) break;
    const z = floorPlan(x.n, x.terminals);
    if (!p) { p = rebuild.old = rebuild.fresh = z; continue; }
    if (z === rebuild.fresh) continue;
    const s = situation.since(x.t);
    [rebuild.old, rebuild.fresh, rebuild.k, rebuild.since] = [rebuild.fresh, z, sm(0, 2.6, s), s];
    p = between(p, z, rebuild.k);
  }
  return p ?? beginning;
}
/** Where table number nr is. A table that was removed stays at the edge until its guests have left. */
export const tablePlace = (nr: number): Place => plan.tables[nr - 1] ?? [plan.R + 1.4, 2 + (nr % 5) * 2];

// --- Supplies that are handed out anew for every frame ---
const thing = (g: T.BufferGeometry, colourful = false, far?: T.BufferGeometry) => new Swarm(world, g, MATT, 24, colourful, true, far);
/** In the wide shot a burger is three pixels large, it needs no sesame there. */
const lump = (f: string, r: number, h: number) => new Builder().shape(new T.CylinderGeometry(r * 0.8, r, h, 7), f, 0, h / 2, 0).geo();
const vBun = thing(G_BUN, false, lump('#e2a457', 0.11, 0.1)), vPatty = thing(G_PATTY, true), vBurger = thing(G_BURGER, false, lump('#d99a4e', 0.12, 0.13)), vBag = thing(G_BAG), vPlate = thing(G_PLATE), vMetal = thing(G_METAL);
const things: Things = {
  bun: vBun, patty: vPatty, bag: vBag, metal: vMetal, embers: new Swarm(world, G_EMBERS, glows('#ff7a2c', 2.2), 8), spatula: thing(G_SPATULA), cloth: thing(G_CLOTH), paper: thing(G_PAPER),
  bottom: thing(G_BOTTOM), cheese: thing(G_CHEESE), lettuce: thing(G_LETTUCE), tomato: thing(G_TOMATO), lid: thing(G_LID),
};
const sticker = new Sticker(world);
/** A bag with its number on it, front and back. */
const bag = (nr: string, x: number, y: number, z: number, r = 0, dims = 1) => { vBag.putAt(x, y, z, r, dims); sticker.putAt(nr, x, y, z, r, dims); };
const street = new Kerb(world);
const furniture = new Furniture(world);
const M_DOUBLE = MATT.clone(); M_DOUBLE.side = T.DoubleSide;
const bulb = glows('#ffd79a', 7), tube = glows('#fff1d6', 4);
const vScreen = new Swarm(world, (() => { const b = new Builder(); b.shape(new T.CylinderGeometry(0.05, 0.25, 0.2, 32, 1, true), '#c8452f', 0, 0, 0).shape(new T.SphereGeometry(0.052, 16, 10), '#c8452f', 0, 0.1, 0).shape(new T.CylinderGeometry(0.006, 0.006, 1.7, 6), '#1d2226', 0, 0.95, 0); return b.geo(); })(), M_DOUBLE, 24);
const vBulb = new Swarm(world, new T.SphereGeometry(0.075, 16, 12).translate(0, -0.05, 0), bulb, 24);
const vTube = new Swarm(world, new Builder().crate(1.5, 0.05, 0.12, '#ffffff', 0, 0, 0, 0.02).geo(), tube, 8);
const vHolder = new Swarm(world, new Builder().crate(1.6, 0.06, 0.2, '#e8e2d6', 0, 0.05, 0, 0.02).crate(0.03, 0.03, 1.25, '#e8e2d6', 0, 0.1, -0.63).geo(), MATT, 8);

/** Small numbers on the tables, the same as on the stands, so that you can find «Number 12». All in one picture, every table shows its field. */
const numbers = (() => {
  const image = canvas(2048, 2048, c => {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 38px "Noto Sans",sans-serif';
    for (let i = 0; i < 625; i++) { const x = (i % 25) * 81.92 + 41, y = Math.floor(i / 25) * 81.92 + 41; c.fillStyle = '#f6efe0'; c.fillRect(x - 41, y - 41, 82, 82); c.fillStyle = '#7a4a2a'; c.fillText(String(i + 1), x, y + 4); }
  }, true);
  const g = new T.CircleGeometry(0.105, 28).rotateX(-Math.PI / 2), nr = new Float32Array(625).map((_, i) => i);
  g.setAttribute('nr', new T.InstancedBufferAttribute(nr, 1));
  const m = fabric({ map: image, roughness: 0.8 });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float nr;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=(uv*.9+.05+vec2(mod(nr,25.),24.-floor(nr/25.)))/vec2(25.);');
  };
  const n = new T.InstancedMesh(g, m, 625); n.frustumCulled = false; n.receiveShadow = true; world.add(n);
  return n;
})();

// --- Devices ---
const allScreens: Screen[] = [];
function newScreen(kind: string, b: number, h: number, fine: number, bright: number) { const s = new Screen(kind, b, h, fine, bright); allScreens.push(s); remember(s.material, 0.95); return s; }
const self: [T.MeshBasicMaterial, T.Color, number][] = [];
function remember(m: T.Material, left: number) { if (m instanceof T.MeshBasicMaterial && !self.some(x => x[0] === m)) self.push([m, m.color.clone(), left]); }

const kitchenScreen = () => newScreen('monitor', 320, 268, 2.4, 1.75);
const sBuns = kitchenScreen(), sGrill = kitchenScreen(), sAssembly: Screen[] = [], sService: Screen[] = [], sGuest: Screen[] = [];
const sStatus = newScreen('tv', 900, 272, 1.8, 0.95), sLead = newScreen('tablet', 640, 343, 2.2, 1);
/** Screens of a kitchen line: buns, grill, assembly (left and right), service. */
const monitors: T.Group[][] = [], terminals: T.Group[] = [], tv: T.Group[] = [], plantMonitors: T.Group[] = [];
const SEVERAL = 15, TERMINAL_BEAT = () => 1.4 / Math.max(15, rebuild.fresh.terminals.length);
/** The buildings grow out of the ground one after the other. */
const plantStands = (i: number) => (!rebuild.fresh.plant ? 0 : rebuild.old.plant ? 1 : hop(Math.min(1, Math.max(0, (rebuild.since - 0.5 - i * 0.55) / 0.9))));
/** In the small kitchen: when two people work at the assembly, each has their own screen. 0 to 1 while it moves aside. */
let asTwo = 0;
const ownScreen = (right: boolean) => (right ? 1.04 : -0.24) * asTwo;
function devices(p: FloorPlan, fresh: (i: number) => number) {
  while (monitors.length < (p.plant ? 6 : p.streets.length)) {
    const i = monitors.length;
    sAssembly[i * 2] = kitchenScreen(); sAssembly[i * 2 + 1] = kitchenScreen(); sService[i] = kitchenScreen();
    const l = [sBuns, sGrill, sAssembly[i * 2], sAssembly[i * 2 + 1], sService[i]].map(s => { const m = monitor(1.18, 0.988, s.material); m.rotation.x = 0.1; world.add(m); return m; });
    monitors.push(l);
  }
  monitors.forEach((l, i) => {
    const s = p.streets[i], here = s ? fresh(i) : 0;
    l.forEach((m, k) => {
      m.visible = here > 0 && (k !== 3 || s.large || asTwo > 0);
      if (!m.visible) return;
      const x = [s.station.Buns, s.station.Grill + 0.05, s.station.Assembly + (s.large ? -1.5 : ownScreen(false)), s.station.Assembly + (s.large ? 1.5 : ownScreen(true)), s.station.Service][k];
      m.position.set(x, 2.22 + (1 - here) * 2.5, s.z + BEHIND + 0.36);
    });
  });
  while (terminals.length < p.terminals.length) { const s = sGuest[terminals.length % SEVERAL] ?? newScreen('terminal', 215, 343, terminals.length ? 1.6 : 2.4, 0.95), g = terminal(s.material); if (sGuest.length < SEVERAL) sGuest.push(s); terminals.push(g); world.add(g); }
  // In the plant a screen hangs above every worktop
  if (p.plant && !plantMonitors.length) for (const h of p.plant.building) p.blocks[h.station].forEach((b, i) => {
    const s = h.station === 'Buns' ? sBuns : h.station === 'Grill' ? sGrill : h.station === 'Assembly' ? sAssembly[i % 12] : sService[i % 6], m = monitor(1.18, 0.988, s.material);
    m.rotation.x = 0.1; m.position.set(b.x, 2.22, b.z + BEHIND + 0.1); world.add(m); plantMonitors.push(m);
  });
  for (const m of plantMonitors) m.visible = !!p.plant && plantStands(3) >= 1;
  terminals.forEach((g, i) => {
    const o = p.terminals[i]; g.visible = !!o; if (!o) return;
    const newHere = i >= rebuild.old.terminals.length ? hop(Math.min(1, Math.max(0, (rebuild.since - 0.6 - i * TERMINAL_BEAT()) / 0.8))) : 1;
    g.position.set(o.x, (1 - newHere) * 2.4, o.z); g.rotation.y = o.spin; g.visible = rebuild.since > 0.6 + i * TERMINAL_BEAT() || i < rebuild.old.terminals.length;
  });
  // What the guests see: small at the back wall, in the hall on the left wall and above the passages
  const s0 = p.streets[0], places: [number, number, number, number][] = p.plant ? (rebuild.k < 0.95 ? [] : [-24, -12, 12, 24]).map((x): [number, number, number, number] => [p.plant!.middle + x, 2.55, BEHIND + 0.36, 0]) : !s0.large ? (p.R > 10.5 ? [[8.75, 2.55, BEHIND + 0.36, 0]] : [])
    : [[LEFT + 0.36, 2.55, Math.min(8, p.F * 0.45), Math.PI / 2]];
  while (tv.length < places.length) { const g = monitor(2.9, 0.876, sStatus.material); tv.push(g); world.add(g); }
  tv.forEach((g, i) => { const o = places[i]; g.visible = !!o; if (o) { g.position.set(o[0], o[1], o[2]); g.rotation.set(0.1, o[3], 0, 'YXZ'); } });
}
const gTablet = tablet(sLead.material); world.add(gTablet);

// --- People ---
export const figures = new Map<string, Figure>();
const used = new Set<string>();
const NUMBER: Record<string, number> = { Mia: 3, Ben: 1, Kim: 4, Ali: 5, Noa: 6, Lea: 9, Eva: 12, Tim: 7, Sam: 10, Zoe: 15, Max: 2, Ida: 18, Jan: 13, Pia: 21, Leo: 14, Ria: 24 };
const numberOf = (name: string) => NUMBER[name] ?? [...name].reduce((n, c) => n * 7 + c.charCodeAt(0), 0) % 24;
function figure(id: string, nr: number, works: boolean) {
  let f = figures.get(id);
  if (!f) { f = new Figure(nr, works); figures.set(id, f); }
  f.visible = true; used.add(id);
  return f;
}
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Point and direction on a path, p from 0 to 1. */
function onPath(w: [number, number][], p: number): { x: number; z: number; r: number } {
  const l = w.slice(1).map((q, i) => Math.hypot(q[0] - w[i][0], q[1] - w[i][1])), g = l.reduce((a, b) => a + b, 0);
  let s = Math.min(1, Math.max(0, p)) * g, i = 0;
  while (i < l.length - 1 && s > l[i]) s -= l[i++];
  const t = l[i] ? s / l[i] : 0, a = w[i], b = w[i + 1];
  return { x: mix(a[0], b[0], t), z: mix(a[1], b[1], t), r: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}
function putAt(f: Figure, x: number, z: number, r: number, h: Pose, y = 0) { f.position.set(x, y, z); f.rotation.y = r; f.pose(situation.beat, h); }
const hop = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(1 - x, 3) * Math.cos(x * 9));
/** Outside, the pavement is a little lower. */
const ground = (z: number) => (z > plan.F ? -0.2 : 0);

/** Workplace, during a rebuild on the way from the old one to the new one. */
interface Spot { x: number; z: number; block: Block; nr: number; station: Station; goes: boolean }
function placeOf(station: Station, nr: number): Spot {
  const b = capacity(rebuild.fresh, station, nr), block = plan.blocks[station][b.block] ?? rebuild.fresh.blocks[station][b.block], fixed = { block, nr: b.block, station };
  if (rebuild.k >= 1) return { x: b.x, z: b.z, ...fixed, goes: false };
  const a = capacity(rebuild.old, station, nr);
  return { x: mix(a.x, b.x, rebuild.k), z: mix(a.z, b.z, rebuild.k), ...fixed, goes: Math.hypot(a.x - b.x, a.z - b.z) > 0.4 };
}
/** Where the people of a station are standing at this moment, for goods and screens. */
let stand: { name: string; station: Station; capacity: number }[] = [];

/** From the workplace out into the aisle. */
function out({ x, z, nr, station, block }: { x: number; z: number; nr: number; station: Station; block: Block }): Place[] {
  if (plan.plant) {
    const h = plan.plant.building.find(g => g.station === station)!, tor = plan.plant.middle + ((nr * 7) % 5 - 2) * 0.9, alley = station === 'Service' ? tor : (h.left + h.right) / 2;
    return [[x, z], [x, block.z - 1.3], [alley, block.z - 1.3], [alley, h.front + 0.8], ...(station === 'Service' ? [] : [[tor, h.front + 0.8] as Place]), [tor, GAIT]];
  }
  const s = plan.streets[nr] ?? plan.streets[0], a = Math.max(x, s.exit);
  return s.z === 0 ? [[x, z], [a, -1.5], [Math.max(s.exit - 0.2, Math.min(x, s.exit + 1.7)), GAIT]] : [[x, z], [a, s.z - 1.5], [a, s.z - 0.1], [s.x + 8.85, s.z - 0.1], [s.x + 8.85, GAIT]];
}
const toTable = (p: Spot, table: number): Place[] => {
  const [tx, tz] = tablePlace(table);
  return [...out(p), [tx + 1.22, GAIT + Math.min(0, tz + 0.2)], [tx + 1.22, tz - 0.25], [tx + 0.62, tz - 0.42]];
};

/** To the pickup counter, from behind. */
const toCounter = (p: Spot): Place[] => { const o = pickupCounter(plan), edge = Math.min(o.x, plan.R - 0.6); return [...out(p), [edge, GAIT], [edge, o.z - 0.75], [o.x, o.z - 0.75]]; };

function workers(t: number) {
  for (const { name, now, before, since } of A.workers(t)) {
    const where = A.spotOf(name, t); if (!where) continue;
    const f = figure('a' + name, numberOf(name), true), here = placeOf(where.station, where.capacity), { x, z, goes } = here;
    // People who were called come from the street past the tables, everybody else from the staff room on the right
    const called = A.calls.some(r => r.person === name && Math.abs(r.here - since) < 4), comes = sm(since, since + (called ? 1.2 : 6), t);
    if (where.before && t < where.t + 5) {
      const v = placeOf(where.before.station, where.before.capacity), soon = !plan.plant && v.nr === here.nr, w = onPath(soon ? [[v.x, v.z], [v.x, v.z + 0.38], [x, z + 0.38], [x, z]] : [...out(v), ...out(here).reverse()], (t - where.t) / 5);
      putAt(f, w.x, w.z, w.r, { walk: 1 }); continue;
    }
    const onTheWay = now.command === 'Carry', back = now.phase === 'waits' && before?.command === 'Carry';
    if (onTheWay || back) {
      const g = A.order((onTheWay ? now : before!).data!.order);
      if (g) {
        const p = onTheWay ? Math.min(1, (t - now.t) / (now.until - now.t)) : 1 - (t - now.t) / Math.max(1, now.until - now.t);
        const w = onPath(g.takeaway ? toCounter(here) : toTable(here, g.table), sm(0, 1, p) * 0.35 + p * 0.65);
        putAt(f, w.x, w.z, w.r + (back ? Math.PI : 0), { walk: p > 0.01 && p < 0.99 ? 1 : 0, armL: back ? undefined : -1.25, armR: back ? undefined : -1.25 });
        if (!back) bag(g.order, w.x + Math.sin(w.r) * 0.42, 0.83, w.z + Math.cos(w.r) * 0.42, w.r);
        continue;
      }
    }
    if (now.command === 'RecordComplaint' || now.command === 'CancelOrder') {
      // Over to the guest at the counter, listen, and pay back right there
      const g = A.order(now.data!.order), close = !plan.plant && here.nr === 0;
      if (g && close) {
        const o = complaintSpot(g), q = now.command === 'CancelOrder' ? 1 : sm(now.t, now.t + 2.5, t), w = onPath([[x, z], [o[0], -1.95]], q);
        putAt(f, w.x, w.z, q < 1 ? w.r : 0, { walk: q < 1 ? 1 : 0, armR: now.command === 'CancelOrder' ? -1.2 : undefined, nod: q < 1 ? undefined : 0.12 }); continue;
      }
    }
    if (comes < 1) { const edge = plan.plant ? x + 4 : (plan.streets[here.nr] ?? plan.streets[0]).exit + 2.3, w = onPath(called ? out(here).slice(0, 2).reverse() : plan.plant ? out(here).reverse() : [[edge, here.block.z - 2.9], [edge, z + 0.35], [x, z + 0.35], [x, z]], comes); putAt(f, w.x, w.z, w.r, { walk: 1, mood: 'happy' }); continue; }
    if (goes) { putAt(f, x, z, Math.PI / 2, { walk: 1 }); continue; }
    const p = Math.min(1, Math.max(0, (t - now.t) / Math.max(0.1, now.until - now.t))), doing = act(now, p, here, name, t);
    putAt(f, x + (doing.since ?? 0), z - doing.before, Math.PI, doing.pose, doing.high);
    // Only now the figure is in place, then the hands reach exactly
    if (doing.pose.targetL || doing.pose.targetR) f.pose(situation.beat, doing.pose);
  }
}

/** Which patties somebody is holding right now: those are not on the grill as well. */
const inHand = new Map<string, number>(), assembling = new Set<string>();
/** Field of a patty on the grill plates. */
function fieldOf(patty: number): { b: Block; q: number } { const l = plan.blocks.Grill, i = (patty - 1) % (15 * l.length); return { b: l[i % l.length], q: Math.floor(i / l.length) }; }
/** After half the time it is flipped, that takes a few seconds. */
const FLIPPING = 4;
const flips = (doneAt: string, t: number) => { const left = sec(doneAt) - t; return left < 45 + FLIPPING && left > 45 ? 1 - (left - 45) / FLIPPING : -1; };
const sec = (z: string) => { const [h, m, s] = z.split(':').map(Number); return h * 3600 + m * 60 + s; };

function act(now: Handling, p: number, here: Spot, name: string, t: number): Doing {
  const { block: b, x, station } = here, k = numberOf(name);
  if (now.phase === 'taps') {
    // The screen hangs high: up on tiptoe, finger on the button, down again
    const s = t - now.t, k = sm(0, 0.28, s) * (1 - sm(0.62, 0.9, s));
    return { before: 0.3 + 0.16 * k, high: 0.24 * k, pose: { targetR: new T.Vector3(b.x + 0.1 + (station !== 'Assembly' ? 0 : b.large ? (x > b.x ? 1.5 : -1.5) : ownScreen(x > b.x + 0.4)), 1.5 + 0.53 * k, b.z + BEHIND + 0.42), armL: -0.3, before: 0.1, nod: -0.28 } };
  }
  if (now.phase === 'works') switch (now.command) {
    case 'PutBunsInToaster': return putsIn(p, b, x, things);
    case 'PutPattiesOnGrill': { const n = A.pattiesUntil(t) + 1, f = fieldOf(n + (here.nr % 3)); return putsOn(p, b, x, f.q, things); }
    case 'TakePattiesOff': case 'DiscardPatties': {
      // One after the other: what was taken away is not there any more
      const id = now.data!.patties, l = A.grill.view()?.onTheGrill.find(q => q.patties === id), count = l?.count ?? 1, how = Math.min(count - 1, Math.floor(p * count)), q = p * count - how;
      inHand.set(id, how + 1);
      if (now.command === 'DiscardPatties') return throwsAway(p, b, x, warmField(b, 0), things);
      const f = fieldOf((A.firstNumber.get(id) ?? 0) + how + 1);
      return takesOff(q, b, x, f.b === b ? grillField(f.b, f.q) : grillField(b, f.q), warmField(b, how), things);
    }
    case 'StartAssembly': return begins(p, b, x, things);
    case 'FinishBurger': assembling.add(name); return makes(p, b, x, things);
    case 'HandOverOrder': return takesBag(p, b, x, (tx, y, z) => bag(now.data!.order, tx, y, z));
  }
  // At the grill: when one is half done, it is flipped
  if (station === 'Grill') for (const g of A.grill.view()?.onTheGrill ?? []) {
    const q = flips(g.doneAt, t); if (q < 0) continue;
    const f = fieldOf((A.firstNumber.get(g.patties) ?? 0) + 1); if (f.b !== b) continue;
    return { before: 0.36, since: b.x - 0.25 - x, pose: withSpatula(grillField(b, f.q).add(new T.Vector3(0, Math.sin(q * Math.PI) * 0.12, 0.02)), things, Math.sin(q * Math.PI) * 0.45) };
  }
  return rests(situation.beat, k, b, x, station, things);
}

/** From far away along the pavement, through the entrance and to the workplace. */
function workPath(station: Station, nr: number): Place[] {
  const block = plan.blocks[station][nr % plan.blocks[station].length], { F, shelfBoard } = plan;
  const outNow = out({ x: block.x, z: block.z + WORK_LINE, nr: nr % plan.blocks[station].length, station, block }).slice(1).reverse(), alley = plan.open ? outNow[0][0] + 0.9 : -4.4;
  const indoors: Place[] = [[alley, plan.open ? shelfBoard - 2.4 : Math.max(10.8, F + 1.2)], [alley, plan.open ? F : 2.6], ...(plan.open ? [] : [[-3.9, GAIT] as Place]), ...outNow];
  return [[alley + (nr % 2 ? 26 : 31), shelfBoard - 1.9], [alley + 1.5, shelfBoard - 1.9], ...indoors];
}
const length = (w: Place[]) => w.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - w[i][0], q[1] - w[i][1]), 0);
/** Brisk walking, in metres per second of restaurant time. */
const SPEED = 1.7;
/** Whoever was called has to come to work first: along the pavement, past the tables, to the counter. */
function helpCall(t: number) {
  const here = new Set(stand.map(x => x.name));
  A.calls.forEach(({ person, station, t: from, here: until }, i) => {
    if (t < from || t >= until + 0.5 || here.has(person)) return;
    const path = workPath(station, i), p = 1 - (until - t) / Math.min(length(path) / SPEED, until - from);
    if (p < 0) return;
    const w = onPath(path, p);
    putAt(figure('a' + person, numberOf(person), true), w.x, w.z, w.r, { walk: 1, mood: 'happy' }, ground(w.z));
  });
}
/** Done for the day: the same way back, with a wave. */
function goHome(t: number) {
  for (const { name, since } of A.leaving(t, 45)) {
    const where = A.spotOf(name, since); if (!where) continue;
    const path = [...workPath(where.station, where.capacity)].reverse(), p = ((t - since) * SPEED) / length(path);
    if (p >= 1) continue;
    const w = onPath(path, p);
    putAt(figure('a' + name, numberOf(name), true), w.x, w.z, w.r, { walk: 1, mood: 'happy', armR: p > 0.12 && p < 0.24 ? -2.7 + Math.sin(situation.beat * 9) * 0.25 : undefined }, ground(w.z));
  }
}

const SEATS: [number, number, number][] = [[0, -0.7, 0], [-0.75, 0.05, Math.PI / 2], [0.75, 0.05, -Math.PI / 2]];
const lineSpot = (terminal: number, p: number) => placeInLine(plan, terminal, p);
/** From the terminal to the table. */
function into(g: Group, k: number, dx: number, dz: number): Place[] {
  const [tx, tz] = tablePlace(g.table), [sx, sz] = SEATS[k % 3], atTable: Place[] = [[tx + sx + (k ? 0 : -0.62), tz + sz * (k ? 1 : 0.3)], [tx + sx, tz + sz]];
  if (!plan.open) return [[-5.45 + dx, 1.32 + dz], [-4.55, 1.75], [-4.35, tz + 1.12], [tx + sx * 1.25, tz + 1.12], ...atTable];
  const o = plan.terminals[g.terminal - 1] ?? plan.terminals[0], alley = tx - 1.25;
  return [[o.x + dx, o.z + 0.95 + dz], [o.x + 0.95, o.z + 0.5], [o.x + 0.95, plan.F - 0.35], [alley, plan.F - 0.35], [alley, tz + 1.12], [tx + sx * 1.25, tz + 1.12], ...atTable];
}

/** Where somebody stands who comes to the counter to complain. Several stand side by side. */
export const complaintSpot = (g: Group): Place => { const s = plan.streets[0]; return s ? [s.exit - 2.3 - (g.nr % 4) * 0.75, -0.5] : [plan.plant!.middle - 2 + (g.nr % 4) * 0.9, -1.4]; };
/** One of them goes to the counter, and back to the others or out. true: that is where this person is now. */
function complaint(f: Figure, g: Group, t: number): boolean {
  if (t < g.complains || t > g.stays + TO_COUNTER_SECONDS) return false;
  const o = complaintSpot(g), alley = plan.open ? plan.tables[0][0] - 1.25 : -4.35, [tx, tz] = tablePlace(g.table), [wx, wz] = waitingSpot(plan, Math.max(0, g.waitingSpot));
  const inside: Place[] = [[alley, plan.F + 1.3], [alley, GAIT], [o[0], GAIT], o];
  const path: Place[] = g.takeaway ? [[wx, wz], [wx, plan.F + 1.3], ...inside] : [[tx, tz - 0.7], [tx + 0.5, tz - 0.95], [tx + 1.22, tz - 0.6], [tx + 1.22, GAIT], [o[0], GAIT], o];
  if (t > g.goes) {
    const q = (t - g.goes) / 17, w = onPath([...inside].reverse().concat([[alley + 1.5, plan.shelfBoard - 1.2], [alley + (g.nr % 2 ? 11 : -9), plan.shelfBoard - 1]]), q);
    if (q > 1) f.visible = false; else putAt(f, w.x, w.z, w.r, { walk: 1, mood: 'grumpy' }, ground(w.z));
    return true;
  }
  const back = t > g.stays, p = back ? 1 - (t - g.stays) / TO_COUNTER_SECONDS : Math.min(1, (t - g.complains) / TO_COUNTER_SECONDS), w = onPath(path, p), talks = p >= 1;
  putAt(f, w.x, w.z, talks ? Math.PI : w.r + (back ? Math.PI : 0), { walk: talks ? 0 : 1, mood: back ? 'quiet' : 'grumpy', armR: talks ? -1.1 + Math.max(0, Math.sin(situation.beat * 5)) * 0.3 : undefined }, ground(w.z));
  return true;
}

/** Takeaway: wait beside the pickup counter, take the bag and go. */
function standBeside(f: Figure, g: Group, k: number, dx: number, dz: number, late: number, t: number) {
  const [wx, wz] = waitingSpot(plan, g.waitingSpot), o = plan.terminals[g.terminal - 1] ?? plan.terminals[0], front: Place = plan.open ? [o.x + dx, o.z + 0.95 + dz] : [-5.45 + dx, 1.32 + dz], here: Place = [wx + dx * 0.8, wz + dz * 0.8];
  const downTheStreet: Place[] = [[wx + 1.2 + dx, plan.shelfBoard - 1.4 + dz * 0.4], [wx + (g.nr % 2 ? 13 : -13), plan.shelfBoard - 1.2 + dz * 0.4]], counter = pickupCounter(plan);
  if (t > g.goes + late || t > g.fetched) {
    // The first person fetches it, the others walk out along with them
    const fetched = g.fetched < Infinity, from = (fetched ? g.fetched : g.goes) + (k ? 3 + late : 0), q = (t - from) / 17;
    if (q > 1) { f.visible = false; return; }
    const w = onPath(fetched && !k ? [[counter.x + ((g.nr % 5) - 2) * 0.5, counter.z + 0.75], here, ...downTheStreet] : [here, ...downTheStreet], q), hand = fetched && !k;
    putAt(f, w.x, w.z, w.r, { walk: q > 0 ? 1 : 0, mood: fetched ? 'happy' : 'grumpy', armR: hand ? -1.1 : undefined }, ground(w.z));
    if (hand) bag(g.order, w.x + Math.sin(w.r) * 0.34 - Math.cos(w.r) * 0.18, 0.55, w.z + Math.cos(w.r) * 0.34 + Math.sin(w.r) * 0.18, w.r, 0.9);
    return;
  }
  const lies = t >= g.onCounter, there = (t - g.ordered - late) / 9;
  if (there < 1) { const w = onPath(plan.open ? [front, [front[0] + 0.95, front[1] + 0.2], [front[0] + 0.95, plan.F + 1.6], [here[0], plan.F + 1.6], here] : [front, [-4.55, 1.75], [-4.35, plan.F + 1.3], [here[0], plan.F + 1.3], here], there); putAt(f, w.x, w.z, w.r, { walk: 1 }, ground(w.z)); return; }
  if (lies && !k) { const p = Math.min(1, (t - g.onCounter) / 4), w = onPath([here, [counter.x + ((g.nr % 5) - 2) * 0.5, counter.z + 0.75]], p); putAt(f, w.x, w.z, p < 1 ? w.r : Math.PI, { walk: p < 1 ? 1 : 0, mood: 'happy', armR: p < 1 ? undefined : -1.4 }, ground(w.z)); return; }
  const w = t - g.ordered;
  putAt(f, here[0], here[1], Math.atan2(counter.x - here[0], counter.z - here[1]) + (k ? 0.3 : 0), { mood: w > 300 ? 'grumpy' : 'quiet' }, ground(here[1]));
}

function group(g: Group, t: number) {
  if (t < g.arrivedAt - 9 || t > g.goes + 20 || t > g.turnsBack + 16) return;
  const { F, shelfBoard, open } = plan, atTerminal = plan.terminals[g.terminal - 1] ?? plan.terminals[0];
  const ago: Place = street.door(A, plan, g) ?? (open ? [atTerminal.x + (((g.nr * 37) % 11) - 5) * 0.8, shelfBoard - 0.7] : [-4.9, Math.max(13.5, F + 5)]);
  for (let k = 0; k < Math.max(1, g.heads); k++) {
    const f = figure(`g${g.nr}.${k}`, 20 + g.nr * 3 + k * 5, false), dx = k ? (k === 1 ? -0.5 : 0.1) : 0, dz = k ? (k === 1 ? 0.22 : 0.62) : 0, late = k * 0.5;
    if (t >= g.turnsBack) {
      // Sold out: stand for a moment, then leave with a long face
      const q = (t - g.turnsBack - late * 0.4) / 13, [px, pz] = lineSpot(g.terminal, 0), side = open ? 1.1 : 1.3;
      if (q > 1) { f.visible = false; continue; }
      const w = onPath([[px + dx * 0.8, pz + dz], [px + side, pz + 0.5 + dz], [px + side, open ? shelfBoard - 2 : F + 1], [px + side + (g.nr % 2 ? 11 : -11), shelfBoard - 1.4]], q);
      putAt(f, w.x, w.z, w.r, { walk: q > 0 ? 1 : 0, mood: 'grumpy' }, ground(w.z));
      continue;
    }
    if (t < g.ordered + late) {
      const p = A.capacity(g, t), [px, pz, pr] = lineSpot(g.terminal, p), arrivedAt = sm(g.arrivedAt - 9, g.arrivedAt, t - late * 0.6);
      const close = 1 - arrivedAt, x = mix(px + dx * 0.8, ago[0] + dx, close), z = mix(pz + dz, ago[1] + dz, close);
      const front = p < 0.4, movesUp = Math.abs(p - A.capacity(g, t - 0.4)) > 0.02, shows = front && k === 0 && close < 0.05 && t > g.ordered - 3;
      putAt(f, x, z, front && close < 0.05 && !open ? -1.75 : close > 0.02 ? Math.atan2(px - ago[0], pz - ago[1]) : p < 1 ? Math.PI : pr, { walk: close > 0.01 ? 1 : movesUp ? 0.6 : 0, mood: t - g.arrivedAt > 75 ? 'grumpy' : 'quiet', armR: shows ? -1.75 : undefined }, ground(z));
      continue;
    }
    if (!k && complaint(f, g, t)) { f.sat = false; continue; }
    if (g.takeaway) { standBeside(f, g, k, dx, dz, late, t); continue; }
    const [tx, tz] = tablePlace(g.table), [sx, sz, sr] = SEATS[k % 3], path = into(g, k, dx, dz);
    // In the hall the way is longer
    const duration = open ? 16 : 11, there = (t - g.ordered - late) / duration, gone = (t - g.goes - late) / duration;
    if (there < 1) { const w = onPath(path, there); putAt(f, w.x, w.z, w.r, { walk: 1 }, ground(w.z)); }
    else if (gone > 0) {
      if (gone > 1.15) { f.visible = false; continue; }
      const outNow: Place[] = open ? [[path[2][0], F + 1.6], [path[2][0] + 1.5, shelfBoard - 1.2], [path[2][0] + (g.nr % 2 ? 9 : -9), shelfBoard - 1]] : [[-4.3, F + 0.6], [-2.5, F + 4], [4, F + 5.5]];
      const w = onPath([...path].reverse().slice(0, open ? 6 : 4).concat(outNow), gone / 1.15);
      putAt(f, w.x, w.z, w.r, { walk: 1, mood: g.served < Infinity ? 'happy' : 'grumpy' }, ground(w.z));
    } else {
      const eats = t > g.served, w = t - g.ordered, chew = Math.sin(situation.beat * 2.2 + k * 2 + g.nr);
      if (!situation.withoutScreens || !f.sat || (frameNo + g.nr) % 6 === 0) putAt(f, tx + sx, tz + sz, sr + (k ? 0 : Math.sin(g.nr) * 0.12), { sits: true, mood: eats ? 'happy' : w > 300 ? 'grumpy' : 'quiet', armL: eats ? -1.25 - Math.max(0, chew) * 0.55 : -0.75, armR: eats ? -1.25 - Math.max(0, chew) * 0.55 : w > 300 ? -1.15 + Math.max(0, Math.sin(situation.beat * 9 + g.nr)) * 0.12 : -0.75 }, -0.03);
      f.sat = true;
      if (eats) plate(tx + sx, tz + sz, sr, k, chew, 1 - sm(g.served + 20, g.goes - 4, t) * 0.75);
    }
  }
}
function plate(x: number, z: number, r: number, k: number, chew: number, left: number) {
  const a = Math.sin(r) * 0.36, c = Math.cos(r) * 0.36;
  vPlate.putAt(x + a, 0.751, z + c);
  vBurger.putAt(x + a, 0.77 + Math.max(0, chew) * 0.1, z + c, k, 1.15 * left);
}

const colour = new T.Color();
function goods(t: number) {
  const { Buns, Grill, Service } = plan.blocks, bu = A.buns.view(), g = A.grill.view(), building = A.building.view(), ow = A.service.view();
  const z = (b: Block) => b.z + BEHIND + 0.42;
  for (const b of Buns) {
    vMetal.putAt(b.x - 0.3, 0.935, z(b));
    for (let i = 0; i < Math.min(15, Math.ceil((bu?.stock ?? 0) / Buns.length)); i++) vBun.putAt(b.x - 0.7 + (i % 5) * 0.2, 0.955, z(b) - 0.18 + Math.floor(i / 5) * 0.185, i, 0.92);
  }
  // At the assembly lies what is toasted already and waits for its patty
  const buildSlabs = plan.blocks.Assembly;
  for (const l of bu?.inTheToaster ?? []) { const where = A.spotOf(l.by, t); if (where?.station === 'Buns') toasterRunning(placeOf(where.station, where.capacity).block, l.count, things); }
  const toasted = building.toastedBuns.reduce((s, l) => s + l.count, 0);
  Array.from({ length: Math.min(toasted, 8 * buildSlabs.length) }).forEach((_, i) => { const b = buildSlabs[i % buildSlabs.length], q = Math.floor(i / buildSlabs.length); vBun.putAt(b.x - (b.large ? 2.9 : 1.8) + q * 0.24, 0.93, z(b) - 0.02, i, 0.95); });
  const n = Grill.length, occupied = new Set<number>(), fields = 15 * n;
  void fields;
  for (const p of g?.onTheGrill ?? []) for (let i = inHand.get(p.patties) ?? 0; i < p.count; i++) {
    const f = fieldOf((A.firstNumber.get(p.patties) ?? 0) + i + 1), k = plan.blocks.Grill.indexOf(f.b) * 15 + f.q; if (occupied.has(k)) continue; occupied.add(k);
    const o = grillField(f.b, f.q), left = sec(p.doneAt) - t, q = flips(p.doneAt, t), top = left > 45 + FLIPPING / 2 ? Math.max(0, 1 - left / 90) * 0.5 : 0.75 + 0.25 * (1 - Math.max(0, left) / 45);
    colour.lerpColors(RAW, COOKED, top);
    if (q >= 0) vPatty.put(new T.Matrix4().compose(o.add(new T.Vector3(0, Math.sin(q * Math.PI) * 0.22, 0)), new T.Quaternion().setFromEuler(new T.Euler(q * Math.PI, 0, 0)), new T.Vector3(1.02, 1.02, 1.02)), colour);
    else vPatty.putAt(o.x, o.y, o.z, 0, 1.02, colour);
  }
  (g?.keptWarm ?? []).filter(p => !inHand.has(p.patties)).flatMap(p => Array(p.count).fill(0)).slice(0, 12 * n).forEach((_, i) => { const o = warmField(Grill[i % n], Math.floor(i / n)); vPatty.putAt(o.x, o.y, o.z, 0, 0.92, COOKED); });
  // Whoever is making a burger puts the layers down. Otherwise half a bun is there already
  for (const b of building.inProgress) { const where = assembling.has(b.by) ? null : A.spotOf(b.by, t); if (where) { const o = placeOf(where.station, where.capacity); things.bottom.putAt(o.x, 0.935, z(o.block) + 0.2, 0, 1.08); } }
  const m = Service.length, put = (k: number, what: Swarm | string, dx: number, dz: number, spin: number, dims: number) => { const b = Service[k % m], q = Math.floor(k / m) % 14; const x = b.x + dx + (q % 7) * 0.25, y = q < 7 ? 0.93 : 1.44; if (typeof what === 'string') bag(what, x, y, z(b) + dz, spin, dims); else what.putAt(x, y, z(b) + dz, spin, dims); };
  let k = 0;
  { const o = pickupCounter(plan); A.groups.filter(x => x.onCounter <= t && t < x.fetched).slice(0, 12).forEach((b, i) => bag(b.order, o.x - 1.3 + (i % 7) * 0.43, 0.82, o.z + (i < 7 ? 0.1 : -0.2), 0.1 * ((i % 3) - 1), 1)); }
  for (const b of ow.ready) put(k++, b.order, -0.7, 0.02, 0.08 * ((k % 3) - 1), 1);
  for (const b of ow.incomplete) for (let i = 0; i < b.done; i++) put(k++, vBurger, -0.8, 0.05, k, 0.85);
  // The conveyors carry what was really finished in the last seconds
  if (plan.plant && plantStands(3) >= 1) for (const { from, to, what } of plan.plant.belts) {
    const kind = what === 'bun' ? 'BunsToasted' : what === 'patty' ? 'PattiesTakenOff' : 'BurgerFinished', duration = Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.8, lengthwise = Math.atan2(to[1] - from[1], to[0] - from[0]);
    A.between(kind, t - duration, t).forEach((te, i) => {
      const p = (t - te) / duration, crosswise = ((i * 7) % 3 - 1) * 0.18, x = mix(from[0], to[0], p) - Math.sin(lengthwise) * crosswise, zz = mix(from[1], to[1], p) + Math.cos(lengthwise) * crosswise;
      if (what === 'bun') vBun.putAt(x, 0.96, zz, te, 1.25); else if (what === 'patty') vPatty.putAt(x, 0.97, zz, 0, 1.3, COOKED); else vBurger.putAt(x, 0.96, zz, te, 1.3);
    });
  }
}

/** Every screen with its content at the time t. In the large kitchen each one only shows the people in front of it. */
export function screens(t: number): [Screen, () => string][] {
  const clock = time(t), l: [Screen, () => string][] = [], alone = plan.streets.length === 1 && !plan.streets[0].large;
  const here = (st: Station, i: number, side?: 0 | 1) => { const n = plan.blocks[st].length; return alone && side === undefined ? undefined : stand.filter(x => x.station === st && x.capacity % n === i && (side === undefined || (Math.floor(x.capacity / n) % 2 ? 1 : 0) === side)).map(x => x.name); };
  plan.terminals.slice(0, SEVERAL).forEach((_, i) => {
    if (!sGuest[i]) return;
    l.push([sGuest[i], () => {
      const last = A.lastOrder(t, i + 1), next = A.groups.find(g => g.terminal === i + 1 && g.ordered > t && g.ordered < Infinity), thanks = last && t - last.ordered < 5;
      const path = A.storage.view(), empty = !thanks && path?.counted && path.sellable === 0;
      if (!thanks && A.shift.view()?.closed) return guestScreen({ count: 1, number: 1, order: null }, { closed: true } as NumberChoice);
      if (empty) return guestScreen({ count: 1, number: 1, order: null }, { stillHere: 0 } as NumberChoice);
      return guestScreen({ count: thanks ? last.count : next && next.ordered - t < 5 ? next.count : 1, number: thanks ? last.table || null : next && next.ordered - t < 20 && next.table ? next.table : 1 + ((i * 5 + Math.floor(t / 90)) % Math.min(12, plan.tableCount)), order: thanks ? last.order : null }, undefined, A.shift.view()?.limits.burgerPrice);
    }]);
  });
  l.push([sBuns, () => bunsScreen(A.buns.view(), clock)], [sGrill, () => grillScreen(A.grill.view(), clock)]);
  plan.streets.forEach((s, i) => {
    const per = s.large || (alone && asTwo > 0);
    for (const j of per ? ([0, 1] as const) : ([0] as const)) l.push([sAssembly[i * 2 + j], () => assemblyScreen(A.building.view(), clock, here('Assembly', i, per ? j : undefined))]);
    l.push([sService[i], () => serviceScreen(A.service.view(), clock, here('Service', i))]);
  });
  if (plan.plant) {
    for (let i = 0; i < 12; i++) l.push([sAssembly[i], () => assemblyScreen(A.building.view(), clock, here('Assembly', i))]);
    for (let i = 0; i < 6; i++) l.push([sService[i], () => serviceScreen(A.service.view(), clock, here('Service', i))]);
  }
  l.push([sStatus, () => statusScreen(A.status.view(), clock)], [sLead, () => { const demand = A.demand.view(); return leadScreen(A.shift.view(), clock, demand ? { demand, verdict: { measure: null, hint: null }, chosen: null, gradient: waitTimes(A.status.view(), t), storage: A.storage.view(), sales: A.sales.view(), forecast: forecast(A.storage.view(), clock) } : undefined); }]);
  return l;
}

/** Since when a table has been there, in seconds of the evening. */
function standsSince(i: number, t: number): number {
  let since = -Infinity, here = false;
  for (const [k, x] of A.tableCount.entries()) { if (x.t > t) break; if (x.n > i && !here) { here = true; since = k ? x.t : -Infinity; } else if (x.n <= i) here = false; }
  return since;
}

const m4 = new T.Matrix4();
export function setWorld(t: number) {
  frameNo++; A.go(t); used.clear(); Swarm.start(); sticker.start();
  plan = replan(t); stand = A.stand(t);
  { const z = A.atLeast('Assembly', 2, t), k = sm(0, 1.2, situation.since(z.since)); asTwo = plan.streets.length === 1 && !plan.streets[0].large ? (z.yes ? k : 1 - k) : 0; }
  const pulls = !!rebuild.fresh.plant && !rebuild.old.plant;
  const fresh = (i: number) => (pulls ? 1 - sm(0, 0.5, rebuild.k) : i < rebuild.old.streets.length ? 1 : hop(Math.min(1, Math.max(0, (rebuild.since - 1.0 - i * 0.18) / 0.9))));
  room.putAt(plan, fresh); surroundings.putAt(plan, rebuild.fresh.plant ? (rebuild.old.plant ? 1 : rebuild.k) : rebuild.old.plant ? 1 - rebuild.k : 0); site.putAt(rebuild.fresh, plantStands); devices(plan, fresh);

  const occupied = new Set<number>();
  for (const g of A.groups) if (g.table && g.ordered <= t && t < g.goes + 6) occupied.add(g.table);
  const n = rebuild.fresh.tableCount, before = rebuild.old.tableCount;
  lamps = [];
  for (let i = 0; i < numbers.count; i++) {
    const still = occupied.has(i + 1);
    let k = 0;
    if (i < n) { const u = standsSince(i, t), old = u === -Infinity ? 9 : situation.since(u) - (pulls ? 2.1 : 1.1) - (Math.max(0, i - before) / Math.max(1, n - before)) * 1.6; k = old > 0 ? Math.max(0.001, hop(Math.min(1, old / 1.1))) : 0; }
    if (still) k = 1;
    if (!k || (i >= plan.tables.length && !still)) { numbers.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
    const [x, z] = tablePlace(i + 1), y = (1 - k) * 3.2, ly = 2.32 + (1 - k) * 3;
    furniture.putAt(x, y, z, level(Math.hypot(x - situation.eye.x, z - situation.eye.z))); if (!situation.withoutScreens) { vScreen.putAt(x, ly, z); vBulb.putAt(x, ly, z); }
    numbers.setMatrixAt(i, m4.makeTranslation(x, y + 0.7525, z + 0.2));
    lamps.push(new T.Vector3(x, ly - 0.06, z));
  }
  numbers.instanceMatrix.needsUpdate = true;
  ceilingLamps = [];
  plan.streets.forEach((s, i) => {
    const here = fresh(i); if (here <= 0) return;
    for (let k = 0; k < (s.large ? 6 : 5); k++) { const x = s.x - 5.1 + k * 2.55, y = 3.02 + (1 - here) * 3, z = s.z + BEHIND + 1.25; vTube.putAt(x, y, z); vHolder.putAt(x, y, z); ceilingLamps.push(new T.Vector3(x, y, z)); }
  });
  if (plan.plant) for (const st of Object.keys(plan.blocks) as Station[]) for (const b of plan.blocks[st]) if (plantStands(3) >= 1) { const z = b.z + BEHIND + 1.25; vTube.putAt(b.x, 3.02, z); vHolder.putAt(b.x, 3.02, z); ceilingLamps.push(new T.Vector3(b.x, 3.02, z)); }
  setLamps([...lamps.map(l => ({ x: l.x, y: l.y, z: l.z, kind: 1 as const, bright: 1.5 })), ...ceilingLamps.map(l => ({ x: l.x, y: l.y, z: l.z, kind: 2 as const, bright: 3.6 })),
    // The street lamps outside give light too
    ...[-9.5, 15.6, 33, 49, 66, 83].map(x => ({ x, y: 3.5, z: plan.shelfBoard - 0.95, kind: 1 as const, bright: 7 }))]);

  inHand.clear(); assembling.clear();
  workers(t);
  helpCall(t);
  goHome(t);
  { const dark = !!A.a.outages?.some(x => x.from <= t && t < x.until); for (const s of allScreens) s.darken(dark); }
  for (const g of A.groups) group(g, t);
  goods(t);
  leader();
  passersby();
  street.putAt(A, plan, t, situation.beat, (id, nr, x, z, r, h, y) => putAt(figure(id, nr, false), x, z, r, h, y));
  // Whoever has left does not come back: forget them, or it grows all evening
  for (const [id, f] of figures) {
    if (!used.has(id)) figures.delete(id);
    else if (f.visible) f.draw(world, level(f.position.distanceTo(situation.eye)));
  }
  Swarm.end(situation.withoutScreens);
  sticker.end(situation.withoutScreens);
  numbers.visible = !situation.withoutScreens;
  steam(); chimneys();
}

/** Mara stands at the counter, looking at the kitchen, the tablet in front of her. */
function leader() {
  const f = figure('lead', LEAD, false), s0 = plan.streets[0], x = !s0 ? plan.plant!.middle - 5 : s0.exit - (s0.large ? 0.6 : 1.18), z = s0 ? -0.7 : -1.6;
  putAt(f, x, z, Math.PI + 0.35 - situation.tabletClose * 0.25, { armL: -1.3, armR: -1.3, nod: 0.18 });
  const n = situation.tabletClose;
  // Close means: she turns the tablet so that we can see everything on it too
  gTablet.position.set(mix(x - Math.sin(0.35) * 0.46, x + 0.12, n), mix(1.0, 1.08, n), mix(z - Math.cos(0.35) * 0.46, z - 0.55, n)); gTablet.rotation.set(-0.62, mix(0.35, 1.15, n), 0, 'YXZ');
}

// --- Steam above the grill, people on the pavement ---
const cloud = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(0.5, 'rgba(255,255,255,.16)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
const wisps = Array.from({ length: 48 }, () => { const s = new T.Sprite(new T.SpriteMaterial({ map: cloud, transparent: true, depthWrite: false, color: '#fff3e2' })); world.add(s); return s; });
function steam() {
  const slabs = plan.blocks.Grill, n = slabs.length, g = (A.grill.view()?.onTheGrill ?? []).reduce((s, l) => s + l.count, 0) / n, per = n === 1 ? 12 : n <= 6 ? 8 : 3;
  wisps.forEach((s, i) => {
    const b = slabs[Math.floor(i / per)]; s.visible = g > 0 && !!b; if (!s.visible) return;
    const p = (situation.beat * 0.16 + i / per) % 1;
    s.position.set(b.x - 0.48 + Math.sin(i * 2.4) * 0.42 + Math.sin(situation.beat * 0.7 + i) * 0.06, 1.05 + p * 1.15, b.z + BEHIND + 0.42 + Math.cos(i * 2.4) * 0.16);
    s.scale.setScalar(0.22 + p * 0.55); (s.material as T.SpriteMaterial).opacity = Math.sin(p * Math.PI) * 0.2 * Math.min(1, 0.4 + g / 6) * situation.light;
  });
}
/** Smoke from the chimneys of the grill house. */
const smoke = Array.from({ length: 16 }, () => { const s = new T.Sprite(new T.SpriteMaterial({ map: cloud, transparent: true, depthWrite: false, color: '#cfc3d6' })); s.visible = false; world.add(s); return s; });
function chimneys() {
  const h = plan.plant?.building.find(g => g.station === 'Grill'), here = !!h && plantStands(1) >= 1;
  smoke.forEach((s, i) => {
    s.visible = here; if (!here) return;
    const p = (situation.beat * 0.05 + i / 8) % 1;
    s.position.set(h!.right - (i % 2 ? 2.2 : 5.2) + p * 2.6 + Math.sin(i * 3 + situation.beat * 0.3) * 0.3, 7.4 + p * 6, h!.behind - 1.2); s.scale.setScalar(1.4 + p * 4.2); (s.material as T.SpriteMaterial).opacity = Math.sin(p * Math.PI) * 0.4 * situation.light;
  });
}
function passersby() {
  for (let i = 0; i < 5; i++) {
    const r = i % 2 ? 1 : -1, w = plan.R + 40, x = ((situation.beat * (0.75 + i * 0.06) + i * 11.3) % w) - w / 2;
    putAt(figure('p' + i, 60 + i * 7, false), plan.R / 2 - 4 + r * x, plan.shelfBoard - 1.6 + (i % 3) * 0.5, r > 0 ? Math.PI / 2 : -Math.PI / 2, { walk: 1 }, -0.2);
  }
}

// --- Dim the light when the ledger should glow ---
room.putAt(plan, () => 1);
world.traverse(o => { if (o instanceof T.Mesh && o.material instanceof T.MeshBasicMaterial) remember(o.material, o === room.sign ? 0.035 : 0.16); });
const skyMat = (world.children.find(o => o instanceof T.Mesh && o.material instanceof T.ShaderMaterial) as T.Mesh).material as T.ShaderMaterial;
export function dampen(k: number, ambientLight = 0.2) {
  situation.light = 1 - 0.86 * k; situation.skyLight = 1 - 0.55 * k; world.environmentIntensity = ambientLight * (1 - 0.6 * k); skyMat.uniforms.k.value = 1 - 0.72 * k;
  for (const [m, f, left] of self) m.color.copy(f).multiplyScalar(1 - (1 - left) * k);
}
