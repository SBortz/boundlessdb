/**
 * The tables of BoundlessDB, as steps from one schema version to the next
 *
 * The version is stored in the database. Steps are only ever added at the end, never changed: databases out there
 * have already run them. The first step uses IF NOT EXISTS, because databases before 0.14 have no version yet.
 */

/**
 * The key index. The table itself is the index: ordered by key, then position. With the type of the event, so that
 * a query by type and key does not have to look at the other events of the key.
 * Databases from before 0.14 have an additional index by position and two more by key, and no type.
 *
 * The trigger is for processes with 0.13 that go on writing for a while: they do not know about the type.
 */
export const SQLITE_KEY_TABLE = (name: string) => `CREATE TABLE ${name} (
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  position INTEGER NOT NULL,
  event_type TEXT,
  PRIMARY KEY (key_name, key_value, position)
) WITHOUT ROWID`;
export const SQLITE_KEY_TRIGGER = `CREATE TRIGGER IF NOT EXISTS event_keys_type AFTER INSERT ON event_keys
WHEN NEW.event_type IS NULL
BEGIN
  UPDATE event_keys SET event_type = (SELECT event_type FROM events WHERE position = NEW.position)
  WHERE key_name = NEW.key_name AND key_value = NEW.key_value AND position = NEW.position;
END`;
export const POSTGRES_KEY_TABLE = (name: string) => `CREATE TABLE ${name} (
  key_name TEXT COLLATE "C" NOT NULL,
  key_value TEXT COLLATE "C" NOT NULL,
  position BIGINT NOT NULL,
  event_type TEXT,
  PRIMARY KEY (key_name, key_value, position) INCLUDE (event_type)
)`;
export const POSTGRES_KEY_TRIGGER = `CREATE OR REPLACE FUNCTION boundless_event_keys_type() RETURNS trigger AS $$
BEGIN
  SELECT event_type INTO NEW.event_type FROM events WHERE position = NEW.position;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER event_keys_type BEFORE INSERT ON event_keys
FOR EACH ROW WHEN (NEW.event_type IS NULL) EXECUTE FUNCTION boundless_event_keys_type()`;
/** Events of a type in their order. The index from before 0.14 is only by type. */
export const POSTGRES_TYPE_INDEX = 'idx_event_type_position ON events(event_type, position)';

/** Up to this many events the key table is converted right away, bigger ones get the new form with their next reindex */
const CONVERT_UP_TO = 100_000;

interface SqliteSchemaDatabase {
  exec(sql: string): void;
  value(sql: string): string | number | undefined;
}

/** For SQLite and sql.js */
export const SQLITE_STEPS: (string | ((db: SqliteSchemaDatabase) => void))[] = [
  `
-- Events (Append-Only Log)
CREATE TABLE IF NOT EXISTS events (
  position INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  data TEXT NOT NULL,
  metadata TEXT,
  timestamp TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Consistency Key Index (populated by store on write)
CREATE TABLE IF NOT EXISTS event_keys (
  position INTEGER NOT NULL REFERENCES events(position),
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  PRIMARY KEY (position, key_name, key_value)
);

-- Metadata (for config hash, etc.)
CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Indices for fast queries
CREATE INDEX IF NOT EXISTS idx_event_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_key ON event_keys(key_name, key_value);
CREATE INDEX IF NOT EXISTS idx_key_position ON event_keys(key_name, key_value, position);
`,

  // Projections
  `
CREATE TABLE IF NOT EXISTS boundless_projections (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (name, version)
);
CREATE TABLE IF NOT EXISTS boundless_projection_states (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  key TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (name, version, key)
) WITHOUT ROWID;
`,

  db => {
    if (Number(db.value('SELECT MAX(position) FROM events') ?? 0) > CONVERT_UP_TO) return;
    db.exec(SQLITE_KEY_TABLE('event_keys_new'));
    db.exec(
      `INSERT INTO event_keys_new (key_name, key_value, position, event_type)
       SELECT k.key_name, k.key_value, k.position, e.event_type
       FROM event_keys k JOIN events e ON e.position = k.position`
    );
    db.exec('DROP TABLE event_keys');
    db.exec('ALTER TABLE event_keys_new RENAME TO event_keys');
    db.exec(SQLITE_KEY_TRIGGER);
  },

  // Keys for personal data
  `CREATE TABLE boundless_subject_keys (
  subject TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  key TEXT NOT NULL
)`,
];

export const POSTGRES_STEPS: (string | ((client: PgClient) => Promise<void>))[] = [
  `
-- Events (Append-Only Log)
CREATE TABLE IF NOT EXISTS events (
  position BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  data JSONB NOT NULL,
  metadata JSONB,
  timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consistency Key Index (populated by store on write)
CREATE TABLE IF NOT EXISTS event_keys (
  position BIGINT NOT NULL REFERENCES events(position) ON DELETE CASCADE,
  key_name TEXT NOT NULL,
  key_value TEXT NOT NULL,
  PRIMARY KEY (position, key_name, key_value)
);

-- Metadata (for config hash, etc.)
CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Appends take turns on this empty table, see appendWithCondition
CREATE TABLE IF NOT EXISTS append_lock (
  id INTEGER PRIMARY KEY
);

-- Indices for fast queries
CREATE INDEX IF NOT EXISTS idx_event_type ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_key ON event_keys(key_name, key_value);
CREATE INDEX IF NOT EXISTS idx_key_position ON event_keys(key_name, key_value, position);
`,

  // Projections
  `
CREATE TABLE IF NOT EXISTS boundless_projections (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  position BIGINT NOT NULL,
  PRIMARY KEY (name, version)
);
CREATE TABLE IF NOT EXISTS boundless_projection_states (
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  key TEXT NOT NULL,
  state JSONB NOT NULL,
  PRIMARY KEY (name, version, key)
);
`,

  async client => {
    const { rows } = await client.query('SELECT MAX(position) AS head FROM events');
    if (Number(rows[0].head ?? 0) > CONVERT_UP_TO) return;
    await client.query(POSTGRES_KEY_TABLE('event_keys_new'));
    await client.query(
      `INSERT INTO event_keys_new (key_name, key_value, position, event_type)
       SELECT k.key_name, k.key_value, k.position, e.event_type
       FROM event_keys k JOIN events e ON e.position = k.position`
    );
    await client.query('DROP TABLE event_keys');
    await client.query('ALTER TABLE event_keys_new RENAME TO event_keys');
    await client.query('ALTER INDEX event_keys_new_pkey RENAME TO event_keys_pkey');
    await client.query(POSTGRES_KEY_TRIGGER);
    await client.query(`CREATE INDEX IF NOT EXISTS ${POSTGRES_TYPE_INDEX}`);
    await client.query('DROP INDEX IF EXISTS idx_event_type');
  },

  // Keys for personal data
  `CREATE TABLE boundless_subject_keys (
  subject TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  key TEXT NOT NULL
)`,
];

export class SchemaVersionError extends Error {
  constructor(found: number, known: number) {
    super(
      `The database has schema version ${found}, this version of BoundlessDB knows ${known}. Update BoundlessDB.`
    );
    this.name = 'SchemaVersionError';
  }
}

/** Runs the missing steps of a SQLite database. All in one transaction. */
export function migrateSqlite(db: SqliteSchemaDatabase): void {
  // Without writing anything if there is nothing to do, so several processes can open the file at the same time
  const versionOf = () =>
    db.value("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'metadata'")
      ? Number(db.value("SELECT value FROM metadata WHERE key = 'schema_version'") ?? 0)
      : 0;
  const known = SQLITE_STEPS.length;
  if (versionOf() === known) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    // Another process may have been faster
    const version = versionOf();
    if (version > known) throw new SchemaVersionError(version, known);
    for (const step of SQLITE_STEPS.slice(version)) {
      if (typeof step === 'string') db.exec(step);
      else step(db);
    }
    db.exec(`INSERT OR REPLACE INTO metadata (key, value) VALUES ('schema_version', '${known}')`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

interface PgClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

/** Runs the missing steps of a PostgreSQL database. Has to be called in a transaction. */
export async function migratePostgres(client: PgClient): Promise<void> {
  // Several processes may start at the same time
  await client.query("SELECT pg_advisory_xact_lock(hashtext('boundless_schema'))");
  const exists = await client.query("SELECT to_regclass('metadata') IS NOT NULL AS yes");
  const stored = exists.rows[0].yes
    ? await client.query("SELECT value FROM metadata WHERE key = 'schema_version'")
    : { rows: [] };
  const version = Number(stored.rows[0]?.value ?? 0);
  const known = POSTGRES_STEPS.length;
  if (version > known) throw new SchemaVersionError(version, known);
  if (version === known) return;
  for (const step of POSTGRES_STEPS.slice(version)) {
    if (typeof step === 'string') await client.query(step);
    else await step(client);
  }
  await client.query(
    `INSERT INTO metadata (key, value) VALUES ('schema_version', $1)
     ON CONFLICT (key) DO UPDATE SET value = $1`,
    [String(known)]
  );
}
