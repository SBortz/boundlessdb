// Everything in view: one card for each station, what waits, what is running, what was just done. With plus and minus for the people.
import type { KitchenEvent, Station } from '../domain/events';
import type { StorageView, SalesView, ServiceView, BunsView, GrillView, StaffDemandView, AssemblyView } from '../domain/boards';
import { duration, seconds } from '../domain/time';
import { health } from '../simulation/situation';
import { people } from './drawing';
import { words, texts, stationName } from '../i18n';

export interface BoardSet { buns: BunsView; grill: GrillView; building: AssemblyView; service: ServiceView; demand: StaffDemandView }
const number = (l: { count: number }[]) => l.reduce((n, x) => n + x.count, 0)

/** What was done last at a station. */
const JUST_NOW: Record<Station, [KitchenEvent['type'], string, () => string]> = {
  Buns: ['BunsToasted', 'count', () => words.toasted], Grill: ['PattiesTakenOff', 'count', () => words.done],
  Assembly: ['BurgerFinished', 'burger', () => words.wrapped], Service: ['OrderHandedOver', 'order', () => words.handedOver],
};

export function stationCards(t: BoardSet, now: string, last: (kind: KitchenEvent['type']) => KitchenEvent | undefined, slider = false): Record<Station, string> {
  const limit = t.demand.settings?.backlogSeconds ?? 120;
  const card = (st: Station, title: string, a: [number, string], b: [number, string], extra = '') => {
    const s = t.demand.stations.find(x => x.station === st)!, backlog = s.backlogSeconds / limit, how = health(t.demand, st), coming = s.onTheWay, n = s.people.length, [kind, field, word] = JUST_NOW[st], e = last(kind);
    const justNow = e && seconds(now) - seconds(e.data.at) < 25 ? `✓ ${(e.data as unknown as Record<string, string>)[field]} ${word()}` : '';
    const team = people(s.people, slider ? 5 : 6, s.tasks > 0), help = coming.length ? `<u>+${coming.length} in ${duration(Math.max(0, seconds(coming[0].arrivesAt) - seconds(now)))}</u>` : '';
    return `<div class="film f-about ${how === 'bottleneck' ? 'jammed' : how === 'tight' ? 'tight' : ''}"><div class="f-head"><b>${title}</b>${slider ? '' : team}</div>
    <div class="f-numbers"><div><b>${a[0]}</b>${a[1]}</div><div><b>${b[0]}</b>${b[1]}</div></div>
    <div class="f-bar"><i style="width:${Math.min(100, Math.round(backlog * 50))}%"></i></div><p>${extra ? `<span>${extra}</span>` : ''}${justNow || '&nbsp;'}</p>
    ${slider ? `<div class="f-controls"><button data-dismiss="${st}" aria-label="${title}: ${words.sendSomebodyHome}" ${n ? '' : 'disabled'}>−</button><span>${n ? team : words.nobody}${help}</span><button data-send="${st}" aria-label="${title}: ${words.callForHelp}">+</button></div>` : ''}</div>`;
  };
  // The same on every card: on the left what waits, on the right what is being made, below it the supply
  if (slider) {
    const warm = number(t.grill.keptWarm);
    return {
      Buns: card('Buns', 'Buns', [t.buns.toToast, words.toToast], [number(t.buns.inTheToaster), words.inTheToaster], `${t.buns.stock} ${words.inStock}`),
      Grill: card('Grill', 'Grill', [t.grill.stillToPutOn, words.toPutOn], [number(t.grill.onTheGrill), words.onTheGrill], `${warm} ${words.doneKeptWarm}`),
      Assembly: card('Assembly', stationName('Assembly'), [t.building.queue.length, words.burgersWaiting], [t.building.inProgress.length, words.beingMade]),
      Service: card('Service', stationName('Service'), [t.service.ready.length, words.toHandOver], [t.service.complaints.length, words.complaining]),
    };
  }
  return {
    Buns: card('Buns', 'Buns', [t.buns.toToast, words.toToast], [t.buns.stock, words.bunsReady]),
    Grill: card('Grill', 'Grill', [number(t.grill.onTheGrill), words.onTheGrill], [number(t.grill.keptWarm), words.keptWarm]),
    Assembly: card('Assembly', words.assembly, [t.building.queue.length, words.burgersWaiting], [t.building.inProgress.length, words.beingBuilt]),
    Service: card('Service', words.service, [t.service.ready.length, words.ordersReady], [t.service.complaints.length, words.complaining]),
  };
}

/** The small tablet in the bar. The stations are right next to it, here is only what they lack: waiting time, curve, storage. */
export function overviewTablet(curve: string, longest: string, tooLong: boolean, storage: StorageView | null | undefined, lasts: string, now: string, sales?: SalesView) {
  const n = storage?.sellable ?? 0, comes = storage?.onTheWay[0];
  return `<div class="film f-small"><div class="${tooLong ? 'too-long' : ''}"><span>${words.longestWait}</span><b>${longest}</b>${sales ? `<span class="f-sales">${words.sales} <b>${texts.francs(sales.sales)}</b></span>` : ''}</div>${curve || '<div class="curve"></div>'}
    ${storage?.counted ? `<div class="${n === 0 ? 'too-long' : ''}"><span>${words.storage}</span><b>${n === 0 ? words.soldOut : n}</b>${n ? `<em>${lasts}</em>` : ''}${comes ? `<u>${words.deliveryIn} ${duration(seconds(comes.arrivesAt) - seconds(now))}</u>` : ''}</div>` : ''}</div>`;
}
