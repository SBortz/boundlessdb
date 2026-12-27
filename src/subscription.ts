/**
 * Reading on: streams of any length, and subscriptions that stay up to date
 */

import type { EventReader } from './reader.js';
import { Running } from './running.js';
import type { Event, Query, StoredEvent } from './types.js';

export interface StreamOptions {
  /** Events per query to the database (default 1000) */
  batchSize?: number;
}

export interface SubscribeOptions<E extends Event = Event> {
  /**
   * Called with matching events in order, never twice at the same time. The next batch waits until it is done.
   *
   * @param position Everything up to here has been looked at. Remember it, and continue with `fromPosition(position)`
   */
  onEvents: (events: StoredEvent<E>[], position: bigint) => void | Promise<void>;
  /**
   * Called when the subscription has looked at everything there was, also without matching events.
   * Once at the beginning, then whenever the position has moved.
   * A good moment to remember the position or to draw.
   */
  onCaughtUp?: (position: bigint) => void | Promise<void>;
  /** Called when reading failed, e.g. because the connection is lost. It is tried again by itself. */
  onReadError?: (error: unknown) => void;
  /**
   * Called when the subscription has ended because onEvents or onCaughtUp failed. Without it, and if nobody waits for
   * `done`, the error is written to the console.
   */
  onError?: (error: unknown) => void;
  /** Most events per call of onEvents (default 1000) */
  batchSize?: number;
  /**
   * How often to look for new events without being told, in milliseconds (default 1000).
   * Appends through the same storage object, and with PostgreSQL from everywhere, are noticed at once anyway.
   */
  pollInterval?: number;
}

const RETRY_MAX_MS = 5000;

/**
 * Reads up to the position the store had at the beginning, batch by batch
 */
export async function* streamEvents(
  storage: EventReader,
  query: Query,
  { batchSize = 1000 }: StreamOptions = {}
): AsyncGenerator<StoredEvent, void, undefined> {
  checkPositive('batchSize', batchSize);
  const head = await storage.getLatestPosition();
  let from = query.fromPosition;
  let left = query.limit ?? Number.POSITIVE_INFINITY;

  while (left > 0) {
    const size = Math.min(batchSize, left);
    const events = await storage.query(query.conditions, from, size, query.backwards);
    for (const event of events) {
      if (event.position > head) {
        // Appended after the start. Backwards these come first, forwards nothing else follows
        if (query.backwards) continue;
        return;
      }
      yield event;
      left--;
    }
    if (events.length < size) return;
    from = events[events.length - 1].position;
  }
}

/**
 * Reads what is there, then waits for more. Created by `store.query().subscribe()`.
 */
export class Subscription<E extends Event = Event> {
  private readonly running: Running;
  private _position: bigint;
  private stopped = false;
  private pending = true;
  private wake: (() => void) | undefined;

  constructor(
    private readonly storage: EventReader,
    private readonly query: Pick<Query, 'conditions' | 'fromPosition'>,
    private readonly options: SubscribeOptions<E>,
    private readonly beforeStart: () => Promise<void> = async () => {}
  ) {
    checkPositive('batchSize', options.batchSize ?? 1000);
    checkPositive('pollInterval', options.pollInterval ?? 1000);
    this._position = query.fromPosition ?? 0n;
    this.running = new Running(
      this.run(),
      () => `The subscription at position ${this._position}`,
      options.onError
    );
  }

  /**
   * Resolves after stop(). Rejects if onEvents or onCaughtUp failed: the subscription ends then,
   * and its position still points before the events that could not be handled.
   */
  get done(): Promise<void> {
    return this.running.done;
  }

  /** Why it has ended, undefined while everything is fine. For example for a health check */
  get error(): unknown {
    return this.running.error;
  }

  /** @internal Like done, but the error still has to be reported */
  get settled(): Promise<void> {
    return this.running.settled;
  }

  /** Everything up to here has been handled */
  get position(): bigint {
    return this._position;
  }

  /**
   * Ends the subscription. The returned promise waits for a running onEvents,
   * so do not await it inside of onEvents.
   */
  stop(): Promise<void> {
    this.stopped = true;
    this.wake?.();
    return this.running.settled;
  }

  private async run(): Promise<void> {
    // The caller gets the object before the first event arrives
    await Promise.resolve();
    const stopListening = this.storage.onAppend(() => {
      this.pending = true;
      this.wake?.();
    });
    let failures = 0;
    let caughtUpAt: bigint | undefined;
    try {
      while (!this.stopped) {
        this.pending = false;
        let batch: { events: StoredEvent[]; position: bigint; last: boolean };
        try {
          await this.beforeStart();
          batch = await this.next();
          failures = 0;
        } catch (error) {
          if (this.stopped) return;
          if (isPermanent(error)) throw error;
          if (this.options.onReadError) this.options.onReadError(error);
          else if (failures === 0)
            console.warn('[BoundlessDB] Subscription cannot read, trying again:', error);
          await this.sleep(Math.min(100 * 2 ** failures++, RETRY_MAX_MS));
          continue;
        }

        if (this.stopped) return;
        if (batch.events.length > 0) {
          await this.options.onEvents(batch.events as StoredEvent<E>[], batch.position);
        }
        this._position = batch.position;
        if (!batch.last) continue;
        if (caughtUpAt !== this._position) {
          caughtUpAt = this._position;
          await this.options.onCaughtUp?.(this._position);
        }
        if (!this.pending) await this.sleep(this.options.pollInterval ?? 1000);
      }
    } finally {
      stopListening();
    }
  }

  private async next() {
    const size = this.options.batchSize ?? 1000;
    // Before the query: an event appended in between is either in the result or found next time
    const head = await this.storage.getLatestPosition();
    if (head <= this._position) return { events: [], position: this._position, last: true };
    const events = await this.storage.queryChecked(this.query.conditions, this._position, size);
    const lastEvent = events.at(-1)?.position ?? 0n;
    if (events.length === size) return { events, position: lastEvent, last: false };
    return { events, position: lastEvent > head ? lastEvent : head, last: true };
  }

  private sleep(ms: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        resolve();
      }
      this.wake = () => {
        this.wake = undefined;
        finish();
      };
    });
  }
}

function checkPositive(name: string, value: number) {
  if (!(value > 0)) throw new Error(`${name} must be greater than 0`);
}

/** Errors that will not go away by trying again */
const isPermanent = (error: unknown) =>
  error instanceof Error && error.name === 'ConfigMismatchError';
