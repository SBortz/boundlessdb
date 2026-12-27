/**
 * The quick start of the README runs as it stands, also a second time
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SqliteStorage } from '../src/index.js';

it('the quick start works, and changes nothing when it is run again', async () => {
  const readme = readFileSync('README.md', 'utf8');
  const code = readme.match(/## Quick Start[\s\S]*?```typescript\n([\s\S]*?)```/)![1];
  const dir = mkdtempSync(join('test', '.quick-start-'));
  try {
    const file = join(dir, 'start.ts');
    writeFileSync(file, code.replace("'boundlessdb'", "'../../src/index.js'"));
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }');
    const run = () =>
      execFileSync(process.execPath, ['--import', 'tsx', 'start.ts'], {
        cwd: dir,
        encoding: 'utf8',
      });
    expect(run()).toContain('Welcome, Alice!');
    expect(run()).toContain('Alice has already subscribed.');

    const storage = new SqliteStorage(join(dir, 'events.sqlite'));
    const types = (await storage.query([])).map(e => e.type);
    expect(types).toEqual(['CourseCreated', 'StudentSubscribed']);
    await storage.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
}, 30_000);
