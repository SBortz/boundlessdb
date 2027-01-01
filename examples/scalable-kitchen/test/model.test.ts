// The tests ARE the event model: every scenario and the whole timeline from the .giraflow.json run against the code.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CommandName } from '../src/domain/commands';
import { COMMANDS, Rejected } from '../src/domain/commands';
import type { KitchenEvent } from '../src/domain/events';
import { Kitchen } from '../src/domain/kitchen';
import { tell } from '../src/i18n';

const model = JSON.parse(readFileSync(new URL('../scalable-kitchen.giraflow.json', import.meta.url), 'utf8'));
const asEvent = (e: any) => ({ type: e.event, data: e.data }) as KitchenEvent;

function view(k: Kitchen, board: string): unknown {
  if (board === 'OrderStatus') return k.status.of('O-001');
  return k.boards.find(t => t.name === board)!.view();
}
const send = (k: Kitchen, name: string, data: any) => k.send(name as CommandName, data);

describe('Commands', () => {
  for (const spec of model.specifications.filter((s: any) => s.type === 'command')) {
    describe(spec.name, () => {
      it.each(spec.scenarios.map((s: any) => [s.name, s]))('%s', async (_, scenario: any) => {
        const k = new Kitchen();
        for (const step of scenario.steps) {
          if (step.type === 'events-only') {
            await k.store.append(step.events.map(asEvent), null);
          } else if (step.fails) {
            const no = await send(k, spec.name, step.when).then(() => null, e => e);
            expect(no).toBeInstanceOf(Rejected);
            expect(tell.rejection(no.why)).toBe(step.fails);
          } else {
            expect(await send(k, spec.name, step.when)).toEqual(step.produces.map(asEvent));
          }
        }
      });
    });
  }
});

describe('Boards', () => {
  for (const spec of model.specifications.filter((s: any) => s.type === 'state')) {
    describe(spec.name, () => {
      it.each(spec.scenarios.map((s: any) => [s.name, s]))('%s', async (_, scenario: any) => {
        const k = new Kitchen();
        for (const { given, then } of scenario.steps) {
          await k.store.append([asEvent(given)], null);
          await k.catchUp();
          expect(view(k, spec.name)).toEqual(then);
        }
      });
    });
  }
});

describe('Timeline', () => {
  it('runs from beginning to end as it is in the model', async () => {
    const k = new Kitchen();
    let fresh: KitchenEvent[] = [];
    let boards = 0, sent = '';
    for (const x of model.timeline) {
      if (x.type === 'command') {
        expect(fresh, `before ${x.tick}`).toEqual([]);
        fresh = await send(k, x.name, x.example);
        sent = `${x.name}-${x.tick}`;
      }
      if (x.type === 'event') expect(x.producedBy, `Tick ${x.tick}`).toBe(sent);
      if (x.type === 'event') expect({ type: x.name, data: x.example }, `Tick ${x.tick}`).toEqual(fresh.shift());
      if (x.type === 'state') {
        expect(view(k, x.name), `${x.name} at tick ${x.tick}`).toEqual(x.example);
        boards++;
      }
    }
    expect(boards).toBeGreaterThan(50);
  });
});

describe('Model and code are complete', () => {
  const names = (type: string) => new Set<string>(model.timeline.filter((x: any) => x.type === type).map((x: any) => x.name));
  it('same commands', () => expect(new Set(Object.keys(COMMANDS))).toEqual(names('command')));
  it('same boards with the same events', () => {
    const k = new Kitchen();
    expect(new Set(k.boards.map(t => t.name))).toEqual(names('state'));
    for (const t of k.boards) {
      const source = model.timeline.find((x: any) => x.name === t.name).sourcedFrom;
      expect(new Set(t.listensTo), t.name).toEqual(new Set(source));
    }
  });
});
