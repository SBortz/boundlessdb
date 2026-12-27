/**
 * The model and the code say the same: every step of kitchen.giraflow.json is played through with the real commands and boards
 */

import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEventStore, InMemoryStorage } from 'boundlessdb';
import { scenarios } from 'boundlessdb/testing';
import { assemblyBoard, grillBoard, orderBoard } from './boards.js';
import * as kitchen from './commands.js';
import { consistency, type KitchenEvent } from './events.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const model: any = JSON.parse(
  readFileSync(new URL('kitchen.giraflow.json', import.meta.url), 'utf8')
);

const commands: Record<string, (data: any) => ReturnType<typeof kitchen.startAssembly>> = {
  PlaceOrder: d => kitchen.placeOrder(d.order, d.table, d.count) as any,
  GrillPatties: d => kitchen.grillPatties(d.batch, d.count, d.person),
  StartAssembly: d => kitchen.startAssembly(d.burger, d.batch, d.person),
  FinishBurger: d => kitchen.finishBurger(d.burger, d.person),
  HandOver: d => kitchen.handOver(d.order, d.person),
};
const boards: Record<string, any> = {
  GrillBoard: grillBoard,
  AssemblyBoard: assemblyBoard,
  OrderBoard: orderBoard,
};
const event = (e: { event: string; data: unknown }) =>
  ({ type: e.event, data: e.data }) as KitchenEvent;

describe('the timeline', () => {
  it('gives the same events and the same screens', async () => {
    const store = createEventStore({ storage: new InMemoryStorage(), consistency });
    const shown = Object.fromEntries(
      Object.entries(boards).map(([name, board]) => [
        name,
        store.projection<any, any>(board).start(),
      ])
    );
    let expected: any[] = [];
    let happened: any[] = [];

    for (const step of model.timeline) {
      if (step.type === 'command') {
        happened = (await store.execute(commands[step.name](step.example))).events;
        expected = [];
      } else if (step.type === 'event' && step.producedBy) {
        expected.push({ type: step.name, data: step.example });
        expect(happened.map(({ type, data }) => ({ type, data }))).toEqual(expected);
      } else if (step.type === 'event') {
        await store.append([{ type: step.name, data: step.example }], null);
      } else if (step.type === 'state') {
        const board = shown[step.name];
        await board.waitFor();
        const state = boards[step.name].key
          ? Object.fromEntries(await board.getAll())
          : await board.get();
        expect(state, `${step.name} @${step.tick}`).toEqual(step.example);
      }
    }
    await store.close();
  });
});

const { given } = scenarios({ consistency });

for (const { name, type, scenarios: cases } of model.specifications) {
  describe(name, () => {
    for (const { name: title, steps } of cases) {
      it(title, async () => {
        const before: KitchenEvent[] = [];
        for (const step of steps) {
          if (type === 'state') {
            before.push(event(step.given));
            await given(...before)
              .project(boards[name])
              .then(step.then);
          } else if (step.type === 'events-only') {
            before.push(...step.events.map(event));
          } else {
            const result = given(...before).when(commands[name](step.when));
            if (step.fails) await result.thenError(step.fails);
            else await result.then(...step.produces.map(event));
          }
        }
      });
    }
  });
}
