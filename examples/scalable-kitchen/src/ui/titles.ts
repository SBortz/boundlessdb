import type { EventName } from '../domain/events';
import { words } from '../i18n';

/** Short names of the events, for the glowing cards. */
const TITLES = (): Partial<Record<EventName, string>> => ({
  StockCounted: words.storageCounted,
  SuppliesOrdered: words.suppliesOrdered,
  DeliveryArrived: words.deliveryArrived,
  LimitsSet: words.settings,
  AutomationConfigured: words.automation,
  HelpCalled: words.helpCalled,
  PersonAssigned: words.personArrives,
  PersonReleased: words.personLeaves,
  BunsRefilled: words.bunsRefilled2,
  BunsPutInToaster: words.bunsInToaster,
  BunsToasted: words.bunsToasted,
  OrderPlaced: words.order,
  BurgerOrdered: words.burgerOrdered,
  PattiesPutOnGrill: words.pattiesOnGrill,
  PattiesTakenOff: words.pattiesOffGrill,
  PattiesDiscarded: words.pattiesDiscarded,
  AssemblyStarted: words.assembly2,
  BurgerFinished: words.burgerReady,
  ServiceStarted: words.serviceTakesIt,
  TableTaken: words.tableFree,
  OrderReadyForPickup: words.readyForPickup,
  OrderPickedUp: words.pickedUp2,
  OrderServed: words.served3,
  OrderCancelled: words.guestLeaves,
  BurgerCancelled: words.burgerDropped,
});
export const title = (type: string) => TITLES()[type as EventName];
