// The place and the street in front of it. All measures in metres.
import * as T from 'three';
import { Builder, exact, PAINT, NORMAL, fabric, canvas, glows, MATT, STEEL } from './construction';
import { BEHIND, LEFT, type Belt, type House, type FloorPlan, type Street, type Plant } from './floor-plan';
import { Swarm } from './swarm';
import { words } from '../i18n';

const noise = (c: CanvasRenderingContext2D, b: number, h: number, a: number, n: number) => { let s = 7; const z = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n; i++) { const v = z() > 0.5 ? 255 : 0; c.fillStyle = `rgba(${v},${v},${v},${a * z()})`; c.fillRect(z() * b, z() * h, 1 + z() * 2, 1 + z() * 2); } };

const groundTex = canvas(1024, 1024, c => {
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#e9dcc3' : '#b5573f'; c.fillRect(i * 256, j * 256, 256, 256); c.strokeStyle = 'rgba(70,40,30,.35)'; c.lineWidth = 3; c.strokeRect(i * 256, j * 256, 256, 256); }
  noise(c, 1024, 1024, 0.05, 30000);
});
const tileTex = canvas(1024, 512, c => {
  c.fillStyle = '#c9bfae'; c.fillRect(0, 0, 1024, 512);
  for (let r = 0; r < 8; r++) for (let i = -1; i < 9; i++) { const v = 236 + ((i * 7 + r * 13) % 5) * 3; c.fillStyle = `rgb(${v},${v - 6},${v - 18})`; c.beginPath(); c.roundRect(i * 128 + (r % 2) * 64 + 3, r * 64 + 3, 122, 58, 5); c.fill(); }
});
const plasterTex = canvas(512, 512, c => { c.fillStyle = '#2f6a66'; c.fillRect(0, 0, 512, 512); noise(c, 512, 512, 0.06, 26000); });
const asphaltTex = canvas(1024, 1024, c => { c.fillStyle = '#474360'; c.fillRect(0, 0, 1024, 1024); noise(c, 1024, 1024, 0.16, 90000); });
const slabTex = canvas(512, 512, c => { c.fillStyle = '#8983a0'; c.fillRect(0, 0, 512, 512); noise(c, 512, 512, 0.08, 20000); c.strokeStyle = 'rgba(46,36,84,.30)'; c.lineWidth = 4; for (const x of [0, 256, 512]) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 512); c.moveTo(0, x); c.lineTo(512, x); c.stroke(); } });

/** Surface whose pattern sticks to the world, even when it grows. */
function surface(b: number, h: number, u0: number, v0: number, dims: number) {
  const g = new T.PlaneGeometry(b, h), uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + b / 2 + u0) / dims, (p.getY(i) + h / 2 + v0) / dims);
  return g;
}

export class Room extends T.Group {
  private growing = new T.Group();
  private shown = '';
  private ground = fabric({ map: groundTex, roughness: 0.32, envMapIntensity: 0.6 });
  private tile = fabric({ map: tileTex, roughness: 0.22 });
  private plaster = fabric({ map: plasterTex, roughness: 0.85 });
  readonly sign: T.Mesh;
  private carrier = new T.Group();
  private streets: KitchenLine[] = [];

  constructor() {
    super();
    this.add(this.growing);
    const neon = canvas(2048, 384, c => {
      c.font = 'italic 800 250px "Noto Sans","Open Sans",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const [w, f] of [[40, 'rgba(255,60,35,.10)'], [24, 'rgba(255,70,40,.22)'], [13, '#ff5a36']] as const) { c.lineWidth = w; c.strokeStyle = f; c.lineJoin = 'round'; c.strokeText('Scalable Kitchen', 1024, 196); }
      c.fillStyle = '#ffe3c4'; c.fillText('Scalable Kitchen', 1024, 196);
    }, true);
    this.sign = new T.Mesh(new T.PlaneGeometry(8.2, 1.54), new T.MeshBasicMaterial({ map: neon, transparent: true, color: new T.Color(1.12, 1.12, 1.12), toneMapped: false, depthWrite: false }));
    const carrier = new Builder();
    for (const x of [-3.2, 0, 3.2]) carrier.crate(0.07, 1.3, 0.07, '#23292e', x, -0.95, -0.15);
    this.carrier.add(this.sign, carrier.mesh(MATT));
    this.add(this.carrier);
  }

  /** fresh: how far new kitchen lines have been put up, from 0 to 1. */
  putAt(g: FloorPlan, fresh: (i: number) => number) {
    this.carrier.position.set(g.sign.x, g.sign.y, g.H + 0.1); this.carrier.scale.setScalar(g.sign.dims);
    while (this.streets.length < g.streets.length) { const s = new KitchenLine(); this.streets.push(s); this.add(s); }
    this.streets.forEach((s, i) => { s.visible = i < g.streets.length && fresh(i) > 0; if (s.visible) s.putAt(g.streets[i], fresh(i), g.H); });
    const { R, F, H, open } = g, k = [R, F, H].map(x => x.toFixed(3)).join() + open;
    if (k === this.shown) return;
    this.shown = k;
    for (const m of this.growing.children as T.Mesh[]) m.geometry.dispose();
    this.growing.clear();
    const b = R - LEFT, t = F - H, mx = (R + LEFT) / 2, mz = (F + H) / 2;
    const put = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, rx = 0, ry = 0) => { const n = new T.Mesh(g, m); n.position.set(x, y, z); n.rotation.set(rx, ry, 0, 'YXZ'); n.receiveShadow = n.castShadow = true; this.growing.add(n); return n; };
    put(surface(b, t, 0, -t, 2.6), this.ground, mx, 0.002, mz, -Math.PI / 2);
    put(surface(b, 1.9, 0, 0, 1.6), this.tile, mx, 0.95, H);
    put(surface(b, 1.5, 0, 0, 2), this.plaster, mx, 2.65, H);
    put(surface(t, 1.1, -t, 0, 1.6), this.tile, LEFT, 0.55, mz, 0, Math.PI / 2);
    put(surface(t, 2.3, -t, 0, 2), this.plaster, LEFT, 2.25, mz, 0, Math.PI / 2);
    const u = new Builder();
    u.crate(b + 0.5, 0.24, t + 0.5, '#d8cfc0', mx, -0.24, mz, 0.05);
    u.crate(b + 0.34, 3.46, 0.16, '#24504d', mx + 0.02, 0, H - 0.09, 0.03).crate(0.16, 3.46, t + 0.2, '#24504d', LEFT - 0.09, 0, mz, 0.03);
    u.crate(b + 0.4, 0.09, 0.26, '#f0e4cf', mx + 0.02, 3.42, H - 0.06, 0.03).crate(0.26, 0.09, t + 0.28, '#f0e4cf', LEFT - 0.06, 3.42, mz, 0.03);
    u.crate(b, 0.06, 0.05, '#c8452f', mx, 1.9, H + 0.02, 0.02).crate(0.05, 0.06, t, '#c8452f', LEFT + 0.02, 1.08, mz, 0.02);
    // Low railing on the right and in front, with a gap for the entrance
    u.crate(0.12, 0.42, t - 1.2, '#f0e4cf', R, 0, mz + 0.6, 0.04);
    if (!open) u.crate(R - -3.7, 0.42, 0.12, '#f0e4cf', (R + -3.7) / 2, 0, F, 0.04);
    const n = u.mesh(PAINT);
    this.growing.add(n);
    // Plants at the corners
    const p = new Builder();
    for (const [x, z] of [[open ? LEFT + 0.5 : -3.45, F - 0.42], [R - 0.45, F - 0.45], [LEFT + 0.5, BEHIND + 3.4]]) {
      p.pipe(0.2, 0.15, 0.36, '#d9a066', x, 0, z);
      for (let i = 0; i < 9; i++) { const w = i * 2.4; p.sphere(0.17, i % 2 ? '#4f8a4c' : '#3e7543', x + Math.cos(w) * 0.13, 0.52 + (i % 3) * 0.16, z + Math.sin(w) * 0.13, [1, 1.35, 1]); }
    }
    this.growing.add(p.mesh(MATT));
  }
}

// --- A kitchen line: buns, grill, assembly, service and the counter in front ---

/** Every block stands around its own centre, so that stations can move apart. */
function block(width: number, more: (s: Builder, l: Builder) => void) {
  const s = new Builder(), l = new Builder(), n = Math.round(width / 0.75);
  l.crate(width, 0.8, 0.72, '#ece5d8', 0, 0.06, 0, 0.03);
  s.crate(width + 0.05, 0.07, 0.82, '#dfe3e4', 0, 0.86, 0.02, 0.02);
  for (let i = 0; i < n; i++) s.crate(0.24, 0.025, 0.03, '#c9cecf', -width / 2 + (i + 0.5) * (width / n), 0.68, 0.375, 0.01);
  more(s, l);
  return [s.geo(), l.geo()] as const;
}
const COLOURS = ['#6fae4e', '#d2463a', '#f0c93d', '#efe6d2', '#b9d678', '#c98a4a'];
function ingredients(width: number) {
  return block(width, (s, l) => {
    const n = Math.round((width - 0.25) / 0.46), r = width / 2;
    for (let i = 0; i < n; i++) { const x = -((n - 1) / 2) * 0.46 + i * 0.46; s.crate(0.38, 0.13, 0.2, '#c9cecf', x, 0.93, -0.24, 0.02); for (let k = 0; k < 7; k++) l.sphere(0.055, COLOURS[i % 6], x + ((k * 37) % 26) / 100 - 0.13, 1.05, -0.24 + ((k * 17) % 10) / 100 - 0.05, [1, 0.6, 1]); }
    // Sauce bottles
    for (const [x, f] of [[-r + 0.15, '#c8352a'], [r - 0.15, '#e9b52f'], [r - 0.03, '#c8352a']] as const) l.pipe(0.042, 0.05, 0.2, f, x, 0.93, 0.12).pipe(0.008, 0.03, 0.09, '#f4efe4', x, 1.13, 0.12);
  });
}
const BLOCK = {
  // The toaster on the right
  Buns: block(2.3, s => { s.crate(0.5, 0.3, 0.42, '#d5dadc', 0.78, 0.93, 0, 0.05).crate(0.4, 0.02, 0.05, '#1e2225', 0.78, 1.225, -0.09, 0.005).crate(0.4, 0.02, 0.05, '#1e2225', 0.78, 1.225, 0.09, 0.005); }),
  // Grill plate with splash guard, next to it the warmer
  Grill: block(2.3, (s, l) => {
    // On the left the box of raw patties, on the floor to the right the bin
    l.crate(0.24, 0.1, 0.34, '#f1f4f5', -1.02, 0.93, 0.12, 0.02).pipe(0.095, 0.095, 0.03, '#e0857c', -1.02, 1.03, 0.12, 20).pipe(0.17, 0.14, 0.42, '#5a6469', 1.3, 0, 0.62, 20);
    s.crate(1.06, 0.07, 0.62, '#34383c', -0.42, 0.93, 0, 0.02).crate(1.12, 0.12, 0.05, '#c8cdce', -0.42, 0.93, -0.32, 0.02);
    s.crate(0.86, 0.05, 0.6, '#d5d9da', 0.64, 0.93, 0, 0.02).crate(0.9, 0.05, 0.6, '#d5d9da', 0.64, 1.42, 0, 0.02);
    for (const x of [0.23, 1.05]) s.crate(0.035, 0.45, 0.035, '#d5d9da', x, 0.97, -0.24);
  }),
  small: ingredients(4.4),
  large: ingredients(6.6),
  Service: block(2.5, s => {
    s.crate(1.9, 0.04, 0.5, '#d5d9da', 0, 1.4, -0.05, 0.02);
    for (const x of [-0.89, 0.89]) s.crate(0.04, 0.5, 0.04, '#d5d9da', x, 0.93, -0.24);
  }),
};
/** Low counter between the kitchen and the guests. It begins at 0 on the left. */
const counter = (width: number) => {
  const b = new Builder();
  b.crate(width, 0.62, 0.3, '#c8452f', width / 2, 0.05, 0, 0.05).crate(width + 0.16, 0.06, 0.44, '#dccfb8', width / 2, 0.67, 0, 0.025);
  for (let i = 0; i < Math.floor(width / 0.51); i++) b.crate(0.03, 0.52, 0.02, '#e9dcc3', 0.27 + i * 0.51, 0.1, 0.155, 0.008);
  return b.geo();
};
const COUNTER = { small: counter(8.7), large: counter(10.9) };
const WARM = { grill: new T.PlaneGeometry(0.78, 0.48), service: new T.PlaneGeometry(1.7, 0.1), a: glows('#ff9a45', 2.4), b: glows('#ffb066', 2.6) };
/** Without a wall behind them the screens hang on a rail. */
const RAIL = (() => {
  const b = new Builder();
  b.crate(14.9, 0.07, 0.07, '#2a3036', 0, 3.2, 0, 0.01);
  for (const x of [-7.4, 7.4]) b.crate(0.08, 3.2, 0.08, '#2a3036', x, 0, 0, 0.01);
  return b.geo();
})();

class KitchenLine extends T.Group {
  private parts = new Map<string, T.Group>();
  private counters: Record<'small' | 'large', T.Mesh>;
  private rail = this.mesh(RAIL, MATT);
  constructor() {
    super();
    for (const [n, [s, l]] of Object.entries(BLOCK)) {
      const g = new T.Group();
      g.add(this.mesh(s, STEEL), this.mesh(l, PAINT));
      if (n === 'Grill' || n === 'Service') { const w = n === 'Grill' ? new T.Mesh(WARM.grill, WARM.a) : new T.Mesh(WARM.service, WARM.b); w.rotation.x = Math.PI / 2; w.position.set(n === 'Grill' ? 0.64 : 0, n === 'Grill' ? 1.415 : 1.395, 0); g.add(w); }
      this.parts.set(n, g);
      this.add(g);
    }
    this.counters = { small: this.mesh(COUNTER.small, PAINT), large: this.mesh(COUNTER.large, PAINT) };
    this.add(this.counters.small, this.counters.large, this.rail);
  }
  private mesh(g: T.BufferGeometry, m: T.Material) { const n = new T.Mesh(g, m); n.castShadow = n.receiveShadow = true; return n; }
  putAt(s: Street, here: number, H: number) {
    this.position.set(s.x, (1 - here) * 3.5, s.z);
    for (const [n, g] of this.parts) {
      const building = n === 'small' || n === 'large';
      g.visible = !building || (n === 'large') === s.large;
      g.position.set(s.station[building ? 'Assembly' : (n as 'Buns')] - s.x, 0, BEHIND + 0.42);
    }
    for (const n of ['small', 'large'] as const) { this.counters[n].visible = (n === 'large') === s.large; this.counters[n].position.set(-6.2, 0, -1.22); }
    this.rail.visible = BEHIND + s.z > H + 1; this.rail.position.set(1.05, 0, BEHIND + 0.1);
  }
}

// --- The plant: every step in its own building ---

const BUILDING = {
  Buns: { sign: () => words.buns, wall: '#8a5a2c', light: '#e3c08a', ground: ['#f0dcb4', '#d9a55c'] },
  Grill: { sign: () => words.grill2, wall: '#5c2a26', light: '#d08a6a', ground: ['#d8cfc6', '#7d4a40'] },
  Assembly: { sign: () => words.assembly, wall: '#24504d', light: '#5fb3ad', ground: ['#e6e4d6', '#5f8f86'] },
  Service: { sign: () => words.service, wall: '#3b3a66', light: '#b9a2ff', ground: ['#e8e2ee', '#7a74a8'] },
} as const;

function house(g: House, blocks: { x: number; z: number }[]) {
  const where = new T.Group(), a = BUILDING[g.station], b = g.right - g.left, t = g.front - g.behind, mx = (g.left + g.right) / 2, mz = (g.front + g.behind) / 2, u = new Builder();
  const tiles = canvas(256, 256, c => { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { c.fillStyle = a.ground[(i + j) % 2]; c.fillRect(i * 128, j * 128, 128, 128); } });
  const ground = new T.Mesh(surface(b, t, 0, 0, 1.7), fabric({ map: tiles, roughness: 0.4, envMapIntensity: 0.6 })); ground.rotation.x = -Math.PI / 2; ground.position.set(mx, 0.004, mz); ground.receiveShadow = true;
  u.crate(b + 0.5, 0.24, t + 0.5, '#d8cfc0', mx, -0.24, mz, 0.05);
  u.crate(b + 0.3, 3.4, 0.16, a.wall, mx, 0, g.behind - 0.09, 0.03).crate(0.16, 3.4, t + 0.2, a.wall, g.left - 0.09, 0, mz, 0.03);
  u.crate(b + 0.4, 0.09, 0.26, '#f0e4cf', mx, 3.36, g.behind - 0.06, 0.03).crate(0.26, 0.09, t + 0.28, '#f0e4cf', g.left - 0.06, 3.36, mz, 0.03);
  u.crate(0.12, 0.42, t, '#f0e4cf', g.right, 0, mz, 0.04);
  for (const s of [-1, 1]) u.crate(b / 2 - 1.6, 0.42, 0.12, '#f0e4cf', mx + s * (b / 4 + 0.8), 0, g.front, 0.04);
  if (g.station === 'Grill') for (const x of [g.right - 2.2, g.right - 5.2]) u.pipe(0.42, 0.55, 7.5, '#8d5b4c', x, 0, g.behind - 1.2).pipe(0.5, 0.5, 0.3, '#f0e4cf', x, 6.6, g.behind - 1.2);
  if (g.station === 'Buns') u.pipe(1.3, 1.3, 5.2, '#e8d9b8', mx, 0, g.behind - 1.9, 32).shape(new T.SphereGeometry(1.3, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#d9c69a', mx, 5.2, g.behind - 1.9);
  // Poles the screens hang on
  for (const o of blocks) for (const s of [-0.5, 0.5]) u.crate(0.05, 2.85, 0.05, '#2a3036', o.x + s, 0, o.z + BEHIND + 0.02, 0.01);
  where.add(ground, u.mesh(PAINT));
  const text = a.sign(), neon = canvas(1536, 256, c => {
    c.font = 'italic 800 180px "Noto Sans","Open Sans",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.globalAlpha = 0.25; c.lineWidth = 26; c.strokeStyle = a.light; c.strokeText(text, 768, 132); c.globalAlpha = 1; c.lineWidth = 9; c.strokeText(text, 768, 132); c.fillStyle = '#fff6e6'; c.fillText(text, 768, 132);
  }, true), dims = Math.min(3.2, Math.max(2.2, b / 5));
  const sign = new T.Mesh(new T.PlaneGeometry(6 * dims, dims), new T.MeshBasicMaterial({ map: neon, transparent: true, toneMapped: false, depthWrite: false })); sign.position.set(mx, 3.6 + dims / 2, g.behind + 0.05);
  where.add(sign);
  const [steel, paint] = BLOCK[g.station === 'Assembly' ? 'large' : g.station], m = new T.Matrix4();
  for (const [f, fabric] of [[steel, STEEL], [paint, PAINT]] as const) {
    const n = new T.InstancedMesh(f, fabric, blocks.length); n.castShadow = n.receiveShadow = true; n.frustumCulled = false;
    blocks.forEach((o, i) => n.setMatrixAt(i, m.makeTranslation(o.x, 0, o.z + BEHIND + 0.42))); where.add(n);
  }
  return where;
}
function conveyor({ from: [x0, z0], to: [x1, z1] }: Belt) {
  const long = Math.hypot(x1 - x0, z1 - z0), b = new Builder(), n = Math.max(2, Math.round(long / 2.2));
  b.crate(long, 0.09, 0.62, '#23282c', 0, 0.86, 0, 0.02);
  for (const s of [-1, 1]) b.crate(long, 0.12, 0.05, '#e0a23a', 0, 0.88, s * 0.34, 0.01);
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) b.crate(0.06, 1.1, 0.06, '#8d9499', -long / 2 + (i / n) * long, -0.24, s * 0.3, 0.01);
  const m = b.mesh(PAINT); m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  return m;
}
export class Site extends T.Group {
  private houses: T.Group[] = [];
  private belts: T.Object3D[] = [];
  private forWhom: Plant | null = null;
  /** here: how far building i has come out of the ground, from 0 to 1. */
  putAt(g: FloorPlan, here: (i: number) => number) {
    this.visible = !!g.plant;
    if (!g.plant) return;
    if (!this.forWhom) {
      this.forWhom = g.plant;
      this.houses = g.plant.building.map(h => house(h, g.blocks[h.station])); this.belts = g.plant.belts.map(conveyor);
      const tor = new Builder().crate(6.4, 2.7, 0.1, '#17141f', g.plant.middle, 0, BEHIND + 0.03, 0.02).crate(6.8, 0.16, 0.2, '#f0e4cf', g.plant.middle, 2.7, BEHIND + 0.05, 0.03).mesh(MATT);
      this.add(...this.houses, ...this.belts, tor);
      this.traverse(o => { if (o instanceof T.Mesh) this.fresh(o.material); });
    }
    this.houses.forEach((h, i) => { const k = here(i); h.visible = k > 0; h.position.y = (1 - k) * -7; });
    for (const b of this.belts) b.visible = here(3) >= 1;
  }
  /** Reports materials that are only added now. */
  fresh: (m: T.Material) => void = () => {};
}

/** A table and three chairs, fine and coarse. */
const tableShape = () => new Builder().pipe(0.56, 0.56, 0.05, '#c58a52', 0, 0.7, 0, 40).pipe(0.575, 0.575, 0.03, '#8d5a33', 0, 0.685, 0, 40).pipe(0.045, 0.055, 0.66, '#2d3338', 0, 0.03, 0).pipe(0.25, 0.28, 0.035, '#2d3338', 0, 0, 0, 32).geo();
const chairShape = () => {
  const s = new Builder();
  s.crate(0.42, 0.05, 0.4, '#d98a3d', 0, 0.38, 0, 0.02).crate(0.4, 0.34, 0.045, '#d98a3d', 0, 0.52, -0.2, 0.02, [-0.12, 0, 0]);
  for (const a of [-0.17, 0.17]) for (const c of [-0.15, 0.15]) s.pipe(0.014, 0.014, 0.38, '#2d3338', a, 0, c, 8);
  return s.geo();
};
const coarse = <X>(perform: () => X, k: number) => { exact.k = k; const x = perform(); exact.k = NORMAL; return x; };
export class Furniture {
  private fine: [Swarm, Swarm];
  private wide: [Swarm, Swarm];
  /** From the wide shot they are only dabs. */
  private far: [Swarm, Swarm];
  constructor(where: T.Object3D) {
    this.fine = [new Swarm(where, tableShape(), PAINT, 24), new Swarm(where, chairShape(), MATT, 72)];
    this.wide = [new Swarm(where, coarse(tableShape, 0.4), PAINT, 24), new Swarm(where, coarse(chairShape, 0.4), MATT, 72)];
    const dab = () => new Builder().pipe(0.56, 0.56, 0.06, '#c58a52', 0, 0.69, 0, 24).pipe(0.05, 0.2, 0.69, '#2d3338', 0, 0, 0, 12).geo(), stool = () => new Builder().crate(0.42, 0.06, 0.4, '#d98a3d', 0, 0.38, 0).crate(0.4, 0.34, 0.05, '#d98a3d', 0, 0.5, -0.2).geo();
    this.far = [new Swarm(where, coarse(dab, 0.36), PAINT, 24), new Swarm(where, coarse(stool, 0.36), MATT, 72)];
  }
  putAt(x: number, y: number, z: number, wide: 0 | 1 | 2) {
    const [table, chair] = [this.fine, this.wide, this.far][wide];
    table.putAt(x, y, z);
    for (const [a, c, r] of [[0, -0.72, 0], [-0.78, 0.05, Math.PI / 2], [0.78, 0.05, -Math.PI / 2]]) chair.putAt(x + a, y, z + c, r);
  }
}

/** Pavement, road and houses. The front part moves with the kerb, so that there is room at the door. */
export class Surroundings extends T.Group {
  private front = new T.Group();
  private right = new T.Group();
  private behind = new T.Group();
  putAt(g: FloorPlan, plant: number) { this.front.position.z = g.shelfBoard - 12.7; this.right.position.x = g.R - 11.7; this.behind.position.z = -34 * plant + (g.H + 22) * (1 - plant); }
  constructor() {
    super();
    const g = this.front;
    const ground = new T.Mesh(surface(700, 500, 0, 0, 5), fabric({ map: asphaltTex, roughness: 0.8 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.34; ground.receiveShadow = true;
    const pavement = new T.Mesh(surface(460, 150, 0, 0, 1.6), fabric({ map: slabTex, roughness: 0.85 })); pavement.rotation.x = -Math.PI / 2; pavement.position.set(25, -0.2, -62.4); pavement.receiveShadow = true;
    this.add(ground, this.front, this.right, this.behind); g.add(pavement);
    const b = new Builder(), light = new Builder(), idle = new Builder(), re = new Builder();
    b.crate(460, 0.16, 0.24, '#b9aecf', 25, -0.36, 12.7, 0.04);
    for (let i = -40; i < 60; i++) if (i < 1 || i > 3) b.crate(1.7, 0.012, 0.16, '#d6cde6', i * 4, -0.34, 17, 0.004);
    // Trees and street lamps
    const tree = (where: Builder, x: number, z: number, s: number) => {
      where.pipe(0.09 * s, 0.14 * s, 1.7 * s, '#5d4334', x, -0.2, z, 10);
      for (let i = 0; i < 10; i++) { const w = i * 2.39; where.sphere(0.75 * s, i % 2 ? '#4c7d68' : '#3c6857', x + Math.cos(w) * 0.55 * s, (2.2 + (i % 4) * 0.42) * s, z + Math.sin(w) * 0.55 * s); }
    };
    tree(b, -10.5, 9.5, 1.15); tree(idle, -11.5, 0.5, 1.3); tree(re, 22.6, 9.8, 1); tree(re, 21.4, -4.6, 1.2);
    for (const x of [-9.5, 15.6, 33, 49, 66, 83]) { b.pipe(0.045, 0.07, 3.9, '#2a2f36', x, -0.2, 12.2, 12).crate(0.7, 0.06, 0.1, '#2a2f36', x, 3.7, 11.9, 0.02); light.sphere(0.17, '#ffffff', x, 3.52, 11.75); }
    // Zebra crossing, benches and flower tubs at the kerb
    for (let i = 0; i < 8; i++) b.crate(0.55, 0.012, 3.2, '#cfc4ee', 5.2 + i * 1.05, -0.338, 15.2, 0.004);
    for (const x of [-4.6, 13, 20, 40, 56]) { b.crate(1.9, 0.07, 0.5, '#c58a52', x, 0.24, 11.1, 0.02).crate(1.9, 0.34, 0.06, '#c58a52', x, 0.42, 10.86, 0.02, [-0.14, 0, 0]); for (const q of [-0.75, 0.75]) b.crate(0.07, 0.44, 0.42, '#2a2f36', x + q, -0.2, 11.1, 0.01); }
    for (const x of [-6.6, -2.6, 11, 15, 18, 22.2, 38, 42]) { b.pipe(0.42, 0.34, 0.5, '#d8cfe8', x, -0.2, 11.1, 20); for (let k = 0; k < 9; k++) { const w = k * 2.4, r = k ? 0.26 : 0; b.sphere(0.17, k % 3 ? '#3f7a5c' : '#4a8a66', x + Math.cos(w) * r, 0.4, 11.1 + Math.sin(w) * r); b.sphere(0.07, k % 2 ? '#d9a2ff' : '#ff9ec4', x + Math.cos(w) * r, 0.56, 11.1 + Math.sin(w) * r); } }
    g.add(b.mesh(MATT), new T.Mesh(light.geo(), glows('#ffd9a0', 5)));
    this.add(idle.mesh(MATT)); this.right.add(re.mesh(MATT));
    // Houses in the background, only outline and windows
    let s = 11; const z = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      const br = 6 + z() * 5, h = 5 + z() * 9 + (i % 5 === 2 ? 6 : 0), x = i < 21 ? -78 + i * 9.6 : -76 + (i - 21) * 10.5, deep = i < 21 ? -34 - z() * 16 : 38 + z() * 10;
      const windowTex = canvas(256, 512, c => {
        c.fillStyle = ['#4a4080', '#554788', '#433a76', '#5c4a86'][i % 4]; c.fillRect(0, 0, 256, 512);
        for (let a = 0; a < 6; a++) for (let e = 0; e < 12; e++) { c.fillStyle = z() > 0.62 ? ['#ffcf87', '#ffe0ae', '#ffb765'][Math.floor(z() * 3)] : '#262343'; c.fillRect(14 + a * 40, 16 + e * 41, 24, 26); }
      }, true);
      const m = new T.Mesh(new T.BoxGeometry(br, h, 4), new T.MeshBasicMaterial({ map: windowTex, color: '#7d6f92' })); m.position.set(x, h / 2 - 0.3, deep); (i < 21 ? this.behind : g).add(m);
    }
    }
}

export function sky() {
  return new T.Mesh(new T.SphereGeometry(170, 40, 24), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, uniforms: { k: { value: 1 } },
    vertexShader: 'varying vec3 r;void main(){r=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 r;uniform float k;void main(){float h=clamp(r.y,0.,1.);vec3 u=vec3(1.05,.42,.22),m=vec3(.42,.17,.38),o=vec3(.045,.05,.16);
      vec3 c=mix(u,m,smoothstep(0.,.2,h));c=mix(c,o,smoothstep(.12,.62,h));c+=vec3(.5,.2,.05)*exp(-pow(distance(normalize(r),normalize(vec3(.5,.05,-1.)))*2.4,2.));gl_FragColor=vec4(c*.62*k,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }));
}
