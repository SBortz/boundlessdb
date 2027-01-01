// A simulated person. They only see the board of their station and the clock, and they tap the same buttons as a real one.

import type { CommandName, Commands } from '../domain/commands';
import { PATTIES_AT_ONCE, type Station } from '../domain/events';
import type { Activity, Outcome } from '../domain/messages';
import type { ServiceView, BunsView, GrillView, AssemblyView } from '../domain/boards';

type Data<N extends CommandName> = Omit<Commands[N], 'at' | 'by'>;

export interface Handling<N extends CommandName = CommandName> {
  command: N;
  data: Data<N>;
  /** Work in restaurant seconds before the tap. */
  workSeconds: number;
  /** What the person is doing right now, for people watching. */
  act: Activity;
  /** Identifies the button on the screen. */
  button: string;
}

/** Walking with the food. Nobody taps anything here, so it is no command and never reaches the kitchen. */
export interface Carry extends Omit<Handling, 'command' | 'data'> { command: 'Carry'; data: { order: string } }
/** So long it takes from the counter to the guest, and back again. */
export const WAY = { number: [25, 8], display: [10, 3] } as const;
export const carry = (order: string, number: number | null): Carry => ({
  command: 'Carry', data: { order }, workSeconds: WAY[number === null ? 'display' : 'number'][0],
  act: number === null ? { key: 'toDisplay', order } : { key: 'toNumber', order, number }, button: `Carry:${order}`,
});

const grip = <N extends CommandName>(
  command: N, data: Data<N>, workSeconds: number, act: Activity, target = ''
): Handling => ({ command, data, workSeconds, act, button: `${command}:${target}` }) as Handling;

export interface StationBoards {
  Buns: BunsView | null;
  Grill: GrillView | null;
  Assembly: AssemblyView;
  Service: ServiceView;
}

/** Which batch the i-th piece comes from, the oldest first. */
const piece = <L extends { count: number }>(l: L[], i: number): L | undefined => l.find(x => (i -= x.count) < 0);

export function nextHandling<S extends Station>(
  station: S, board: StationBoards[S], person: string, now: string
): Handling | null {
  if (!board) return null;
  const capacity = board.people.indexOf(person);
  const assigned = capacity >= 0;

  if (station === 'Assembly') {
    const t = board as AssemblyView;
    const mine = t.inProgress.find(b => b.by === person);
    if (mine) return grip('FinishBurger', { burger: mine.burger }, 30, { key: 'making', burger: mine.burger }, mine.burger);
    const spotNo = t.next.findIndex(n => n.person === person), burger = t.next[spotNo];
    const patty = spotNo < 0 ? undefined : piece(t.warmPatties.filter(p => now <= p.warmUntil), spotNo);
    if (!assigned || !burger || !patty) return null;
    return grip('StartAssembly', { burger: burger.burger, buns: burger.buns, patties: patty.patties }, 2, { key: 'gettingParts', burger: burger.burger }, burger.burger);
  }

  if (station === 'Service') {
    const t = board as ServiceView;
    // Several people reach for different orders, the oldest first
    const b = assigned ? t.ready[capacity % Math.max(1, t.ready.length)] : undefined;
    return b ? handOver(b) : null;
  }

  if (!assigned) return null;

  if (station === 'Buns') {
    const t = board as BunsView;
    if (t.refill > 0 && capacity === 0) return grip('RefillBuns', {}, 20, { key: 'fetchingBuns' });
    const b = t.next.find(n => n.person === person);
    return b ? grip('PutBunsInToaster', { count: b.count }, 3 + b.count, { key: 'toasting', count: b.count }, String(b.count)) : null;
  }

  // Grill: first take off what is done, then throw away what is too old, then put on new ones. Several people share the tasks.
  const t = board as GrillView;
  const tasks: Handling[] = [
    ...t.onTheGrill.filter(p => now > p.goodUntil)
      .map(p => grip('DiscardPatties', { patties: p.patties }, 3, { key: 'discarding' }, p.patties)),
    ...t.onTheGrill.filter(p => now >= p.doneAt && now <= p.goodUntil)
      .map(p => grip('TakePattiesOff', { patties: p.patties }, 2 + p.count, { key: 'takingOff', count: p.count }, p.patties)),
    ...t.keptWarm.filter(p => now > p.warmUntil)
      .map(p => grip('DiscardPatties', { patties: p.patties }, 3, { key: 'discarding' }, p.patties)),
    ...Array.from({ length: Math.ceil(t.stillToPutOn / PATTIES_AT_ONCE) }, (_, i) => Math.min(PATTIES_AT_ONCE, t.stillToPutOn - i * PATTIES_AT_ONCE))
      .map(n => grip('PutPattiesOnGrill', { count: n }, 2 + n, { key: 'puttingOn', count: n }, String(n))),
  ];
  return tasks[capacity] ?? null;
}

const handOver = (b: { order: string; number: number | null }) => grip('HandOverOrder', { order: b.order }, 2, { key: 'takingTray', order: b.order, number: b.number }, b.order);
/** A guest stands at the counter. Writing it down, and paying back if they want that. */
export const listenTo = (order: string) => grip('RecordComplaint', { order, reason: { key: 'waitedTooLong' } }, 6, { key: 'listening', order }, order);
export const payBack = (order: string) => grip('CancelOrder', { order, reason: { key: 'waitedTooLong' } }, 8, { key: 'payingBack', order }, order);

/** What became of your own handling. */
export function outcome(g: Handling): Outcome | null {
  switch (g.act.key) {
    case 'toasting': return { key: 'toasterRunning' };
    case 'fetchingBuns': return { key: 'bunsRefilled' };
    case 'making': return { key: 'readyForService', burger: g.act.burger };
    case 'takingTray': return { key: 'handedOver', order: g.act.order, number: g.act.number };
    default: return null;
  }
}

/** What a human means by tapping a button on their screen. The same handlings, the same duration. */
export function handlingFor(button: string, boards: StationBoards, now: string): Handling | null {
  const i = button.indexOf(':'), command = button.slice(0, i), target = button.slice(i + 1);
  switch (command) {
    case 'RefillBuns': return grip('RefillBuns', {}, 20, { key: 'fetchingBuns' });
    case 'PutBunsInToaster': return grip('PutBunsInToaster', { count: Number(target) }, 3 + Number(target), { key: 'toasting', count: Number(target) }, target);
    case 'PutPattiesOnGrill': return grip('PutPattiesOnGrill', { count: Number(target) }, 2 + Number(target), { key: 'puttingOn', count: Number(target) }, target);
    case 'TakePattiesOff': { const n = boards.Grill?.onTheGrill.find(x => x.patties === target)?.count ?? 1; return grip('TakePattiesOff', { patties: target }, 2 + n, { key: 'takingOff', count: n }, target); }
    case 'DiscardPatties': return grip('DiscardPatties', { patties: target }, 3, { key: 'discarding' }, target);
    case 'StartAssembly': {
      const patty = boards.Assembly.warmPatties.find(p => now <= p.warmUntil), bun = boards.Assembly.toastedBuns[0];
      return patty && bun ? grip('StartAssembly', { burger: target, buns: bun.buns, patties: patty.patties }, 2, { key: 'gettingParts', burger: target }, target) : null;
    }
    case 'FinishBurger': return grip('FinishBurger', { burger: target }, 30, { key: 'making', burger: target }, target);
    case 'HandOverOrder': { const b = boards.Service.ready.find(x => x.order === target); return b ? handOver(b) : null; }
    case 'RecordComplaint': return listenTo(target);
    case 'CancelOrder': return payBack(target);
  }
  return null;
}
