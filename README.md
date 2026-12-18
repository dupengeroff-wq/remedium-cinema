# REMEDIUM CINEMA

Existing Node.js / Express / Socket.IO / PostgreSQL application. A passing local test run does not authorize deployment or migration.

## Structure
- `server.js`: stable entry; `src/server/`: HTTP, realtime, DB, domain modules.
- `public/`: cinema and social HTML shells, scripts, styles, assets, offline fallback, manifest and service worker.
- `lib/` and `media.js`: compatibility ESM facades.
- `migrations/`: SQL files in the exact order defined by `src/server/db/migrations.js`.
- `test/`: unit tests and isolated integration fixtures.
- `qa/`: local browser checks. See AUDIT_PROGRESS.md for audit coverage.

## Local checks (no database or network)
Use Node 22 or newer and the committed lockfile. The following checks require no database or network.
```sh
npm run check
npm run test:structure
npm run test:stage3
```

## Isolated integration environment only
Do **not** start this version against existing real data. `npm start` and `/ready` no longer apply migrations; incomplete schema results in failed readiness/DB-dependent requests. Production schema upgrade is **not authorized**, and the migration CLI in this package only accepts an explicitly opted-in loopback test DB. No tunnels/proxies to external databases.

After an approved, separate local disposable environment has the locked dependencies:
```sh
npm ci
npm test
```
By default the integration suites use disposable loopback PGlite instances and synthetic fixtures. They adapt the owner ID in memory only. Leave remote QA, storage, messaging and production environment variables unset. The test scripts do not provide authorization to deploy, migrate a live database or send real notifications.
