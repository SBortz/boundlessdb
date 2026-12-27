/**
 * Refuses queries that can never find anything
 *
 * A typo in the name of a key would otherwise look like "there are no events yet": the decision is made without them, and
 * the append condition never sees a conflict.
 */

import { UnknownKeyError } from '../errors.js';
import { type ConsistencyConfig, normalizeCondition, type QueryCondition } from '../types.js';

export class KnownKeys {
  private readonly byType: Map<string, Set<string>>;
  private readonly warned = new Set<string>();

  constructor(config: ConsistencyConfig) {
    this.byType = new Map(
      Object.entries(config.eventTypes).map(([type, definition]) => [
        type,
        new Set(definition?.keys.map(k => k.name)),
      ])
    );
  }

  check(conditions: QueryCondition[]): void {
    for (const condition of conditions.map(normalizeCondition)) {
      const keys = 'keys' in condition ? condition.keys : [];
      if (keys.length === 0) continue;
      for (const { name, value } of keys) {
        if (typeof value !== 'string')
          throw new TypeError(`The value of the key "${name}" has to be a text, not ${value}`);
      }
      const names = [...new Set(keys.map(k => k.name))];
      if ('type' in condition) this.checkTypes([condition.type], names);
      else if ('types' in condition) this.checkTypes(condition.types, names);
      else this.checkAnyType(names);
    }
  }

  private checkTypes(types: string[], names: string[]): void {
    const problems = types.flatMap(type => {
      const known = this.byType.get(type);
      const missing = names.find(name => !known?.has(name));
      if (missing === undefined) return [];
      return known
        ? `"${type}" has no key "${missing}" in the consistency config. ${list(known, 'It has')}`
        : `"${type}" is not in the consistency config, so it has no key "${missing}"`;
    });
    if (problems.length === types.length) throw new UnknownKeyError(problems.join('. '));
    // The other types are found, so this may be on purpose
    for (const problem of problems) {
      if (this.warned.has(problem)) continue;
      this.warned.add(problem);
      console.warn(`[BoundlessDB] A query never finds events of one of its types: ${problem}`);
    }
  }

  private checkAnyType(names: string[]): void {
    const all = new Set([...this.byType.values()].flatMap(known => [...known]));
    const missing = names.find(name => !all.has(name));
    if (missing !== undefined)
      throw new UnknownKeyError(
        `No event type has the key "${missing}" in the consistency config. ${list(all, 'There are')}`
      );
    if (![...this.byType.values()].some(known => names.every(name => known.has(name))))
      throw new UnknownKeyError(
        `No event type has all of these keys in the consistency config: ${names.join(', ')}. ` +
          `For events with one or the other, call matchKeys() once for each`
      );
  }
}

const list = (known: Set<string>, start: string) =>
  known.size > 0 ? `${start}: ${[...known].join(', ')}` : `${start} none`;
