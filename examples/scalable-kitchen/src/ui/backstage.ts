// Behind the scenes: the ledger. A click on an entry shows which screens it changed.

import { consistency, type KitchenEvent } from '../domain/events';
import type { Kitchen, LedgerEntry } from '../domain/kitchen';
import type { Path } from './tapping';
import { safe, redraw } from './drawing';
import { words, tell, whoName } from '../i18n';

const DEVICE = (): Record<string, string> => ({
  BunsBoard: words.bunsMonitor, GrillBoard: words.grillMonitor, AssemblyBoard: words.assemblyMonitor, ServiceBoard: words.serviceMonitor,
  OrderTerminal: words.orderTerminal, OrderStatus: words.screenForTheGuests2, ShiftOverview: words.tabletOfTheShiftLead, StaffDemand: words.staffAutomation, StorageBoard: words.storageList, SalesBoard: words.salesOnTheTablet,
});

function key(e: KitchenEvent): [string, string][] {
  const def = (consistency.eventTypes as Record<string, { keys: { name: string; path: string }[] }>)[e.type];
  return (def?.keys ?? []).map(k => [k.name, String((e.data as unknown as Record<string, unknown>)[k.path.slice(5)])]);
}

const kind = (name: string) => ({ burger: 'Burger', buns: words.batchOfBuns, patties: words.batchOfPatties, order: words.order, person: 'Person', delivery: words.delivery })[name] ?? name;

const AT_MOST = 250;

export class Backstage {
  private chosen: number | null = null;
  private filter: [string, string] | null = null;
  /** Which day is open. null: today. */
  private page: number | null = null;
  /** Up to which position the list is drawn. */
  private until = 0;
  private head = '';
  private right = '';

  constructor(private el: HTMLElement) {
    this.fresh();
  }

  /** Returns true if the tap was meant for the ledger. */
  tap(p: Path): boolean {
    const f = p.data('key'), pos = p.value('position');
    if (p.value('page') !== undefined) {
      this.page = Number(p.value('page')) || null;
      this.chosen = null;
      this.filterBy(null);
    } else if (f) this.filterBy([f.key!, f.value!]);
    else if (p.value('all') !== undefined) this.filterBy(null);
    else if (p.value('newEntries') !== undefined) this.log.scrollTop = 0;
    else if (pos) {
      this.chosen = Number(pos);
      // On the phone the details are below the list
      if (innerWidth < 900) setTimeout(() => this.el.querySelector('.detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    } else return false;
    return true;
  }

  fresh() {
    this.chosen = this.page = null;
    this.head = this.right = '';
    this.el.innerHTML = `
      <div class="intro"><h2>${words.oneLedgerAndEverybodyReads}</h2>
      <p>${words.whateverSomebodyTapsIsWritten}</p>
      <div class="stats"></div></div>
      <div class="log-column"><div class="log-head"></div><ol class="log"></ol></div>
      <aside class="detail" hidden></aside>`;
    this.filterBy(null);
  }
  private get log() { return this.el.querySelector<HTMLElement>('.log')!; }
  private filterBy(f: [string, string] | null) {
    this.filter = f;
    this.until = 0;
    this.log.innerHTML = '';
  }

  show(k: Kitchen) {
    const day = this.page ?? k.day, fits = (p: LedgerEntry) => p.day === day && (!this.filter || key(p.event).some(([n, w]) => n === this.filter![0] && w === this.filter![1]));
    const log = this.log, newOnes = k.ledger.filter(p => p.position > this.until && fits(p));
    // Whoever reads further down does not lose their place: new entries wait until they are back at the top
    const reads = log.scrollTop > 4;
    if (!reads && newOnes.length) {
      log.insertAdjacentHTML('afterbegin', newOnes.slice(-AT_MOST).reverse().map(p => `<li data-position="${p.position}" tabindex="0"><time>${p.event.data.at}</time><span>${safe(tell.event(p.event))}</span><code>${p.event.type}</code></li>`).join(''));
      while (log.children.length > AT_MOST) log.lastElementChild!.remove();
      log.scrollTop = 0;
    }
    if (!reads) this.until = k.ledger.at(-1)?.position ?? 0;
    const numbers = `<span><b>${k.ledger.length}</b> ${words.entries}</span><span><b>${k.conflicts}</b> ${words.simultaneousTapsResolved}</span><span><b>${k.rejections}</b> ${words.timesSomebodyElseWasFaster}</span>`;
    const head = `${this.filter ? `<b>${words.theLifeOf}: ${kind(this.filter[0])} ${safe(whoName(this.filter[1]))}</b><button data-all>${words.showAll}</button>` : `<b>${words.latestFirst}</b>`}${k.day > 1 ? `<span class="pages">${Array.from({ length: k.day }, (_, i) => i + 1).slice(-5).map(n => `<button data-page="${n === k.day ? 0 : n}" aria-pressed="${n === day}">${words.dayN(n)}</button>`).join('')}</span>` : ''}${reads && newOnes.length ? `<button class="new-entries" data-new-entries>${newOnes.length} ${words.newEntries} ↑</button>` : ''}`;
    if (numbers + head !== this.head) {
      this.head = numbers + head;
      this.el.querySelector('.stats')!.innerHTML = numbers;
      redraw(this.el.querySelector<HTMLElement>('.log-head')!, head);
    }
    const nr = this.chosen ?? Number((log.firstElementChild as HTMLElement | null)?.dataset.position ?? 0), choice = k.ledger.find(p => p.position === nr);
    for (const li of log.querySelectorAll<HTMLElement>('.active')) if (Number(li.dataset.position) !== nr) li.classList.remove('active');
    log.querySelector(`[data-position="${nr}"]`)?.classList.add('active');
    const right = choice ? this.detail(choice) : '';
    if (right === this.right) return;
    this.right = right;
    const d = this.el.querySelector<HTMLElement>('.detail')!;
    d.hidden = !right;
    redraw(d, right);
  }

  private detail(p: LedgerEntry) {
    const { at, by, ...data } = p.event.data as unknown as Record<string, unknown>;
    return `<h3>${safe(tell.event(p.event))}</h3><p><code>${p.event.type}</code> · ${words.entry} ${p.position} · ${safe(at)} · ${safe(whoName(String(by)))}</p>
      <h4>${words.itChangedTheseScreens}</h4><ul class="devices">${Object.entries(DEVICE()).map(([t, g]) => `<li class="${p.changed.includes(t) ? 'yes' : ''}">${g}</li>`).join('')}</ul>
      <h4>${words.partOfTheLifeOf}</h4><div class="chips">${key(p.event).map(([n, w]) => `<button data-key="${n}" data-value="${safe(w)}">${kind(n)} ${safe(whoName(w))}</button>`).join('') || `<span>${words.everybody}</span>`}</div>
      <h4>${words.data}</h4><pre>${safe(JSON.stringify(data, null, 2))}</pre>`;
  }
}
