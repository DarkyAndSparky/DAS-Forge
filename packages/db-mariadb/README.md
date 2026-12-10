# @das-forge/db-mariadb

MariaDB for DAS-Forge: the same asynchronous database contract as `@das-forge/db-postgres` (`get / all / run / exec / transaction`, `dialect: 'mariadb'`), over the official `mariadb` driver.

**Status: first version, written and unit-tested without a real server.** Run the live test on your machine before relying on it (see below).

## Install and connect

```
npm install @das-forge/db-mariadb mariadb
```

The server: MariaDB 10.5 or newer (11.x recommended), <https://mariadb.org/download/>. In the application config:

```json
{ "database": { "driver": "mariadb", "url": "env:DATABASE_URL", "poolSize": 10 } }
```

and in the environment `DATABASE_URL=mariadb://user:password@host:3306/database` (the password is never written into the config). In code: `await createMariadbDatabase({ connectionString })`, or `createDatabase(config.database)` from the core.

## What it does for you

- Translates the core's SQL (`?` placeholders, SQLite flavour): `INSERT OR IGNORE`, upserts (`ON DUPLICATE KEY UPDATE`), 64-bit integers, UTC timestamp defaults, `BLOB`, key `TEXT` columns as `VARCHAR(191)`. Indexes on `TEXT` columns get a prefix length; an index on an expression is skipped (MariaDB has none).
- Every connection: `sql_mode` ANSI + strict, UTC, `utf8mb4`. Numbers come back as JavaScript numbers, dates as text.
- Constraint errors carry the SQLite wording the core recognises (`UNIQUE constraint failed: users.username`).
- Transactions: nested ones are savepoints; `immediate`/`exclusive` take the named lock `das-forge:writer`.
- One scheduler leader across processes: `createLeadership` uses `GET_LOCK` on its own connection.
- The audit trail's append-only rule is a trigger (`SIGNAL SQLSTATE '45000'`).
- `snapshotToAsync(file)` uses `mariadb-dump` (client tools on the host).

## Differences to know

- MariaDB commits at every `CREATE/ALTER/DROP`: a rolled-back transaction does not undo schema changes.
- Text comparison is case-insensitive by default (collation `utf8mb4_general_ci`); `COLLATE NOCASE` is dropped.
- Not yet available on MariaDB (the core says so with a clear error): full-text search (FTS5), the 12-step table rebuild, the `updated_at` trigger helper, the shared event bus between processes (single process works), `db copy` between databases, the `doctor` checks for MariaDB.

## Live test

One command from the project root (Docker Desktop must be running; it starts a throwaway MariaDB, runs the tests, removes it):

```
powershell -ExecutionPolicy Bypass -File .\scripts\docker-test.ps1 -Mariadb
```

(or `npm run docker:test -- --mariadb` in any shell). The log goes to `logs\docker-test-mariadb-<date>.txt`; in it `live.test.js` must not say "skipped".

By hand against your own server: set `DAS_TEST_MARIADB_URL=mariadb://user:password@host:3306/db` and run `npm test --workspace @das-forge/db-mariadb` (needs `npm install mariadb`). The test drops and recreates its own tables: use a throw-away database.
