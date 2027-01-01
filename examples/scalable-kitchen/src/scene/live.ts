// The 3D world live in the browser. Instead of many exposures for each frame there is one, with computed lamp light and a soft shadow.
import { wideShot } from './wide-shot';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Station } from '../domain/events';
import type { Recorder } from '../simulation/recording';
import { situation as overview, health } from '../simulation/situation';
import { time } from '../domain/time';
import { belongsTo, track, type State } from '../simulation/tracking';
import { Motion, type Group } from './motion';
import { MATT, isFabric } from './construction';
import { LedgerRow } from './ledger-cards';
import { BEHIND } from './floor-plan';
import { light, withLamps } from './light';
import { setStyle } from './screens-3d';
import { pickupCounter, waitingSpot } from './line';
import { TO_COUNTER_SECONDS } from '../simulation/staging';
import { complaintSpot, dampen, figures, situation, plan, screens, setMotion, setWorld, tablePlace, world } from './world';
import { words, stationName, whoName } from '../i18n';

type V = [number, number, number];
export type GazeName = 'overview' | 'street' | 'terminal' | 'ledger' | Station;
interface Gaze { from: V; to: V }
/** In the wide shot the camera is far away and looks through a long lens. */
const FAR = 22;
/** You do not see more pixels per point in a moving picture, but they cost by the square. */
const AT_MOST = 1.5;

/** Where the buttons fly to. In the hall there are several of each station: every press shows the next one. */
function gaze(n: GazeName, round: number, high: boolean): Gaze {
  const { R, F, terminals, open, shelfBoard, plant } = plan;
  if (n === 'overview') {
    if (plant) return { from: [plant.middle + (high ? 10 : 34), high ? 62 : 44, F + (high ? 62 : 34)], to: [plant.middle, 0, F * 0.12] };
    if (F < 9.8 && R < 12) return { from: [13.5, 8.2, Math.max(16.5, F + 7)], to: [0.6, 0.6, 0.4] };
    const wide = R + 7.2, middle = (R - 7.2) / 2, far = high ? 0.75 : 1;
    return { from: [middle + wide * 0.22, 6 + wide * 0.32 * far, F * 0.55 + wide * 0.62 * far], to: [middle - wide * 0.02, 0, F * 0.32] };
  }
  if (n === 'street') return open ? { from: [(R - 7.2) / 2 + 3, 3.4, shelfBoard + 3], to: [(R - 7.2) / 2, 1.6, F - 3] } : { from: [3.2, 2.6, F + 9.8], to: [-1.2, 1.9, -1.5] };
  if (n === 'terminal') { const o = terminals[round % terminals.length]; return open ? { from: [o.x + 2.2, 2.2, o.z + 3.6], to: [o.x, 1.3, o.z] } : { from: [-3.6, 2.0, 4.2], to: [-6.1, 1.2, 1.0] }; }
  if (n === 'ledger') return { from: [1.4, 4.0, 9.4], to: [1.3, 3.0, -2.4] };
  const l = plan.blocks[n], { x, z, large } = l[round % l.length];
  if (n === 'Assembly') return { from: [x + (large ? 4.2 : 2.9), large ? 2.8 : 2.6, z + (large ? 0.8 : -0.1)], to: [x + 0.1, 1.85, z - 3.2] };
  return { from: [x + 2.7, 2.55, z - 0.35], to: [x + 0.05, 1.85, z - 3.2] };
}

export class Live {
  readonly renderer: T.WebGLRenderer;
  private camera = new T.PerspectiveCamera(38, 1, 0.1, 520);
  private controls: OrbitControls;
  private A!: Motion;
  private row?: LedgerRow;
  private flight: { t: number; eye0: T.Vector3; target0: T.Vector3; eye1: T.Vector3; target1: T.Vector3 } | null = null;
  private follows: string | null = null;
  /** The camera is loose because somebody looks around. The order stays in view all the same. */
  private free = false;
  /** Everything in view. Stays like that, even when the place grows, until somebody looks around. */
  private wideShotOn = true;
  private arrived = false;
  /** What the bar and the desk cover of the picture, for each edge from 0 to 1. */
  edge = { bottom: 0, left: 0, top: 0 };
  private nextScreen = 0;
  private screenTime = 0;
  private paints = false;
  private darkNow = 0;
  private density = Math.min(devicePixelRatio, AT_MOST);
  private average = 16;
  private shadow: T.DirectionalLight;
  private frameNo = 0;
  private lastDown = -900;
  dark = false;
  framesPerSecond = 0;

  constructor(private host: HTMLElement, style: string, private title: (type: string, en: string) => string, private onTap: (target: GazeName | number) => void, private onLoss: (path: boolean) => void) {
    setStyle(style);
    const r = (this.renderer = new T.WebGLRenderer({ antialias: devicePixelRatio < 1.5, powerPreference: 'high-performance' }));
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.98; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    host.append(r.domElement);
    world.environment = new T.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    world.traverse(o => { if (o instanceof T.Mesh && isFabric(o.material)) withLamps(o.material); });
    withLamps(MATT);
    world.add(new T.HemisphereLight('#c9c2ea', '#8d7886', 1.12));
    const evening = new T.DirectionalLight('#ff8248', 0.55); evening.position.set(24, 10, -18); world.add(evening);
    const s = (this.shadow = new T.DirectionalLight('#f0dcee', 0.62)); s.position.set(5, 24, 6); s.target.position.set(2, 0, 2); s.castShadow = true; s.shadow.mapSize.set(2048, 2048);
    Object.assign(s.shadow.camera, { left: -11, right: 11.5, top: 10, bottom: -10, near: 5, far: 40 }); s.shadow.bias = -0.0008; s.shadow.normalBias = 0.03; s.shadow.radius = 5; world.add(s, s.target);

    const c = (this.controls = new OrbitControls(this.camera, r.domElement));
    c.enableDamping = true; c.dampingFactor = 0.08; c.minDistance = 1.6; c.maxDistance = 420; c.maxPolarAngle = 1.53; c.zoomToCursor = true; c.minAzimuthAngle = -1.15; c.maxAzimuthAngle = 1.75;
    let from: [number, number] | null = null;
    const release = () => { this.flight = null; this.free = true; this.wideShotOn = false; };
    r.domElement.addEventListener('pointerdown', e => (from = [e.clientX, e.clientY]));
    r.domElement.addEventListener('pointermove', e => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) >= 7) release(); });
    r.domElement.addEventListener('wheel', release, { passive: true });
    r.domElement.addEventListener('pointerup', e => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 7) this.tap(e); from = null; });
    // Phones sometimes take the graphics away from a page in the background and give them back later
    r.domElement.addEventListener('webglcontextlost', () => this.onLoss(true));
    r.domElement.addEventListener('webglcontextrestored', () => this.onLoss(false));
    // For measuring: #probe keeps the resolution fixed and exposes the parts
    if (location.hash.includes('probe')) Object.assign(window, { probe: { live: this, world, renderer: r, light, T } });
    new ResizeObserver(() => this.size()).observe(host);
    this.size();
  }

  connect(m: Recorder) {
    this.A = new Motion(m.a); setMotion(this.A); this.follows = null;
    this.row?.clearAway();
    this.row = new LedgerRow(m.a, this.title);
    world.add(this.row);
  }

  private size() {
    const { clientWidth: b, clientHeight: h } = this.host;
    if (!b || !h) return;
    this.renderer.setPixelRatio(this.density); this.renderer.setSize(b, h);
    this.camera.aspect = b / h;
    this.camera.updateProjectionMatrix();
  }

  private glance = new Map<GazeName, number>();
  private gaze(n: GazeName) {
    const round = this.glance.get(n) ?? 0;
    this.glance.set(n, round + 1);
    return gaze(n, round, this.camera.aspect < 1);
  }
  private setCamera(b: Gaze) { this.camera.position.set(...b.from); this.controls.target.set(...b.to); this.controls.update(); }
  fly(n: GazeName) {
    this.free = true;
    this.wideShotOn = n === 'overview';
    if (this.wideShotOn) { this.flight = null; return; }
    const b = this.gaze(n), free = Math.max(0.4, 1 - this.edge.bottom - this.edge.top), further = this.camera.aspect < 1 ? 1 : 1 / Math.sqrt(free);
    // The bar and the buttons take space, so go back a little
    b.from = b.from.map((x, i) => b.to[i] + (x - b.to[i]) * further) as V;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.flight = null; return this.setCamera(b); }
    this.flight = { t: 0, eye0: this.camera.position.clone(), target0: this.controls.target.clone(), eye1: new T.Vector3(...b.from), target1: new T.Vector3(...b.to) };
  }

  private tap(e: PointerEvent) {
    const k = this.renderer.domElement.getBoundingClientRect(), beam = new T.Raycaster();
    beam.setFromCamera(new T.Vector2(((e.clientX - k.left) / k.width) * 2 - 1, 1 - ((e.clientY - k.top) / k.height) * 2), this.camera);
    const crate = (x: number, y: number, z: number, b: number, h: number, t: number) => new T.Box3(new T.Vector3(x - b, y, z - t), new T.Vector3(x + b, y + h, z + t));
    const targets: [GazeName, T.Box3, number][] = [
      ...plan.terminals.map((o, i): [GazeName, T.Box3, number] => ['terminal', crate(o.x, 0, o.z, 0.65, 2.2, 0.65), i]),
      ...(['Buns', 'Grill', 'Assembly', 'Service'] as const).flatMap(st => plan.blocks[st].map((b, i): [GazeName, T.Box3, number] => [st, crate(b.x, 0.7, b.z + BEHIND + 0.85, st === 'Assembly' ? (b.large ? 3.3 : 2.1) : 1.15, 2.1, 0.85), i])),
    ];
    let best: GazeName | null = null, wide = Infinity, round = 0;
    const p = new T.Vector3();
    for (const [n, b, i] of targets) if (beam.ray.intersectBox(b, p)) { const d = p.distanceTo(beam.ray.origin); if (d < wide) [best, wide, round] = [n, d, i]; }
    // Closer than any station: a table you would like to sit down at
    let table = 0;
    for (let i = 0; i < plan.tableCount; i++) { const [x, z] = plan.tables[i]; if (beam.ray.intersectBox(crate(x, 0.55, z, 0.56, 0.35, 0.56), p)) { const d = p.distanceTo(beam.ray.origin); if (d < wide) [table, wide] = [i + 1, d]; } }
    if (table && !this.follows) return this.onTap(table);
    if (best) { this.glance.set(best, round); this.fly(best); this.onTap(best); }
  }

  // --- Following: where is this order right now? ---
  follow(order: string | null) { this.follows = order; this.flight = null; this.free = false; if (order) this.wideShotOn = false; }
  get tracked() { return this.follows; }
  get solved() { return this.free; }
  private ahead(order: string) {
    const l = this.A.building.view().queue, i = l.findIndex(b => b.order === order);
    return i < 0 ? 0 : i;
  }
  /** Where the order is at the time shown. */
  stateOf(id: string, t: number, own: boolean): State | null {
    const g = this.A.order(id);
    if (g && t < g.ordered) return { sentence: words.nothingWasOrderedYetAt, steps: ['open', 'open', 'open', 'open'], served: false };
    return track(id, { buns: this.A.buns.view(), building: this.A.building.view(), service: this.A.service.view(), status: this.A.status.of(id), carriedBy: this.carrier(id, t), arrivedAt: g && t >= g.served ? g.served : null }, own);
  }
  /** Who is walking with this order right now. */
  private carrier(id: string, t: number): string | null {
    return this.A.workers(t).find(x => x.now.command === 'Carry' && x.now.data?.order === id)?.name ?? null;
  }
  private placeOf(g: Group, t: number): V {
    const id = g.order, table = g.table ? tablePlace(g.table) : waitingSpot(plan, Math.max(0, g.waitingSpot)), counter = pickupCounter(plan), near0 = (st: Station, y: number, before = 0.6): V => { const b = plan.blocks[st][0]; return [b.x, y, b.z + BEHIND + before]; };
    const near = (name: string, y: number): V | null => { const f = figures.get('a' + name); return f ? [f.position.x, y, f.position.z] : null; };
    if (t >= g.onCounter && (g.fetched === Infinity || t < g.fetched + 4)) return [counter.x, 1.2, counter.z];
    if (t >= g.served) return [table[0], 1, table[1]];
    const ow = this.A.service.view(), carrier = this.carrier(id, t);
    if (carrier) { const o = near(carrier, 1.1); if (o) return o; }
    if (ow.ready.some(x => x.order === id)) return near0('Service', 1.2);
    const building = this.A.building.view(), mine = building.inProgress.find(x => belongsTo(x.burger, id));
    if (mine) { const o = near(mine.by, 1.2); return o ? [o[0], 1.2, o[2] - 0.8] : near0('Assembly', 1.2); }
    const terminal = plan.terminals[g.terminal - 1] ?? plan.terminals[0];
    if (t < g.ordered + 4) return plan.open ? [terminal.x, 1.2, terminal.z + 0.8] : [-5.7, 1.2, 1.2];
    // If many are still ahead, looking at your own people at the table is worth more than at other burgers
    if (this.ahead(id) > 2) return [table[0], 1, table[1]];
    return building.warmPatties.length ? near0('Assembly', 1.3) : near0('Grill', 1.15, 0.45);
  }

  /** What is written above the stations: a bottleneck, or that help is coming. */
  flag(t: number): { station: Station; kind: 'bottleneck' | 'help'; text: string; x: number; y: number }[] {
    const s = this.A.shift.view(), b = this.A.demand.view();
    if (!s) return [];
    const p = new T.Vector3(), now = time(t);
    return overview(s, now).stations.flatMap(l => {
      const coming = b?.stations.find(x => x.station === l.station)?.onTheWay ?? [], help = coming[0];
      if (!help && (!b || health(b, l.station) !== 'bottleneck')) return [];
      const h = plan.plant?.building.find(g => g.station === l.station), b0 = plan.blocks[l.station][0];
      p.set(h ? (h.left + h.right) / 2 : b0.x, h ? 0.9 : 0.75, h ? h.front : -1.2).project(this.camera);
      if (p.z >= 1) return [];
      return [{ station: l.station, kind: help ? ('help' as const) : ('bottleneck' as const), text: !help ? stationName(l.station) : coming.length > 1 ? `${coming.length} ${words.coming}` : `${whoName(help.person)} ${words.isComing}`, x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight }];
    });
  }

  /** Above the line it says how many are in line, and how long the first ones have been. */
  line(t: number): { x: number; y: number; number: number; sec: number } | null {
    const { number, since } = this.A.inLine(t);
    if (number < 3 || t - since < 60) return null;
    const l = plan.terminals, p = new T.Vector3(plan.open ? (l[0].x + l[Math.min(l.length - 1, 5)].x) / 2 : -5.2, 2.5, plan.open ? plan.F + 5 : plan.F + 1.5).project(this.camera);
    return p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 ? { x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight, number, sec: t - since } : null;
  }

  /** Whoever has just lost patience says so briefly. Three at most at once, or nobody reads it. */
  farewells(t: number, speed: number): { x: number; y: number; text: string }[] {
    const p = new T.Vector3(), here: { x: number; y: number; text: string }[] = [], duration = 3 * Math.max(1, speed);
    for (let i = this.A.groups.length - 1; i >= 0 && here.length < 3; i--) {
      const g = this.A.groups[i], atTable = g.served === Infinity && g.goes <= t && t < g.goes + duration, front = g.turnsBack <= t && t < g.turnsBack + duration, complains = !atTable && g.complains + TO_COUNTER_SECONDS * 0.8 <= t && t < Math.min(g.stays, g.goes);
      if (!atTable && !front && !complains) continue;
      const o = plan.terminals[g.terminal - 1] ?? plan.terminals[0], [x, z] = front ? [o.x, o.z + 1] : complaintSpot(g);
      p.set(x, 1.9, z).project(this.camera);
      if (p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95) here.push({ x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight, text: complains ? `${g.order}: ${words.weWaitedTooLong}` : words.wereLeaving });
    }
    return here;
  }

  /** Draws the moment t. speed: restaurant seconds per real second. */
  /** The boards as they were at the moment shown. For everything that should go back when rewinding. */
  get backThen() { return this.A; }
  get isOverview() { return this.wideShotOn; }
  image(t: number, speed: number, realMs: number) {
    const dt = Math.min(0.1, realMs / 1000);
    this.A.query();
    situation.beat = (situation.beat + dt * 1.35) % 100000; situation.since = u => (t - u) / Math.max(1, speed); situation.tabletClose = 0;
    this.darkNow += ((this.dark ? 1 : 0) - this.darkNow) * Math.min(1, dt * 3);
    dampen(this.darkNow, 0.16);
    situation.eye.copy(this.camera.position); situation.coarseFrom = figures.size > 70 ? 9 : 18; situation.withoutScreens = this.camera.position.y > 15;
    setWorld(t);
    this.row!.putAt(this.darkNow, t, situation.since);

    light.strength.value = 3.7 * situation.light; this.setShadows();

    this.paintScreen(t, realMs);
    this.moveCamera(t, dt);
    this.renderer.shadowMap.needsUpdate = this.frameNo++ % (this.camera.position.y > 15 ? (plan.tableCount > 60 ? 14 : 5) : 3) === 0;
    this.renderer.render(world, this.camera);
    this.adjust(realMs);
  }

  /** The shadow covers the whole place. */
  private setShadows() {
    const s = this.shadow, c = s.shadow.camera, b = (plan.R + 7.2) / 2 + 2, behind = plan.plant ? -42 : plan.H, t = (plan.F - behind) / 2 + 3, x = (plan.R - 7.2) / 2, z = (plan.F + behind) / 2;
    s.intensity = 0.62 * situation.light;
    if (Math.abs(c.right - b) < 0.05 && Math.abs(c.top - t) < 0.05) return;
    s.position.set(x + 3, plan.plant ? 60 : 24, z + 4); c.far = plan.plant ? 110 : 40; s.target.position.set(x, 0, z); Object.assign(c, { left: -b, right: b, top: t, bottom: -t }); c.updateProjectionMatrix();
  }

  /** Only ever one screen at a time, or the picture stutters. */
  private paintScreen(t: number, realMs: number) {
    this.screenTime += realMs;
    if (this.paints || this.screenTime < 90) return;
    this.screenTime = 0; this.paints = true;
    const l = screens(t), [s, html] = l[this.nextScreen++ % l.length];
    s.show(html()).catch(() => {}).finally(() => (this.paints = false));
  }

  private moveCamera(t: number, dt: number) {
    const c = this.controls, high = this.camera.aspect < 1;
    // In portrait format zoom out, so that the place fits into the picture
    const fov = this.wideShotOn ? FAR : high ? 58 : 38;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov = this.arrived ? this.camera.fov + (fov - this.camera.fov) * (1 - Math.exp(-dt * 3)) : fov; this.camera.updateProjectionMatrix(); }
    if (this.wideShotOn && !(this.follows && !this.free)) {
      const b = wideShot(plan, { ...this.edge, fov: this.camera.fov, aspect: this.camera.aspect, withoutStorage: high, rotation: high ? -14 : -8, tilt: high ? 46 : 32, street: high ? 5 : undefined }), k = this.arrived ? 1 - Math.exp(-dt * 2.6) : 1;
      this.arrived = true;
      this.camera.position.lerp(new T.Vector3(...b.from), k); c.target.lerp(new T.Vector3(...b.to), k); c.update(); this.slide(dt, 0);
      return;
    }
    if (this.follows && !this.free) {
      const g = this.A.groups.find(x => x.order === this.follows);
      if (!g || t > g.goes) this.follows = null;
      else {
        const o = new T.Vector3(...this.placeOf(g, t)), k = 1 - Math.exp(-dt * 2.2), behind = o.z < -1.5;
        c.target.lerp(o, k);
        this.camera.position.lerp(o.clone().add(new T.Vector3(behind ? 1.75 : 1.9, behind ? 1.25 : 1.35, behind ? (o.y < 1.19 ? 1.7 : 2.4) : 3.6)), k * 0.75);
      }
    } else if (this.flight) {
      const f = this.flight; f.t = Math.min(1, f.t + dt / 1.5);
      const e = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
      this.camera.position.lerpVectors(f.eye0, f.eye1, e); this.camera.position.y += Math.sin(e * Math.PI) * Math.min(1.6, f.eye0.distanceTo(f.eye1) * 0.12); c.target.lerpVectors(f.target0, f.target1, e);
      if (f.t >= 1) this.flight = null;
    }
    this.slide(dt, this.edge.bottom - this.edge.top);
    c.target.set(T.MathUtils.clamp(c.target.x, -8, plan.R + 1.5), T.MathUtils.clamp(c.target.y, 0.2, 4), T.MathUtils.clamp(c.target.z, plan.plant ? -40 : plan.H, plan.F + 3));
    c.update();
  }

  private offset = 0;
  /** Close up, the middle of the picture moves above the bar. In the wide shot it is included already. */
  private slide(dt: number, bottom: number) {
    const target = bottom / 2, { clientWidth: b, clientHeight: h } = this.host;
    this.offset += (target - this.offset) * (1 - Math.exp(-dt * 3));
    if (this.offset < 0.002) this.camera.clearViewOffset(); else this.camera.setViewOffset(b, h, 0, this.offset * h, b, h);
  }

  /** When it gets slow, the resolution goes down, when it runs easily, it goes up again. */
  private adjust(realMs: number) {
    if (location.hash.includes('probe')) return;
    if (realMs < 250) this.average += (realMs - this.average) * 0.06;
    this.framesPerSecond = 1000 / this.average;
    if (this.frameNo % 45) return;
    const before = this.density, top = Math.min(devicePixelRatio, AT_MOST);
    // Rather a little softer than jerky. Upwards only slowly, or it jumps back and forth
    if (this.average > 21 && this.density > 0.6) { this.density = Math.max(0.6, this.density * 0.85); this.lastDown = this.frameNo; }
    else if (this.average < 17.2 && this.density < top && this.frameNo - this.lastDown > 900) this.density = Math.min(top, this.density * 1.08);
    if (this.density !== before) this.size();
  }
}
