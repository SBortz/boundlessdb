/**
 * Whether the key index in the database fits the config of a process
 *
 * The database knows the hash of the config the index was built with, and one hash per event type. So a new event type
 * can be added without a reindex, as long as there are no events of it. Processes that do not know the new type yet can
 * go on, but must not write events of it: those would be stored without keys.
 */

import { ConfigMismatchError } from '../errors.js';
import type { ConsistencyConfig } from '../types.js';
import { hashConfig, hashOf } from './hash.js';

export interface ConfigMark {
  hash: string;
  /** Hash of the keys by event type. Types without keys are left out, that is the same as not being in the config */
  types: Record<string, string>;
}

/** What is in the metadata table, under config_hash and config_types */
export interface StoredMark {
  hash?: string | null;
  types?: string | null;
}

export const CONFIG_ROWS =
  "SELECT key, value FROM metadata WHERE key IN ('config_hash', 'config_types')";
export function toStoredMark(rows: { key?: unknown; value?: unknown }[]): StoredMark {
  const value = (key: string) => rows.find(r => r.key === key)?.value as string | undefined;
  return { hash: value('config_hash'), types: value('config_types') };
}

export function markOf(config: ConsistencyConfig): ConfigMark {
  const types: ConfigMark['types'] = {};
  for (const [type, definition] of Object.entries(config.eventTypes)) {
    if (definition?.keys.length) types[type] = hashOf(definition.keys);
  }
  return { hash: hashConfig(config), types };
}

/** Only valid together with its hash: a reindex, or a process with an older version, changes the hash alone */
function typesOf(stored: StoredMark): Map<string, string> | undefined {
  if (!stored.types) return undefined;
  const mark = JSON.parse(stored.types) as ConfigMark;
  return mark.hash === stored.hash ? new Map(Object.entries(mark.types)) : undefined;
}

/**
 * Throws if the index was built with other keys than this process uses.
 * @param appended Types of the events to append
 */
export function checkFit(stored: StoredMark, own: ConfigMark, appended: string[] = []): void {
  // Nothing stored yet is fine
  if (!stored.hash || stored.hash === own.hash) return;
  const types = typesOf(stored);
  const known =
    types && Object.entries(own.types).every(([type, hash]) => types.get(type) === hash);
  if (!known || appended.some(type => types.has(type) && !Object.hasOwn(own.types, type)))
    throw new ConfigMismatchError(stored.hash, own.hash);
}

/** For storages, in the transaction of the append */
export function checkAppend(
  stored: StoredMark,
  { config, configHash }: { config?: ConfigMark; configHash?: string },
  events: { type: string }[]
): void {
  if (config) checkFit(stored, config, [...new Set(events.map(e => e.type))]);
  else if (stored.hash && configHash && stored.hash !== configHash)
    throw new ConfigMismatchError(stored.hash, configHash);
}

/**
 * What a process has to do when it starts: nothing, or store its own mark, provided that there are no events of some
 * types. Throws if only a reindex helps.
 */
export function planFit(
  stored: StoredMark,
  own: ConfigMark
): { store: boolean; without: string[] } {
  if (!stored.hash) return { store: true, without: [] };
  const types = typesOf(stored);
  if (stored.hash === own.hash) return { store: !types, without: [] };
  if (!types) throw new ConfigMismatchError(stored.hash, own.hash);
  const without = Object.keys(own.types).filter(type => types.get(type) !== own.types[type]);
  if (without.length === 0) return { store: false, without };
  // Both know something the other one does not: that is not an older and a newer version
  if ([...types.keys()].some(type => !Object.hasOwn(own.types, type)))
    throw new ConfigMismatchError(stored.hash, own.hash);
  return { store: true, without };
}

/** Whether the index was built with exactly these keys */
export function sameTypes(stored: StoredMark, own: ConfigMark): boolean {
  const types = typesOf(stored);
  const mine = Object.entries(own.types);
  return types?.size === mine.length && mine.every(([type, hash]) => types.get(type) === hash);
}
