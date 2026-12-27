#!/usr/bin/env node
/**
 * npx boundlessdb <command>
 */

import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isSnapshot } from './command.js';
import { KeyExtractor } from './config/extractor.js';
import { type ConfigMark, markOf, planFit, sameTypes } from './config/fit.js';
import { hashConfig } from './config/hash.js';
import { ConfigMismatchError } from './errors.js';
import { validateConfig } from './config/validator.js';
import { encryptStored, PersonalData } from './personal-data.js';
import type { EventToStore, StoredEvent } from './storage/interface.js';
import { PostgresStorage } from './storage/postgres.js';
import { SqliteStorage } from './storage/sqlite.js';
import type { ConsistencyConfig } from './types.js';

const HELP = `npx boundlessdb <command> --db <file> | --connection <url> [options]

Commands
  info      What is in the database, and whether the config fits
  reindex   Build the key index anew for a changed config. The application can keep running
  check     Compare the key index with what the config says
  encrypt   Encrypt personal data in events from before there was a rule for it
  export    Write all events as lines of JSON
  import    Read lines of JSON written by export into an empty database

Database
  --db <file>            SQLite file
  --connection <url>     PostgreSQL connection string
  --schema <name>        PostgreSQL schema

Options
  --config <file>        Consistency config: .json, or .js/.ts with a default export.
                         For encrypt it contains personalData, and subjectKeys if they are elsewhere
  --batch-size <n>       Events per transaction (default 10000)
  --file <file>          For export and import, instead of standard output and input
`;

type Storage = SqliteStorage | PostgresStorage;
/** Something the user can correct, shown without a stack trace */
class UsageError extends Error {}

export interface Output {
  /** Results. For export this is the data itself */
  out(text: string): void;
  /** Everything else */
  log(text: string): void;
}

export async function main(argv: string[], io: Output): Promise<void> {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') return io.out(HELP);
  const commands: Record<
    string,
    (storage: Storage, options: Options, io: Output) => Promise<void>
  > = {
    info,
    reindex,
    check,
    encrypt,
    export: exportEvents,
    import: importEvents,
  };
  if (!Object.hasOwn(commands, command))
    throw new UsageError(`Unknown command "${command}"\n\n${HELP}`);

  const options = parse(rest);
  const storage = await open(options, command === 'import');
  try {
    await commands[command](storage, options, io);
  } finally {
    await storage.close();
  }
}

// --- Options ---

const NAMES = ['db', 'connection', 'schema', 'config', 'batch-size', 'file'] as const;
type Options = Partial<Record<(typeof NAMES)[number], string>>;

function parse(args: string[]): Options {
  const options: Options = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, '') as (typeof NAMES)[number];
    if (!args[i].startsWith('--') || !NAMES.includes(name))
      throw new UsageError(`Unknown option "${args[i]}"`);
    if (args[i + 1] === undefined) throw new UsageError(`${args[i]} needs a value`);
    options[name] = args[i + 1];
  }
  return options;
}

async function open(options: Options, create: boolean): Promise<Storage> {
  if (!options.db === !options.connection) throw new UsageError('Use either --db or --connection');
  if (options.db) {
    // Otherwise a typo in the name would create an empty database
    if (!create && !exists(options.db)) throw new UsageError(`There is no file ${options.db}`);
    return new SqliteStorage(options.db);
  }
  const storage = new PostgresStorage(options.connection!, { schema: options.schema });
  await storage.init();
  return storage;
}

function exists(file: string): boolean {
  try {
    return realpathSync(file) !== '';
  } catch {
    return false;
  }
}

async function loadModule(options: Options): Promise<Record<string, any>> {
  if (!options.config) throw new UsageError('--config is needed for this');
  const path = resolve(options.config);
  try {
    if (path.endsWith('.json')) return { default: JSON.parse(readFileSync(path, 'utf8')) };
    return await import(pathToFileURL(path).href);
  } catch (error) {
    const hint = path.endsWith('.ts')
      ? '\nNode.js reads .ts files since 22.18. With an older one use: npx tsx node_modules/.bin/boundlessdb'
      : '';
    throw new UsageError(`Cannot read ${options.config}: ${(error as Error).message}${hint}`);
  }
}

async function loadConfig(options: Options): Promise<ConsistencyConfig> {
  const module = await loadModule(options);
  const config = module.default ?? module.consistency ?? module.config;
  if (!config || typeof config !== 'object' || !('eventTypes' in config)) {
    throw new UsageError(`${options.config} has to contain a consistency config with eventTypes`);
  }
  validateConfig(config as ConsistencyConfig);
  return config as ConsistencyConfig;
}

function batchSize(options: Options): number {
  const n = Number(options['batch-size'] ?? 10_000);
  if (!Number.isInteger(n) || n < 1) throw new UsageError('--batch-size has to be a number from 1');
  return n;
}

// --- Commands ---

const number = (n: number | bigint) => n.toLocaleString('en-US');

async function* batches(storage: Storage, size: number): AsyncGenerator<StoredEvent[]> {
  for (let position = 0n; ;) {
    const events = await storage.query([], position, size);
    if (events.length > 0) yield events;
    if (events.length < size) return;
    position = events[events.length - 1].position;
  }
}

/** Without storing anything */
async function needsReindex(storage: Storage, own: ConfigMark): Promise<boolean> {
  const stored = await storage.getConfigMark();
  if (!stored.hash) return (await storage.getLatestPosition()) > 0n;
  try {
    const { without } = planFit(stored, own);
    if (stored.hash === own.hash) return false;
    // Types that are gone from the config leave their keys behind
    if (without.length === 0) return !sameTypes(stored, own);
    return (await storage.query([{ types: without }], 0n, 1)).length > 0;
  } catch (error) {
    if (error instanceof ConfigMismatchError) return true;
    throw error;
  }
}

async function info(storage: Storage, options: Options, { out }: Output) {
  const { events, keys, projections } = await storage.stats();
  const head = await storage.getLatestPosition();
  out(`Events         ${number(events)}\n`);
  out(`Last position  ${number(head)}\n`);
  out(`Keys           ${number(keys)}\n`);
  const stored = await storage.getConfigHash();
  out(`Config         ${stored ?? 'none yet'}`);
  if (options.config && stored) {
    const own = markOf(await loadConfig(options));
    out(own.hash === stored ? ', the same as yours' : `, yours is ${own.hash}: `);
    if (own.hash !== stored) out((await needsReindex(storage, own)) ? 'reindex needed' : 'it fits');
  }
  out('\n');
  for (const p of projections.filter(p => !isSnapshot(p.name))) {
    const behind = head - p.position;
    out(
      `Projection     ${p.name} v${p.version}: ${behind > 0n ? `${number(behind)} behind` : 'up to date'}\n`
    );
  }
}

async function reindex(storage: Storage, options: Options, { out, log }: Output) {
  const config = await loadConfig(options);
  const configHash = hashConfig(config);
  const stored = await storage.getConfigHash();
  if (!(await needsReindex(storage, markOf(config)))) return out('No reindex needed.\n');
  out(`Config ${stored ?? 'none'} → ${configHash}\n`);
  const extractor = new KeyExtractor(config);
  const started = Date.now();
  let first: number | undefined;
  const result = await storage.reindex(event => extractor.extract(event), {
    batchSize: batchSize(options),
    configHash,
    onProgress: (done, total) => {
      const seconds = (Date.now() - started) / 1000;
      const rate = first === undefined ? 0 : (done - first) / seconds;
      first ??= done;
      const left = rate > 0 ? `, about ${Math.ceil((total - done) / rate)} s left` : '';
      log(`\r${Math.floor((done / total) * 100)} % of ${number(total)} events${left}          `);
    },
  });
  log('\r');
  out(
    `Reindex complete: ${number(result.events)} events in ${(result.durationMs / 1000).toFixed(1)} s\n`
  );
  out('Processes with the old config are refused from now on. Start the new version.\n');
}

async function check(storage: Storage, options: Options, { out }: Output) {
  const config = await loadConfig(options);
  if ((await storage.getConfigHash()) !== hashConfig(config)) {
    throw new UsageError('The key index belongs to another config. Run reindex first');
  }
  const extractor = new KeyExtractor(config);
  let expected = 0;
  let missing = 0;
  let checked = 0;
  for await (const events of batches(storage, 1000)) {
    for (const event of events) expected += extractor.extract(event).length;
    checked += events.length;
    // Looking for every key would take long, so look for one event of each batch in detail
    const event = events[Math.floor(Math.random() * events.length)];
    for (const key of extractor.extract(event)) {
      const [found] = await storage.query([{ keys: [key] }], event.position - 1n, 1);
      if (found?.position !== event.position) missing++;
    }
  }
  const { keys } = await storage.stats();
  if (keys !== expected || missing > 0) {
    throw new Error(
      `The key index does not fit: ${number(expected)} keys expected, ${number(keys)} found` +
        (missing > 0 ? `, ${missing} of the samples missing` : '')
    );
  }
  out(`OK: ${number(checked)} events, ${number(expected)} keys\n`);
}

async function encrypt(storage: Storage, options: Options, { out, log }: Output) {
  const module = await loadModule(options);
  const rules = module.personalData ?? module.default?.personalData;
  if (!rules) throw new UsageError(`${options.config} has to contain personalData`);
  const consistency = module.consistency ?? module.default?.consistency ?? module.default;
  const personalData = new PersonalData(
    rules,
    module.subjectKeys ?? module.default?.subjectKeys ?? storage.subjectKeys,
    consistency?.eventTypes ? consistency : { eventTypes: {} }
  );
  const { encrypted, withoutSubject } = await encryptStored(storage, personalData, {
    batchSize: Math.min(batchSize(options), 1000),
    onProgress: (position, head) =>
      log(`\r${head > 0n ? (position * 100n) / head : 100n} % of the log          `),
  });
  log('\r');
  out(`${number(encrypted)} events encrypted\n`);
  if (withoutSubject > 0)
    out(`${number(withoutSubject)} events stay readable, they do not say whose data it is\n`);
  if (encrypted > 0) {
    const vacuum = options.db ? 'VACUUM' : 'VACUUM FULL events';
    out('Old backups still contain the readable data. ');
    out(`Unused parts of the database files can contain it too, until you run ${vacuum}\n`);
  }
}

async function exportEvents(storage: Storage, options: Options, { out, log }: Output) {
  let count = 0;
  let encrypted = false;
  const file = options.file ? (await import('node:fs')).openSync(options.file, 'wx') : undefined;
  const { closeSync, writeSync } = await import('node:fs');
  try {
    for await (const events of batches(storage, 1000)) {
      const lines = events
        .map(e => `${JSON.stringify({ ...e, position: e.position.toString() })}\n`)
        .join('');
      if (file === undefined) out(lines);
      else writeSync(file, lines);
      count += events.length;
      encrypted ||= lines.includes('"$encrypted":');
    }
  } finally {
    if (file !== undefined) closeSync(file);
  }
  log(`${number(count)} events exported\n`);
  if (encrypted) {
    log(
      'Personal data is exported encrypted. Without the table boundless_subject_keys nobody can read it.\n'
    );
  }
}

async function importEvents(storage: Storage, options: Options, { out }: Output) {
  const config = options.config ? await loadConfig(options) : { eventTypes: {} };
  if ((await storage.getLatestPosition()) > 0n) {
    throw new UsageError('The database already contains events. Import works with an empty one');
  }
  await storage.setConfigHash(hashConfig(config));
  const extractor = new KeyExtractor(config);
  const size = Math.min(batchSize(options), 1000);
  let batch: EventToStore[] = [];
  let count = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    const keys = batch.map(e =>
      extractor.extract({ ...e, data: e.data as Record<string, unknown> })
    );
    await storage.appendWithCondition(batch, keys, null);
    count += batch.length;
    batch = [];
  };
  const input = options.file ? createReadStream(options.file) : process.stdin;
  let line = 0;
  for await (const text of createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY })) {
    line++;
    if (text.trim() === '') continue;
    let event: Record<string, any>;
    try {
      event = JSON.parse(text);
      if (!event.id || !event.type || event.data === undefined || !event.timestamp)
        throw new Error();
    } catch {
      throw new UsageError(
        `Line ${line} is not an exported event. ${number(count)} events are imported so far`
      );
    }
    const { id, type, data, metadata, timestamp } = event;
    batch.push({ id, type, data, metadata, timestamp: new Date(timestamp) });
    if (batch.length >= size) await flush();
  }
  await flush();
  out(`${number(count)} events imported\n`);
}

// --- Start ---

/** Also true if started through the link in node_modules/.bin */
const started =
  process.argv[1] &&
  exists(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (started) {
  run(process.argv.slice(2));
}

export function run(argv: string[]) {
  main(argv, {
    out: text => void process.stdout.write(text),
    log: text => void process.stderr.write(text),
  }).catch(error => {
    const known = error instanceof UsageError || error?.name === 'ConfigValidationError';
    process.stderr.write(`${known ? error.message : (error?.stack ?? error)}\n`);
    process.exitCode = 1;
  });
}
