// Is the automation any good? The same evening three times: small team, large team, automation.

import { describe, expect, it } from 'vitest';
import type { Station } from '../src/domain/events';
import { seconds } from '../src/domain/time';
import { evening, seeds } from './helpers';

describe('The automation', () => {
  it('gets the waiting time close to the large team and needs far less staff', async () => {
    const small = await evening({ patties: 14 });
    const large = await evening({ patties: 14, helpers: ['Assembly', 'Assembly', 'Assembly', 'Assembly', 'Service', 'Service', 'Grill', 'Buns'] });
    const automatic = await evening({ patties: 14, automatic: true });
    expect(automatic.average).toBeLessThan(small.average * 0.45);
    expect(automatic.staffMin).toBeLessThan(large.staffMin * 0.75);
  }, 60000);

  it('calls nobody for nothing when meat is missing and not hands', async () => {
    const average = async (o: object) => {
      const l = await Promise.all(seeds(4).slice(0, 6).map(seed => evening({ seed, ...o })));
      return { waiting: l.reduce((n, r) => n + r.average, 0) / l.length, staff: l.reduce((n, r) => n + r.staffMin, 0) / l.length };
    };
    const large = await average({ helpers: ['Assembly', 'Assembly', 'Assembly', 'Assembly', 'Service', 'Service', 'Grill', 'Buns'] });
    const automatic = await average({ automatic: true });
    expect(automatic.waiting).toBeLessThan(large.waiting * 1.4);
    expect(automatic.staff).toBeLessThan(large.staff * 0.6);
  }, 60000);

  it('keeps to the budget, leaves no station empty and lets people go after the rush', async () => {
    const r = await evening({ automatic: true, patties: 14 });
    expect(r.teamMax).toBeLessThanOrEqual(12);
    const team = new Map<string, string>();
    for (const x of r.e) {
      if (x.type === 'PersonAssigned') team.set(x.data.person, x.data.station);
      if (x.type === 'PersonReleased' && x.data.by === 'Automation') {
        const left = [...team].filter(([p, s]) => s === x.data.station && p !== x.data.person);
        expect(left.length, `${x.data.station} at ${x.data.at}`).toBeGreaterThan(0);
        expect(x.data.reason).toBeTruthy();
      }
      if (x.type === 'PersonReleased') team.delete(x.data.person);
    }
    expect(team.size).toBeLessThan(r.teamMax - 3);
  }, 60000);

  it('moves people before it calls somebody: whoever has nothing to do helps where it is stuck', async () => {
    const r = await evening({ automatic: true, patties: 14, helpers: ['Buns', 'Buns'], plan: [[0, 'rush']], duration: 420 });
    const around = r.e.findIndex((x, i) => x.type === 'PersonReleased' && r.e[i + 1]?.type === 'PersonAssigned' && r.e[i + 1].data.at === x.data.at);
    const callOut = r.e.findIndex(x => x.type === 'HelpCalled');
    expect(r.e[around]?.data).toMatchObject({ station: 'Buns', by: 'Automation' });
    expect(callOut === -1 || around < callOut).toBe(true);
  }, 60000);

  it('does nothing by itself in manual mode, but makes suggestions when asked', async () => {
    const r = await evening({ duration: 1500 });
    expect(r.withIt('HelpCalled', 'Automation')).toEqual([]);
    await r.b.setMode('Suggest');
    for (let i = 0; i < 120; i++) await r.b.step(500);
    const { measure } = r.b.verdict();
    expect(measure?.command).toBe('CallHelp');
    expect(r.b.kitchen.ledger.some(p => p.event.type === 'HelpCalled')).toBe(false);
    await r.b.execute(measure!, 'ShiftLead');
    for (let i = 0; i < 380; i++) await r.b.step(500);
    expect(r.b.kitchen.demand.view()!.stations.reduce((n, s) => n + s.people.length, 0)).toBe(5);
  }, 60000);

  it.each(['Buns', 'Grill', 'Assembly', 'Service'] as Station[])('fills an empty station right away: %s', async station => {
    for (const patties of [6, 14]) {
      const r = await evening({
        automatic: true, patties, duration: 1200, fadeOut: true, plan: [[0, 'quiet']],
        hand: [[300, b => b.releasePerson(b.kitchen.demand.view()!.stations.find(s => s.station === station)!.people[0])]],
      });
      expect(r.emptySeconds[station]).toBeLessThanOrEqual(195);
      expect(r.open).toEqual([]);
    }
  }, 60000);

  it('fills an empty station with a full team too, by moving somebody', async () => {
    const r = await evening({
      automatic: true, duration: 900, fadeOut: true, plan: [[0, 'quiet']], helpers: ['Assembly'],
      hand: [[200, async b => {
        await b.kitchen.send('ConfigureAutomation', { ...b.kitchen.demand.view()!.settings!, staffMaximum: 4, at: b.clock, by: 'Test' });
        await b.releasePerson('Ben');
      }]],
    });
    expect(r.teamMax).toBeLessThanOrEqual(5);
    expect(r.emptySeconds.Grill).toBeLessThanOrEqual(195);
    expect(r.open).toEqual([]);
  }, 60000);

  it('stays calm: nobody is sent there and back within five minutes', async () => {
    for (const backlogSeconds of [120, 30]) {
      let backAndForth = 0;
      for (const seed of seeds(3)) {
        const r = await evening({
          seed, automatic: true, patties: 14,
          hand: [[0, b => b.kitchen.send('ConfigureAutomation', { ...b.kitchen.demand.view()!.settings!, backlogSeconds, at: b.clock, by: 'Test' })]],
        });
        const last = new Map<string, { station: string; ahead: string; at: number }>();
        for (const x of r.e) {
          if (x.type !== 'PersonAssigned') continue;
          const v = last.get(x.data.person), at = seconds(x.data.at);
          if (v && v.ahead === x.data.station && v.station !== x.data.station && at - v.at < 300) backAndForth++;
          last.set(x.data.person, { station: x.data.station, ahead: v?.station ?? '', at });
        }
      }
      expect(backAndForth / seeds(3).length, `threshold ${backlogSeconds} s`).toBeLessThanOrEqual(backlogSeconds === 120 ? 1 : 10);
    }
  }, 120000);
});
