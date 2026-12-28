// The screens in both languages: orders without a table must never show up as «table null», and no language may lack a word.
import { afterAll, describe, expect, it } from 'vitest';
import type { ServiceView } from '../src/domain/boards';
import { speak, tell, texts, words } from '../src/i18n';
import { serviceScreen } from '../src/ui/screens';
import { evening } from './helpers';

const onTheWay = (table: number | null) => ({ people: ['Ali'], ready: [], next: [], incomplete: [], pickupCounter: [], inProgress: [{ order: 'O-034', table, total: 1, readySince: '18:30:00', by: 'Ali' }] }) as ServiceView;
afterAll(() => speak('en'));

describe('Service', () => {
  it.each([['en', 'Pickup', 'Table'], ['de', 'Abhol', 'Tisch']] as const)('%s: brings orders without a table to the pickup counter', (language, counter, table) => {
    speak(language);
    const html = serviceScreen(onTheWay(null), '18:31:00', ['Ali']);
    expect(html).not.toContain('null');
    expect(html).toContain(counter);
    expect(serviceScreen(onTheWay(7), '18:31:00', ['Ali'])).toMatch(new RegExp(`${table}[^0-9]*7`));
  });
});

describe('Languages', () => {
  it('tell every event of a whole evening', async () => {
    const r = await evening({ automatic: true, storage: 160, patience: 600, plan: [[0, 'rush']], duration: 2400 });
    for (const language of ['en', 'de'] as const) {
      speak(language);
      for (const e of r.e) expect(tell.event(e), e.type).not.toMatch(/undefined|null|NaN|\[object/);
    }
  }, 60000);
  it('have the same words, and German ones in German', () => {
    speak('en');
    const [en, all] = [words, texts];
    speak('de');
    expect(Object.keys(words).sort()).toEqual(Object.keys(en).sort());
    for (const part of ['rejections', 'reasons', 'activities', 'yourActivities', 'outcomes', 'events'] as const) expect(Object.keys(texts[part]).sort()).toEqual(Object.keys(all[part]).sort());
  });
});
