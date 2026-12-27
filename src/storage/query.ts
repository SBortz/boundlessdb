/**
 * One way to query for all SQL databases: first the positions, then the events
 *
 * Every condition gives a list of positions, from the key table or from the index by type. Both are ordered by position,
 * so with a limit only the first ones are read, however long the log is. The lists are merged, and the events are
 * fetched one by one by their position.
 */

import {
  hasKeys,
  type NormalizedCondition,
  normalizeCondition,
  type QueryCondition,
} from '../types.js';

export interface QueryOptions {
  conditions: QueryCondition[];
  fromPosition?: bigint;
  limit?: number;
  backwards?: boolean;
  /** Databases from before 0.14 do not have the type in the key table until their next reindex */
  typeInKeys: boolean;
}

/** What differs between the databases */
export interface Dialect {
  /** n counts from 1 */
  placeholder(n: number): string;
  /**
   * Fetches the event for the position of `p`. The databases must not turn this around, whatever they believe to know
   * about the size of the tables: going through all events for every position takes seconds instead of milliseconds.
   */
  eventAt(p: string): string;
}

export const SQLITE: Dialect = {
  placeholder: () => '?',
  // In SQLite CROSS JOIN means: from left to right
  eventAt: p => `CROSS JOIN events e ON e.position = ${p}.position`,
};

export const POSTGRES: Dialect = {
  placeholder: n => `$${n}`,
  // OFFSET 0 keeps the planner from merging this into the rest. There must be no other index that contains the
  // position: with wrong statistics it looks just as good, and is read from beginning to end for every event
  eventAt: p =>
    `CROSS JOIN LATERAL (SELECT * FROM events WHERE position = ${p}.position OFFSET 0) e`,
};

const COLUMNS = ['position', 'event_id', 'event_type', 'data', 'metadata', 'tags', 'timestamp'];

export function buildQuery(
  { conditions, fromPosition, limit, backwards, typeInKeys }: QueryOptions,
  { placeholder, eventAt }: Dialect
): { sql: string; params: (string | number)[] } {
  const params: (string | number)[] = [];
  const param = (value: string | number) => placeholder(params.push(value));
  const list = (values: string[]) => values.map(param).join(', ');

  /** Conditions for the position, order and limit. Correct for every list on its own, because they are merged later. */
  const after = (p: string) =>
    fromPosition === undefined
      ? ''
      : ` AND ${p} ${backwards ? '<' : '>'} ${param(fromPosition.toString())}`;
  const order = (p: string) => ` ORDER BY ${p} ${backwards ? 'DESC' : 'ASC'}`;
  const cut = () => (limit === undefined ? '' : ` LIMIT ${param(limit)}`);
  // In brackets as a table of its own, because SQLite allows ORDER BY only at the end of a UNION
  const branch = (sql: string, p: string) =>
    limit === undefined ? sql : `SELECT * FROM (${sql}${order(p)}${cut()}) AS part`;

  const columns = COLUMNS.join(', ');
  const normalized = conditions.map(normalizeCondition);
  const typesOf = (c: NormalizedCondition) =>
    'types' in c ? c.types : 'type' in c ? [c.type] : [];

  // Without keys the events come straight from the table
  if (!normalized.some(hasKeys)) {
    const types = [...new Set(normalized.flatMap(typesOf))];
    if (types.length > 1 && limit !== undefined) {
      const parts = types.map(type =>
        branch(
          `SELECT ${columns} FROM events WHERE event_type = ${param(type)}${after('position')}`,
          'position'
        )
      );
      return {
        sql: `SELECT ${columns} FROM (${parts.join(' UNION ALL ')}) AS parts${order('position')}${cut()}`,
        params,
      };
    }
    const type = types.length > 0 ? `event_type IN (${list(types)})` : '1 = 1';
    return {
      sql: `SELECT ${columns} FROM events WHERE ${type}${after('position')}${order('position')}${cut()}`,
      params,
    };
  }

  const positions = normalized.flatMap(condition => {
    const types = typesOf(condition);
    if (!hasKeys(condition)) {
      return types.map(type =>
        branch(
          `SELECT position FROM events WHERE event_type = ${param(type)}${after('position')}`,
          'position'
        )
      );
    }
    const perKey = condition.keys.map(({ name, value }) => {
      const key = `k.key_name = ${param(name)} AND k.key_value = ${param(value)}`;
      if (types.length === 0)
        return `SELECT k.position FROM event_keys k WHERE ${key}${after('k.position')}`;
      if (typeInKeys) {
        return `SELECT k.position FROM event_keys k WHERE ${key} AND k.event_type IN (${list(types)})${after('k.position')}`;
      }
      return `SELECT k.position FROM event_keys k ${eventAt('k')} WHERE ${key} AND e.event_type IN (${list(types)})${after('k.position')}`;
    });
    if (perKey.length === 1) return [branch(perKey[0], 'k.position')];
    return [branch(`SELECT position FROM (${perKey.join(' INTERSECT ')}) AS all_keys`, 'position')];
  });

  // UNION, not UNION ALL: an event that matches several conditions is returned once
  const found = positions.length === 1 ? positions[0] : positions.join(' UNION ');
  return {
    sql: `SELECT ${COLUMNS.map(c => `e.${c}`).join(', ')} FROM (${found}) AS p ${eventAt('p')}${order('p.position')}${cut()}`,
    params,
  };
}
