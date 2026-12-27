/**
 * Given, when, then: tests for decisions and read models, without a test framework of their own
 *
 * They run on a real store in memory with your config. So a test also fails if the query of a command does not find
 * the events the decision needs.
 */

import type { Command } from './command.js';
import { createEventStore, type EventStore, type EventStoreConfig } from './event-store.js';
import type { StateProjection } from './projection.js';
import { InMemoryStorage } from './storage/memory.js';
import type { Event, EventWithMetadata } from './types.js';

export type ScenarioOptions = Omit<EventStoreConfig, 'storage'>;
/** Text that is part of the message, a pattern, or the class of the error */
export type ExpectedError = string | RegExp | (abstract new (...args: any[]) => Error);

export interface WhenCommand<New extends Event> {
  /** Exactly these events, in this order. `metadata` and `id` only count if you give them. */
  then(...events: EventWithMetadata<New>[]): Promise<void>;
  /** The command has nothing to do */
  thenNothing(): Promise<void>;
  /** The command is refused */
  thenError(expected: ExpectedError): Promise<void>;
}

export interface WhenProjection<State> {
  /** The states by key. For a projection without `key` the state itself */
  then(expected: Record<string, State> | State): Promise<void>;
}

export interface Given {
  /** The same command as for `store.execute()` */
  when<E extends Event, State, New extends Event = E>(
    command: Command<E, State, New>
  ): WhenCommand<New>;
  /** The same definition as for `store.projection()`, with init and evolve */
  project<E extends Event, State>(definition: StateProjection<E, State>): WhenProjection<State>;
}

/**
 * @example
 * ```typescript
 * const { given } = scenarios({ consistency });
 *
 * it('refuses the third student', () =>
 *   given(created('cs101', 2), subscribed('cs101', 'alice'), subscribed('cs101', 'bob'))
 *     .when(subscribe('cs101', 'carol'))
 *     .thenError('Course is full'));
 * ```
 */
export function scenarios(options: ScenarioOptions): {
  given<E extends Event = Event>(...events: EventWithMetadata<E>[]): Given;
} {
  return {
    given: (...events) => {
      const run = async <T>(work: (store: EventStore) => Promise<T>): Promise<T> => {
        const store = createEventStore({ ...options, storage: new InMemoryStorage() });
        try {
          if (events.length > 0) await store.append(events, null);
          return await work(store);
        } finally {
          await store.close();
        }
      };
      return {
        when: command => whenCommand(() => run(async s => (await s.execute(command)).events)),
        project: definition => ({
          async then(...args: unknown[]) {
            if (isAwait(args)) return forgotten(args);
            const states = await run(async store => {
              const projection = store.projection(definition).start();
              await projection.waitFor();
              return definition.key
                ? Object.fromEntries(await projection.getAll())
                : ((await projection.get()) ?? definition.init());
            });
            compare(states, args[0]);
          },
        }),
      };
    },
  };
}

function whenCommand<New extends Event>(
  execute: () => Promise<EventWithMetadata<New>[]>
): WhenCommand<New> {
  const expectEvents = async (expected: EventWithMetadata<New>[]) => {
    const events = await execute();
    compare(
      events.map((event, i) => ({
        type: event.type,
        data: event.data,
        ...(expected[i]?.metadata && { metadata: event.metadata }),
        ...(expected[i]?.id && { id: event.id }),
      })),
      expected
    );
  };
  return {
    async then(...args: unknown[]) {
      if (isAwait(args)) return forgotten(args);
      await expectEvents(args as EventWithMetadata<New>[]);
    },
    thenNothing: () => expectEvents([]),
    async thenError(expected) {
      let events: unknown;
      try {
        events = await execute();
      } catch (error) {
        if (fits(error, expected)) return;
        throw new Error(`Expected another error: ${String(expected)}, got: ${String(error)}`, {
          cause: error,
        });
      }
      throw new Error(`Expected an error, but got these events:\n${pretty(events)}`);
    },
  };
}

/** `await given(…).when(…)` without saying what is expected: await calls then() with two functions */
const isAwait = (args: unknown[]): args is [unknown, (reason: unknown) => void] =>
  args.length === 2 && args.every(a => typeof a === 'function');
const forgotten = ([, reject]: [unknown, (reason: unknown) => void]) =>
  reject(new Error('This scenario checks nothing. Say what you expect with .then(…)'));

function fits(error: unknown, expected: ExpectedError): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (typeof expected === 'string') return message.includes(expected);
  if (expected instanceof RegExp) return expected.test(message);
  return error instanceof expected;
}

/** As JSON, like in the databases, without caring about the order of properties */
const pretty = (value: unknown): string =>
  JSON.stringify(
    value,
    (_, v) =>
      typeof v === 'object' && v !== null && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
        : v,
    2
  ) ?? 'undefined';

function compare(actual: unknown, expected: unknown): void {
  const [got, wanted] = [pretty(actual), pretty(expected)];
  if (got !== wanted) throw new Error(`Expected:\n${wanted}\nGot:\n${got}`);
}
