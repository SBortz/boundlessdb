// Everything that can happen in the kitchen, and what connects it. Times are restaurant time («12:05:10»).
// Only what somebody really taps or a device reports. Where guests sit, eat and get up is none of our business.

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
  /** Little stands with a number lie at the terminals, as many as there are tables. Guests take one along, and their food is brought there. */
  numberStands: number;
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
  /** number: on the stand that the guest took along. null: takeaway. */
  | E<'OrderPlaced', { order: string; terminal: number; number: number | null; burgers: number; amount: number }>
  | E<'BurgerOrdered', { burger: string; order: string }>
  /** A guest comes to the counter, because it takes too long. */
  | E<'GuestComplained', { order: string; reason: Reason }>
  /** The guest does not want to wait any longer and gets the money back. */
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
  /** Ticked off at the counter. It is carried to the number, or for takeaway the order lights up on the display. Nobody taps after that. */
  | E<'OrderHandedOver', { order: string }>
  /** The last line of a page. Counted by hand: what is left in the storage and at the station. burgers: handed over on this day. */
  | E<'DayClosed', { day: number; burgers: number; buns: number; patties: number }>
  /** The first line of a new page. It has everything that still matters from yesterday, so nobody has to read the old pages. */
  | E<'DayStarted', { day: number; buns: number; patties: number; limits: Limits; automation: AutomationSettings | null }>;

/** A toaster takes four and needs this long. Nobody puts more patties on the grill at once. */
export const TOASTER_SLOTS = 4, TOAST_SECONDS = 25, PATTIES_AT_ONCE = 8;

export type EventName = KitchenEvent['type'];

/** What the first line of a day says, as the events a board or a decision already understands. */
export function opening({ limits, automation, buns, patties, at, by }: Extract<KitchenEvent, { type: 'DayStarted' }>['data']): KitchenEvent[] {
  return [
    { type: 'LimitsSet', data: { ...limits, at, by } },
    ...(automation ? [{ type: 'AutomationConfigured', data: { ...automation, at, by } } as const] : []),
    { type: 'StockCounted', data: { buns, patties, at, by } },
  ];
}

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
    DayClosed: { keys: [] },
    DayStarted: { keys: [] },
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
    GuestComplained: { keys: [order, by] },
    OrderCancelled: { keys: [order, by] },
    BurgerCancelled: { keys: [burger, order] },
    PattiesPutOnGrill: { keys: [patties, by] },
    PattiesTakenOff: { keys: [patties, by] },
    PattiesDiscarded: { keys: [patties, by] },
    AssemblyStarted: { keys: [burger, buns, patties, order, by] },
    BurgerFinished: { keys: [burger, order, by] },
    OrderHandedOver: { keys: [order, by] },
  },
};
