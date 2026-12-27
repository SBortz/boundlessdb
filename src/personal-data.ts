/**
 * Personal data in a log that is never changed: encrypted with one key per person. Forgetting a person means
 * deleting the key. The events stay, and what happened stays, but nobody can read the personal fields any more.
 */

import { validatePath } from './config/validator.js';
import type { ConsistencyConfig } from './types.js';

export interface PersonalDataRule {
  /** Whose data it is, e.g. "data.personId". This itself stays readable, so it should not be a name or an address. */
  subject: string;
  /** What to encrypt, e.g. ["data.name", "data.address"]. Paths can go through lists. */
  fields: string[];
}

/** Rules by event type */
export type PersonalDataConfig = Record<string, PersonalDataRule>;

export interface SubjectKey {
  /** Random. After a person was forgotten, a new key for the same person has another one */
  id: string;
  /** 256 bits, base64 */
  key: string;
}

/** Where the keys are. By default in the same database, see README for when to keep them elsewhere. */
export interface SubjectKeys {
  load(subjects: string[]): Promise<Map<string, SubjectKey>>;
  /** Only if there is none yet. Returns the one that counts from now on. */
  create(subject: string, key: SubjectKey): Promise<SubjectKey>;
  remove(subject: string): Promise<void>;
}

/** What is stored instead of the value */
interface Encrypted {
  $encrypted: string;
  key: string;
}
const isEncrypted = (value: unknown): value is Encrypted =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Encrypted).$encrypted === 'string';

type EventLike = { type: string; data: unknown };

export class PersonalData {
  private readonly rules: Map<string, { subject: string[]; fields: string[][] }>;

  constructor(
    config: PersonalDataConfig,
    private readonly keys: SubjectKeys,
    consistency: ConsistencyConfig
  ) {
    this.rules = new Map(
      Object.entries(config).map(([type, { subject, fields }]) => {
        for (const path of [subject, ...fields]) {
          const problem = validatePath(path);
          if (problem || !path.startsWith('data.')) {
            throw new Error(`personalData.${type}: "${path}" has to be a path like data.name`);
          }
        }
        // Keys are stored as they are, so they would give away what is encrypted in the event
        const keyPaths = (consistency.eventTypes[type]?.keys ?? []).flatMap(
          k => k.path as string | string[]
        );
        for (const path of [subject, ...keyPaths]) {
          const field = fields.find(
            f => `${path}.`.startsWith(`${f}.`) || `${f}.`.startsWith(`${path}.`)
          );
          if (field) {
            throw new Error(
              `personalData.${type}: "${field}" cannot be encrypted, because "${path}" is used as ${path === subject ? 'subject' : 'a key'}`
            );
          }
        }
        return [type, { subject: subject.split('.'), fields: fields.map(f => f.split('.')) }];
      })
    );
  }

  async encrypt<E extends EventLike>(events: E[]): Promise<E[]> {
    const result: E[] = [];
    // One after the other: several events of a new person must get the same key
    for (const event of events) {
      const rule = this.rules.get(event.type);
      if (!rule) {
        result.push(event);
        continue;
      }
      let key: { id: string; crypto: CryptoKey } | undefined;
      result.push(
        await replace(event, rule.fields, async value => {
          if (value === undefined || value === null) return value;
          if (!key) {
            const subject = this.subjectOf(event, rule.subject);
            const known = (await this.keys.load([subject])).get(subject);
            const used = known ?? (await this.keys.create(subject, newKey()));
            key = { id: used.id, crypto: await importKey(used) };
          }
          return { $encrypted: await encryptValue(value, key.crypto), key: key.id };
        })
      );
    }
    return result;
  }

  /** What belongs to a forgotten person becomes null */
  async decrypt<E extends EventLike>(events: E[]): Promise<E[]> {
    const subjects = new Set<string>();
    for (const event of events) {
      const rule = this.rules.get(event.type);
      const subject = rule && valueAt(event, rule.subject);
      if (subject !== undefined) subjects.add(String(subject));
    }
    if (subjects.size === 0) return events;
    // Not remembered between reads, otherwise other processes could go on reading what was forgotten
    const keys = await this.keys.load([...subjects]);
    const imported = new Map<string, Promise<CryptoKey>>();

    return Promise.all(
      events.map(event => {
        const rule = this.rules.get(event.type);
        if (!rule) return event;
        // Without one nothing can be encrypted: then it is from before there was a rule
        const subject = String(valueAt(event, rule.subject));
        return replace(event, rule.fields, async value => {
          // Stored before there was a rule for it
          if (!isEncrypted(value)) return value;
          const key = keys.get(subject);
          if (!key || key.id !== value.key) return null;
          let crypto = imported.get(subject);
          if (!crypto) imported.set(subject, (crypto = importKey(key)));
          return decryptValue(value.$encrypted, await crypto);
        });
      })
    );
  }

  forget(subject: string): Promise<void> {
    return this.keys.remove(subject);
  }

  private subjectOf(event: EventLike, path: string[]): string {
    const value = valueAt(event, path);
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new Error(`personalData.${event.type}: ${path.join('.')} has to say whose data it is`);
    }
    return String(value);
  }
}

const valueAt = (object: unknown, path: string[]): unknown =>
  path.reduce<unknown>(
    (value, part) => (value as Record<string, unknown> | null | undefined)?.[part],
    object
  );

/** A copy with other values at these paths. The original stays as it is. */
async function replace<T>(
  object: T,
  paths: string[][],
  change: (value: unknown) => Promise<unknown>
): Promise<T> {
  const walk = async (value: unknown, path: string[]): Promise<unknown> => {
    if (Array.isArray(value) && path.length > 0) return Promise.all(value.map(v => walk(v, path)));
    if (path.length === 0) return change(value);
    if (typeof value !== 'object' || value === null || !(path[0] in value)) return value;
    const [first, ...rest] = path;
    return { ...value, [first]: await walk((value as Record<string, unknown>)[first], rest) };
  };
  let result: unknown = object;
  for (const path of paths) result = await walk(result, path);
  return result as T;
}

// --- AES-256-GCM with what browsers and Node.js have built in ---

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      'Personal data needs crypto.subtle. Browsers only have it on https pages and localhost'
    );
  }
  return globalThis.crypto.subtle;
}
const IV = 12;
const toBase64 = (bytes: Uint8Array) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const random = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));

const newKey = (): SubjectKey => ({ id: toBase64(random(9)), key: toBase64(random(32)) });
const importKey = ({ key }: SubjectKey) =>
  subtle().importKey('raw', fromBase64(key), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function encryptValue(value: unknown, key: CryptoKey): Promise<string> {
  const iv = random(IV);
  const text = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, text));
  const both = new Uint8Array(IV + encrypted.length);
  both.set(iv);
  both.set(encrypted, IV);
  return toBase64(both);
}

async function decryptValue(text: string, key: CryptoKey): Promise<unknown> {
  const both = fromBase64(text);
  const plain = await subtle().decrypt(
    { name: 'AES-GCM', iv: both.subarray(0, IV) },
    key,
    both.subarray(IV)
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
