// What the kitchen has to say: why something is not possible, and why something was done.
// It never says it in a language. A message is a key with its values, and i18n/en.ts and i18n/de.ts turn it into a sentence when it is shown.
// So the events are the same in every language, and the compiler notices when a translation is missing.

import type { Station } from './events';

type Nothing = Record<never, never>;
type Goods = 'buns' | 'patties';

/** Why a command was turned down. */
export interface Rejections {
  onlyMoreNeeded: { count: number };
  wholeNumbersOnly: Nothing;
  kitchenNotOpen: Nothing;
  dayClosed: Nothing;
  dayStillOpen: Nothing;
  ordersStillOpen: { count: number };
  deliveryOnTheWay: { delivery: string };
  helpOnTheWay: { person: string };
  notAtStation: { person: string; station: Station };
  stillMaking: { person: string; burger: string };
  minimumAboveTarget: Nothing;
  minimumTooLow: Nothing;
  pattiesMaximumTooLow: Nothing;
  noRoomForMoreThan: { count: number; goods: Goods };
  numberStandsOutOfRange: { most: number };
  terminalsOutOfRange: { most: number };
  pattiesInAdvanceOutOfRange: Nothing;
  timesTooShort: Nothing;
  grillTimeTooShort: Nothing;
  grillTimeTooLong: Nothing;
  keepWarmTooShort: Nothing;
  keepWarmTooLong: Nothing;
  storageOutOfRange: Nothing;
  deliveryTimeOutOfRange: Nothing;
  priceOutOfRange: Nothing;
  alreadyAtStation: { person: string; station: Station };
  notWorking: { person: string };
  noSuchMode: Nothing;
  travelTooLong: Nothing;
  staffTooSmall: Nothing;
  automationNotConfigured: Nothing;
  alreadyOnTheWay: { person: string };
  enoughOnTheWay: { station: Station; count: number };
  teamFull: { most: number };
  notOnTheWay: { person: string };
  stockAlreadyCounted: Nothing;
  countBeforeOpening: Nothing;
  lessThanNothing: Nothing;
  storageHoldsOnly: { count: number };
  stockNotCounted: Nothing;
  orderAtLeastOne: Nothing;
  storageHasRoomFor: { count: number; goods: Goods };
  notOrdered: { id: string };
  deliveryAlreadyIn: { delivery: string };
  deliveryArrivesAt: { delivery: string; at: string };
  bunsFull: Nothing;
  storageEmpty: { goods: Goods };
  atLeastOneBun: Nothing;
  toasterHoldsFour: Nothing;
  toasterBusy: { person: string };
  enoughBuns: Nothing;
  bunsLeftHere: { count: number };
  noBunsHere: Nothing;
  noSuchBatch: Nothing;
  alreadyReported: Nothing;
  notDoneBefore: { at: string };
  atLeastOneBurger: Nothing;
  atMostTenBurgers: Nothing;
  noSuchNumber: { number: number };
  noSuchTerminal: { terminal: number };
  soldOut: Nothing;
  burgersLeft: { count: number };
  noSuchOrder: { order: string };
  cancelled: { id: string };
  atLeastOnePatty: Nothing;
  atMostEightPatties: Nothing;
  pattiesMaximumReached: { most: number };
  enoughPatties: Nothing;
  storageLeft: { count: number };
  notOnTheGrill: Nothing;
  batchEmpty: Nothing;
  stillGoodUntil: { at: string };
  alreadyTaken: { id: string; person: string };
  noWarmPattyLeft: Nothing;
  pattiesTooOld: { until: string };
  bunsNotToasted: Nothing;
  noToastedBunLeft: Nothing;
  notMadeYet: { burger: string };
  alreadyFinished: { burger: string };
  madeBySomeoneElse: { burger: string; person: string };
  alreadyComplained: { order: string };
  alreadyHandedOver: { order: string; person: string };
  orderIncomplete: { order: string; ready: number; total: number };
  nobodyFree: Nothing;
  noSuchSize: Nothing;
  youHaveNoStation: Nothing;
  onTheWayBack: Nothing;
  notPossibleNow: Nothing;
  oneThingAtATime: { doing: Activity };
  deliveryFillsStorage: Nothing;
  storageFull: Nothing;
}

/** Why something was done. This is what an event keeps as its reason. */
export interface Reasons {
  calledByShiftLead: Nothing;
  youTakeOver: Nothing;
  waitedTooLong: Nothing;
  keptWarmTooLong: Nothing;
  /** Nobody works at the station. */
  nobodyThere: { station: Station } & Relief;
  /** Work piles up. guestWaits: and a guest has been waiting for so many seconds. */
  backlog: { station: Station; seconds: number; guestWaits?: number } & Relief;
  littleToDo: { station: Station; seconds: number };
  stockLasts: { seconds: number; deliverySeconds: number };
  stockOnlyFor: { count: number };
  stockSoldOut: Nothing;
}
interface Relief {
  /** Help comes from this station. */
  from?: Station;
  /** It has nothing to do there, not only less. */
  fromIsQuiet?: boolean;
  /** No help comes, there are so many people already. */
  teamOf?: number;
}

/** What somebody is doing right now. */
export interface Activities {
  making: { burger: string };
  gettingParts: { burger: string };
  takingTray: { order: string; number: number | null };
  /** For takeaway. */
  toDisplay: { order: string };
  toNumber: { order: string; number: number };
  listening: { order: string };
  payingBack: { order: string };
  fetchingBuns: Nothing;
  toasting: { count: number };
  puttingOn: { count: number };
  takingOff: { count: number };
  discarding: Nothing;
}

/** What became of it. */
export interface Outcomes {
  toasterRunning: Nothing;
  bunsRefilled: Nothing;
  readyForService: { burger: string };
  handedOver: { order: string; number: number | null };
  /** What a guest says who has come to the counter to complain. */
  wantsMoneyBack: { order: string };
  keepsWaiting: { order: string };
}

type MessageOf<T> = { [K in keyof T]: { key: K } & T[K] }[keyof T];
export type Rejection = MessageOf<Rejections>;
export type Reason = MessageOf<Reasons>;
export type Activity = MessageOf<Activities>;
export type Outcome = MessageOf<Outcomes>;
