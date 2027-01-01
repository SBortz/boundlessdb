// Writes down what happens in the running kitchen: the ledger and what people do with their hands, with the exact time.
// The 3D view lives on this, live and when rewinding.

import type { Recorded } from '../scene/motion';
import type { Operation } from './operation';

export class Recorder {
  readonly a: Recorded;
  private state = new Map<string, string>();
  private seen: number;

  /** A recording is one day, from its first line on. */
  constructor(private b: Operation) {
    this.seen = b.kitchen.ledger.length - b.kitchen.today.length;
    this.a = { start: b.now, end: b.now, conflicts: 0, arrival: [], terminalArrival: [], busArrival: [], turnaround: [], staging: b.staging.all, outages: b.outages, buses: [], busStop: [], people: [], events: [] };
    b.onArrival = (t, terminal, bus) => {
      this.a.arrival.push(t);
      this.a.busArrival!.push(bus ?? -1);
      this.a.terminalArrival!.push(terminal);
    };
    b.onReturn = (t, terminal) => this.a.turnaround!.push({ t, terminal });
    b.atBus = (t, stop) => {
      this.a.buses!.push(t);
      this.a.busStop!.push(stop);
    };
  }

  /** Call after every step of the operation. */
  take() {
    const { b, a } = this, t = +b.now.toFixed(2);
    for (; this.seen < b.kitchen.ledger.length; this.seen++) {
      const { event, changed } = b.kitchen.ledger[this.seen];
      a.events.push({ t, changed, ...event });
    }
    for (const x of b.workers.values()) {
      const now = `${x.station}/${x.phase}/${x.grip?.button ?? ''}`;
      if (this.state.get(x.name) === now) continue;
      this.state.set(x.name, now);
      a.people.push({
        t, name: x.name, station: x.station, phase: x.phase, command: x.grip?.command ?? null,
        data: (x.grip?.data as Record<string, string> | undefined) ?? null, until: +x.until.toFixed(2),
      });
    }
    for (const name of this.state.keys()) {
      if (b.workers.has(name)) continue;
      this.state.delete(name);
      a.people.push({ t, name, station: 'Buns', phase: 'gone', command: null, data: null, until: t });
    }
    a.end = b.now;
    a.conflicts = b.kitchen.conflicts;
  }
}
