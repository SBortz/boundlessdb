// The floor plan: the number of tables and terminals decides where everything is. When the place grows, walls, kitchen and screens move.
// All measures in metres. x to the right, z towards the street.
import { STATIONS, type Station } from '../domain/events';

export type Place = [number, number];
export const LEFT = -7.2, BEHIND = -3.7;
/** Where somebody stands at the worktop, measured from the back of their kitchen line. */
export const WORK_LINE = -2.32;
/** Aisle between the counter and the guests. */
export const GAIT = 0.1;

export interface Street {
  x: number;
  z: number;
  large: boolean;
  /** Middle of each station, absolute. */
  station: Record<Station, number>;
  /** Where you get out between the counter and service. */
  exit: number;
}
/** One worktop with people in front of it. z is the back of the line, as in KitchenLine. */
export interface Block { x: number; z: number; large: boolean }
/** In the plant every step has its own building. */
export interface House { station: Station; left: number; right: number; behind: number; front: number }
/** Conveyor from one building to the next. */
export interface Belt { from: Place; to: Place; what: 'bun' | 'patty' | 'burger' }
export interface Plant { building: House[]; belts: Belt[]; middle: number }

export interface FloorPlan {
  tableCount: number;
  R: number;
  F: number;
  /** Back wall. */
  H: number;
  /** Kerb. */
  shelfBoard: number;
  streets: Street[];
  blocks: Record<Station, Block[]>;
  plant: Plant | null;
  tables: Place[];
  terminals: { x: number; z: number; spin: number }[];
  /** Terminals stand at the street instead of inside at the wall. */
  open: boolean;
  sign: { x: number; y: number; dims: number };
}

const SMALL: Record<Station, number> = { Buns: -4.95, Grill: -2.5, Assembly: 1.0, Service: 4.75 };
const LARGE: Record<Station, number> = { Buns: -4.95, Grill: -2.5, Assembly: 2.1, Service: 6.95 };
const DISTANCE = 15.6, DEPTH = 4.8, ROW = 2.25, COLUMN = 2.5;
export const streetCount = (tables: number) => (tables <= 24 ? 1 : tables <= 40 ? 2 : tables <= 80 ? 3 : 6);

/** Up to 24 tables: first one row, then two, then the extension on the right, then the terrace in front. */
const BEGINNING: Place[] = (() => {
  const s = [-2.7, -0.2, 2.3, 4.8], w = [7.5, 10.0];
  return [...s.map(x => [x, 1.5]), ...s.map(x => [x, 3.75]), ...[-0.75, 1.5, 3.75].flatMap(z => w.map(x => [x, z])), ...[...s, ...w].map(x => [x, 6.0]), ...s.map(x => [x, 8.25])] as Place[];
})();

/** From here on no kitchen is enough any more. */
export const PLANT_FROM = 151;

/** Bakery on the left, assembly in the middle, grill house on the right, in front of them service, next to the hall. */
function plant(middle: number): { blocks: Record<Station, Block[]>; plant: Plant } {
  const field = (xs: number[], zs: number[], large = false): Block[] => zs.flatMap(z => xs.map(x => ({ x: middle + x, z, large })));
  const row = (n: number, step: number, from: number, side: 1 | -1) => Array.from({ length: n }, (_, i) => side * (from + i * step));
  const blocks = {
    Buns: field([-43.4, -40.4, -37.4], [-24.6, -28.2, -31.8, -35.4]),
    Grill: field([29.2, 32.2, 35.2, 38.2], [-24.6, -28.2, -31.8, -35.4]),
    Assembly: field([-15, -7.5, 0, 7.5, 15], [-24.6, -28.2, -31.8, -35.4], true),
    Service: field([...row(3, 2.9, 3.2, -1).reverse(), ...row(3, 2.9, 3.2, 1)], [-6.4, -10, -13.6]),
  };
  const g = (station: Station, l: number, r: number, behind: number, front: number): House => ({ station, left: middle + l, right: middle + r, behind, front });
  return {
    blocks,
    plant: {
      middle,
      building: [g('Buns', -45.6, -35.4, -39.4, -24.6), g('Grill', 27, 40.4, -39.4, -24.6), g('Assembly', -19.6, 19.6, -39.4, -24.6), g('Service', -11.4, 11.4, -17.6, -6.4)],
      belts: [{ from: [middle - 35.6, -29], to: [middle - 19.4, -29], what: 'bun' }, { from: [middle + 27.2, -32], to: [middle + 19.4, -32], what: 'patty' }, { from: [middle, -24.8], to: [middle, -17.4], what: 'burger' }],
    },
  };
}

function compute(tables: number, terminals: number): FloorPlan {
  if (tables >= PLANT_FROM) {
    const R = 75, left = -5.2, columns = Math.floor((R - 1.3 - left) / COLUMN) + 1, edge = (R - 1.3 - left - (columns - 1) * COLUMN) / 2, rows = Math.ceil(tables / columns);
    const places = Array.from({ length: rows * columns }, (_, i): Place => [left + edge + (i % columns) * COLUMN, 1.6 + Math.floor(i / columns) * ROW]), F = places.at(-1)![1] + 1.45, middle = (R + LEFT) / 2;
    const distance = Math.min(2.7, (R - LEFT - 2.6) / Math.max(1, terminals - 1));
    return {
      tableCount: tables, R, F, H: BEHIND, shelfBoard: F + 10.5, streets: [], ...plant(middle), tables: places, open: true,
      terminals: Array.from({ length: terminals }, (_, i) => ({ x: LEFT + 1.6 + i * distance, z: F + 0.75, spin: 0 })), sign: { x: LEFT + 14, y: 5.6, dims: 2.9 },
    };
  }
  const n = streetCount(tables), large = n > 1, beside = Math.min(3, n), rows = Math.ceil(n / 3);
  const streets = Array.from({ length: n }, (_, i): Street => {
    const x = (i % 3) * DISTANCE, z = -Math.floor(i / 3) * DEPTH, m = large ? LARGE : SMALL;
    return { x, z, large, station: Object.fromEntries(STATIONS.map(s => [s, x + m[s]])) as Record<Station, number>, exit: x + (large ? 5.6 : 3.9) };
  });
  let R: number, F: number, places: Place[];
  if (!large) {
    [R, F] = tables <= 4 ? [6.5, 3.0] : tables <= 8 ? [6.5, 5.2] : tables <= 14 ? [11.7, 5.2] : [11.7, 9.7];
    places = BEGINNING;
  } else {
    R = (beside - 1) * DISTANCE + 9.4;
    const left = -5.2, columns = Math.floor((R - 1.3 - left) / COLUMN) + 1, edge = (R - 1.3 - left - (columns - 1) * COLUMN) / 2;
    places = Array.from({ length: Math.ceil(tables / columns) * columns }, (_, i): Place => [left + edge + (i % columns) * COLUMN, 1.6 + Math.floor(i / columns) * ROW]);
    F = places.at(-1)![1] + 1.45;
  }
  const open = terminals > 1, distance = Math.min(2.7, (R - LEFT - 2.6) / Math.max(1, terminals - 1));
  return {
    tableCount: tables, R, F, H: BEHIND - (rows - 1) * DEPTH, shelfBoard: large ? F + 10.5 : 12.7, streets, tables: places, open, plant: null,
    blocks: Object.fromEntries(STATIONS.map(st => [st, streets.map(s => ({ x: s.station[st], z: s.z, large: s.large }))])) as Record<Station, Block[]>,
    terminals: open ? Array.from({ length: terminals }, (_, i) => ({ x: LEFT + 1.6 + i * distance, z: F + 0.75, spin: 0 })) : [{ x: -6.35, z: 0.95, spin: 1.18 }],
    sign: large ? { x: (R + LEFT) / 2, y: 4.6 + rows * 0.5, dims: n === 2 ? 1.5 : n === 3 ? 2 : 2.6 } : { x: -0.4, y: 4.25, dims: 1 },
  };
}
const done = new Map<string, FloorPlan>();
export function floorPlan(tables: number, terminals: number): FloorPlan {
  const k = `${tables}/${terminals}`;
  let g = done.get(k);
  if (!g) done.set(k, (g = compute(tables, terminals)));
  return g;
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** In between, while it is being rebuilt. What is new stands at its target right away, what stays moves. */
export function between(a: FloorPlan, b: FloorPlan, k: number): FloorPlan {
  if (k >= 1 || a === b) return b;
  if (k <= 0) return a;
  const streets = b.streets.map((s, i) => {
    const v = a.streets[i];
    return !v ? s : { ...s, large: k > 0.5 ? s.large : v.large, exit: mix(v.exit, s.exit, k), station: Object.fromEntries(STATIONS.map(x => [x, mix(v.station[x], s.station[x], k)])) as Record<Station, number> };
  });
  // When the kitchen moves to the plant, the old lines first lift away
  const goes = !!b.plant && !a.plant && k < 0.5;
  return {
    ...b, R: mix(a.R, b.R, k), F: mix(a.F, b.F, k), H: mix(a.H, b.H, k), shelfBoard: mix(a.shelfBoard, b.shelfBoard, k),
    streets: goes ? a.streets : streets, blocks: b.plant ? b.blocks : (Object.fromEntries(STATIONS.map(st => [st, streets.map(s => ({ x: s.station[st], z: s.z, large: s.large }))])) as Record<Station, Block[]>),
    tables: b.tables.map((o, i): Place => (i < a.tableCount && a.tables[i] ? [mix(a.tables[i][0], o[0], k), mix(a.tables[i][1], o[1], k)] : o)),
    terminals: b.terminals.map((o, i) => (a.terminals[i] ? { x: mix(a.terminals[i].x, o.x, k), z: mix(a.terminals[i].z, o.z, k), spin: mix(a.terminals[i].spin, o.spin, k) } : o)),
    sign: { x: mix(a.sign.x, b.sign.x, k), y: mix(a.sign.y, b.sign.y, k), dims: mix(a.sign.dims, b.sign.dims, k) },
  };
}

const STEP: Record<Station, number> = { Buns: 0.7, Grill: 0.7, Assembly: 0.62, Service: 0.6 };
const SPOTS: Record<Station, number> = { Buns: 3, Grill: 3, Assembly: 6, Service: 4 };
/** The n-th spot at a station. The first is in the middle, the next ones right and left of it, in turn over all worktops. */
export function capacity(g: FloorPlan, station: Station, n: number): { x: number; z: number; block: number } {
  const l = g.blocks[station], i = n % l.length, b = l[i], k = Math.floor(n / l.length);
  const per = station === 'Assembly' && b.large ? 11 : SPOTS[station], wide = station === 'Assembly' && !b.large ? 0.8 : STEP[station], q = k % per;
  // When the row is full, people stand behind it, but never beyond the counter. After that they move into the gaps
  const row = Math.floor(k / per), dense = row > 1 ? 0.32 * (row - 1) : 0;
  return { x: b.x + Math.ceil(q / 2) * (q % 2 ? 1 : -1) * wide + dense, z: b.z + WORK_LINE + Math.min(1, row) * 0.58, block: i };
}
