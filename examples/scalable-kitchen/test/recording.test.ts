// The recording carries the 3D view: every moment has to come out of it again, an earlier one too.

import { expect, it } from 'vitest';
import { Motion } from '../src/scene/motion';
import { Operation } from '../src/simulation/operation';
import { Recorder } from '../src/simulation/recording';

it('every moment can be restored, forwards and backwards', async () => {
  let seed = 5;
  const b = new Operation(0, () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648));
  const m = new Recorder(b), live = new Motion(m.a);
  b.crowd = 'rush';
  await b.openUp();
  b.speed = 1;
  const moments: { t: number; boards: string; line: number; here: string }[] = [];
  const image = (a: Motion, t: number) => {
    a.go(t);
    return {
      t, boards: JSON.stringify([a.buns, a.grill, a.building, a.service, a.status, a.shift].map(x => x.view())),
      line: a.groups.filter(g => g.arrivedAt <= t && g.ordered > t && g.turnsBack > t).length, here: a.workers(t).map(x => x.name).sort().join(),
    };
  };
  for (let i = 0; i < 3000; i++) {
    await b.step(500);
    if (i === 900) await b.dispatch('Assembly');
    if (i === 1800) await b.releasePerson('Noa');
    m.take();
    live.query();
    if (i % 250 !== 249) continue;
    const k = b.kitchen, now = image(live, +b.now.toFixed(2));
    expect(now.boards).toBe(JSON.stringify([k.buns, k.grill, k.assembly, k.service, k.status, k.shift].map(x => x.view())));
    expect(now.here).toBe([...b.workers.keys()].sort().join());
    expect(now.line).toBe(b.line);
    moments.push(now);
  }
  expect(moments.length).toBe(12);
  for (const old of [...moments].reverse()) expect(image(live, old.t)).toEqual(old);
}, 20000);
