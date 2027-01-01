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
  OrderHandedOver: words.orderHandedOver,
  GuestComplained: words.guestComplains,
  OrderCancelled: words.orderCancelled,
  BurgerCancelled: words.burgerDropped,
  DayClosed: words.dayClosedTitle,
  DayStarted: words.dayStartedTitle,
});
export const title = (type: string) => TITLES()[type as EventName];
