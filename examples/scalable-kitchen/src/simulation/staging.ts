// The stage directions: what goes on in the room without anybody tapping anything. Food on its way, guests who eat, go to the counter or leave.
// None of it is in the ledger, because nobody in a restaurant would write it down. Only the simulation knows it, so that there is something to see.

/** Guests eat for so long. Then they put the stand with their number back. */
export const EATING_SECONDS = 100;
/** From the seat to the counter, for whoever complains. */
export const TO_COUNTER_SECONDS = 8;
/** This is how fast people take their bag from the counter when their order lights up. */
const PICKUP_SECONDS = 5;

export interface Stage {
  t: number;
  order: string;
  /** onCounter: a takeaway bag lies there. complains: on the way to the counter because it takes too long. staysAfterAll: back to waiting. */
  what: 'served' | 'onCounter' | 'fetched' | 'complains' | 'staysAfterAll';
}

export class Staging {
  readonly all: Stage[] = [];
  private arrived = new Map<string, number>();
  private onCounter: { order: string; from: number }[] = [];

  add(t: number, order: string, what: Stage['what']) {
    this.all.push({ t: +t.toFixed(2), order, what });
    if (what === 'served' || what === 'fetched') this.arrived.set(order, t);
  }
  /** The bag is on the counter. */
  putDown(t: number, order: string) {
    this.add(t, order, 'onCounter');
    this.onCounter.push({ order, from: t + PICKUP_SECONDS });
  }
  step(now: number) {
    while (this.onCounter.length && this.onCounter[0].from <= now) this.add(now, this.onCounter.shift()!.order, 'fetched');
  }
  /** Since when the guests have their food. */
  since(order: string): number | null {
    return this.arrived.get(order) ?? null;
  }
}
