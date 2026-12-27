/**
 * Everything that can happen in the kitchen, and what connects it
 */

import type { ConsistencyConfig, Event } from 'boundlessdb';

export type Station = 'Grill' | 'Assembly' | 'Counter';

export type KitchenEvent =
  | Event<'PersonAssigned', { person: string; station: Station }>
  | Event<'OrderPlaced', { order: string; table: number; burgers: string[] }>
  | Event<'OrderCancelled', { order: string; burgers: string[]; reason: string }>
  // Patties are not grilled for an order. They are all the same, and become part of one later
  | Event<'PattiesGrilled', { batch: string; count: number; person: string }>
  | Event<'PattiesDiscarded', { batch: string; count: number; person: string }>
  // This is where a patty and an order meet
  | Event<'AssemblyStarted', { burger: string; order: string; batch: string; person: string }>
  | Event<'BurgerFinished', { burger: string; order: string; person: string }>
  | Event<'OrderHandedOver', { order: string; table: number; person: string }>;

const person = { name: 'person', path: 'data.person' } as const;
const order = { name: 'order', path: 'data.order' } as const;
const burger = { name: 'burger', path: 'data.burger' } as const;
const batch = { name: 'batch', path: 'data.batch' } as const;
/** A list gives one key for each entry */
const burgers = { name: 'burger', path: 'data.burgers' } as const;

export const consistency: ConsistencyConfig = {
  eventTypes: {
    PersonAssigned: { keys: [person] },
    OrderPlaced: { keys: [order, burgers] },
    OrderCancelled: { keys: [order, burgers] },
    PattiesGrilled: { keys: [batch, person] },
    PattiesDiscarded: { keys: [batch, person] },
    AssemblyStarted: { keys: [burger, order, batch, person] },
    BurgerFinished: { keys: [burger, order, person] },
    OrderHandedOver: { keys: [order, person] },
  },
};
