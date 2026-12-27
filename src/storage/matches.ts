/**
 * The same as query.ts, for events that are not in a database
 */

import {
  type ExtractedKey,
  hasKeys,
  isKeyOnlyCondition,
  isMultiTypeCondition,
  isMultiTypeConstrainedCondition,
  type MultiKeyConstrainedCondition,
  type NormalizedCondition,
} from '../types.js';

interface EventWithKeys {
  type: string;
  keys: ExtractedKey[];
}

function hasAllKeys(event: EventWithKeys, keys: ExtractedKey[]): boolean {
  return keys.every(required =>
    event.keys.some(key => key.name === required.name && key.value === required.value)
  );
}

/** Whether an event matches a single normalized condition */
export function matches(event: EventWithKeys, cond: NormalizedCondition): boolean {
  // Key-only condition: no type filter, just match keys
  if (isKeyOnlyCondition(cond)) return hasAllKeys(event, cond.keys);

  // Multi-type conditions: type must be in types[]
  if (isMultiTypeConstrainedCondition(cond)) {
    return cond.types.includes(event.type) && hasAllKeys(event, cond.keys);
  }
  if (isMultiTypeCondition(cond)) return cond.types.includes(event.type);

  // Type must match
  if (event.type !== (cond as { type: string }).type) return false;

  // If unconstrained, type match is enough. Otherwise ALL keys must match (AND within a condition)
  return !hasKeys(cond) || hasAllKeys(event, (cond as MultiKeyConstrainedCondition).keys);
}
