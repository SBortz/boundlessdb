// Outside: buses stand one behind the other, nobody drives through anybody else, and the line stays on the pavement.
import { expect, it } from 'vitest';
import { Operation, SIZES } from '../src/simulation/operation';
import { Recorder } from '../src/simulation/recording';
import { floorPlan } from '../src/scene/floor-plan';
import { poseOf, storagePlace, planNext, ROLLS, rolls, lane, vanDeparture, type Ride } from '../src/scene/bus-stop';
import { placeInLine } from '../src/scene/line';
import { seeds, random } from './helpers';

const plans = SIZES.map(g => ({ name: g.name, p: floorPlan(g.tables, g.limits.terminals) }));

it('buses and the van never touch, even if you press the button wildly', async () => {
  for (const seed of seeds(8)) for (const { name, p } of plans) {
    const z = random(seed * 77), b = new Operation(0, z);
    const m = new Recorder(b);
    for (let i = 0; i < 14; i++) { b.now += [0, 0, 3, 20, 60, 90][Math.floor(z() * 6)]; b.busComes(8); }
    const f: Ride[] = [];
    planNext(m.a, f);
    const storage = storagePlace(p).x, here = m.a.busStop![Math.floor(z() * 14)] + z() * 60 - 30, from = vanDeparture(here, f), right = f.some(q => q.arrivedAt - ROLLS < here && q.from + 12 > here - ROLLS && poseOf(p, q.row) > storage);
    for (let t = f[0].arrivedAt - 12; t < f.at(-1)!.from + 14; t += 0.25) {
      const da_ = f.flatMap(q => { const h = poseOf(p, q.row), x = rolls(h, q.arrivedAt, q.from, t); return x === null ? [] : [{ x, z: lane(x, h, 0).z, half: 4.85, wide: 1.25 }]; });
      const w = rolls(storage, here, from, t), all = da_;
      if (w !== null && t > here) all.push({ x: w, z: lane(w, storage, 0, right).z, half: 2.4, wide: 1.05 });
      for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
        const [a, c] = [all[i], all[k]];
        if (Math.abs(a.x - c.x) < a.half + c.half && Math.abs(a.z - c.z) < a.wide + c.wide) throw new Error(`${name}, seed ${seed}, Sekunde ${t}: ${JSON.stringify([a, c])}`);
      }
    }
  }
});

it('every group gets off its own bus, and only when it stands', () => {
  const b = new Operation(0, random(1)), m = new Recorder(b);
  for (let i = 0; i < 3; i++) b.busComes(9);
  expect(new Set(m.a.busArrival)).toEqual(new Set([0, 1, 2]));
  m.a.arrival.forEach((peopleAt, i) => expect(peopleAt - 9).toBeGreaterThan(m.a.busStop![m.a.busArrival![i]]));
});

it('the line stays on the pavement and together when it moves, however long it is', () => {
  for (const { name, p } of plans) for (let terminal = 1; terminal <= p.terminals.length; terminal++) {
    let before = placeInLine(p, terminal, 0);
    for (let i = 0.1; i < 45; i += 0.1) {
      const now = placeInLine(p, terminal, i);
      expect(now[1], `${name}, spot ${i}`).toBeLessThan(p.shelfBoard - 1.6);
      expect(Math.hypot(now[0] - before[0], now[1] - before[1])).toBeLessThan(0.35);
      before = now;
    }
  }
});
