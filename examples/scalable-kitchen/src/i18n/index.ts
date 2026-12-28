// The language of the game. words has everything on the screens: words.soldOut. tell turns a message of the kitchen into a sentence

import type { KitchenEvent, Station } from '../domain/events';
import type { Activity, Outcome, Reason, Rejection } from '../domain/messages';
import { de } from './de';
import { en } from './en';
import type { Texts } from './texts';
import { uiDe } from './ui.de';
import { uiEn, type UiTexts } from './ui.en';

const LANGUAGES = { en: { texts: en, words: uiEn as UiTexts }, de: { texts: de, words: uiDe } };
export type Language = keyof typeof LANGUAGES;
const isLanguage = (x: string | null | undefined): x is Language => !!x && x in LANGUAGES;

const STORAGE_KEY = 'scalable-kitchen-lang';
const remembered = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
/** ?lang=de, then what was chosen last time, then the language of the browser. */
const wanted = () => (typeof location === 'undefined' ? [] : [new URLSearchParams(location.search).get('lang'), remembered(), navigator.language.slice(0, 2)]);

export let { texts, words }: { texts: Texts; words: UiTexts } = LANGUAGES[wanted().find(isLanguage) ?? 'en'];
/** For the tests. The page reloads instead, see toggle(). */
export const speak = (language: Language) => { ({ texts, words } = LANGUAGES[language]); };

/** The signs in the restaurant are painted, so the page starts again. During a shift the browser asks first. */
export function toggle() {
  const next: Language = texts.code === 'en' ? 'de' : 'en';
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* then it only counts for this page */ }
  const target = new URL(location.href);
  target.searchParams.set('lang', next);
  location.replace(target);
}

/** The fixed text of index.html is English, with the German next to it: data-de for the text, data-de-… for attributes. */
export function label(root: ParentNode = document) {
  document.documentElement.lang = texts.code;
  if (texts.code === 'en') return;
  const button = root.querySelector<HTMLElement>('[data-language]');
  if (button) Object.assign(button, { textContent: 'EN', lang: 'en', ariaLabel: 'In English' });
  for (const el of root.querySelectorAll<HTMLElement>('[data-de]')) {
    const text = [...el.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    if (text) text.textContent = text.textContent!.replace(text.textContent!.trim(), el.dataset.de!);
  }
  for (const attribute of ['aria-label', 'title', 'content']) {
    for (const el of root.querySelectorAll<HTMLElement>(`[data-de-${attribute}]`)) el.setAttribute(attribute, el.getAttribute(`data-de-${attribute}`)!);
  }
}

// --- Messages of the kitchen ---

type Sentence = (values: object) => string;
const say = (sentences: object, message: { key: string }) => (sentences as Record<string, Sentence>)[message.key](message);
export const tell = {
  rejection: (why: Rejection) => say(texts.rejections, why),
  reason: (why: Reason) => say(texts.reasons, why),
  activity: (what: Activity) => say(texts.activities, what),
  yourActivity: (what: Activity) => say(texts.yourActivities, what),
  event: (e: KitchenEvent) => (texts.events[e.type] as (data: object) => string)(e.data),
  /** What the bubble above a person says: how it went, or what stood in the way. */
  hint: (h: Rejection | Outcome) => say(h.key in texts.outcomes ? texts.outcomes : texts.rejections, h),
};

export const stationName = (s: Station) => texts.stations[s];
/** Names stay as they are. Only who is not a person with a name is called differently in each language. */
export const whoName = (who: string) => texts.actors[who] ?? who;
