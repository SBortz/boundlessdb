// Random evenings and random commands. What is tested is not a certain course of events but what always has to hold:
// Every burger, every patty and every bun adds up exactly once, nobody is in two places, and nothing is left lying around forever.

import { expect, it } from 'vitest';
import { Rejected, type CommandName, type Commands } from '../src/domain/commands';
import { STATIONS } from '../src/domain/events';
import { Kitchen } from '../src/domain/kitchen';
import { time } from '../src/domain/time';
import { STARTING_AUTOMATION, STARTING_LIMITS, type Operation } from '../src/simulation/operation';
import { evening, summary, seeds, random } from './helpers';

it('Evenings with wild interventions by hand: the books add up, and in the end everybody is full', async () => {
  for (const seed of seeds(12)) {
    const z = random(seed * 7919), one = <T>(l: readonly T[]) => l[Math.floor(z() * l.length)];
    // What the kitchen turns down is fine. Everything else is a mistake.
    const quiet = (perform: (b: Operation) => Promise<unknown>) => async (b: Operation) => { await perform(b).catch(f => { if (!(f instanceof Rejected)) throw f; }); };
    const who = (b: Operation) => one(b.kitchen.demand.view()!.stations.flatMap(s => s.people)) ?? 'Niemand';
    const interventions: ((b: Operation) => Promise<unknown>)[] = [
      b => b.dispatch(one(STATIONS)), b => b.dispatch(one(STATIONS)), b => b.releasePerson(who(b)), b => b.movePerson(who(b), one(STATIONS)),
      b => b.setMode(one(['Manual', 'Suggest', 'Automatic'])), b => b.orderYourself(1 + Math.floor(z() * 12), 1 + Math.floor(z() * 26)),
      async b => b.setCrowd(one(['none', 'quiet', 'many', 'rush'])),
      b => b.kitchen.send('SetLimits', {
        ...STARTING_LIMITS, pattiesMaximum: 1 + Math.floor(z() * 20), pattiesInAdvance: Math.floor(z() * 6), grillSeconds: one([30, 90, 200]), keepWarmSeconds: one([30, 120, 600]),
        tables: Math.floor(z() * 26), terminals: Math.floor(z() * 5), bunsMinimum: Math.floor(z() * 8), bunsTarget: 1 + Math.floor(z() * 30), storageCapacity: one([5, 60, 160]), deliverySeconds: one([30, 60, 600]), at: b.clock, by: 'Test',
      }),
      b => b.kitchen.send('ConfigureAutomation', { ...STARTING_AUTOMATION, mode: 'Automatic', backlogSeconds: one([1, 30, 120, 600]), staffMaximum: 3 + Math.floor(z() * 14), at: b.clock, by: 'Test' }),
      b => b.callHelp(one(STATIONS)), b => b.sendAway(one(STATIONS)), async b => void (await b.moreGrillSpace()), b => b.orderSupplies(), async b => b.busComes(1 + Math.floor(z() * 10)),
      async b => { const m = b.verdict().measure; if (m) await b.execute(m, 'ShiftLead'); },
    ];
    const times = Array.from({ length: 40 }, () => z() * 1700).sort((x, y) => x - y);
    const r = await evening({
      seed, patience: one([undefined, 200, 500]), duration: 1800, fadeOut: true, storage: one([undefined, 0, 12, 60, 160]),
      hand: [
        ...times.map(t => [t, quiet(one(interventions))] as [number, (b: Operation) => Promise<void>]),
        // In the end, sensible conditions again, the automation cleans up
        [1750, async b => {
          await b.kitchen.send('SetLimits', { ...STARTING_LIMITS, at: b.clock, by: 'Test' });
          await b.kitchen.send('ConfigureAutomation', { ...STARTING_AUTOMATION, mode: 'Automatic', at: b.clock, by: 'Test' });
        }],
      ],
    });
    expect(summary(r.e), `seed ${seed}`).toEqual([]);
    expect(r.open, `seed ${seed}: never served`).toEqual([]);
  }
}, 240000);

it('A hail of simultaneous commands with nonsense values: the core stays consistent', async () => {
  let conflicts = 0, accepted = 0, served = 0;
  for (const seed of seeds(12)) {
    const z = random(seed * 104729), k = new Kitchen(), one = <T>(l: readonly T[]) => l[Math.floor(z() * l.length)];
    const n = (until: number) => Math.floor(z() * until) + 1, nr = (b: string, i: number) => `${b}-${String(i).padStart(3, '0')}`;
    const PEOPLE = ['Mia', 'Ben', 'Kim', 'Ali', 'Noa', 'Lea'], NONSENSE = [0, -1, 1.5, NaN, Infinity, 99999];
    await k.send('SetLimits', { ...STARTING_LIMITS, grillSeconds: 30, keepWarmSeconds: 40, at: '12:00:00', by: 'Test' });
    if (seed % 3) await k.send('CountStock', { buns: 20 * (seed % 3), patties: 30, at: '12:00:00', by: 'Test' });
    await k.send('ConfigureAutomation', { ...STARTING_AUTOMATION, staffMaximum: 5, at: '12:00:00', by: 'Test' });
    for (const [i, s] of STATIONS.entries()) await k.send('AssignPerson', { person: PEOPLE[i], station: s, at: '12:00:00', by: 'Test' });
    for (let t = 43201; t < 43201 + 400; t += 2) {
      const at = time(t), by = one(PEOPLE), batch = (a: string, kind: string) => nr(a, n(Math.max(3, k.ledger.filter(p => p.event.type === kind).length))), patties = batch('P', 'PattiesPutOnGrill'), buns = batch('T', 'BunsPutInToaster'), count = z() < 0.8 ? n(4) : one(NONSENSE), b = nr('B', n(8)), burger = `${b}-${n(3)}`;
      const choice: { [N in CommandName]: () => Commands[N] } = {
        SetLimits: () => ({ ...STARTING_LIMITS, grillSeconds: 30, keepWarmSeconds: 40, deliverySeconds: 60, [one(Object.keys(STARTING_LIMITS))]: z() < 0.7 ? one(NONSENSE) : n(24), at, by }),
        ConfigureAutomation: () => ({ ...STARTING_AUTOMATION, staffMaximum: z() < 0.5 ? 5 : one(NONSENSE), at, by }),
        AssignPerson: () => ({ person: one(PEOPLE), station: one(STATIONS), at, by }),
        ReleasePerson: () => ({ person: one(PEOPLE), at, by }),
        MovePerson: () => ({ person: one(PEOPLE), station: one(STATIONS), at, by }),
        CallHelp: () => ({ person: one(PEOPLE), station: one(STATIONS), reason: 'Test', at, by }),
        CancelHelp: () => ({ person: one(PEOPLE), at, by }),
        CountStock: () => ({ buns: n(200), patties: n(200), at, by }), OrderSupplies: () => ({ buns: z() < 0.8 ? n(60) : one(NONSENSE), patties: n(60), at, by }),
        ReceiveDelivery: () => ({ delivery: nr('D', n(4)), at, by }),
        RefillBuns: () => ({ at, by }), PutBunsInToaster: () => ({ count, at, by }), ReportBunsToasted: () => ({ buns, at, by: 'Toaster' }), PutPattiesOnGrill: () => ({ count, at, by }),
        PlaceOrder: () => ({ terminal: z() < 0.8 ? 1 : one(NONSENSE), table: z() < 0.5 ? n(12) : z() < 0.7 ? null : one(NONSENSE), takeaway: z() < 0.3, burgers: z() < 0.7 ? n(3) : one(NONSENSE), at, by }),
        TakePattiesOff: () => ({ patties, at, by }), DiscardPatties: () => ({ patties, at, by }),
        StartAssembly: () => ({ burger, buns, patties, at, by }), FinishBurger: () => ({ burger, at, by }),
        TakeTable: () => ({ order: b, table: z() < 0.8 ? n(12) : one(NONSENSE), at, by }), PutOutForPickup: () => ({ order: b, at, by }), PickUpOrder: () => ({ order: b, at, by }),
        CancelOrder: () => ({ order: b, reason: 'Test', at, by }),
        StartService: () => ({ order: b, at, by }), ServeOrder: () => ({ order: b, at, by }),
      };
      const names = Object.keys(choice) as CommandName[], rarely = new Set<CommandName>(['SetLimits', 'ConfigureAutomation', 'ReleasePerson', 'MovePerson']);
      const loose = Array.from({ length: 24 }, () => one(names)).filter(x => !rarely.has(x) || z() < 0.15);
      // And sensible moves, by several people at once: this is exactly how conflicts happen
      const warm = k.assembly.view(), g = k.grill.view()!, off = k.service.view();
      const grips: [CommandName, object][] = loose.map(x => [x, choice[x]()]);
      for (const p of PEOPLE) {
        grips.push(['PutPattiesOnGrill', { count: n(3), at, by: p }], ['RefillBuns', { at, by: p }], ['PutBunsInToaster', { count: n(4), at, by: p }]);
        for (const l of k.buns.view()!.inTheToaster) grips.push(['ReportBunsToasted', { buns: l.buns, at, by: 'Toaster' }]);
        if (g.onTheGrill[0]) grips.push(['TakePattiesOff', { patties: g.onTheGrill[0].patties, at, by: p }]);
        if (warm.queue[0] && warm.toastedBuns[0] && g.keptWarm[0]) grips.push(['StartAssembly', { burger: one(warm.queue.slice(0, 3)).burger, buns: one(warm.toastedBuns).buns, patties: one(g.keptWarm).patties, at, by: p }]);
        for (const x of warm.inProgress) grips.push(['FinishBurger', { burger: x.burger, at, by: p }]);
        for (const x of off.ready) grips.push(['StartService', { order: x.order, at, by: p }]);
        for (const x of off.inProgress) grips.push([x.table === null ? 'PutOutForPickup' : 'ServeOrder', { order: x.order, at, by: p }]);
        for (const x of off.pickupCounter) grips.push(['PickUpOrder', { order: x.order, at, by: p }]);
      }
      const result = await Promise.allSettled(grips.map(([name, d]) => k.send(name, d as never)));
      for (const [i, x] of result.entries()) if (x.status === 'rejected') expect(x.reason, `seed ${seed}: ${JSON.stringify(grips[i])}`).toBeInstanceOf(Rejected);
      accepted += result.filter(x => x.status === 'fulfilled').length;
    }
    conflicts += k.conflicts;
    expect(summary(k.ledger.map(p => p.event)), `seed ${seed}`).toEqual([]);
    if (k.status.view().some(x => x.servedAt)) served++;
  }
  // In some of the confusion the right person is never in the right place. Almost always something gets through all the same.
  expect(served).toBeGreaterThan(seeds(12).length * 0.8);
  // Otherwise the test would have checked nothing concurrent at all
  expect(conflicts).toBeGreaterThan(50);
  expect(accepted).toBeGreaterThan(500);
}, 240000);

it('Time lapse does not change the kitchen: at 1× and 15× guests wait about the same', async () => {
  const average = async (speed: number) => {
    const l = await Promise.all(seeds(4).slice(0, 8).map(seed => evening({ seed, automatic: true, speed, tapMs: 380 })));
    return l.reduce((s, r) => s + r.average, 0) / l.length;
  };
  const [slow, fast] = [await average(1), await average(15)];
  expect(Math.abs(fast / slow - 1)).toBeLessThan(0.15);
}, 240000);
