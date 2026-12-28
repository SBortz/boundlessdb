// «Your burger»: the sentence only goes forward, and at the end the people are listed who really worked on it.
import { expect, it } from 'vitest';
import { Operation } from '../src/simulation/operation';
import { list, involved, track } from '../src/simulation/tracking';
import { random } from './helpers';

it('follows an order from the kitchen to the table', async () => {
  const b = new Operation(0, random(2));
  b.crowd = 'none';
  await b.openUp();
  b.setCrowd('none');
  b.speed = 1;
  const elsewhere = await b.orderYourself(2, 3), nr = await b.orderYourself(3, 5), k = b.kitchen;
  const sentences: string[] = [],  VALUE = { open: 0, running: 1, done: 2 };
  let before = [0, 0, 0, 0];
  for (let i = 0; i < 2400; i++) {
    await b.step(500);
    const s = track(nr, { buns: k.buns.view(), building: k.assembly.view(), service: k.service.view(), status: k.status.of(nr) }, true)!;
    const now = s.steps.map(x =>  VALUE[x]);
    for (const n of [0, 2, 3]) expect(now[n], `${b.clock} ${s.sentence}`).toBeGreaterThanOrEqual(before[n]);
    before = now;
    if (sentences.at(-1) !== s.sentence) sentences.push(s.sentence);
    if (s.served) break;
  }
  expect(sentences[0]).toMatch(/2 burgers ahead|kitchen knows/);
  expect(sentences).toContain('Kim is making your burger (1 of 3)');
  expect(sentences).toContain('Kim is making your burger (3 of 3)');
  expect(sentences.at(-1)).toMatch(/^Enjoy! At table 5 after \d+:\d\d minutes\.$/);
  expect(before).toEqual([2, 2, 2, 2]);
  expect(list(involved(nr, k.ledger.map(p => p.event)))).toMatch(/^(Mia|Ben), (Mia|Ben), Kim and Ali$/);
  expect(involved('O-999', k.ledger.map(p => p.event))).toEqual([]);
  expect(k.status.of(elsewhere)?.status).toBe('Served');
});
