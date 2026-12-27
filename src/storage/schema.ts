/**
 * The tables of BoundlessDB, as steps from one schema version to the next
 *
 * The version is stored in the database. Steps are only ever added at the end, never changed: databases out there
 * have already run them. The first step uses IF NOT EXISTS, because databases before 0.14 have no version yet.
 */

/** For SQLite and sql.js */
export const SQLITE_STEPS = [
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
];

export const POSTGRES_STEPS = [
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
export function migrateSqlite(db: {
  exec(sql: string): void;
  value(sql: string): string | undefined;
}): void {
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
    for (const step of SQLITE_STEPS.slice(version)) db.exec(step);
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
  for (const step of POSTGRES_STEPS.slice(version)) await client.query(step);
  await client.query(
    `INSERT INTO metadata (key, value) VALUES ('schema_version', $1)
     ON CONFLICT (key) DO UPDATE SET value = $1`,
    [String(known)]
  );
}
