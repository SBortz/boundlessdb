/**
 * The screens. Each one shows only what is needed at its place, and all of them come from the same events.
 */

import type { StateProjection } from 'boundlessdb';
import type { KitchenEvent } from './events.js';

type Board<State> = StateProjection<KitchenEvent, State>;

/** At the grill: how many patties to put on. For whom does not matter here */
export const grillBoard: Board<{ burgersWaiting: number; pattiesReady: number }> = {
  name: 'grill-board',
  query: q =>
    q.matchType(
      'OrderPlaced',
      'OrderCancelled',
      'PattiesGrilled',
      'PattiesDiscarded',
      'AssemblyStarted'
    ),
  init: () => ({ burgersWaiting: 0, pattiesReady: 0 }),
  evolve: ({ burgersWaiting, pattiesReady }, { type, data }) => {
    switch (type) {
      case 'OrderPlaced':
        return { burgersWaiting: burgersWaiting + data.burgers.length, pattiesReady };
      case 'OrderCancelled':
        return { burgersWaiting: burgersWaiting - data.burgers.length, pattiesReady };
      case 'PattiesGrilled':
        return { burgersWaiting, pattiesReady: pattiesReady + data.count };
      case 'PattiesDiscarded':
        return { burgersWaiting, pattiesReady: pattiesReady - data.count };
      case 'AssemblyStarted':
        return { burgersWaiting: burgersWaiting - 1, pattiesReady: pattiesReady - 1 };
      default:
        return { burgersWaiting, pattiesReady };
    }
  },
};

/** At the assembly: which burgers nobody has started yet, the oldest first */
export const assemblyBoard: Board<{ burger: string; table: number }[]> = {
  name: 'assembly-board',
  query: q => q.matchType('OrderPlaced', 'OrderCancelled', 'AssemblyStarted'),
  init: () => [],
  evolve: (open, { type, data }) => {
    switch (type) {
      case 'OrderPlaced':
        return [...open, ...data.burgers.map(burger => ({ burger, table: data.table }))];
      case 'OrderCancelled':
        return open.filter(b => !data.burgers.includes(b.burger));
      case 'AssemblyStarted':
        return open.filter(b => b.burger !== data.burger);
      default:
        return open;
    }
  },
};

/** For the guests: one line per order, until it is on the table */
export const orderBoard: Board<{ table: number; burgers: number; finished: number }> = {
  name: 'order-board',
  query: q => q.matchType('OrderPlaced', 'OrderCancelled', 'BurgerFinished', 'OrderHandedOver'),
  key: event => ('order' in event.data ? event.data.order : undefined),
  init: () => ({ table: 0, burgers: 0, finished: 0 }),
  evolve: (line, { type, data }) => {
    switch (type) {
      case 'OrderPlaced':
        return { table: data.table, burgers: data.burgers.length, finished: 0 };
      case 'BurgerFinished':
        return { ...line, finished: line.finished + 1 };
      default:
        return undefined; // cancelled or handed over: the line disappears
    }
  },
};
