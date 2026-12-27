/**
 * What people in the kitchen can do
 *
 * Each command says in `query` what it looks at. That is also its consistency boundary: if one of these things changes
 * before the command is done, it decides again. Nothing else can get in its way.
 */

import type { Command } from 'boundlessdb';
import type { KitchenEvent, Station } from './events.js';

type KitchenCommand<State> = Command<KitchenEvent, State>;

/** The kitchen says no. The message is for the person at the screen */
export class Refused extends Error {}

function demand(condition: unknown, otherwise: string): asserts condition {
  if (!condition) throw new Refused(otherwise);
}

// Most decisions here are easy to read directly from the events, so the state is just the list of them
const list = {
  init: (): KitchenEvent[] => [],
  evolve: (events: KitchenEvent[], event: KitchenEvent) => [...events, event],
};
const only = <T extends KitchenEvent['type']>(events: KitchenEvent[], type: T) =>
  events.filter((e): e is Extract<KitchenEvent, { type: T }> => e.type === type);

export const assign = (person: string, station: Station): KitchenCommand<Station | undefined> => ({
  query: q => q.matchTypeAndKeys('PersonAssigned', { person }),
  init: () => undefined,
  evolve: (current, event) => (event.type === 'PersonAssigned' ? event.data.station : current),
  decide: current =>
    current === station ? [] : [{ type: 'PersonAssigned', data: { person, station } }],
});

export const placeOrder = (
  order: string,
  table: number,
  count: number
): KitchenCommand<boolean> => ({
  query: q => q.matchTypeAndKeys('OrderPlaced', { order }),
  init: () => false,
  evolve: () => true,
  decide: exists => {
    if (exists) return []; // the button was pressed twice
    demand(count >= 1, 'An order needs at least one burger');
    const burgers = Array.from({ length: count }, (_, i) => `${order}/${i + 1}`);
    return [{ type: 'OrderPlaced', data: { order, table, burgers } }];
  },
});

export const cancelOrder = (order: string, reason: string): KitchenCommand<KitchenEvent[]> => ({
  query: q => q.matchKeys({ order }),
  ...list,
  decide: events => {
    const [placed] = only(events, 'OrderPlaced');
    demand(placed, `There is no order ${order}`);
    if (only(events, 'OrderCancelled').length > 0) return [];
    demand(only(events, 'AssemblyStarted').length === 0, 'Somebody is already making it');
    return [{ type: 'OrderCancelled', data: { order, burgers: placed.data.burgers, reason } }];
  },
});

export const grillPatties = (
  batch: string,
  count: number,
  person: string
): KitchenCommand<KitchenEvent[]> => ({
  query: q =>
    q.matchTypeAndKeys('PattiesGrilled', { batch }).matchTypeAndKeys('PersonAssigned', { person }),
  ...list,
  decide: events => {
    if (only(events, 'PattiesGrilled').length > 0) return [];
    demandStation(events, person, 'Grill');
    return [{ type: 'PattiesGrilled', data: { batch, count, person } }];
  },
});

export const discardPatties = (batch: string, person: string): KitchenCommand<KitchenEvent[]> => ({
  query: q => q.matchKeys({ batch }),
  ...list,
  decide: events => {
    const count = pattiesLeft(events, batch);
    return count === 0 ? [] : [{ type: 'PattiesDiscarded', data: { batch, count, person } }];
  },
});

/**
 * The interesting one. It needs three things that have nothing to do with each other otherwise: the burger must still be
 * open, the batch must have a patty left, and the person must have free hands. No stream contains all three.
 */
export const startAssembly = (
  burger: string,
  batch: string,
  person: string
): KitchenCommand<KitchenEvent[]> => ({
  query: q => q.matchKeys({ burger }).matchKeys({ batch }).matchKeys({ person }),
  ...list,
  decide: events => {
    const order = only(events, 'OrderPlaced').find(e => e.data.burgers.includes(burger))?.data
      .order;
    demand(order, `Nobody has ordered ${burger}`);
    const cancelled = only(events, 'OrderCancelled').some(e => e.data.burgers.includes(burger));
    demand(!cancelled, `${burger} has been cancelled`);
    const started = only(events, 'AssemblyStarted').find(e => e.data.burger === burger);
    demand(!started, `${started?.data.person} is already making ${burger}`);

    demand(pattiesLeft(events, batch) > 0, `There is no patty left in ${batch}`);

    demandStation(events, person, 'Assembly');
    const finished = new Set(only(events, 'BurgerFinished').map(e => e.data.burger));
    const other = only(events, 'AssemblyStarted').find(
      e => e.data.person === person && !finished.has(e.data.burger)
    );
    demand(!other, `${person} is still making ${other?.data.burger}`);

    return [{ type: 'AssemblyStarted', data: { burger, order, batch, person } }];
  },
});

export const finishBurger = (burger: string, person: string): KitchenCommand<KitchenEvent[]> => ({
  query: q => q.matchKeys({ burger }),
  ...list,
  decide: events => {
    if (only(events, 'BurgerFinished').length > 0) return [];
    const [started] = only(events, 'AssemblyStarted');
    demand(started?.data.person === person, `${person} is not making ${burger}`);
    return [{ type: 'BurgerFinished', data: { burger, order: started.data.order, person } }];
  },
});

export const handOver = (order: string, person: string): KitchenCommand<KitchenEvent[]> => ({
  query: q => q.matchKeys({ order }).matchTypeAndKeys('PersonAssigned', { person }),
  ...list,
  decide: events => {
    if (only(events, 'OrderHandedOver').length > 0) return [];
    const [placed] = only(events, 'OrderPlaced');
    demand(placed, `There is no order ${order}`);
    demandStation(events, person, 'Counter');
    const missing = placed.data.burgers.length - only(events, 'BurgerFinished').length;
    demand(missing === 0, `${missing} of ${placed.data.burgers.length} burgers are missing`);
    return [{ type: 'OrderHandedOver', data: { order, table: placed.data.table, person } }];
  },
});

function pattiesLeft(events: KitchenEvent[], batch: string): number {
  const inBatch = <T extends { data: { batch: string } }>(found: T[]) =>
    found.filter(e => e.data.batch === batch);
  const sum = (found: { data: { count: number } }[]) => found.reduce((n, e) => n + e.data.count, 0);
  return (
    sum(inBatch(only(events, 'PattiesGrilled'))) -
    sum(inBatch(only(events, 'PattiesDiscarded'))) -
    inBatch(only(events, 'AssemblyStarted')).length
  );
}

function demandStation(events: KitchenEvent[], person: string, station: Station): void {
  const current = only(events, 'PersonAssigned')
    .filter(e => e.data.person === person)
    .at(-1);
  demand(current?.data.station === station, `${person} does not work at the station ${station}`);
}
