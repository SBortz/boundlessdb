import { describe, it } from 'vitest';
import { scenarios } from 'boundlessdb/testing';
import { assemblyBoard, grillBoard, orderBoard } from './boards.js';
import * as kitchen from './commands.js';
import { consistency, type KitchenEvent, type Station } from './events.js';

const { given } = scenarios({ consistency });

// The language of the scenarios
const assigned = (person: string, station: Station): KitchenEvent => ({
  type: 'PersonAssigned',
  data: { person, station },
});
const placed = (order: string, count: number): KitchenEvent => ({
  type: 'OrderPlaced',
  data: { order, table: 7, burgers: Array.from({ length: count }, (_, i) => `${order}/${i + 1}`) },
});
const cancelled = (order: string, ...burgers: string[]): KitchenEvent => ({
  type: 'OrderCancelled',
  data: { order, burgers, reason: 'waited too long' },
});
const grilled = (batch: string, count: number): KitchenEvent => ({
  type: 'PattiesGrilled',
  data: { batch, count, person: 'Ali' },
});
const discarded = (batch: string, count: number): KitchenEvent => ({
  type: 'PattiesDiscarded',
  data: { batch, count, person: 'Ali' },
});
const started = (burger: string, batch: string, person: string): KitchenEvent => ({
  type: 'AssemblyStarted',
  data: { burger, order: burger.split('/')[0], batch, person },
});
const finished = (burger: string, person: string): KitchenEvent => ({
  type: 'BurgerFinished',
  data: { burger, order: burger.split('/')[0], person },
});
const handedOver = (order: string): KitchenEvent => ({
  type: 'OrderHandedOver',
  data: { order, table: 7, person: 'Sam' },
});

describe('start a burger', () => {
  const kim = assigned('Kim', 'Assembly');
  const noa = assigned('Noa', 'Assembly');

  it('takes a patty and makes it part of the order', () =>
    given(kim, placed('A', 2), grilled('batch 1', 4))
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .then(started('A/1', 'batch 1', 'Kim')));

  it('needs a patty: the last one is gone, for another order', () =>
    given(
      kim,
      noa,
      placed('A', 1),
      placed('B', 1),
      grilled('batch 1', 1),
      started('B/1', 'batch 1', 'Noa')
    )
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .thenError('no patty left'));

  it('does not count patties that were thrown away', () =>
    given(kim, placed('A', 1), grilled('batch 1', 2), discarded('batch 1', 2))
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .thenError('no patty left'));

  it('needs free hands', () =>
    given(kim, placed('A', 2), grilled('batch 1', 4), started('A/1', 'batch 1', 'Kim'))
      .when(kitchen.startAssembly('A/2', 'batch 1', 'Kim'))
      .thenError('Kim is still making A/1'));

  it('goes on with the next one afterwards', () =>
    given(
      kim,
      placed('A', 2),
      grilled('batch 1', 4),
      started('A/1', 'batch 1', 'Kim'),
      finished('A/1', 'Kim')
    )
      .when(kitchen.startAssembly('A/2', 'batch 1', 'Kim'))
      .then(started('A/2', 'batch 1', 'Kim')));

  it('is refused if somebody else has it, or nobody wants it any more', async () => {
    await given(kim, noa, placed('A', 1), grilled('batch 1', 4), started('A/1', 'batch 1', 'Noa'))
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .thenError('Noa is already making A/1');
    await given(kim, placed('A', 1), grilled('batch 1', 4), cancelled('A', 'A/1'))
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .thenError('cancelled');
  });

  it('is only for people at the assembly', () =>
    given(kim, assigned('Kim', 'Grill'), placed('A', 1), grilled('batch 1', 4))
      .when(kitchen.startAssembly('A/1', 'batch 1', 'Kim'))
      .thenError(kitchen.Refused));
});

describe('orders', () => {
  it('are placed once, even if the button is pressed twice', async () => {
    await given()
      .when(kitchen.placeOrder('A', 7, 2))
      .then(placed('A', 2));
    await given(placed('A', 2))
      .when(kitchen.placeOrder('A', 7, 2))
      .thenNothing();
  });

  it('can be cancelled until somebody starts', async () => {
    await given(placed('A', 1))
      .when(kitchen.cancelOrder('A', 'waited too long'))
      .then(cancelled('A', 'A/1'));
    await given(placed('A', 1), started('A/1', 'batch 1', 'Kim'))
      .when(kitchen.cancelOrder('A', 'waited too long'))
      .thenError('already making it');
  });

  it('are handed over when all burgers are there', async () => {
    const sam = assigned('Sam', 'Counter');
    await given(sam, placed('A', 2), finished('A/1', 'Kim'))
      .when(kitchen.handOver('A', 'Sam'))
      .thenError('1 of 2 burgers are missing');
    await given(sam, placed('A', 2), finished('A/1', 'Kim'), finished('A/2', 'Noa'))
      .when(kitchen.handOver('A', 'Sam'))
      .then(handedOver('A'));
  });
});

describe('the boards', () => {
  const evening = [
    placed('A', 2),
    placed('B', 1),
    placed('C', 3),
    cancelled('C', 'C/1', 'C/2', 'C/3'),
    grilled('batch 1', 4),
    started('A/1', 'batch 1', 'Kim'),
    finished('A/1', 'Kim'),
  ];

  it('at the grill', () =>
    given(...evening)
      .project(grillBoard)
      .then({ burgersWaiting: 2, pattiesReady: 3 }));

  it('at the assembly', () =>
    given(...evening)
      .project(assemblyBoard)
      .then([
        { burger: 'A/2', table: 7 },
        { burger: 'B/1', table: 7 },
      ]));

  it('for the guests', async () => {
    const a = { table: 7, burgers: 2, finished: 1 };
    const b = { table: 7, burgers: 1, finished: 0 };
    await given(...evening)
      .project(orderBoard)
      .then({ A: a, B: b });
    await given(...evening, handedOver('A'))
      .project(orderBoard)
      .then({ B: b });
  });
});
