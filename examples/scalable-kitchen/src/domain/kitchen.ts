// The kitchen: one ledger, and the boards on top of it. Commands go in here, events come out.

import { createEventStore, InMemoryStorage, type Event, type EventStore } from 'boundlessdb/browser';
import { Rejected, COMMANDS, type CommandName, type Commands } from './commands';
import { consistency, type KitchenEvent } from './events';
import { remembered, ServiceBoard, OrderStatus, BunsBoard, GrillBoard, StorageBoard, StaffDemand, ShiftOverview, OrderTerminal, SalesBoard, AssemblyBoard, type Board } from './boards';

export interface LedgerEntry {
  position: number;
  event: KitchenEvent;
  /** Which boards this event visibly changed. */
  changed: string[];
  /** On which page it is. */
  day: number;
}

/** All the screens there are. They can be thrown away: everything on them is in the ledger. */
class Boards {
  readonly buns = remembered(new BunsBoard());
  readonly grill = remembered(new GrillBoard());
  readonly assembly = remembered(new AssemblyBoard());
  readonly service = remembered(new ServiceBoard());
  readonly orderTerminal = remembered(new OrderTerminal());
  readonly status = remembered(new OrderStatus());
  readonly shift = remembered(new ShiftOverview());
  readonly demand = remembered(new StaffDemand());
  readonly storage = remembered(new StorageBoard());
  readonly sales = remembered(new SalesBoard());
  readonly boards: Board<unknown>[] = [this.buns, this.grill, this.assembly, this.service, this.orderTerminal, this.status, this.shift, this.demand, this.storage, this.sales];
}

export class Kitchen extends Boards {
  readonly store: EventStore = createEventStore({ storage: new InMemoryStorage(), consistency });

  readonly ledger: LedgerEntry[] = [];
  conflicts = 0;
  rejections = 0;

  day = 1;
  /** Right before the first line of today. Nobody has to read further back. */
  private page = 0n;
  private firstToday = 0;
  /** The page of today. The ones before stay in the ledger, unchanged. */
  get today(): LedgerEntry[] {
    return this.firstToday ? this.ledger.slice(this.firstToday) : this.ledger;
  }

  /** The screens are off, and whatever was on them is gone. */
  dark = false;
  loseScreens() {
    this.dark = true;
    Object.assign(this, new Boards());
    this.state.clear();
  }
  /** Every screen reads today's page once more, from the top. Returns how many lines that was. */
  async readAgain(): Promise<number> {
    await this.catchingUp;
    const { events } = await this.store.all().fromPosition(this.page).read();
    for (const e of events) {
      const event = { type: e.type, data: e.data } as unknown as KitchenEvent;
      for (const t of this.boards) if (t.listensTo.includes(event.type)) t.apply(event);
    }
    this.dark = false;
    return events.length;
  }

  private readUntil = 0n;
  /** What every board looked like last. */
  private state = new Map<string, string>();
  private catchingUp: Promise<void> = Promise.resolve();

  /** Read, decide, write. After a conflict read again and decide again, and only then turn it down. */
  async send<N extends CommandName>(name: N, data: Commands[N]): Promise<KitchenEvent[]> {
    const command = COMMANDS[name];
    for (;;) {
      const { events, appendCondition } = await command.query(this.store.query(), data).fromPosition(this.page).read();
      let fresh: KitchenEvent[];
      try {
        fresh = command.decide(events as unknown as KitchenEvent[], data);
      } catch (error) {
        if (error instanceof Rejected) this.rejections++;
        throw error;
      }
      const result = await this.store.append(fresh as unknown as Event[], appendCondition);
      if (!result.conflict) {
        await this.catchUp();
        return fresh;
      }
      this.conflicts++;
    }
  }

  /** All boards read on in the same ledger, one event after the other. */
  catchUp(): Promise<void> {
    this.catchingUp = this.catchingUp.then(async () => {
      const { events } = await this.store.all().fromPosition(this.readUntil).read();
      for (const e of events) {
        const event = { type: e.type, data: e.data } as unknown as KitchenEvent;
        const changed: string[] = [];
        if (event.type === 'DayStarted') [this.day, this.page, this.firstToday] = [event.data.day, e.position - 1n, this.ledger.length];
        for (const t of this.dark ? [] : this.boards) {
          if (!t.listensTo.includes(event.type)) continue;
          // A long list is not compared as a whole every time, only the part this event can touch
          const part = () => JSON.stringify(t.part ? t.part(event) : t.view()), before = t.part ? part() : (this.state.get(t.name) ?? part());
          t.apply(event);
          const later = part();
          if (!t.part) this.state.set(t.name, later);
          if (later !== before) changed.push(t.name);
        }
        this.ledger.push({ position: Number(e.position), event, changed, day: this.day });
        this.readUntil = e.position;
      }
    });
    return this.catchingUp;
  }
}
