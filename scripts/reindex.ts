/**
 * Same as `npx boundlessdb reindex`, for use inside of this repository
 *
 *   npx tsx scripts/reindex.ts --config ./consistency.config.ts --db ./events.sqlite
 *   npx tsx scripts/reindex.ts --config ./consistency.config.ts --connection postgresql://user:pass@localhost/db
 */

import { run } from '../src/cli.js';

run(['reindex', ...process.argv.slice(2)]);
