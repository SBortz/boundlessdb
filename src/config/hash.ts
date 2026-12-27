/**
 * Hash of the consistency config, to notice when the key index no longer fits
 */

import type { ConsistencyConfig } from '../types.js';

/**
 * Recursively sort object keys for deterministic JSON
 */
function sortObjectKeys(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
  }
  return sorted;
}

/**
 * Compute a deterministic hash of ConsistencyConfig (FNV-1a).
 * No crypto dependency — just needs to detect config changes.
 * Stored in the database, so the store and the reindex script have to use this same function.
 */
export function hashConfig(config: ConsistencyConfig): string {
  return hashOf(config);
}

export function hashOf(value: unknown): string {
  const normalized = JSON.stringify(sortObjectKeys(value));
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
