// Can the kitchen take hundreds of guests? 150 tables, 15 terminals, a storm, and the automation calls people and lets them go.

import { expect, it } from 'vitest';
import { seconds } from '../src/domain/time';
import { Operation } from '../src/simulation/operation';
import { summary, random } from './helpers';

it('A storm in the hall calms down by itself, and the books add up', async () => {
  const b = new Operation(0, random(4));
  b.crowd = 'none';
  b.startingStock = null;
  await b.openUp();
  b.speed = 1;
  const s = () => ({ at: b.clock, by: 'Test' });
  await b.kitchen.send('SetLimits', {
    ...b.kitchen.shift.view()!.limits, tables: 150, terminals: 15, pattiesMaximum: 150, pattiesInAdvance: 20, bunsMinimum: 120, bunsTarget: 400, ...s(),
  });
  await b.kitchen.send('ConfigureAutomation', { mode: 'Automatic', backlogSeconds: 60, backlogForSeconds: 15, guestSeconds: 300, idleSeconds: 120, travelSeconds: 60, staffMaximum: 100, ...s() });
  b.gapSeconds = 6;
  b.setCrowd('many');
  const start = b.now, minutes: { team: number; waiting: number; line: number }[] = [];
  for (let i = 1; b.now < start + 2100; i++) {
    const t = b.now - start;
    b.gapSeconds = t > 600 && t < 1080 ? 2.2 : 6;
    await b.step(500);
    if (i % 120) continue;
    const w = b.kitchen.status.view().filter(x => x.handedOverAt && b.now - seconds(x.handedOverAt) < 60).map(x => seconds(x.handedOverAt!) - seconds(x.orderedAt));
    minutes.push({ team: b.kitchen.demand.view()!.stations.reduce((n, x) => n + x.people.length, 0), waiting: Math.round(w.reduce((x, y) => x + y, 0) / Math.max(1, w.length)), line: b.line });
  }
  if (process.env.SHOW) (await import('node:fs')).writeFileSync(process.env.SHOW, minutes.map((m, i) => `${i + 1} ${JSON.stringify(m)}`).join('\n') + `\nKonflikte ${b.kitchen.conflicts} entries ${b.kitchen.ledger.length}\n`);
  expect(summary(b.kitchen.ledger.map(p => p.event))).toEqual([]);
  const highest = Math.max(...minutes.map(m => m.waiting));
  expect(highest).toBeLessThan(330);
  expect(minutes.at(-1)!.waiting).toBeLessThan(160);
  expect(Math.max(...minutes.map(m => m.team))).toBeGreaterThan(50);
  expect(minutes.at(-1)!.team).toBeLessThan(Math.max(...minutes.map(m => m.team)));
}, 120000);
