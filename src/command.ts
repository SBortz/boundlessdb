/**
 * Read, decide, append, and again after a conflict: a command in one call
 */

import { MAX_WAIT_MS, type Turn, type Turns } from './turns.js';
import { DuplicateEventError, TooManyConflictsError } from './errors.js';
import type { QueryBuilder } from './query-builder.js';
import type { ProjectionStorage } from './storage/interface.js';
import type {
  AppendCondition,
  AppendOptions,
  AppendResult,
  ConflictResult,
  Event,
  EventWithMetadata,
  Query,
  QueryCondition,
  QueryResult,
  StoredEvent,
} from './types.js';

export interface Command<E extends Event, State, New extends Event = E> {
  /** Everything the decision depends on. An event that matches it and comes in between is a conflict. */
  query: (q: QueryBuilder<E>) => QueryBuilder<E>;
  /** State before the first event */
  init: () => State;
  evolve: (state: State, event: StoredEvent<E>) => State;
  /**
   * Returns the new events, or an empty list if there is nothing to do. Throw an error to refuse the command.
   * It is called again after a conflict, with the state that includes the events of the others.
   */
  decide: (state: State) => EventWithMetadata<New>[] | Promise<EventWithMetadata<New>[]>;
  /**
   * Identifies the command, for example from the client. If it is executed again, nothing happens a second time:
   * the result has `duplicate: true`. Useful when nobody knows whether the first call arrived.
   */
  id?: string;
  /** For decisions with a long history: remember the state, and read only what came afterwards */
  snapshot?: SnapshotOptions;
  /** How often to try before giving up with a TooManyConflictsError (default 10) */
  maxAttempts?: number;
}

export interface SnapshotOptions {
  /** Kind of state, unique in the database */
  name: string;
  /** Which one, e.g. the id of the course. It has to belong to exactly this query. */
  key: string;
  /** Raise it when query, init or evolve change (default 1) */
  version?: number;
  /** Remember the state after reading at least this many events (default 100) */
  every?: number;
}

export interface CommandResult<New extends Event> {
  /** The appended events */
  events: EventWithMetadata<New>[];
  /** Position of the last event, or up to which the decision was made if there was nothing to append */
  position: bigint;
  /** 1 without conflicts */
  attempts: number;
  /** The command with this id has been executed before */
  duplicate: boolean;
}

/** What a command needs from the store */
export interface CommandContext {
  toQuery(build: Command<any, any>['query']): Query;
  read(query: Query): Promise<QueryResult<any>>;
  append(
    events: EventWithMetadata<any>[],
    condition: AppendCondition,
    options?: AppendOptions
  ): Promise<AppendResult | ConflictResult<any>>;
  hasEvent(id: string): Promise<boolean>;
  turns: Turns;
  /** The same among all processes, if the storage can do it */
  takeSharedTurn: ((topics: string[], maxWaitMs: number) => Promise<Turn>) | undefined;
  /** Whether this event could be the reason for a conflict with this condition */
  matches(condition: QueryCondition, event: StoredEvent<any>): boolean;
  snapshots: ProjectionStorage | undefined;
  configHash: string;
}

export async function executeCommand<E extends Event, State, New extends Event>(
  context: CommandContext,
  command: Command<E, State, New>,
  options?: AppendOptions
): Promise<CommandResult<New>> {
  const { evolve, decide, id, maxAttempts = 10 } = command;
  const duplicate = (position: bigint, attempts: number) => ({
    events: [],
    position,
    attempts,
    duplicate: true,
  });
  const executed = async () => id !== undefined && (await context.hasEvent(eventId(id, 0)));
  // Before deciding: with the events of the first time, the decision could be another one now
  if (await executed()) return duplicate(0n, 0);

  const query = context.toQuery(command.query);
  if (query.limit !== undefined || query.backwards || query.fromPosition !== undefined) {
    throw new Error('The query of a command cannot use .limit(), .backwards() or .fromPosition()');
  }
  const topics = query.conditions.map(c => JSON.stringify(c));
  // Inside of a transaction of the application the others wait for its commit anyway
  const takesTurns = options?.tx === undefined;
  let turn: Turn | undefined;
  /** In the line of the storage, among all processes */
  let shared: Turn | undefined;
  const { turns, takeSharedTurn } = context;
  try {
    if (takesTurns) {
      const crowded = takeSharedTurn ? turns.whatIsCrowded(topics) : [];
      if (crowded.length > 0 || turns.isBusy(topics)) turn = await turns.take(topics);
      if (crowded.length > 0) await shareTurn(crowded);
    }
    return await run();
  } finally {
    shared?.end();
    turn?.end();
  }

  async function shareTurn(about: string[]): Promise<boolean> {
    shared = await takeSharedTurn!(about, MAX_WAIT_MS);
    // Still a line, so the next ones have to join it too
    if (shared.waited) turns.markCrowded(about);
    return shared.waited;
  }

  async function run(): Promise<CommandResult<New>> {
    const snapshot = command.snapshot && new Snapshot<State>(context, command.snapshot);
    const remembered = await snapshot?.load();
    const read = await context.read({ ...query, fromPosition: remembered?.position });
    let state = read.events.reduce(evolve, remembered ? remembered.state : command.init());
    let condition = read.appendCondition as AppendCondition;
    let position = read.position;
    if (snapshot && read.count >= snapshot.every) await snapshot.save(state, position);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let events: EventWithMetadata<New>[];
      try {
        events = await decide(state);
      } catch (error) {
        // Refused because of its own events, which arrived in the meantime by the same command?
        if (await executed()) return duplicate(position, attempt);
        throw error;
      }
      if (events.length === 0) return { events, position, attempts: attempt, duplicate: false };
      const own = id === undefined ? events : events.map((e, i) => ({ ...e, id: eventId(id, i) }));
      let result: AppendResult | ConflictResult<E>;
      try {
        result = await context.append(own, condition, options);
      } catch (error) {
        // The same command at the same time, and the other one was faster
        if (id !== undefined && error instanceof DuplicateEventError)
          return duplicate(position, attempt);
        throw error;
      }
      if (!result.conflict) {
        return { events: own, position: result.position, attempts: attempt, duplicate: false };
      }
      if (await executed()) return duplicate(position, attempt);
      // The conflict says what is new, so there is no need to read again
      state = result.conflictingEvents.reduce(evolve, state);
      condition = result.appendCondition;
      position = result.conflictingEvents[result.conflictingEvents.length - 1].position;

      if (!takesTurns || shared || (turn && !takeSharedTurn)) continue;
      const { conflictingEvents } = result;
      const contested = topics.filter((_, i) =>
        conflictingEvents.some(event => context.matches(query.conditions[i], event))
      );
      const about = contested.length > 0 ? contested : topics;
      let waited: boolean;
      if (turn) {
        // With the turn in this process, a conflict comes from another one
        turns.markCrowded(about);
        waited = await shareTurn(about);
      } else ({ waited } = turn = await turns.take(about));
      if (!waited) continue;
      // Only what the others have appended while waiting
      const news = await context.read({ ...query, fromPosition: condition.after });
      if (news.count === 0) continue;
      state = news.events.reduce(evolve, state);
      condition = news.appendCondition;
      position = news.position;
    }
    throw new TooManyConflictsError(maxAttempts);
  }
}

const eventId = (command: string, index: number) => `${command}:${index}`;

/** Snapshots live where projections keep their states. They have no position of their own to keep up. */
export const SNAPSHOT_PREFIX = 'snapshot:';
export const isSnapshot = (name: string) => name.startsWith(SNAPSHOT_PREFIX);

class Snapshot<State> {
  readonly every: number;
  private readonly name: string;
  private readonly version: number;

  constructor(
    private readonly context: CommandContext,
    private readonly options: SnapshotOptions
  ) {
    if (!context.snapshots) throw new Error('This storage does not support snapshots');
    this.every = options.every ?? 100;
    this.name = SNAPSHOT_PREFIX + options.name;
    this.version = options.version ?? 1;
  }

  async load(): Promise<{ state: State; position: bigint } | undefined> {
    const { key } = this.options;
    const states = await this.context.snapshots!.loadStates(this.name, this.version, [key]);
    const found = states.get(key) as { state: State; position: string; config: string } | undefined;
    // With another config the same query can find other events
    if (!found || found.config !== this.context.configHash) return undefined;
    return { state: found.state, position: BigInt(found.position) };
  }

  async save(state: State, position: bigint): Promise<void> {
    const value = { state, position: position.toString(), config: this.context.configHash };
    try {
      await this.context.snapshots!.save({
        name: this.name,
        version: this.version,
        from: 0n,
        to: 0n,
        states: new Map([[this.options.key, value]]),
      });
    } catch (error) {
      // Only makes the next time slower, the command itself is fine
      console.warn('[BoundlessDB] Snapshot not saved:', error);
    }
  }
}
