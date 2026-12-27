/**
 * Tags as in the DCB specification, and how they map to keys
 *
 * A key { name: 'course', value: 'cs101' } and the tag "course:cs101" are the same thing. It does not matter
 * whether it was derived from the event by the config or given with the event.
 */

import type { ExtractedKey } from './types.js';

export function tagToKey(tag: string): ExtractedKey {
  if (typeof tag !== 'string' || tag === '')
    throw new Error('A tag must be a text that is not empty');
  const colon = tag.indexOf(':');
  // Without a name in front it is a value without a name
  if (colon < 1) return { name: '', value: tag };
  return { name: tag.slice(0, colon), value: tag.slice(colon + 1) };
}

export const keyToTag = ({ name, value }: ExtractedKey): string =>
  name === '' ? value : `${name}:${value}`;
