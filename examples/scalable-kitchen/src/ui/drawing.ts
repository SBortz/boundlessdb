// Small drawings and helpers for all screens.

import { words, whoName } from '../i18n';

export const safe = (t: unknown) =>
  String(t).replace(/[&<>"]/g, z => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[z]!);

const BUN_TOP = '<path d="M4 14a16 11 0 0 1 32 0z" fill="#d99a4e"/><path d="M13 8l2-1M20 6.500h2M27 9l1.500 1" stroke="#f7dfb0" stroke-width="1.600" stroke-linecap="round"/>';
const BUN_BOTTOM = '<path d="M4 26h32v2a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#d99a4e"/>';

export const bun = () => `<svg class="goods" viewBox="0 0 40 34" aria-hidden="true">${BUN_TOP}<path d="M4 17h32v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#c98a40"/></svg>`;

export const burger = () => `<svg class="goods" viewBox="0 0 40 34" aria-hidden="true">${BUN_TOP}<path d="M3 16h34l-3 3-4-1.500-5 2-5-2-5 2-5-2-4 1.500z" fill="#6f9b52"/><rect x="4" y="20" width="32" height="5" rx="2.500" fill="#6b3f26"/>${BUN_BOTTOM}</svg>`;

/** Patty from above. cooked goes from 0 (raw) to 1 (done). */
export function patty(cooked: number, className = ''): string {
  const m = (a: number, b: number) => Math.round(a + (b - a) * Math.min(1, cooked));
  return `<svg class="goods ${className}" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" fill="rgb(${m(214, 107)},${m(112, 63)},${m(104, 38)})"/><path d="M8 13h18M7 18h20M9 23h16" stroke="rgba(40,18,8,${(0.45 * Math.min(1, cooked)).toFixed(2)})" stroke-width="2" stroke-linecap="round"/></svg>`;
}

export const bag = (n: number) => `<svg class="goods bag" viewBox="0 0 34 38" aria-hidden="true"><path d="M5 8l3-4 3 4 3-4 3 4 3-4 3 4 3-4 3 4v27H5z" fill="#c9a77a"/><text x="17" y="28" text-anchor="middle" font-size="14" font-weight="700" fill="#4b3520">${n}</text></svg>`;

const SKIN = ['#f0c8a4', '#c98f65', '#e3b18a', '#8d5a3b'];
const HAIR = ['#3b2a20', '#7a4a24', '#1f1c1b', '#b98a4a'];

const SHIRT = ['#7d93a8', '#a88f7d', '#8aa08a', '#a3899b', '#c0a878', '#6f7f8c'];
export type Mood = 'waits' | 'impatient' | 'happy';

/** A guest. n only decides what they look like. */
export function guest(n: number, mood: Mood = 'waits'): string {
  const skin = SKIN[(n * 7) % 4], hair = HAIR[(n * 5 + 1) % 4];
  const mouth = { waits: 'M26 29h8', impatient: 'M25 31q5-5 10 0', happy: 'M24 28q6 6 12 0' }[mood];
  const long = n % 3 === 0 ? `<path d="M16 22c0 14-1 18-3 22h34c-2-4-3-8-3-22z" fill="${hair}"/>` : '';
  return `<svg class="guest-picture" viewBox="8 6 44 62" aria-hidden="true">${long}<path d="M12 68V56a18 15 0 0 1 36 0v12z" fill="${SHIRT[(n * 11) % 6]}"/><circle cx="30" cy="22" r="13" fill="${skin}"/><path d="M16.500 22a13.500 13.500 0 0 1 27 0c-4-6-9-8-13-8s-10 2-14 8z" fill="${hair}"/><circle cx="25.500" cy="22.500" r="1.500" fill="#2b2523"/><circle cx="34.500" cy="22.500" r="1.500" fill="#2b2523"/>${mood === 'impatient' ? '<path d="M22.500 18l5 2M37.500 18l-5 2" stroke="#2b2523" stroke-width="1.400" stroke-linecap="round"/>' : ''}<path d="${mouth}" stroke="#2b2523" stroke-width="1.600" fill="none" stroke-linecap="round"/></svg>`;
}

export function person(name: string): string {
  const z = [...name].reduce((s, c) => s + c.charCodeAt(0), 0);
  return `<svg viewBox="0 0 60 84" aria-hidden="true">
    <path class="arm-left" d="M17 45l-6 20" stroke="#f3f1ec" stroke-width="8" stroke-linecap="round"/>
    <g class="arm-right"><path d="M43 45l6 20" stroke="#f3f1ec" stroke-width="8" stroke-linecap="round"/><circle cx="49.500" cy="67" r="4.200" fill="${SKIN[z % 4]}"/></g>
    <path d="M14 84V50a16 14 0 0 1 32 0v34z" fill="#f3f1ec"/><path d="M20 84V56h20v28z" fill="#3d4a55"/><path d="M23 40v16M37 40v16" stroke="#3d4a55" stroke-width="2.500"/>
    <circle cx="30" cy="22" r="13" fill="${SKIN[z % 4]}"/><path d="M17 21a13 13 0 0 1 26 0c-5-4-20-4-26 0z" fill="${HAIR[(z >> 2) % 4]}"/><path d="M16 17a14 11 0 0 1 28 0z" fill="#c8452f"/>
  </svg>`;
}

const FIGURE = '<svg class="fig" viewBox="0 0 24 34" aria-hidden="true"><path class="fig-arm" d="M5.500 20l-3 7" stroke="var(--shirt,#f3f1ec)" stroke-width="3.600" stroke-linecap="round"/><path class="fig-arm two" d="M18.500 20l3 7" stroke="var(--shirt,#f3f1ec)" stroke-width="3.600" stroke-linecap="round"/><path d="M4 34V22.500a8 7 0 0 1 16 0V34z" fill="var(--shirt,#f3f1ec)"/><path d="M7.500 34V25h9v9z" fill="#55636f"/><circle cx="12" cy="10.500" r="6.500" fill="#e3b18a"/><path d="M4.800 9.200a7.200 7.200 0 0 1 14.400 0z" fill="#d4513c"/><path d="M4 9.200h16" stroke="#a83a29" stroke-width="1.600" stroke-linecap="round"/></svg>';
/** Who works here, at a glance: one figure for each person as long as they fit. Otherwise the number and one figure. */
export function people(names: string[], capacity = 5, work = false): string {
  const n = names.length, says = `${words.nPeople(n)}${n && n <= capacity ? `: ${names.map(x => safe(whoName(x))).join(', ')}` : ''}`;
  return `<span class="figs ${work ? 'working' : ''}" role="img" aria-label="${says}" title="${says}">${n > capacity ? `<b>${n}</b>${FIGURE}` : FIGURE.repeat(n)}</span>`;
}

/** Replaces the content without the keyboard losing its place: the button that had the focus gets it back. */
export function redraw(el: HTMLElement, html: string) {
  const a = document.activeElement, had = a instanceof HTMLElement && a !== el && el.contains(a) ? a : null;
  const again = had && [...had.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('');
  const putAt = had ? [...el.querySelectorAll('button')].indexOf(had as HTMLButtonElement) : -1;
  el.innerHTML = html;
  if (!had) return;
  // If exactly this button is gone, then the one in the same place
  const target = (again && el.querySelector<HTMLElement>(again)) || (had.dataset.self !== undefined && el.querySelector<HTMLElement>('[data-reorder]')) || el.querySelectorAll('button')[Math.min(Math.max(0, putAt), el.querySelectorAll('button').length - 1)];
  target?.focus({ preventScroll: true });
}
