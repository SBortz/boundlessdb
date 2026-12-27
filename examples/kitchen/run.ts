/**
 * A short evening in the kitchen: npx tsx examples/kitchen/run.ts
 */

import { createEventStore, InMemoryStorage } from 'boundlessdb';
import { assemblyBoard, grillBoard, orderBoard } from './boards.js';
import * as kitchen from './commands.js';
import { consistency } from './events.js';

const store = createEventStore({ storage: new InMemoryStorage(), consistency });
const boards = {
  Grill: store.projection(grillBoard).start(),
  Assembly: store.projection(assemblyBoard).start(),
  Orders: store.projection(orderBoard).start(),
};
const show = async (title: string) => {
  console.log(`\n${title}`);
  for (const [name, board] of Object.entries(boards)) {
    await board.waitFor();
    const state = name === 'Orders' ? Object.fromEntries(await board.getAll()) : await board.get();
    console.log(`  ${name.padEnd(9)}`, JSON.stringify(state));
  }
};

await store.execute(kitchen.assign('Ali', 'Grill'));
await store.execute(kitchen.assign('Kim', 'Assembly'));
await store.execute(kitchen.assign('Noa', 'Assembly'));
await store.execute(kitchen.assign('Sam', 'Counter'));

await store.execute(kitchen.placeOrder('A', 2, 1));
await store.execute(kitchen.placeOrder('B', 5, 1));
await store.execute(kitchen.grillPatties('batch 1', 1, 'Ali'));
await show('Two orders, one patty');

// Different orders, different people, but the same patty. In streams per order nobody would notice
const [kim, noa] = await Promise.allSettled([
  store.execute(kitchen.startAssembly('A/1', 'batch 1', 'Kim')),
  store.execute(kitchen.startAssembly('B/1', 'batch 1', 'Noa')),
]);
console.log('\nKim and Noa reach for it at the same moment');
for (const [name, result] of [
  ['Kim', kim],
  ['Noa', noa],
] as const) {
  console.log(`  ${name}: ${result.status === 'fulfilled' ? 'got it' : result.reason.message}`);
}

await store.execute(kitchen.grillPatties('batch 2', 4, 'Ali'));
const [first, second] = kim.status === 'fulfilled' ? ['Kim', 'Noa'] : ['Noa', 'Kim'];
const [burger, other] = first === 'Kim' ? ['A/1', 'B/1'] : ['B/1', 'A/1'];
await store.execute(kitchen.finishBurger(burger, first));
await store.execute(kitchen.startAssembly(other, 'batch 2', second));
await store.execute(kitchen.finishBurger(other, second));
await store.execute(kitchen.handOver('A', 'Sam'));
await show('After the next batch, order A is on the table');

console.log('\nWhat happened to batch 1');
for await (const { type, data } of store.query().matchKeys({ batch: 'batch 1' }).stream()) {
  console.log(`  ${type}`, JSON.stringify(data));
}
await store.close();
