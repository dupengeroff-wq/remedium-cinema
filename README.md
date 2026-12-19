# Remedium Cinema

Node.js (>=22), Express, Socket.IO and PostgreSQL. The server entry point is `server.js`. Server modules live in `src/server/`, browser code in `public/` and compatibility facades in `lib/` and `media.js`. The two main HTML shells are served directly. There is no separate build script.

## Local checks

Run from the repository root in an isolated checkout. No external database, production environment variables or real accounts are needed. Before installing dependencies, Node alone can run the following checks.

```sh
npm run check
npm run test:structure
npm run test:stage3
```

Install the locked dependencies including development packages for the integration suite.

```sh
npm ci --include=dev
npm test
```

## Disposable database fixtures

The integration suite creates its own local PGlite instance. A blank database is not a valid existing installation. Migration 017 checks for an existing owner and deliberately stops with `Owner UUID missing` on an empty installation. The generic `npm run migrate` command is restricted to opted-in loopback test databases and is not the fixture initializer. Neither startup nor `/ready` applies migrations.

For a reproducible fixture follow `test/cinema.test.js` or `qa/control-recovery.mjs`. They apply 001, seed a synthetic owner, record 001 and call `fixtureMigrate` from `test/fixture-migrations.js`. The adapter substitutes the fixture UUID in memory only for migration 017. Do not edit historical SQL or turn off the owner check.

For native checks use a non-root account with PostgreSQL tools (tested with 17) on PATH and no Neon QA opt-in or remote database variables. These commands create disposable loopback clusters.

```sh
node scripts/test-achievements-postgres.mjs
REMEDIUM_TEST_NATIVE_PG=1 node --test test/cinema.test.js
```

For the restore test, provide a separate local checkout of the previous revision with its own locked dependencies. The script starts that revision against synthetic data and verifies a local dump and restore.

```sh
node qa/control-recovery.mjs /path/to/previous-checkout
```

The Python checks under `qa/` require Playwright and their matching browser binaries. The update suite also uses Pillow. Run only on isolated fixtures. Do not point these commands at a tunnel, a production service or an existing database. Audit documents in this branch record the exact revisions and results. No deployment is part of these checks.
