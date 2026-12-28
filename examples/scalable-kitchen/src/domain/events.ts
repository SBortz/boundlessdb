// Everything that can happen in the kitchen, and what connects it. Times are restaurant time («12:05:10»).

import type { ConsistencyConfig } from 'boundlessdb/browser';
import type { Reason } from './messages';

export type Station = 'Buns' | 'Grill' | 'Assembly' | 'Service';
export const STATIONS: Station[] = ['Buns', 'Grill', 'Assembly', 'Service'];

export interface Limits {
  bunsMinimum: number;
  bunsTarget: number;
  pattiesInAdvance: number;
  pattiesMaximum: number;
  grillSeconds: number;
  keepWarmSeconds: number;
  warnBunsSeconds: number;
  warnGrillSeconds: number;
  warnAssemblySeconds: number;
  warnServiceSeconds: number;
  warnGuestSeconds: number;
  tables: number;
  terminals: number;
  /** The storage has room for so many buns and for so many patties. */
  storageCapacity: number;
  /** A delivery takes so long. */
  deliverySeconds: number;
  /** Whole francs. Counts for new orders, what was paid is in the order. */
  burgerPrice: number;
}

export type Mode = 'Manual' | 'Suggest' | 'Automatic';
/** When the automation calls people, moves them and lets them go. */
export interface AutomationSettings {
  mode: Mode;
  backlogSeconds: number;
  backlogForSeconds: number;
  guestSeconds: number;
  idleSeconds: number;
  travelSeconds: number;
  staffMaximum: number;
}

/** Every event says when it happened and who did it. */
export interface Stamp {
  at: string;
  by: string;
}

type E<Name extends string, Data> = { type: Name; data: Data & Stamp };

export type KitchenEvent =
  | E<'LimitsSet', Limits>
  | E<'AutomationConfigured', AutomationSettings>
  | E<'HelpCalled', { person: string; station: Station; reason: Reason; arrivesAt: string }>
  | E<'HelpCancelled', { person: string; station: Station }>
  | E<'PersonAssigned', { person: string; station: Station; reason?: Reason }>
  | E<'PersonReleased', { person: string; station: Station; reason?: Reason }>
  /** Counted before opening. From here on the kitchen keeps stock, and only sells what is there. */
  | E<'StockCounted', { buns: number; patties: number }>
  | E<'SuppliesOrdered', { delivery: string; buns: number; patties: number; arrivesAt: string; reason?: Reason }>
  | E<'DeliveryArrived', { delivery: string; buns: number; patties: number }>
  /** Fetched from the storage to the station. */
  | E<'BunsRefilled', { count: number }>
  /** One batch in the toaster. Nobody knows here who the buns are for, they are all the same. */
  | E<'BunsPutInToaster', { buns: string; count: number; doneAt: string }>
  /** The toaster reports this by itself. */
  | E<'BunsToasted', { buns: string; count: number }>
  | E<'OrderPlaced', { order: string; terminal: number; table: number | null; takeaway: boolean; burgers: number; amount: number }>
  /** The order was placed without a table, now one is free. */
  | E<'TableTaken', { order: string; table: number }>
  | E<'BurgerOrdered', { burger: string; order: string }>
  /** The guest has waited too long and leaves. */
  | E<'OrderCancelled', { order: string; reason: Reason }>
  /** One of their burgers that nobody has started. The meat is free for others. */
  | E<'BurgerCancelled', { burger: string; order: string }>
  | E<'PattiesPutOnGrill', { patties: string; count: number; doneAt: string }>
  | E<'PattiesTakenOff', { patties: string; count: number; warmUntil: string }>
  /** count: what was left of the batch. */
  | E<'PattiesDiscarded', { patties: string; count: number; reason: Reason }>
  /** Only here a bun and a patty become the burger for one particular order. */
  | E<'AssemblyStarted', { burger: string; order: string; buns: string; patties: string }>
  | E<'BurgerFinished', { burger: string; order: string }>
  | E<'ServiceStarted', { order: string }>
  | E<'OrderServed', { order: string }>
  /** Whoever has no table picks up their food at the counter. */
  | E<'OrderReadyForPickup', { order: string }>
  | E<'OrderPickedUp', { order: string }>;

/** A toaster takes four and needs this long. Nobody puts more patties on the grill at once. */
export const TOASTER_SLOTS = 4, TOAST_SECONDS = 25, PATTIES_AT_ONCE = 8;

export type EventName = KitchenEvent['type'];

// BoundlessDB takes the keys from the data. One event can belong to several stories:
// AssemblyStarted is part of the burger's, the order's, both batches' and the person's.
const person = { name: 'person', path: 'data.person' } as const;
const by = { name: 'person', path: 'data.by' } as const;
const burger = { name: 'burger', path: 'data.burger' } as const;
const buns = { name: 'buns', path: 'data.buns' } as const;
const patties = { name: 'patties', path: 'data.patties' } as const;
const delivery = { name: 'delivery', path: 'data.delivery' } as const;
const order = { name: 'order', path: 'data.order' } as const;

export const consistency: ConsistencyConfig = {
  eventTypes: {
    // These concern the whole kitchen and are only found by their type
    LimitsSet: { keys: [] },
    AutomationConfigured: { keys: [] },
    StockCounted: { keys: [] },
    HelpCalled: { keys: [person] },
    HelpCancelled: { keys: [person] },
    PersonAssigned: { keys: [person] },
    PersonReleased: { keys: [person] },
    SuppliesOrdered: { keys: [delivery] },
    DeliveryArrived: { keys: [delivery] },
    BunsRefilled: { keys: [by] },
    BunsPutInToaster: { keys: [buns, by] },
    BunsToasted: { keys: [buns] },
    OrderPlaced: { keys: [order] },
    BurgerOrdered: { keys: [burger, order] },
    OrderCancelled: { keys: [order] },
    BurgerCancelled: { keys: [burger, order] },
    PattiesPutOnGrill: { keys: [patties, by] },
    PattiesTakenOff: { keys: [patties, by] },
    PattiesDiscarded: { keys: [patties, by] },
    AssemblyStarted: { keys: [burger, buns, patties, order, by] },
    BurgerFinished: { keys: [burger, order, by] },
    ServiceStarted: { keys: [order, by] },
    OrderServed: { keys: [order, by] },
    OrderReadyForPickup: { keys: [order, by] },
    OrderPickedUp: { keys: [order] },
    TableTaken: { keys: [order] },
  },
};
