// The screens in both languages: orders without a table must never show up as «table null», and no language may lack a word.
import { afterAll, describe, expect, it } from 'vitest';
import type { ServiceView } from '../src/domain/boards';
import { speak, tell, texts, words } from '../src/i18n';
import { serviceScreen } from '../src/ui/screens';
import { evening } from './helpers';

const ready = (number: number | null) => ({ people: ['Ali'], ready: [{ order: 'O-034', number, burger: ['O-034-1'], readySince: '18:30:00' }], incomplete: [], complaints: [] }) as ServiceView;
afterAll(() => speak('en'));

describe('Service', () => {
  it.each([['en', 'Takeaway', 'Number'], ['de', 'Mitnehmen', 'Nummer']] as const)('%s: one tap for both, and it says where the food goes', (language, takeaway, number) => {
    speak(language);
    const html = serviceScreen(ready(null), '18:31:00', ['Ali']);
    expect(html).not.toContain('null');
    expect(html).toContain(takeaway);
    expect(html).toContain('HandOverOrder:O-034');
    expect(serviceScreen(ready(7), '18:31:00', ['Ali'])).toMatch(new RegExp(`${number}[^0-9]*7`));
  });
  it('a guest who complains is at the top and can get their money back', () => {
    speak('en');
    const html = serviceScreen({ ...ready(7), complaints: [{ order: 'O-030', number: 3, done: 0, total: 2, orderedAt: '18:10:00', since: '18:30:30', reason: { key: 'waitedTooLong' } }] }, '18:31:00');
    expect(html.indexOf('CancelOrder:O-030')).toBeGreaterThan(0);
    expect(html.indexOf('CancelOrder:O-030')).toBeLessThan(html.indexOf('HandOverOrder:O-034'));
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
