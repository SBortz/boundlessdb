/**
 * The keys for personal data, for each kind of database
 */

import type { SubjectKey, SubjectKeys } from '../personal-data.js';
import type { SyncDatabase } from './projections.js';

export class MemorySubjectKeys implements SubjectKeys {
  private readonly keys = new Map<string, SubjectKey>();

  async load(subjects: string[]) {
    return new Map(subjects.filter(s => this.keys.has(s)).map(s => [s, this.keys.get(s)!]));
  }

  async create(subject: string, key: SubjectKey) {
    if (!this.keys.has(subject)) this.keys.set(subject, key);
    return this.keys.get(subject)!;
  }

  async remove(subject: string) {
    this.keys.delete(subject);
  }
}

export class SqliteSubjectKeys implements SubjectKeys {
  constructor(private readonly open: () => Promise<SyncDatabase>) {}

  async load(subjects: string[]) {
    const db = await this.open();
    const rows = subjects.flatMap(s =>
      db.all('SELECT subject, id, key FROM boundless_subject_keys WHERE subject = ?', [s])
    );
    return toMap(rows);
  }

  async create(subject: string, { id, key }: SubjectKey) {
    const db = await this.open();
    db.run('INSERT OR IGNORE INTO boundless_subject_keys (subject, id, key) VALUES (?, ?, ?)', [
      subject,
      id,
      key,
    ]);
    return (await this.load([subject])).get(subject)!;
  }

  async remove(subject: string) {
    const db = await this.open();
    // Otherwise the key would stay in the free space of the file, and in the write-ahead log
    db.all('PRAGMA secure_delete = ON', []);
    db.run('DELETE FROM boundless_subject_keys WHERE subject = ?', [subject]);
    db.all('PRAGMA wal_checkpoint(TRUNCATE)', []);
  }
}

export class PostgresSubjectKeys implements SubjectKeys {
  constructor(
    private readonly client: () => {
      query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
    }
  ) {}

  async load(subjects: string[]) {
    const { rows } = await this.client().query(
      'SELECT subject, id, key FROM boundless_subject_keys WHERE subject = ANY($1)',
      [subjects]
    );
    return toMap(rows);
  }

  async create(subject: string, { id, key }: SubjectKey) {
    await this.client().query(
      `INSERT INTO boundless_subject_keys (subject, id, key) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [subject, id, key]
    );
    return (await this.load([subject])).get(subject)!;
  }

  async remove(subject: string) {
    await this.client().query('DELETE FROM boundless_subject_keys WHERE subject = $1', [subject]);
  }
}

const toMap = (rows: Record<string, unknown>[]) =>
  new Map(rows.map(r => [r.subject as string, { id: r.id as string, key: r.key as string }]));
