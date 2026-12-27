/**
 * Where projections keep their position and state, for each kind of database
 */

import type { ProjectionStorage, ProjectionUpdate } from './interface.js';

/** For SQLite and sql.js. PostgreSQL uses its own types. */
export const PROJECTION_TABLES = `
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
`;
export const CLEAR_PROJECTIONS =
  'DELETE FROM boundless_projections; DELETE FROM boundless_projection_states;';

export class MemoryProjections implements ProjectionStorage {
  private readonly positions = new Map<string, bigint>();
  /** Kept as JSON, so it behaves like the databases and nobody can change a stored state */
  private readonly states = new Map<string, Map<string, string>>();
  private last: Promise<unknown> = Promise.resolve();

  async loadPosition(name: string, version: number) {
    return this.positions.get(id(name, version)) ?? 0n;
  }

  async loadStates(name: string, version: number, keys?: string[]) {
    const all = this.states.get(id(name, version)) ?? new Map<string, string>();
    const wanted = keys ?? [...all.keys()].sort();
    return new Map(
      wanted.filter(k => all.has(k)).map(k => [k, JSON.parse(all.get(k)!) as unknown])
    );
  }

  /** One after the other, like transactions on the same row */
  save(update: ProjectionUpdate): Promise<boolean> {
    const result = this.last.then(() => this.saveNow(update));
    this.last = result.catch(() => {});
    return result;
  }

  private async saveNow({ name, version, from, to, states, handle }: ProjectionUpdate) {
    const own = id(name, version);
    if ((this.positions.get(own) ?? 0n) !== from) return false;
    await handle?.(undefined);
    let all = this.states.get(own);
    if (!all) this.states.set(own, (all = new Map()));
    for (const [key, state] of states) {
      if (state === undefined) all.delete(key);
      else all.set(key, JSON.stringify(state));
    }
    this.positions.set(own, to);
    return true;
  }

  async remove(name: string, belowVersion = Number.POSITIVE_INFINITY) {
    for (const key of [...this.positions.keys()]) {
      const [n, v] = JSON.parse(key) as [string, number];
      if (n !== name || v >= belowVersion) continue;
      this.positions.delete(key);
      this.states.delete(key);
    }
  }

  clear() {
    this.positions.clear();
    this.states.clear();
  }
}
const id = (name: string, version: number) => JSON.stringify([name, version]);

/** The few things SQLite and sql.js have in common */
export interface SyncDatabase {
  all(sql: string, params: (string | number)[]): Record<string, unknown>[];
  run(sql: string, params: (string | number)[]): void;
  /** What handle() receives */
  tx: unknown;
}

export class SqliteProjections implements ProjectionStorage {
  constructor(private readonly open: () => Promise<SyncDatabase>) {}

  async loadPosition(name: string, version: number) {
    return position(await this.open(), name, version);
  }

  async loadStates(name: string, version: number, keys?: string[]) {
    const db = await this.open();
    const sql = 'SELECT key, state FROM boundless_projection_states WHERE name = ? AND version = ?';
    const rows = keys
      ? keys.flatMap(key => db.all(`${sql} AND key = ?`, [name, version, key]))
      : db.all(`${sql} ORDER BY key`, [name, version]);
    return new Map(rows.map(r => [r.key as string, JSON.parse(r.state as string) as unknown]));
  }

  async save({ name, version, from, to, states, handle }: ProjectionUpdate) {
    const db = await this.open();
    // No await from here to the end, otherwise an append on the same connection would slip into the transaction
    db.run('BEGIN IMMEDIATE', []);
    try {
      if (position(db, name, version) !== from) {
        db.run('ROLLBACK', []);
        return false;
      }
      const result = handle?.(db.tx);
      if (result && typeof result.then === 'function') {
        // It fails anyway, and nobody else will look at it
        result.catch(() => {});
        throw new Error(`Projection "${name}": handle() has to be synchronous with SQLite`);
      }
      for (const [key, state] of states) {
        if (state === undefined) {
          db.run(
            'DELETE FROM boundless_projection_states WHERE name = ? AND version = ? AND key = ?',
            [name, version, key]
          );
        } else {
          db.run('INSERT OR REPLACE INTO boundless_projection_states VALUES (?, ?, ?, ?)', [
            name,
            version,
            key,
            JSON.stringify(state),
          ]);
        }
      }
      db.run('INSERT OR REPLACE INTO boundless_projections VALUES (?, ?, ?)', [
        name,
        version,
        Number(to),
      ]);
      db.run('COMMIT', []);
      return true;
    } catch (error) {
      db.run('ROLLBACK', []);
      throw error;
    }
  }

  async remove(name: string, belowVersion?: number) {
    const db = await this.open();
    for (const table of ['boundless_projections', 'boundless_projection_states']) {
      db.run(`DELETE FROM ${table} WHERE name = ? AND version < ?`, [
        name,
        belowVersion ?? Number.MAX_SAFE_INTEGER,
      ]);
    }
  }
}
const position = (db: SyncDatabase, name: string, version: number) =>
  BigInt(
    (db.all('SELECT position FROM boundless_projections WHERE name = ? AND version = ?', [
      name,
      version,
    ])[0]?.position as number | undefined) ?? 0
  );

export const POSTGRES_PROJECTION_TABLES = `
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
`;

interface PgClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }>;
}

export class PostgresProjections implements ProjectionStorage {
  constructor(
    private readonly client: () => PgClient,
    private readonly transaction: <T>(work: (client: PgClient) => Promise<T>) => Promise<T>
  ) {}

  async loadPosition(name: string, version: number) {
    const { rows } = await this.client().query(
      'SELECT position FROM boundless_projections WHERE name = $1 AND version = $2',
      [name, version]
    );
    return BigInt(rows[0]?.position ?? 0);
  }

  async loadStates(name: string, version: number, keys?: string[]) {
    const { rows } = await this.client().query(
      `SELECT key, state FROM boundless_projection_states
       WHERE name = $1 AND version = $2 AND ($3::text[] IS NULL OR key = ANY($3))
       ORDER BY key COLLATE "C"`,
      [name, version, keys ?? null]
    );
    return new Map(rows.map(r => [r.key as string, r.state as unknown]));
  }

  async save({ name, version, from, to, states, handle }: ProjectionUpdate) {
    return this.transaction(async client => {
      await client.query(
        'INSERT INTO boundless_projections VALUES ($1, $2, 0) ON CONFLICT DO NOTHING',
        [name, version]
      );
      // Also locks the row: a second process waits here, and then finds another position
      const { rowCount } = await client.query(
        'UPDATE boundless_projections SET position = $4 WHERE name = $1 AND version = $2 AND position = $3',
        [name, version, from.toString(), to.toString()]
      );
      if (rowCount !== 1) return false;
      await handle?.(client);
      const removed = [...states].filter(([, s]) => s === undefined).map(([k]) => k);
      const kept = [...states].filter(([, s]) => s !== undefined);
      if (removed.length > 0) {
        await client.query(
          'DELETE FROM boundless_projection_states WHERE name = $1 AND version = $2 AND key = ANY($3)',
          [name, version, removed]
        );
      }
      if (kept.length > 0) {
        await client.query(
          `INSERT INTO boundless_projection_states
           SELECT $1, $2, * FROM unnest($3::text[], $4::jsonb[])
           ON CONFLICT (name, version, key) DO UPDATE SET state = excluded.state`,
          [name, version, kept.map(([k]) => k), kept.map(([, s]) => JSON.stringify(s))]
        );
      }
      return true;
    });
  }

  async remove(name: string, belowVersion?: number) {
    await this.transaction(async client => {
      for (const table of ['boundless_projections', 'boundless_projection_states']) {
        await client.query(
          `DELETE FROM ${table} WHERE name = $1 AND ($2::int IS NULL OR version < $2)`,
          [name, belowVersion ?? null]
        );
      }
    });
  }
}
