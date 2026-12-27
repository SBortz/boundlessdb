/**
 * Databases from before, and from later versions
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createEventStore, SqliteStorage } from '../src/index.js';
import { SQLITE_STEPS } from '../src/storage/schema.js';

const consistency = {
  eventTypes: { Subscribed: { keys: [{ name: 'course', path: 'data.course' }] } },
};

describe('schema versions (SQLite)', () => {
  const file = () => join(mkdtempSync(join(tmpdir(), 'boundless-schema-')), 'events.sqlite');
  const version = (path: string) =>
    new Database(path)
      .prepare("SELECT value FROM metadata WHERE key = 'schema_version'")
      .pluck()
      .get();

  it('brings a database from before 0.14 up to date, with its events', async () => {
    const path = file();
    const old = new Database(path);
    old.exec(SQLITE_STEPS[0]);
    old
      .prepare('INSERT INTO events (event_id, event_type, data, timestamp) VALUES (?, ?, ?, ?)')
      .run('e1', 'Subscribed', '{"course":"cs101"}', '2026-01-01T00:00:00Z');
    old.exec("INSERT INTO event_keys VALUES (1, 'course', 'cs101')");
    old.close();

    const store = createEventStore({
      storage: new SqliteStorage(path),
      consistency,
    });
    expect((await store.query().matchKeys({ course: 'cs101' }).read()).count).toBe(1);
    await store.append([{ type: 'Subscribed', data: { course: 'cs101' } }], null);
    await store.close();
    expect(version(path)).toBe(String(SQLITE_STEPS.length));

    const again = createEventStore({
      storage: new SqliteStorage(path),
      consistency,
    });
    expect((await again.all().read()).count).toBe(2);
    await again.close();
  });

  it('refuses a database from a newer version', () => {
    const path = file();
    new SqliteStorage(path);
    const db = new Database(path);
    db.exec("UPDATE metadata SET value = '999' WHERE key = 'schema_version'");
    db.close();
    expect(() => new SqliteStorage(path)).toThrow('Update BoundlessDB');
  });
});
