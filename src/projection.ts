/**
 * Projections: read models that survive a restart
 */

import type { QueryBuilder } from './query-builder.js';
import type { EventReader } from './reader.js';
import { Running } from './running.js';
import type { ProjectionStorage } from './storage/interface.js';
import { Subscription } from './subscription.js';
import type { Event, QueryCondition, StoredEvent } from './types.js';

interface CommonDefinition<E extends Event> {
  /** Unique in the database */
  name: string;
  /**
   * Raise it when query, evolve or handle change. The projection is then built again from the first event,
   * next to the old version, which stays readable for processes that still use it.
   */
  version?: number;
  /** Which events it is about, e.g. `q => q.matchType('OrderPlaced', 'OrderShipped')`. Default: all. */
  query?: (q: QueryBuilder<E>) => QueryBuilder<E>;
  /** Most events per transaction (default 1000) */
  batchSize?: number;
  /** See SubscribeOptions */
  pollInterval?: number;
  /**
   * Called when the projection has ended because evolve or handle failed. Without it, and if nobody waits for `done`, the
   * error is written to the console.
   */
  onError?: (error: unknown) => void;
}

/** The library keeps the state, as JSON */
export interface StateProjection<E extends Event, State> extends CommonDefinition<E> {
  /** State before the first event */
  init: () => State;
  /** State after the event. Return undefined to remove it. */
  evolve: (state: State, event: StoredEvent<E>) => State | undefined;
  /** One state per key instead of a single one, e.g. `e => e.data.orderId`. Events without a key are skipped. */
  key?: (event: StoredEvent<E>) => string | undefined;
}

/** You write to your own tables, in the same transaction that remembers the position */
export interface TableProjection<E extends Event, Tx> extends CommonDefinition<E> {
  /**
   * @param tx What the storage works with: `PoolClient` of pg, `Database` of better-sqlite3 or sql.js.
   *   With SQLite this has to be synchronous.
   */
  handle: (events: StoredEvent<E>[], tx: Tx) => void | Promise<void>;
}

export type ProjectionDefinition<E extends Event, State, Tx> =
  StateProjection<E, State> | TableProjection<E, Tx>;

/** Without matching events the position is written only every so many events, not for each append */
const IDLE_GAP = 1000n;

/**
 * Created by `store.projection()`. Reading works at any time, also in processes that do not run it.
 */
export class Projection<E extends Event = Event, State = unknown> {
  readonly name: string;
  readonly version: number;
  private readonly states: ProjectionStorage;
  private subscription: Subscription<E> | undefined;
  private running: Running | undefined;
  private stopping = false;
  private wakeUp: (() => void) | undefined;
  /** Where it is, and where it is according to the database */
  private current = 0n;
  private saved = 0n;
  private waiting: { position: bigint; resolve: () => void; reject: (e: unknown) => void }[] = [];

  constructor(
    private readonly storage: EventReader,
    private readonly definition: ProjectionDefinition<E, State, any>,
    private readonly conditions: QueryCondition[],
    private readonly check: () => Promise<void>
  ) {
    if (!storage.projections) {
      throw new Error('This storage does not support projections');
    }
    this.name = definition.name;
    this.version = definition.version ?? 1;
    if (!this.name) throw new Error('A projection needs a name');
    if (!Number.isInteger(this.version) || this.version < 1) {
      throw new Error('The version of a projection must be 1, 2, 3, …');
    }
    this.states = storage.projections;
  }

  /** Builds what is missing and keeps up from then on */
  start(): this {
    if (this.running) throw new Error(`Projection "${this.name}" is already running`);
    this.stopping = false;
    this.running = new Running(
      this.run(),
      () => `Projection "${this.name}" at position ${this.current}`,
      this.definition.onError
    );
    return this;
  }

  /** Resolves after stop(), rejects if evolve or handle failed. The position is then before those events. */
  get done(): Promise<void> {
    return this.running?.done ?? Promise.resolve();
  }

  /** Why it has ended, undefined while everything is fine. For example for a health check */
  get error(): unknown {
    return this.running?.error;
  }

  /** Waits for the running batch and remembers the position */
  async stop(): Promise<void> {
    this.stopping = true;
    this.wakeUp?.();
    await this.subscription?.stop().catch(() => {});
    await this.running?.settled.catch(() => {});
    this.running = undefined;
  }

  /** Position up to which this process has built it */
  get position(): bigint {
    return this.current;
  }

  /**
   * Waits until it has seen this position, e.g. the one returned by append().
   * Without a position: until it has seen everything there is now.
   */
  async waitFor(position?: bigint, { timeout = 10_000 } = {}): Promise<void> {
    if (!this.running) throw new Error(`Projection "${this.name}" is not running`);
    const target = position ?? (await this.storage.getLatestPosition());
    if (this.current >= target) return;
    await new Promise<void>((resolve, reject) => {
      const entry = {
        position: target,
        resolve: () => (clearTimeout(timer), resolve()),
        reject: (e: unknown) => (clearTimeout(timer), reject(e)),
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter(w => w !== entry);
        reject(
          new Error(
            `Projection "${this.name}" has not reached position ${target} after ${timeout} ms`
          )
        );
      }, timeout);
      this.waiting.push(entry);
    });
  }

  /** The stored state, or the one for a key. undefined if there is none yet. */
  async get(key = ''): Promise<State | undefined> {
    return (await this.states.loadStates(this.name, this.version, [key])).get(key) as
      State | undefined;
  }

  /** All states by key */
  async getAll(): Promise<Map<string, State>> {
    return (await this.states.loadStates(this.name, this.version)) as Map<string, State>;
  }

  private async run(): Promise<void> {
    try {
      while (!this.stopping) {
        await this.check();
        this.saved = this.current = await this.states.loadPosition(this.name, this.version);
        this.moved(this.current);
        let overtaken = false;
        const { batchSize, pollInterval } = this.definition;
        const subscription = new Subscription<E>(
          this.storage,
          { conditions: this.conditions, fromPosition: this.current },
          {
            batchSize,
            pollInterval,
            onEvents: async (events, position) => {
              if (await this.apply(events, position)) return this.moved(position);
              // Another process was faster. Go on from where it is
              overtaken = true;
              void subscription.stop();
            },
            onCaughtUp: async position => {
              if (overtaken) return;
              if (position - this.saved >= IDLE_GAP) await this.apply([], position);
              this.moved(position);
            },
          },
          this.check
        );
        this.subscription = subscription;
        if (this.stopping) void subscription.stop();
        await subscription.done;
        if (overtaken) await this.pause(pollInterval ?? 1000);
        else if (this.current > this.saved) await this.apply([], this.current);
      }
      this.settle(new Error(`Projection "${this.name}" was stopped`));
    } catch (error) {
      this.settle(error);
      throw error;
    }
  }

  /** Returns false if the stored position is not where we left it */
  private async apply(events: StoredEvent<E>[], position: bigint): Promise<boolean> {
    const { definition, name, version } = this;
    const states = new Map<string, State | undefined>();
    let handle: ((tx: unknown) => void | Promise<void>) | undefined;

    if ('handle' in definition) {
      if (events.length > 0) handle = tx => definition.handle(events, tx);
    } else if (events.length > 0) {
      const keyed = events.flatMap(event => {
        const key = definition.key ? definition.key(event) : '';
        return key === undefined ? [] : [{ key, event }];
      });
      const known = await this.states.loadStates(name, version, [
        ...new Set(keyed.map(k => k.key)),
      ]);
      for (const { key, event } of keyed) {
        const before = states.has(key) ? states.get(key) : (known.get(key) as State | undefined);
        states.set(
          key,
          definition.evolve(before === undefined ? definition.init() : before, event)
        );
      }
    }

    const ok = await this.states.save({
      name,
      version,
      from: this.saved,
      to: position,
      states,
      handle,
    });
    if (ok) this.saved = position;
    return ok;
  }

  private moved(position: bigint): void {
    this.current = position;
    const reached = this.waiting.filter(w => w.position <= position);
    this.waiting = this.waiting.filter(w => w.position > position);
    for (const w of reached) w.resolve();
  }

  private settle(error: unknown): void {
    for (const w of this.waiting.splice(0)) w.reject(error);
  }

  private pause(ms: number): Promise<void> {
    if (this.stopping) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(resolve, ms);
      this.wakeUp = () => (clearTimeout(timer), resolve());
    });
  }
}
