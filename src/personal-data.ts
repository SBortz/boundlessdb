/**
 * Personal data in a log that is never changed: encrypted with one key per person. Forgetting a person means
 * deleting the key. The events stay, and what happened stays, but nobody can read the personal fields any more.
 */

import { validatePath } from './config/validator.js';
import type { DataChange, EventStorage } from './storage/interface.js';
import type { ConsistencyConfig, QueryCondition } from './types.js';

export interface PersonalDataRule {
  /** Whose data it is, e.g. "data.personId". This itself stays readable, so it should not be a name or an address. */
  subject: string;
  /**
   * What to encrypt, e.g. ["data.name", "data.address"]. Paths can go through lists.
   * An event without one of these fields is refused, because a typo would otherwise store it readable. Write
   * "data.phone?" for a field that may be missing.
   */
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

/** Where the keys are. By default in the same database, docs/long-life.md says when to keep them elsewhere. */
export interface SubjectKeys {
  load(subjects: string[]): Promise<Map<string, SubjectKey>>;
  /** Only if there is none yet. Returns the one that counts from now on. */
  create(subject: string, key: SubjectKey): Promise<SubjectKey>;
  remove(subject: string): Promise<void>;
}

/** What is stored instead of the value. It says itself how to read it, so reading does not depend on the rules. */
interface Encrypted {
  $encrypted: string;
  /** Id of the key */
  key: string;
  subject: string;
}
const isEncrypted = (value: unknown): value is Encrypted => {
  if (typeof value !== 'object' || value === null) return false;
  const { $encrypted, key, subject } = value as Encrypted;
  return typeof $encrypted === 'string' && typeof key === 'string' && typeof subject === 'string';
};

type EventLike = { type: string; data: unknown };
type PlacedEvent = EventLike & { position: bigint };
interface Field {
  name: string;
  path: string[];
  optional: boolean;
}

export class PersonalData {
  private readonly rules: Map<string, { subject: string[]; key?: string; fields: Field[] }>;

  constructor(
    config: PersonalDataConfig,
    private readonly keys: SubjectKeys | undefined,
    consistency: ConsistencyConfig
  ) {
    this.rules = new Map(
      Object.entries(config).map(([type, { subject, fields: names }]) => {
        const optional = (name: string) => name.endsWith('?');
        const fields = names.map(name => (optional(name) ? name.slice(0, -1) : name));
        for (const path of [subject, ...fields]) {
          const problem = validatePath(path);
          if (problem || !path.startsWith('data.')) {
            throw new Error(`personalData.${type}: "${path}" has to be a path like data.name`);
          }
        }
        const overlap = (a: string, b: string) =>
          `${a}.`.startsWith(`${b}.`) || `${b}.`.startsWith(`${a}.`);
        const twice = fields.find((f, i) => fields.some((g, j) => i !== j && overlap(f, g)));
        if (twice) throw new Error(`personalData.${type}: "${twice}" is there twice`);
        // Keys are stored as they are, so they would give away what is encrypted in the event
        const keys = consistency.eventTypes[type]?.keys ?? [];
        for (const path of [subject, ...keys.flatMap(k => k.path as string | string[])]) {
          const field = fields.find(f => overlap(f, path));
          if (field) {
            throw new Error(
              `personalData.${type}: "${field}" cannot be encrypted, because "${path}" is used as ${path === subject ? 'subject' : 'a key'}`
            );
          }
        }
        return [
          type,
          {
            subject: subject.split('.'),
            key: keys.find(k => [k.path].flat()[0] === subject && !k.transform)?.name,
            fields: fields.map((name, i) => ({
              name,
              path: name.split('.'),
              optional: optional(names[i]),
            })),
          },
        ];
      })
    );
    if (this.rules.size > 0 && !keys)
      throw new Error('This storage cannot keep keys for personal data, give subjectKeys');
  }

  get hasRules(): boolean {
    return this.rules.size > 0;
  }

  async encrypt<E extends EventLike>(events: E[]): Promise<E[]> {
    const result: E[] = [];
    const keyOf = this.keyring();
    // One after the other: several events of a new person must get the same key
    for (const event of events) {
      if (findEncrypted(event.data).length > 0) {
        throw new Error(
          `${event.type}: an object with $encrypted, key and subject is reserved for personal data`
        );
      }
      const rule = this.rules.get(event.type);
      if (!rule) {
        result.push(event);
        continue;
      }
      result.push(
        await replace(
          event,
          rule.fields,
          async value => {
            // undefined is not stored
            if (value === undefined || value === null) return value;
            const subject = subjectOf(event, rule.subject);
            if (subject === undefined) {
              throw new Error(
                `personalData.${event.type}: ${rule.subject.join('.')} has to say whose data it is`
              );
            }
            return encryptValue(value, subject, await keyOf(subject));
          },
          ({ name, optional }) => {
            if (optional) return;
            throw new Error(
              `personalData.${event.type}: the event has no ${name}. If it may be missing, write "${name}?"`
            );
          }
        )
      );
    }
    return result;
  }

  /** What belongs to a forgotten person becomes null. Needs no rules, only the keys */
  async decrypt<E extends EventLike>(events: E[]): Promise<E[]> {
    const encrypted = events.map(event => findEncrypted(event.data));
    const open = await this.opener(encrypted.flat());
    if (!open) return events;
    return Promise.all(
      events.map(async (event, i) =>
        encrypted[i].length > 0 ? { ...event, data: await open(event.data) } : event
      )
    );
  }

  async forget(subject: string): Promise<void> {
    await this.keys!.remove(subject);
  }

  /** Conditions that find all events with data of this person, or of everybody */
  conditions(subject?: string): QueryCondition[] {
    return [...this.rules].map(([type, { key }]) =>
      subject !== undefined && key ? { type, keys: [{ name: key, value: subject }] } : { type }
    );
  }

  /**
   * Stored events in which something is readable that the rules want encrypted: from before there was a rule, or with
   * the key of somebody else because the rule had another subject.
   */
  async encryptStored(
    events: PlacedEvent[],
    /** Only count them */
    only?: { subject: string }
  ): Promise<{ changes: DataChange[]; withoutSubject: number }> {
    const changes: DataChange[] = [];
    let withoutSubject = 0;
    const keyOf = this.keyring();
    for (const event of events) {
      const rule = this.rules.get(event.type);
      if (!rule) continue;
      const subject = subjectOf(event, rule.subject);
      if (only && only.subject !== subject) continue;
      let changed = false;
      let unknown = false;
      const { data } = await replace(event, rule.fields, async value => {
        if (value === undefined || value === null) return value;
        if (isEncrypted(value) && value.subject === subject) return value;
        const open = await this.opener(findEncrypted(value));
        const plain = open ? await open(value) : value;
        // Belonged to somebody who was forgotten
        if (plain === null) return value;
        if (subject === undefined) {
          unknown = true;
          return value;
        }
        changed = true;
        return only ? value : encryptValue(plain, subject, await keyOf(subject));
      });
      if (changed) changes.push({ position: event.position, data });
      if (unknown) withoutSubject++;
    }
    return { changes, withoutSubject };
  }

  /** The keys to encrypt with, each loaded or created once */
  private keyring(): (subject: string) => Promise<ImportedKey> {
    const known = new Map<string, ImportedKey>();
    return async subject => {
      let key = known.get(subject);
      if (!key) {
        const stored =
          (await this.keys!.load([subject])).get(subject) ??
          (await this.keys!.create(subject, newKey()));
        known.set(subject, (key = { id: stored.id, crypto: await importKey(stored) }));
      }
      return key;
    };
  }

  /** Replaces all these encrypted values in an object. undefined if there are none, or nobody has the keys */
  private async opener(
    encrypted: Encrypted[]
  ): Promise<((value: unknown) => Promise<unknown>) | undefined> {
    if (encrypted.length === 0 || !this.keys) return undefined;
    // Not remembered between reads, otherwise other processes could go on reading what was forgotten
    const keys = await this.keys.load([...new Set(encrypted.map(e => e.subject))]);
    const imported = new Map<string, Promise<CryptoKey>>();
    const open = async (value: unknown): Promise<unknown> => {
      if (typeof value !== 'object' || value === null) return value;
      if (Array.isArray(value)) return Promise.all(value.map(open));
      if (!isEncrypted(value)) {
        const entries = Object.entries(value).map(async ([k, v]) => [k, await open(v)] as const);
        return Object.fromEntries(await Promise.all(entries));
      }
      const key = keys.get(value.subject);
      if (!key || key.id !== value.key) return null;
      let crypto = imported.get(value.subject);
      if (!crypto) imported.set(value.subject, (crypto = importKey(key)));
      return decryptValue(value.$encrypted, await crypto);
    };
    return open;
  }
}

/** Goes through stored events and encrypts what the rules want encrypted. Can be interrupted and started again */
export async function encryptStored(
  storage: EventStorage,
  personalData: PersonalData,
  { batchSize = 1000, onProgress }: EncryptOptions = {}
): Promise<EncryptResult> {
  if (!storage.replaceData) throw new Error('This storage cannot replace the data of events');
  const result = { encrypted: 0, withoutSubject: 0 };
  const head = await storage.getLatestPosition();
  for await (const events of batches(storage, personalData.conditions(), batchSize)) {
    const { changes, withoutSubject } = await personalData.encryptStored(events);
    if (changes.length > 0) await storage.replaceData(changes);
    result.encrypted += changes.length;
    result.withoutSubject += withoutSubject;
    onProgress?.(events[events.length - 1].position, head);
  }
  return result;
}

export interface EncryptOptions {
  /** Events per transaction (default 1000) */
  batchSize?: number;
  onProgress?: (position: bigint, latest: bigint) => void;
}

export interface EncryptResult {
  /** Events that were changed */
  encrypted: number;
  /** Events that stay readable, because they do not say whose data it is */
  withoutSubject: number;
}

/** Events in which data of this person is still readable, although the key is gone */
export async function countReadable(
  storage: EventStorage,
  personalData: PersonalData,
  subject: string
): Promise<number> {
  let count = 0;
  for await (const events of batches(storage, personalData.conditions(subject), 1000)) {
    count += (await personalData.encryptStored(events, { subject })).changes.length;
  }
  return count;
}

async function* batches(storage: EventStorage, conditions: QueryCondition[], size: number) {
  for (let position = 0n; ;) {
    const events = await storage.query(conditions, position, size);
    if (events.length > 0) yield events;
    if (events.length < size) return;
    position = events[events.length - 1].position;
  }
}

function subjectOf(event: EventLike, path: string[]): string | undefined {
  const value = path.reduce<unknown>(
    (object, part) => (object as Record<string, unknown> | null | undefined)?.[part],
    event
  );
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function findEncrypted(value: unknown, found: Encrypted[] = []): Encrypted[] {
  if (typeof value !== 'object' || value === null) return found;
  if (isEncrypted(value)) found.push(value);
  else for (const part of Object.values(value)) findEncrypted(part, found);
  return found;
}

/** A copy with other values in these fields. The original stays as it is. */
async function replace<T>(
  object: T,
  fields: Field[],
  change: (value: unknown) => Promise<unknown>,
  missing: (field: Field) => void = () => {}
): Promise<T> {
  const walk = async (value: unknown, path: string[], field: Field): Promise<unknown> => {
    if (Array.isArray(value) && path.length > 0)
      return Promise.all(value.map(v => walk(v, path, field)));
    // Encrypted as a whole by an earlier rule
    if (path.length === 0 || isEncrypted(value)) return change(value);
    if (value === null || value === undefined) return value;
    const [first, ...rest] = path;
    if (typeof value !== 'object' || !Object.hasOwn(value, first)) {
      missing(field);
      return value;
    }
    const inner = (value as Record<string, unknown>)[first];
    return { ...value, [first]: await walk(inner, rest, field) };
  };
  let result: unknown = object;
  for (const field of fields) result = await walk(result, field.path, field);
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

interface ImportedKey {
  id: string;
  crypto: CryptoKey;
}

async function encryptValue(
  value: unknown,
  subject: string,
  { id, crypto }: ImportedKey
): Promise<Encrypted> {
  const iv = random(IV);
  const text = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, crypto, text));
  const both = new Uint8Array(IV + encrypted.length);
  both.set(iv);
  both.set(encrypted, IV);
  return { $encrypted: toBase64(both), key: id, subject };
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
