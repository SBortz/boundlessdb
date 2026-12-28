// What happens in front of the screens: goods on the counter and the people there.

import type { Station } from '../domain/events';
import { seconds } from '../domain/time';
import type { Worker, Operation } from '../simulation/operation';
import type { StationBoards } from '../simulation/worker';
import { bun, burger, patty, person, safe, bag } from './drawing';
import { words, tell, whoName } from '../i18n';

const AT_MOST = 5;
/** No more fit on the drawn plate. The screen says how many there are. */
const ON_THE_PLATE = 12, IN_THE_WARMER = 8;
const times = (n: number, f: (i: number) => string) => Array.from({ length: Math.max(0, n) }, (_, i) => f(i)).join('');

const single = <L extends { count: number }>(l: L[]) => l.flatMap(x => Array<L>(x.count).fill(x));

export function counter(station: Station, t: StationBoards, b: Operation): string {
  const now = b.now;
  switch (station) {
    case 'Buns':
      return `<div class="toaster ${t.Buns?.inTheToaster.length ? 'hot' : ''}"><i></i><i></i></div><div class="tray">${times(Math.min(t.Buns?.stock ?? 0, 18), bun)}</div>`;
    case 'Grill': {
      const g = t.Grill;
      if (!g) return '';
      const frying = b.kitchen.shift.view()?.limits.grillSeconds ?? 90;
      return `<div class="plate">${single(g.onTheGrill).slice(0, ON_THE_PLATE).map(p => patty(1 - (seconds(p.doneAt) - now) / frying, now >= seconds(p.doneAt) ? 'cooked' : 'sizzling')).join('')}</div>
        <div class="warm">${single(g.keptWarm).slice(0, IN_THE_WARMER).map(p => patty(1, now > seconds(p.warmUntil) ? 'old' : '')).join('')}</div>`;
    }
    case 'Assembly':
      return `<div class="board">${t.Assembly.inProgress.map(x => {
        const a = b.workers.get(x.by);
        const done = a?.phase === 'works' ? Math.min(1, (now - a.since) / (a.until - a.since)) : a?.phase === 'taps' ? 1 : 0;
        return `<div class="assembly" style="--f:${done.toFixed(2)}">${burger()}</div>`;
      }).join('')}</div>`;
    case 'Service':
      return `<div class="shelf">${t.Service.incomplete.filter(x => x.done).slice(0, 4).map(x => `<div class="half">${bag(x.done)}</div>`).join('')}${t.Service.ready.slice(0, 6).map(x => `<div>${bag(x.burger.length)}</div>`).join('')}</div>`;
  }
}

/** The figures stay in the DOM, so that their movements do not break off. */
export function people(b: Operation, place: Map<Station, HTMLElement>, figures: Map<string, HTMLElement>) {
  // With many people only the first ones stand there, the rest is a number
  const here = new Map<Station, number>(), visible = new Set<string>();
  for (const a of b.workers.values()) {
    const n = (here.get(a.station) ?? 0) + 1;
    here.set(a.station, n);
    if (n <= AT_MOST) visible.add(a.name);
  }
  for (const [station, el] of place) {
    const more = (here.get(station) ?? 0) - AT_MOST;
    let r = el.querySelector<HTMLElement>('.rest');
    if (!r) { r = document.createElement('p'); r.className = 'rest'; el.append(r); }
    r.hidden = more <= 0;
    put(r, `+ ${more}`);
  }
  for (const [name, el] of figures) {
    if (visible.has(name)) continue;
    figures.delete(name);
    el.classList.add('goes');
    setTimeout(() => el.remove(), 500);
  }
  for (const a of b.workers.values()) {
    if (!visible.has(a.name)) continue;
    let el = figures.get(a.name);
    if (!el) {
      el = document.createElement('div');
      el.className = 'figure comes';
      el.innerHTML = `<p class="bubble"></p>${person(a.name)}<b>${safe(whoName(a.name))}</b><span></span>`;
      figures.set(a.name, el);
      const fresh = el;
      setTimeout(() => fresh.classList.remove('comes'), 500);
    }
    const parent = place.get(a.station)!;
    if (el.parentElement !== parent) parent.insertBefore(el, parent.querySelector('.rest'));
    show(el, a, b);
  }
}

function show(el: HTMLElement, a: Worker, b: Operation) {
  el.classList.toggle('taps', a.phase === 'taps');
  el.classList.toggle('works', a.phase === 'works' && a.grip!.workSeconds > 5);
  el.classList.toggle('away', a.phase === 'works' && a.grip!.command === 'ServeOrder');
  const hint = b.hint(a);
  put(el.querySelector('span')!, a.grip ? tell.activity(a.grip.act) : words.waiting);
  put(el.querySelector('.bubble')!, hint ? tell.hint(hint) : '');
  el.classList.toggle('speaks', !!hint);
}

const put = (el: Element, t: string) => {
  if (el.textContent !== t) el.textContent = t;
};
