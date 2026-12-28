// What happens outside: van and storage, coaches, people on their way to work and home. All from the recording.
import * as T from 'three';
import type { Motion } from './motion';
import { Builder, PAINT, canvas, MATT, STEEL } from './construction';
import type { Pose } from './figures';
import type { FloorPlan, Place } from './floor-plan';
import { UNLOADING, poseOf, storagePlace, planNext, ROLLS, rolls, lane, vanDeparture, type Ride } from './bus-stop';
import { pickupCounter } from './line';
import { Swarm } from './swarm';
import { bus, G_CRATE_BUN, G_CRATE_PATTY, van } from './goods';
import { words } from '../i18n';

function putDown(f: T.Object3D, ...[x, stop, shelfBoard, outside]: Parameters<typeof lane>) {
  const { z, spin } = lane(x, stop, shelfBoard, outside);
  f.position.set(x, -0.34, z); f.rotation.y = spin;
}
const SLOTS = 12, PER_TRAY = 4, BUS_COLOURS = ['#e0a23a', '#3f8a86', '#c8452f', '#5b7fb0'];

export class Kerb {
  /** For each colour as many as can be seen at once. */
  private buses = BUS_COLOURS.map(f => [bus(f), bus(f)]);
  private schedule: Ride[] = [];
  private van = van();
  private counter = new T.Group();
  private counterSign?: T.Mesh;
  private shelf = new T.Group();
  private crates: Record<'buns' | 'patties', Swarm>;

  constructor(private where: T.Object3D) {
    for (const x of [...this.buses.flat(), this.van]) { x.visible = false; where.add(x); }
    this.crates = { buns: new Swarm(where, G_CRATE_BUN, MATT, 24), patties: new Swarm(where, G_CRATE_PATTY, MATT, 24) };
    const s = new Builder(), l = new Builder();
    for (const x of [-2.75, 0, 2.75]) for (const z of [-0.26, 0.26]) s.crate(0.06, 2.2, 0.06, '#aeb6ba', x, 0, z, 0.01);
    for (let i = 0; i < 3; i++) s.crate(5.56, 0.05, 0.6, '#c9cecf', 0, 0.2 + i * 0.66, 0, 0.01);
    l.crate(6.3, 0.12, 2.6, '#d8cfc0', 0, -0.13, 0.5, 0.03).crate(6.1, 2.75, 0.1, '#8a5a2c', 0, 0, -0.5, 0.02).crate(6.5, 0.1, 1.7, '#f0e4cf', 0, 2.75, 0.2, 0.03, [0.1, 0, 0]);
    this.shelf.add(s.mesh(STEEL), l.mesh(PAINT));
    where.add(this.shelf);
    const t = new Builder().crate(3.2, 0.95, 0.7, '#c8452f', 0, 0, 0, 0.04).crate(3.4, 0.07, 0.86, '#f0e4cf', 0, 0.95, 0, 0.02);
    for (const x of [-1.5, 1.5]) t.crate(0.07, 2.35, 0.07, '#2a2f36', x, 0, -0.2, 0.01);
    this.counter.add(t.mesh(PAINT)); this.counter.visible = false; where.add(this.counter);
  }
  /** Only with the first frame: before that the language is not settled. */
  private label() {
    const sign = canvas(1260, 160, c => { c.fillStyle = '#2f6a66'; c.fillRect(0, 0, 1260, 160); c.font = '700 112px "Noto Sans","Open Sans",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff3e2'; c.fillText(words.storage, 630, 84); }, true);
    const board = new T.Mesh(new T.PlaneGeometry(6.3, 0.8), new T.MeshBasicMaterial({ map: sign, toneMapped: false })); board.position.set(0, 2.62, 1.08);
    this.shelf.add((this.board = board));
  }
  private board?: T.Mesh;

  /** Which bus this group gets off, and where its door is. */
  door(A: Motion, p: FloorPlan, g: { nr: number; arrivedAt: number }): Place | null {
    planNext(A.a, this.schedule);
    let i = A.a.busArrival?.[g.nr] ?? -1;
    if (!A.a.busArrival) { const fits = this.schedule.flatMap((b, i) => (g.arrivedAt > b.arrivedAt + 2 && g.arrivedAt < b.arrivedAt + 74 ? [i] : [])); i = fits.length ? fits[g.nr % fits.length] : -1; }
    return i < 0 || !this.schedule[i] ? null : [poseOf(p, this.schedule[i].row) - 3.4, p.shelfBoard + 0.55];
  }

  private newBus(colour: number) { const b = bus(BUS_COLOURS[colour]); this.where.add(b); return b; }

  putAt(A: Motion, p: FloorPlan, t: number, beat: number, figure: (id: string, nr: number, x: number, z: number, r: number, h: Pose, y: number) => void) {
    for (const b of this.buses.flat()) b.visible = false;
    planNext(A.a, this.schedule);
    const shown = [0, 0, 0, 0];
    this.schedule.forEach(({ arrivedAt, from, row }, i) => {
      if (t < arrivedAt - ROLLS || t > from + 12) return;
      const stop = poseOf(p, row), x = rolls(stop, arrivedAt, from, t)!, f = i % 4, b = (this.buses[f][shown[f]++] ??= this.newBus(f));
      b.visible = true;
      putDown(b, x, stop, p.shelfBoard);
    });

    // Old recordings know no takeaway, there is no counter in them either
    this.counter.visible = !!A.a.busArrival;
    if (this.counter.visible) {
      if (!this.counterSign) {
        const image = canvas(960, 200, c => { c.fillStyle = '#2f6a66'; c.fillRect(0, 0, 960, 200); c.font = '700 120px "Noto Sans","Open Sans",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff3e2'; c.fillText(words.pickUp, 480, 106); }, true);
        this.counterSign = new T.Mesh(new T.PlaneGeometry(3.1, 0.65), new T.MeshBasicMaterial({ map: image, toneMapped: false })); this.counterSign.position.set(0, 2.1, -0.14); this.counter.add(this.counterSign);
      }
      const w = pickupCounter(p); this.counter.position.set(w.x, -0.2, w.z);
    }

    const storage = A.storage.view(), o = storagePlace(p);
    this.shelf.visible = !!storage?.counted; this.van.visible = false;
    if (!storage?.counted) return;
    if (!this.board) this.label();
    this.shelf.position.set(o.x, 0, o.z); this.shelf.scale.setScalar(o.k);
    const missing = { buns: 0, patties: 0 };
    for (const f of A.deliveries) {
      if (t < f.here - ROLLS || t > f.here + 200) continue;
      const x = rolls(o.x, f.here, vanDeparture(f.here, this.schedule), t);
      if (x === null) continue;
      // To the right of the storage the kerb is mostly free. If a bus stands there, the van comes in the outer lane too
      this.van.visible = true;
      putDown(this.van, x, o.x, p.shelfBoard, this.schedule.some(b => b.arrivedAt - ROLLS < f.here && b.from + 12 > f.here - ROLLS && poseOf(p, b.row) > o.x));
      if (t < f.here || t > f.here + UNLOADING) continue;
      // Three trips with the hand truck. Only what was really carried there is put on the shelf
      const gait = ((t - f.here) / UNLOADING) * 3, n = Math.floor(gait), q = gait - n, there = q < 0.5, w = there ? q * 2 : 2 - q * 2, here = (n + (there ? w * 0.2 : 1)) / 3;
      if (t < f.here + UNLOADING) { missing.buns += f.buns * (1 - Math.min(1, here)); missing.patties += f.patties * (1 - Math.min(1, here)); }
      const from = p.shelfBoard + 0.5, until = o.z + 1.1 * o.k, z = from + (until - from) * w;
      figure('driver', 27, o.x + 0.3, z, there ? Math.PI : 0, { walk: 1, armL: -1.1, armR: -1.1 }, z > p.F ? -0.2 : 0);
      if (there) for (let k = 0; k < 4; k++) this.crates[k % 2 ? 'patties' : 'buns'].putAt(o.x + 0.3, (z > p.F ? -0.2 : 0) + 0.12 + k * 0.28, z - 0.55, 0);
    }
    for (const [goods, side] of [['buns', -1], ['patties', 1]] as const) {
      const full = Math.max(0, storage[goods] - missing[goods]), n = Math.min(SLOTS, Math.ceil((full / storage.capacity) * SLOTS));
      for (let i = 0; i < n; i++) this.crates[goods].putAt(o.x + side * (0.42 + (i % PER_TRAY) * 0.62) * o.k, (0.25 + Math.floor(i / PER_TRAY) * 0.66) * o.k, o.z, 0, o.k);
    }
    void beat;
  }
}
