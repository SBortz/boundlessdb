/**
 * Key Extractor: Extracts consistency keys from events based on configuration
 */

import { tagToKey } from '../tags.js';
import type { ConsistencyConfig, ExtractedKey, NewEvent } from '../types.js';

/**
 * Resolve a path in an object. A list on the way or at the end gives one value per entry.
 * @example resolvePath({ data: { courseId: "cs101" } }, ["data", "courseId"]) => ["cs101"]
 * @example resolvePath({ data: { items: [{ sku: "a" }, { sku: "b" }] } }, ["data", "items", "sku"]) => ["a", "b"]
 */
function resolvePath(obj: unknown, path: string[], from = 0): unknown[] {
  let value = obj;
  for (let i = from; i < path.length; i++) {
    if (value === null || typeof value !== 'object') return [undefined];
    value = (value as Record<string, unknown>)[path[i]];
    if (Array.isArray(value)) {
      return value.flat(Infinity).flatMap(entry => resolvePath(entry, path, i + 1));
    }
  }
  return [value];
}

/** The values of the first path that leads somewhere */
function firstWithValue(event: unknown, paths: string[][]): unknown[] {
  let values: unknown[] = [undefined];
  for (const path of paths) {
    values = resolvePath(event, path);
    if (values.length === 0 || values.some(v => v !== null && v !== undefined)) break;
  }
  return values;
}

/**
 * Apply a transformation to a value
 */
type ConsistencyKeyTransform = 'LOWER' | 'UPPER' | 'MONTH' | 'YEAR' | 'DATE' | undefined;

function applyTransform(value: string, transform: ConsistencyKeyTransform): string {
  if (!transform) {
    return value;
  }

  switch (transform) {
    case 'LOWER':
      return value.toLowerCase();

    case 'UPPER':
      return value.toUpperCase();

    case 'MONTH': {
      // "2026-02-14" or "2026-02-14T10:30:00Z" → "2026-02"
      const match = value.match(/^(\d{4}-\d{2})/);
      if (!match) {
        throw new Error(`Cannot extract MONTH from value: ${value}`);
      }
      return match[1];
    }

    case 'YEAR': {
      // "2026-02-14" → "2026"
      const match = value.match(/^(\d{4})/);
      if (!match) {
        throw new Error(`Cannot extract YEAR from value: ${value}`);
      }
      return match[1];
    }

    case 'DATE': {
      // "2026-02-14T10:30:00Z" → "2026-02-14"
      const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
      if (!match) {
        throw new Error(`Cannot extract DATE from value: ${value}`);
      }
      return match[1];
    }

    default:
      throw new Error(`Unknown transform: ${transform}`);
  }
}

export class KeyExtractionError extends Error {
  constructor(
    public readonly eventType: string,
    public readonly keyName: string,
    public readonly path: string,
    message: string
  ) {
    super(`Key extraction failed for ${eventType}.${keyName} (path: ${path}): ${message}`);
    this.name = 'KeyExtractionError';
  }
}

interface KeyDefinition {
  name: string;
  path: string | string[];
  /** For each path its parts */
  parts: string[][];
  transform?: string;
  nullHandling?: string;
  defaultValue?: string;
}

/**
 * Extracts consistency keys from an event based on configuration
 */
export class KeyExtractor<Events extends Record<string, object> = Record<string, object>> {
  /** Prepared once, because this runs for every event that is written or read */
  private readonly definitions: ReadonlyMap<string, KeyDefinition[]>;

  constructor(config: ConsistencyConfig<Events>) {
    this.definitions = new Map(
      Object.entries(config.eventTypes).map(([type, entry]) => [
        type,
        (entry as { keys: Omit<KeyDefinition, 'parts'>[] }).keys.map(def => ({
          ...def,
          parts: [def.path].flat().map(p => p.split('.')),
        })),
      ])
    );
  }

  /**
   * Extract all consistency keys from an event
   */
  extract(
    event: Pick<NewEvent, 'type' | 'data'> & { metadata?: unknown; tags?: readonly string[] }
  ): ExtractedKey[] {
    const keys: ExtractedKey[] = [];
    // A list can contain a value twice, and two definitions can lead to the same key
    const add = (name: string, value: string) => {
      if (!keys.some(k => k.name === name && k.value === value)) keys.push({ name, value });
    };

    // No configuration for this event type: only what was given with the event
    for (const keyDef of this.definitions.get(event.type) ?? []) {
      for (const rawValue of firstWithValue(event, keyDef.parts)) {
        // Handle null/undefined values
        if (rawValue === null || rawValue === undefined) {
          const handling = keyDef.nullHandling ?? 'error';

          switch (handling) {
            case 'skip':
              continue;

            case 'default':
              if (keyDef.defaultValue === undefined) {
                throw new KeyExtractionError(
                  event.type,
                  keyDef.name,
                  String(keyDef.path),
                  'nullHandling is "default" but no defaultValue provided'
                );
              }
              add(keyDef.name, keyDef.defaultValue);
              continue;

            case 'error':
            default:
              throw new KeyExtractionError(
                event.type,
                keyDef.name,
                String(keyDef.path),
                'Path resolved to null/undefined'
              );
          }
        }

        // Convert to string
        let stringValue: string;
        if (typeof rawValue === 'string') {
          stringValue = rawValue;
        } else if (typeof rawValue === 'number' || typeof rawValue === 'bigint') {
          stringValue = String(rawValue);
        } else if (typeof rawValue === 'boolean') {
          stringValue = rawValue ? 'true' : 'false';
        } else {
          throw new KeyExtractionError(
            event.type,
            keyDef.name,
            String(keyDef.path),
            `Cannot convert value of type ${typeof rawValue} to string`
          );
        }

        // Apply transformation
        const finalValue = applyTransform(stringValue, keyDef.transform as ConsistencyKeyTransform);

        add(keyDef.name, finalValue);
      }
    }

    if (event.tags) for (const { name, value } of event.tags.map(tagToKey)) add(name, value);

    return keys;
  }
}
