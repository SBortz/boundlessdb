// The hall. It only knows what the guests know too: their orders and how long they have been waiting.

import { duration, seconds } from '../domain/time';
import { stillWaiting } from '../domain/boards';
import type { Operation } from '../simulation/operation';
import { isMine } from './my-orders';
import { burger, guest, person, bag, type Mood } from './drawing';
import { words } from '../i18n';

const put = (el: Element, html: string) => {
  const e = el as Element & { state?: string };
  if (e.state === html) return;
  e.state = html;
  el.innerHTML = html;
};

export class Hall {
  private runners = new Map<string, HTMLElement>();

  constructor(private tables: HTMLElement, private entrance: HTMLElement) {
  }

  private stand = new Map<number, HTMLElement>();

  /** Tables that were removed disappear as soon as their last guests are done. */
  private putAt(numbers: number[]) {
    for (const [t, el] of this.stand) if (!numbers.includes(t)) { el.remove(); this.stand.delete(t); }
    for (const t of numbers) {
      if (this.stand.has(t)) continue;
      const el = document.createElement('div');
      el.dataset.tableNo = String(t);
      el.innerHTML = `<p class="speech"></p><div class="seat"></div><div class="table-top"><div class="food"></div></div><b>${t}</b>`;
      const afterwards = [...this.stand].filter(([x]) => x > t).sort((x, y) => x[0] - y[0])[0]?.[1] ?? this.tables.querySelector('.runner');
      this.tables.insertBefore(el, afterwards);
      this.stand.set(t, el);
    }
    // Evenly filled rows
    const fit = Math.max(3, Math.floor(this.tables.clientWidth / 145));
    this.tables.style.setProperty('--columns', String(Math.ceil(numbers.length / Math.ceil(numbers.length / fit))));
  }

  fresh() {
    for (const el of this.runners.values()) el.remove();
    this.runners.clear();
  }

  show(b: Operation) {
    const tooLong = b.kitchen.shift.view()?.limits.warnGuestSeconds ?? 300;
    const taken = b.ordersAtTable();
    const valid = b.tables();
    this.putAt([...new Set([...valid, ...taken.keys()])].sort((x, y) => x - y));
    for (const [t, el] of this.stand) {
      const here = taken.get(t) ?? [];
      const open = here.filter(x => !x.servedAt);
      const waits = open.length ? b.now - seconds(open[0].orderedAt) : 0;
      const mood: Mood = open.length < here.length || !open.length ? 'happy' : waits > tooLong ? 'impatient' : 'waits';
      const nr = here.length ? Number(here[0].order.slice(2)) : 0;
      const heads = Math.min(3, Math.max(0, ...here.map(x => x.total)));
      const eat = here.filter(x => x.servedAt).reduce((s, x) => s + x.total, 0);
      put(el.querySelector('.seat')!, Array.from({ length: heads }, (_, i) => guest(nr * 3 + i, mood)).join(''));
      put(el.querySelector('.food')!, burger().repeat(Math.min(4, eat)));
      put(el.querySelector('.speech')!, open.length ? `<i>${open[0].order}${open.length > 1 ? ` +${open.length - 1}` : ''}</i> <b>${duration(waits)}</b>` : here.length ? words.yum : '');
      el.className = `table ${here.length ? mood : 'free'} ${here.some(x => isMine(x.order)) ? 'my-table' : ''} ${t > valid.length ? 'get-rid' : ''}`;
    }
    this.showEntrance(b);
    this.showRunners(b);
  }

  private showEntrance(b: Operation) {
    const atTerminal = b.orderBoard.number ? 1 : 0;
    const nr = atTerminal ? Number(b.orderBoard.number!.slice(2)) * 3 : 0;
    const beside = b.kitchen.status.view().filter(x => x.table === null && stillWaiting(x)).length, full = b.line > 8;
    put(this.entrance, `<div class="queue">${atTerminal ? guest(nr, 'happy') : ''}${Array.from({ length: Math.min(5, b.line) }, (_, i) => guest(i + 40, full ? 'impatient' : 'waits')).join('')}</div>
      <span>${beside ? `${beside} ${words.waitingForABagOr(beside)}` : ''}</span>`);
  }

  /** Whoever serves walks with the tray from service to the table. */
  private showRunners(b: Operation) {
    const onTheWay = new Set<string>();
    for (const a of b.workers.values()) {
      if (a.grip?.command !== 'ServeOrder') continue;
      onTheWay.add(a.name);
      if (this.runners.has(a.name)) continue;
      const s = b.kitchen.status.of((a.grip.data as { order: string }).order);
      const target = s?.table ? this.stand.get(s.table) : undefined;
      if (!target) continue;
      const el = document.createElement('div');
      el.className = 'runner';
      el.innerHTML = person(a.name) + bag(s!.total);
      el.style.transform = `translate(${this.tables.clientWidth * 0.9}px, -60px)`;
      this.tables.append(el);
      this.runners.set(a.name, el);
      el.getBoundingClientRect(); // Fix the starting point, then start walking
      el.style.transitionDuration = `${Math.max(0.3, ((a.until - b.now) / b.speed) * 0.9)}s, .3s`;
      el.style.transform = `translate(${target.offsetLeft + target.offsetWidth - 48}px, ${target.offsetTop + 26}px)`;
    }
    for (const [name, el] of this.runners) {
      if (onTheWay.has(name)) continue;
      this.runners.delete(name);
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 350);
    }
  }
}
