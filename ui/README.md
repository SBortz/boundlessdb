# BoundlessDB: demo and test UI

- `public/` is the website [boundlessdb.dev](https://boundlessdb.dev) with the [browser demo](https://boundlessdb.dev/demo.html). It needs no server. The demo uses `public/boundless.browser.js`, built with `npm run build:browser` in the main folder.
- `src/server.ts` is a small Express server with a SQLite file, for trying the library in Node.js.

## Start the server

```bash
npm install && npm run build   # in the main folder, the UI uses this build
cd ui
npm install
npm run dev
```

It runs on http://localhost:3456.

| Variable | Default |
|---|---|
| `PORT` | `3456` |
| `DB_PATH` | `./test-store.db` |
| `CONFIG_PATH` | `./consistency.config.json` |

If you change the config, rebuild the key index before the next start:

```bash
npx tsx scripts/reindex.ts --config ui/consistency.config.json --db ui/test-store.db   # in the main folder
```
