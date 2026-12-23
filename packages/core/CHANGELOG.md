# Changelog — @das-forge/core

Формат по [Keep a Changelog](https://keepachangelog.com/), версии —
[SemVer](https://semver.org/). Правило бампа и полная шкала версий —
`docs/archive/roadmap.md` §0.4 (архив; живой список незавершённого — `docs/internal/open-work.md`).

## [Unreleased]

## [0.1.597] — 2026-12-23
### Docs
- Manifests, lock file, Cargo.lock and the CodeQL steps of the workflows are taken from main (2cfb43a: argon2 0.45.3, jsdom 31.3, nodemailer 10.6.7, docx 9.17, i18next 27.2.15, @tauri-apps/cli 2.13.1); the dependency table of the guide follows them.
- open-work: покрытие тестами и значок Codecov отложены до первого релиза (раздел 2.1).

## [0.1.595] — 2026-12-23
### Fixed
- `csv-property.test.js` imports fast-check as `import * as fc`: fast-check 5 has no default export (Dependabot PR #35, 4.11.0 → 5.0.1, failed with `Cannot read properties of undefined (reading 'assert')`). The import works with 4.x and 5.x alike.

## [0.1.594] — 2026-12-23
### Removed
- D3.2: dead synchronous twins `recognizeDevice`, `ensureDeviceTable`, `purgeExpiredSessions`, `resetUserMfa`, `removeBootstrapCredentialsIfChanged` (use the `…Async` versions). Tests moved to them.

## [0.1.593] — 2026-12-22
### Removed
- D3.2: synchronous methods of `createRegistrationStore` (`add`, `consume`, `recent`, `purge`) and `createDirectoryLinks` (`get`, `link`); use `addAsync`, `consumeAsync`, `recentAsync`, `purgeAsync`, `getAsync`, `linkAsync`.
### Changed
- Both stores create their table on first use instead of in the constructor (no synchronous database call when the store is made).

## [0.1.592] — 2026-12-22
### Removed
- D3.2: dead synchronous twins `startTotpEnrollment`, `verifyTotpEnrollment`, `verifyTotpLogin`, `purgeExpiredPendingAuthenticators` (use the `…Async` versions in `auth/async-factors.js`), `lastActivityByUser`, `inactiveUsers`, `userCard`, `forceUserLogout`, `requirePasswordChangeForAll`, `setCompanyBranding`, `getEffectiveBranding`, `summarizeAudit`. Tests moved to the async twins.
### Not changed
- Synchronous APIs of `alerts`, `announcement`, `maintenance`, `privacy/incidents` stay: the SQLite wiring of the apps still uses them (moving them to snapshot reads is a separate, riskier step).

## [0.1.591] — 2026-12-22
### Removed
- D3.2: synchronous `security.createBans` / `ensureBansTable` (use `createBansAsync`), synchronous audit retention `purgeOlderThan`, `archiveAndPurge`, `purgePersonalData` (use `purgeOlderThanAsync`, `archiveAndPurgeAsync`, `purgePersonalDataAsync`). Tests moved to the async twins; a duplicate sessions-on-ban test dropped (covered in `security-async.test.js`).
### Changed
- `migrate`: the pre-migration audit line (`auditBackup`) is written through `logAsync` and the migrator waits for `onBackup`.

## [0.1.590] — 2026-12-22
### Changed
- D3.2: audit writes of the CLI (`bin/app.js` of workshop and templates/app), backup restore, and the policy admin pages go through `logAsync`; the synchronous audit stays for the remaining sync twins (alerts, announcement, maintenance, incidents, bans, migrate, retention), which move in 0.1.591.

## [0.1.589] — 2026-12-18
### Removed
- D3.2: dead synchronous twins `createPasswordResetToken/peek/consume/purge`, `findUserByEmail`, `verifyAndConsumeRecoveryCode`, `countRemainingRecoveryCodes`. Production already used the async twins; tests moved to them. Sync-db baseline lowered.

## [0.1.588] — 2026-12-17
### Added
- `docs/guide/20-glossary.md`: glossary of terms (security, log and copies, core structure, process), one home per term.
### Changed
- `CLAUDE.md`: db-mariadb in the package list, version/docs/README on every delivery, take main's manifests after a merge, `check-tracked` in the release steps, `.git` excluded from the archive. The guide was checked for duplicated text: no exact duplicates, only short intended pointers.

## [0.1.587] — 2026-12-17
### Added
- Windows DPAPI for secrets (no dependency, the system's PowerShell does the work; the secret travels on the standard input only): `<NAME>_DPAPI_FILE` (and `<NAME>_DPAPI_SCOPE=machine`) for any variable that supports `<NAME>_FILE`; commands `secret protect --out file [--generate] [--scope user|machine]` and `secret check file`; the administration page "Environment variables" shows the source. `config/dpapi.js`: `dpapiProtect`, `dpapiUnprotect`, `DpapiError`.

## [0.1.586] — 2026-12-15
### Added
- `scripts/code-hygiene.mjs` (`npm run hygiene`) and the test `code-hygiene.test.js`: orphan exports (used nowhere and not re-exported by a barrel) and duplicated 12-line runs, with a ceiling in `scripts/code-hygiene-baseline.json` that may only fall. Baseline: 45 orphan exports, 12 duplicated lines.
### Changed
- Documentation brought in line with the code: 23 CLI commands that were missing from the command reference (`support-bundle`, `supervise`, `service print`, `integrity`, `allowlist`, `announcement`, `mail`, `integrations`, `audit purge`), the admin support-bundle button and the `backup-verify` task, retention/hooks/verification in "where copies live", the handbook, the internal index and the rules.
- Base taken from GitHub main (all three `github/codeql-action` steps on one SHA, `eslint` 10.17).

## [0.1.585] — 2026-12-15
### Added
- Sealed TOTP secrets use the format `enc:v3:<keyId>:<iv>:<tag>:<ct>` (bound to the row as v2, plus the public id of the key). After a key rotation the matching key is picked at once; a value whose key is not configured fails with `SECRET_KEY_UNKNOWN` and names the key id. `auth.keyIdOf`, `auth.sealedKeyId`, `auth.isCurrentSecret`. v1/v2 values are still read and are re-sealed to v3 at start.

## [0.1.584] — 2026-12-15
### Added
- `registerBackupVerifyJob(scheduler, { db, backup, createAdapterFn })`: puts the scheduled check of the copies on the scheduler as the job `backup-verify` and writes each check to the audit trail (`system.backup_verify`). Wired into `examples/workshop` and `templates/app`.
- Configuration `backup.verifySchedule` (default `30 5 * * *`, empty = off), `backup.verifyExtraSamples` (1), `backup.verifyMaxFetchMb` (512).

## [0.1.583] — 2026-12-15
### Added
- `createBackupVerifyJob` also tests remote targets (sftp, s3, webdav, rclone): the newest copy plus `extraSamples` older ones (rotating with the day) are downloaded to a private temporary folder, verified like a local copy and deleted. `maxFetchBytes` (default 512 MiB per run) is the download budget: an older copy that does not fit is skipped and reported, a newest one that does not fit is a failure. Every check goes through `onResult`. `pickSamples` is exported for tests.
### Changed
- A remote destination that cannot be opened or listed is now reported as a failed check instead of being skipped silently.

## [0.1.582] — 2026-12-15
### Added
- `backup.hooks.before` / `backup.hooks.after`: the administrator's own commands around a backup (no shell, argument array, timeout). A failing `before` cancels the backup; `after` always runs and receives `DAS_BACKUP_OK`, `DAS_BACKUP_DESTINATIONS`, `DAS_BACKUP_FAILED`. Checked by the configuration schema.

## [0.1.581] — 2026-12-15
### Added
- Backup `retention`: tiered retention policy such as `1W:1D,4W:1W,12M:1M` (units D/W/M/Y, `U` unlimited), for local and remote targets; the newest copy is never removed; invalid text fails config validation. `retentionDays` stays the simple default.
- Admin "Support bundle" button on the About page (`about.supportBundle`, step-up, audit `admin.support_bundle.create`), parity with the CLI command; `health.supportBundleBuffer`.

### Fixed
- Dependabot: `github/codeql-action` steps are updated in one group (CodeQL fails when `init`, `analyze` and `upload-sarif` differ in version).

## [0.1.580] — 2026-12-15
Practices taken from Duplicati (ideas only) and Aquilum (ideas only: AGPL) — see `docs/internal/reference-projects.md`.
### Added
- CLI `support-bundle [--out file.zip]` and `health.buildSupportBundle`: one archive for a bug report (environment, doctor report, migration list, manifest with SHA-256); credentials blanked line by line, long texts keep their end, an existing file is never overwritten, audit record `admin.support_bundle.create`. Registered in `templates/app` and the workshop.
- `source-health.test.js`: gateways for child processes / `DatabaseSync` / plain http(s) / `process.exit`, a ceiling on `eslint-disable`, no unexplained `@ts-ignore`, no `debugger`/`FIXME`, every declared dependency is imported.
### Changed
- Migrations refuse a database that has migrations this build does not have (`DATABASE_NEWER_THAN_CODE`), before anything is touched; `allowUnknownApplied` allows it on purpose.
- ESLint: `no-console` is off for `src/cli` (the command line prints by design); 196 `eslint-disable no-console` comments removed.
- `@das-forge/spreadsheets`: `yazl` moved to `devDependencies` (only its test used it).

## [0.1.579] — 2026-12-15
### Changed (breaking, D3.2 — step 1)
- Removed the synchronous `security.createIpBanPolicy`: the automatic address ban is `security.createIpBanPolicyAsync` only (works on SQLite too). The pure helpers (`parseIgnoreList`, `banSchedule`, `IP_BAN_DEFAULTS`, `IpBanPolicyError`) stay.
- Removed the synchronous `auth.createSessionStore`: the express-session store is `auth.createSessionStoreAsync` only; `loadExpressSession` stays. The workshop server, the `templates/app` server and the WebAuthn/e-signature end-to-end tests moved to it.
- Tests `ip-ban`, `session-store`, `security-async` run on the async API. The sync-DB ratchet baseline dropped from 432 to 410 calls.
### Updated
- Dependencies synced with `main` after Dependabot #25 and helmet 9 (`package.json` files and `package-lock.json`).
### Not changed (wider than planned)
- `audit/subjects.js` is used by the synchronous `audit.log`, `query` and `retention`; `auth/authenticators.js` by accounts, admin sections, CLI and privacy export. Both need the whole sync audit / accounts path moved first: planned as separate steps.

## [0.1.578] — 2026-12-14
### Removed
- ClusterFuzzLite job `cflite.yml` and `.clusterfuzzlite/`: the first real run showed it cannot fuzz JavaScript (it refuses `sanitizer: none`, and with a sanitizer the build stops with "JavaScript projects cannot be fuzzed with sanitizers"). The CSV fuzz target runs through Jazzer.js directly (`fuzz.yml`).

## [0.1.577] — 2026-12-14
### Fixed
- Supervisor: a `stop` that arrived while a `restart` was waiting for the old child to exit did not cancel the restart, so the application came back (the flaky test "the web token may restart but not stop or start" on a loaded CI machine). `stop` now clears the pending start; new test.
- `cflite.yml`: ClusterFuzzLite refused `sanitizer: none` (it accepts only address, memory, undefined, coverage); it is now `address`. The job is still experimental.
- Test `test-template-script`: the application template and the workshop must use the same MAJOR version of the shared packages, not the same patch (Dependabot bumps the workshop only; this broke the Dependabot pull request with i18next 27.2.12).

## [0.1.576] — 2026-12-14
### Added
- Rust client checks: CI job `Rust client (fmt, clippy, test)` (`cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`, with a placeholder icon made in the job), separate security job `CodeQL (Rust)` (build mode none), and two unit tests in `src-tauri/src/lib.rs` (the system store refuses every key but `session`). The Rust code was formatted with rustfmt. Neither new job has run on GitHub yet.

## [0.1.575] — 2026-12-14
### Added
- CSV fuzzing, both ways: `fuzz.yml` (Jazzer.js directly, the reliable one) stays, and ClusterFuzzLite is back as an experimental job (`cflite.yml`, `.clusterfuzzlite/`, `continue-on-error`) over the same target; its code shares OSS-Fuzz's infrastructure, where `javascript` is a language, although its own documentation does not describe JavaScript. The fuzz target loads the CSV module from the repository or from the copy beside it.

## [0.1.574] — 2026-12-14
### Fixed
- CSV fuzzing: ClusterFuzzLite does not support JavaScript (its language list has none), so `.clusterfuzzlite/` and `cflite.yml` are removed. `.github/workflows/fuzz.yml` runs Jazzer.js 4.0.0 directly through npx (pull requests that touch the CSV module, weekly, by hand). The fuzz target loads the module from the repository.

## [0.1.573] — 2026-12-14
### Added
- Fuzzing of the CSV reader: Jazzer.js target `fuzz/csv.fuzz.cjs`, ClusterFuzzLite files in `.clusterfuzzlite/` and the workflow `.github/workflows/cflite.yml` (pull requests that touch the CSV module, and by hand). Not run yet on GitHub; keep it out of the required checks until it has passed once. The OpenSSF Scorecard "Fuzzing" check counts ClusterFuzzLite.
- `templates/client/src-tauri/osv-scanner.toml`: the chrono "unmaintained" notice RUSTSEC-2026-0543 (via Tauri) is listed as ignored until 2027-06-01 with a reason, so the Scorecard Vulnerabilities check stops counting it.

## [0.1.572] — 2026-12-14
### Changed
- Internal plan: the 432 synchronous database calls are sorted into three groups with an order for converting them (D3.1 in `docs/internal/open-work.md`). No code changed.

## [0.1.571] — 2026-12-14
### Changed
- Client token storage (audit block C1): sign-out waits until the token is really deleted and raises a failed deletion; write/delete errors are shown in the window (banner) and no longer swallowed; three modes `secure`, `insecure-fallback` (only with the person's agreement), `not-persistent` (default without a system store: memory only, an older copy in localStorage is wiped); the write is flushed when the window closes. Android: documented limit (no Keystore plugin).

## [0.1.570] — 2026-12-14
### Fixed
- CI job `Rust dependencies`: cargo-deny failed the licence check because the client crate `das-client` had no licence. `Cargo.toml` now says `license = "MIT"` (same as the project) and `publish = false`.
### Changed
- Client `storage.js`: groundwork for the token-storage block (`StorageError`, `chooseStorage`, `flush()` now rejects when a write or delete failed, `onError`). Not wired into the interface yet.

## [0.1.569] — 2026-12-14
### Fixed
- CI job `Rust dependencies`: `--config` was passed after the subcommand and cargo-deny refused it ("unexpected argument '--config'"); it is now a global option in `arguments`.

## [0.1.568] — 2026-12-14
### Changed
- `.github/workflows/scorecard.yml`: manual run (`workflow_dispatch`, no inputs) so the score can be refreshed right after a setting or the `SCORECARD_TOKEN` secret changes.

## [0.1.567] — 2026-12-13
### Added
- `packages/core/test/csv-property.test.js`: property tests (fast-check) for the CSV module with a plain static import - escape/undo agree, an escaped text is never a formula, reading arbitrary text only fails with `CsvError`, write-then-read keeps the row count. The only earlier fast-check test imported the library dynamically inside `try/catch`; the OpenSSF Scorecard "Fuzzing" check reported no fuzzer (to be seen on its next run).
### Changed
- `.github/workflows/scorecard.yml`: `repo_token` is the secret `SCORECARD_TOKEN` when it exists (a fine-grained token with read-only Administration), otherwise the default token. The default token cannot read classic branch protection, so "Branch-Protection" ended with an internal error. `docs/guide/18-releases.md` says how to create the token.

## [0.1.566] — 2026-12-13
### Added
- OpenSSF Baseline badge (level 1) next to the Best Practices badge in `README.md`.

## [0.1.565] — 2026-12-13
### Added
- CI (`security.yml`): job `rust-deps` (cargo-deny on the desktop client: RustSec vulnerabilities in the whole tree, licences, crate sources; settings in `templates/client/src-tauri/deny.toml`) and job `npm licenses` (production packages must have an MIT-compatible licence; LGPL of sharp's libvips and libheif-js is allowed on purpose). Not run locally (no network in the build sandbox): the first run on GitHub may need the licence list adjusted.
### Changed
- `SECURITY.md`: dependency policy describes the two new checks and their limits.

## [0.1.564] — 2026-12-13
### Added
- OpenSSF Best Practices badge (project 18086) in `README.md`.
- `GOVERNANCE.md`: members with access, roles, how escalated permissions are granted, policy for project secrets and credentials (OpenSSF Best Practices / Baseline).
- `SECURITY.md`: "Dependency findings (policy)" - thresholds, release gate, licences, what is not covered yet.
- `docs/guide/19-threat-model.md`: actors and actions, assets, attack surface with measures, likeliest and most dangerous threats, limits.
- `docs/guide/18-releases.md`: "How to check that a release is genuine" (provenance, signatures, SBOM, tag).
### Changed
- `.github/workflows/release.yml`: `npm audit --omit=dev --audit-level=high` runs before publishing (the same gate as on pull requests).
- Guides brought up to date: restore statuses and exit codes (`10-operations.md`), erasure states, register, `--resume`, admin section (`04-security.md`), change feed and `onPage` (`09-workshop.md`), PostgreSQL and MariaDB jobs in CI (`11-development.md`).

## [0.1.563] — 2026-12-13
### Changed
- Dockerfiles (`Dockerfile`, `templates/app/Dockerfile`): no `npm install` fallback any more - the lock file is required and the image is built with `npm ci` (OpenSSF Scorecard "Pinned-Dependencies": the two npm commands without a hash). The `README` of the template says to commit `package-lock.json`.
- README stack block: MariaDB, unpdf, libheif-js, multer, express-session and cors added (they were in the packages but not in the table).

## [0.1.562] — 2026-12-12
### Added
- CI: jobs `postgres` (`postgres:17-alpine`) and `mariadb` (`mariadb:11`) run the driver tests, including the shared driver contract, against real servers on every push and pull request; a skipped test fails the job (the server was not used).
- `docs/guide/db-matrix.md`: compatibility matrix subsystem x database (`supported | limited | experimental | no`) with the proving test and the reason; the guard test `db-matrix.test.js` checks it against the tests and the synchronous-call counter.

## [0.1.561] — 2026-12-12
### Added
- `database.transactional(db, work)` and `database.afterCommit(fn)`: side effects that run only after the outermost COMMIT (nothing runs on rollback; a failing callback does not undo the change and goes to `setAfterCommitErrorHandler`). Entity hooks `afterCommitCreate/afterCommitUpdate/afterCommitDelete`; the existing `before*/after*` hooks stay inside the transaction (documented).
### Changed
- `audit.withAudit` uses it: the letters of the administration of users (role, disable/enable, sign-out, second factor and password reset) are sent after the change and its audit entry are committed - a rolled-back change sends no letter. `notified: true` in the entry now means "a letter is on its way".

## [0.1.560] — 2026-12-12
### Changed
- Critical changes and their audit entries are now one transaction: administration of users (create, disable/enable, role, sign-out, second factor reset, password reset, delete), password policy and second-factor requirements, address auto-ban settings, device revoke/freeze. If the audit entry cannot be written, the change is undone and the administrator sees an error (and an alert is raised). Bans (`security.ban`/`unban`) already did this and are now critical by category.
- `device-tokens`: `note()` no longer swallows a failure of a critical entry.
- `withAudit`: an entry function returning null writes nothing.

## [0.1.559] — 2026-12-12
### Added
- Audit categories `critical` / `normal` / `low` (`audit.categoryOf`, `audit.setAuditPolicy`, default lists). `audit.logAsync(db, entry, { category })`: a critical entry that cannot be written throws; normal and low report the failure (`audit.setAuditFailureHandler`), normal is kept for a retry (bounded in-memory queue, drained by the next successful write). `audit.withAudit(db, work, entry)` runs an operation and its critical entry in one transaction.
- Workshop and app template: metric `audit_write_failures_total{category}` and an alert `audit-write:<category>`.
### Changed
- `privacy erase`: the `privacy.erase` audit entry is a part of the erase; if it cannot be written the erase is `partial` and `--resume` writes it.

## [0.1.558] — 2026-12-12
### Changed
- Offline change feed: in the workshop example an asset change and its feed entry are one transaction (`withFeed`); the `.catch(() => {})` is gone. If the feed entry cannot be written the change is undone and the request fails. `createSync({ onFailure })` reports each failed write (the workshop counts them in `sync_feed_failures_total`); the error is never swallowed.
- Client template: `syncSnapshot` and `syncChanges` accept `onPage(items)` and hand pages over as they arrive without collecting them.
### Added
- `createPrometheusMetrics().addCounter({ name, help, labelNames })`.

## [0.1.557] — 2026-12-12
### Changed
- `backup restore` is one consistent operation: the uploads are unpacked next to their folder BEFORE the database is replaced; if replacing the files, the health check or any earlier step fails, the previous database AND the previous files are put back (never "new database, old files"). The result has `status`: `ok`, `unchanged`, `rolled-back` or `failed-needs-attention` (exit code 2, with the path of the previous copy). Failure injection tests cover staging, swapping the files and the health check.

## [0.1.556] — 2026-12-12
### Changed
- Erasure ledger: the entry is written with `fsync` (a new file appears whole via a temporary file and rename, owner-only mode). A ledger write error no longer disappears: the erase becomes `partial` and `--resume` retries it.
### Added
- `doctor`: category "Erasure ledger" (`health.erasureLedgerChecks`): writable, and not inside a backup folder.

## [0.1.555] — 2026-12-12
### Added
- Admin panel: section "Data erasures" (`/admin/erasures`, option `erasures` of `createAdmin`): the register of erasures with state and the missing parts, and a "Finish" button (same as `privacy erase --resume`). Enabled in the workshop example and the app template.

## [0.1.554] — 2026-12-12
### Added
- Register of erasures (`erasure_operations`, `createErasureOperations`): every `privacy erase` is stored with its state and the result of each part (modules, audit pseudonyms, account). `privacy erase --resume <id>` finishes only the missing parts; `privacy erase status` lists unfinished ones (exit 2 when any). Wired into the workshop example and the app template.

## [0.1.553] — 2026-12-12
### Changed
- `privacy erase` now reports a state: `completed`, `partial` (account erased, a required part is left) or `failed`. A module erase handler is required unless it sets `dataSubject.required: false`. The audit entry result is `success|partial|failure`; the CLI exits 0 only for `completed` (2 for `partial`, 1 for `failed`).

## [0.1.552] — 2026-12-12
### Security
- `templates/client/src-tauri/Cargo.lock`: `serde_json` 1.0.156 → 1.0.157 (RUSTSEC-2026-0649, RUSTSEC-2026-0650). RUSTSEC-2026-0543 (`chrono`, transitive via Tauri) cannot be fixed on our side.

## [0.1.551] — 2026-12-12
### Docs
- `docs/internal/open-work.md`: detailed checklist of the audit work (blocks A–I, items with acceptance criteria and recommended order).

## [0.1.550] — 2026-12-12
### Security
- Client template: `request()` and every call accept only a path on the server (`/…`); an absolute, protocol-relative or other-origin address is refused (`BAD_PATH`) before the Bearer token is attached.
- Tenancy: the entity store in "all organizations" mode no longer drops the tenant fence — switched-off organizations stay out for the platform administrator too.
- SQLite `asyncDb`: synchronous **reads** are refused while an asynchronous transaction is open (no dirty reads of rows that may be rolled back), as writes already were.
### Fixed
- Privacy export read sessions with the sync API and lost them on PostgreSQL/MariaDB; it now uses the async path. The export carries `complete` / `incomplete`, and `privacy export` exits with 1 and a warning when a part failed.
- Entity `features.audit` was `true` by default and did nothing. Default is now `false`; `audit`, `history`, `attachments` cannot be switched on until implemented (definition error). MariaDB `DEFAULT VALUES` already fixed in 0.1.549.
### Added
- `test/audit-0549.test.js` (3 tests), a tenant test, dirty-read assertions.

## [0.1.549] — 2026-12-11
### Fixed
- MariaDB dialect: `INSERT INTO t DEFAULT VALUES` is translated to `() VALUES ()` (MariaDB has no `DEFAULT VALUES`). Found by the new driver contract on a real MariaDB 11 (the only failure of 11; PostgreSQL 11/11 and core 2277/2277 were green).

## [0.1.548] — 2026-12-11
### Changed
- Dependencies: nodemailer ^10.6.4, libheif-js ^1.23.7 (same as Dependabot PR #14; the lock entries and hashes were taken from the registry and checked against that PR's diff). Dependabot's PR closes by itself once this is on `main`.

## [0.1.547] — 2026-12-11
### Security
- `db-mariadb` `parseCreateIndex`: CodeQL "polynomial regular expression" (#127) — the trailing spaces/`;` are cut by a loop instead of `\s*;?\s*$` after a greedy group. Test with a 100 000-character hostile tail.

## [0.1.546] — 2026-12-11
### Fixed
- `database/contract.js` tripped two house rules (SQL interpolation review list, synchronous-call ratchet): its async handles are now named `adb`/`atx` like everywhere else. No behaviour change.

## [0.1.545] — 2026-12-11
### Added
- `@das-forge/core/database/contract`: `runDatabaseContract({ name, createDb, runner, skip })` — one behaviour contract (11 checks: types, clock, constraint messages, upsert, transactions, savepoints, isolation, lost update, append-only audit, backup capability) for every database driver. Wired for SQLite (core), PostgreSQL (`db-postgres/test/contract.test.js`, run on a real PostgreSQL 16 in the sandbox) and MariaDB (`db-mariadb/test/contract.test.js`, runs with `DAS_TEST_MARIADB_URL`, i.e. `docker-test.ps1 -Mariadb`).

## [0.1.544] — 2026-12-11
### Fixed
- SQLite, mixed sync/async use of one connection (second audit): a synchronous write made while an asynchronous transaction was open silently joined it and vanished on rollback. Now it fails with a clear error (`setWriteGuard` on the adapter, set by `asyncDb`).
- A real race in `asyncDb`: a statement that had waited for a transaction could start in the gap before the next waiting transaction and land inside it. The wait and the statement are now one synchronous step.
### Added
- `test/async-sync-isolation.test.js` (3 tests).

## [0.1.543] — 2026-12-11
### Fixed
- Backup on PostgreSQL/MariaDB: `backupToLocal` no longer demands a sync `snapshotTo`; it uses `snapshotToAsync(dest, {check:true})` and the driver's own integrity result (no SQLite PRAGMA on a dump). `verifyBackupFile` recognises a non-SQLite dump (archive CRC checked); `restoreBackup` refuses it explicitly (restore manually with pg_restore / mariadb).
- Workshop shutdown awaits `db.close()`.
- Privacy export/erase: callbacks are awaited; workshop uses the async auth/audit functions.
- `alerts.watch` runs the async checks on PostgreSQL/MariaDB (`checkDoctorAsync` added).
- Client template: server must be `https:` (`http:` only for localhost/127.0.0.1/[::1]) in `setServer` and pairing links.
- CI installs axe for the e2e run; a missing axe fails there instead of skipping.

## [0.1.542] — 2026-12-11
### Added
- `scripts/check-tracked.mjs` (`npm run check:tracked`, a CI step): in a Git checkout no source file may be ignored by `.gitignore` while present on disk (the `logs/` incident of 0.1.484). Test `check-tracked.test.js`.
### Documentation
- `docs/internal/open-work.md`: section "Внешний обзор (ChatGPT, 2026-12-11)": what is done, planned, rejected.

## [0.1.541] — 2026-12-11
### Added
- `health.mountProbes(app, { db, isShuttingDown, checks, timeoutMs })`: `GET /livez` (alive, always 200, even while draining) and `GET /readyz` (200 ready; 503 when shutting down with `Retry-After`, when the database does not answer in time, or when an extra check fails); only the status is reported. Wired into `templates/app` and the workshop example; the access log skips both. `/health` is unchanged. Test `health-probes.test.js`.

## [0.1.540] — 2026-12-10
### Added
- `http.cachePolicy()`: a default `Cache-Control` for responses that set none: `no-store`, and `public, max-age=31536000, immutable` for found GET files whose name carries a content hash (`app.3f9a1c7e.js`). A handler's own header wins. Wired into `templates/app` and the workshop example. Test `cache-policy.test.js`.
### Fixed
- `.gitleaks.toml`: the secret scanner flagged a public WebAuthn test vector in `auth-webauthn/test/webauthn.test.js` (false positive); a narrow path exception for that one file.

## [0.1.539] — 2026-12-10
### Fixed
- CORS: `Vary: Origin` is now always sent when CORS is on (the `cors` package added it only for an allowed origin, so a shared cache could keep an answer without CORS headers and give it to the allowed site). Test in `cors.test.js`.

## [0.1.538] — 2026-12-10
### Documentation
- `docs/internal/open-work.md`: section "Сверка с веб-основами и RFC" (what is in the code, what is missing: `Vary`, `Cache-Control`, RFC 9457, probes, OIDC, signed links, ...), areas of weakness. MariaDB live test passed (9/9).

## [0.1.537] — 2026-12-10
### Fixed
- `scripts/docker-test.ps1` lost its CRLF line ends in 0.1.536 (the script-format test failed); restored.

## [0.1.536] — 2026-12-10
### Added
- `scripts/docker-test.mjs --mariadb` and `docker-test.ps1 -Mariadb`: a throwaway MariaDB container next to the test container, the `db-mariadb` tests including the live one run against it. Test in `docker-test-script.test.js`.

## [0.1.535] — 2026-12-10
### Added
- New package `@das-forge/db-mariadb` (first version, not yet run against a live server): `createMariadbDatabase()` over the `mariadb` driver, `dialect: 'mariadb'`; named-lock writer mode, savepoints, SQLite-style constraint errors, index prefixes for TEXT, `snapshotToAsync` via `mariadb-dump`. Live test `test/live.test.js` runs when `DAS_TEST_MARIADB_URL` is set.
- Core: `translate(sql, 'mariadb')` in the dialect layer; `database.driver: "mariadb"` in the config and `createDatabase`; MariaDB branches in the async helpers (`tableExistsAsync`, `columnsAsync`, time expression), the audit trail (append-only trigger), entity sync, and the scheduler leadership (`GET_LOCK`).
- Tests: `dialect-mariadb.test.js` (7), `db-mariadb/test/driver.test.js` (8, fake pool).

## [0.1.534] — 2026-12-10
### Added
- `@das-forge/auth-webauthn`: passkeys, sign-in without a login name. `registrationOptions(user, { discoverable: true })` (handler: `{ passkey: true }`), `discoverableOptions()` and `finishDiscoverable()`;
  the handlers `loginBegin`/`loginFinish` switch to this mode when no `username` is sent. User verification is always required; the person is found by the key id and `userHandle`.
- Tests: `test/passkey.test.js`, an end-to-end case in `test/e2e.test.js`.

## [0.1.533] — 2026-12-10
### Added
- Device tokens (F7): refresh tokens with rotation. `createDeviceTokens({ refreshTokens: true })` — a short access token (`accessTtlMs`, 15 min) and a refresh token
  (`dfr_...`, `refreshTtlMs`, 90 days); `refresh(raw)` and `POST {base}/refresh` exchange it for a new pair, the old refresh token dies; a reused one revokes the whole
  device (`device.refresh.reuse` in the audit trail). New table `device_refresh`, column `device_tokens.refresh_expires_at`. Off by default; `purge` and the admin list know about it.
- Tests: `packages/core/test/device-refresh.test.js`.

## [0.1.532] — 2026-12-10
### Docs
- Guide "How to switch modules on and off" (`docs/guide/02-modules.md`): rows for `@das-forge/auth-webauthn` and `@das-forge/auth-esign`, the admin `extensions` option; the open-work item is closed.

## [0.1.531] — 2026-12-10
### Added
- `@das-forge/auth-esign`: `createEimzoVerifier` (Uzbekistan, E-IMZO-SERVER); verifiers now receive `meta` (site host and user address) from `verify(..., { meta })`; handlers pass it.
### Docs
- Uzbekistan connection steps; audit addendum (E-IMZO manual, NCES client program, TK26 CMS recommendations).

## [0.1.530] — 2026-12-10
### Docs
- `tokens-audit.md`: addendum from an open-source search (KalkanCrypt, E-IMZO, gost-engine provider status, bee2prv).

## [0.1.529] — 2026-12-10
### Added
- `@das-forge/auth-webauthn`: `createWebauthnHandlers` (register, sign in, list, rename, remove; optional second step, off by default) with an end-to-end test over real HTTP and the core's sessions; the software key of the tests moved to a shared helper.

## [0.1.528] — 2026-12-10
### Fixed
- `@das-forge/auth-esign` handlers: the session got the user id as text (`'1'`) instead of the application's own id (`1`); found by the new end-to-end test (real Express, the core's session middleware and store, real HTTP).
### Added
- End-to-end test of the whole flow: link, sign in from a clean browser, challenge tied to one browser, uniform refusal, second step.

## [0.1.527] — 2026-12-09
### Added
- `@das-forge/auth-esign`: `createOpensslCmsVerifier` (checks a detached CMS signature with an external `openssl cms -verify`; only the given roots are trusted, optional CRLs, no shell, private temporary folder) and `parseBelarusCertificate` (STB 34.101.78 owner number and UNP). Tested on real bign + belt-hash signatures (bee2evp).
### Docs
- Belarus audit addendum (bpki, bee2evp, bpki-impl, bpatch, belt).

## [0.1.526] — 2026-12-09
### Added
- Core admin: option `extensions` (sections that live in other packages: navigation entry plus routes behind the same guard and step-up check).
- `@das-forge/auth-esign`: `requireSecondFactor` (off by default; the pending-MFA session of the core), administration section and console commands (`esign list|block|unblock|remove`), audit with the administrator's name. `@das-forge/auth-webauthn`: the same for keys (`webauthn list|remove`).
- Type check now covers `auth-esign`, `auth-webauthn` and `spreadsheets` (baseline: spreadsheets 44, others 0).
### Docs
- ЭЦП README: who is trusted (root certificates, revocation), КриптоПро SVS REST, SIGEX facts; `tokens-audit.md` addendum.

## [0.1.525] — 2026-12-09
### Added
- `@das-forge/auth-esign`: challenge names the site and is bound to one browser session; live-challenge limit; issuer allow-list; revocation requirement; identifier checks; race-free binding; browser handlers (`createEsignHandlers`). 16 tests, run on real Vitest.

## [0.1.524] — 2026-12-09
### Fixed
- Leadership on PostgreSQL: a lost connection is now handed back to the pool (destroyed); before, `pool.end()` waited for it forever (the `cluster` test hung 30 s on a real server).

## [0.1.523] — 2026-12-09
### Added
- `@das-forge/auth-esign` (draft): one-time challenge, identity checks, binding certificate owner → account, audit; connectors `createSigexVerifier` (Kazakhstan) and `createHttpVerifier` (any external verifier). Per-country connection notes (KZ, RU, BY, UZ) in the package README; Belarus findings in `docs/internal/esign-by-audit.md`.

## [0.1.522] — 2026-12-09
### Fixed
- Lint warning in `@das-forge/auth-webauthn` (unused assignment); typecheck baseline lowered (`src/office` is clean); the Tauri client template's `lib.rs` follows `cargo fmt` (`invoke_handler` list on separate lines).

## [0.1.521] — 2026-12-08
### Changed
- The spreadsheet module moved out of the core into its own package `@das-forge/spreadsheets` (`packages/spreadsheets`, released with the core): the readers and the writer of .xlsx/.xlsm/.xlsb/.ods/.xls and their tests. The core no longer exports `xlsx`; the shared layer (bounded archive access, strict XML scanner, `XlsxError`) stays in the core as `@das-forge/core/office` and is used by `documents` and by the package. Import is now `import * as xlsx from '@das-forge/spreadsheets'`. Run `npm install` once so the new workspace is linked; the typecheck baseline moved (`src/xlsx` -> `src/office`).

## [0.1.520] — 2026-12-08
### Changed
- The WebAuthn module moved out of the core into its own package `@das-forge/auth-webauthn` (`packages/auth-webauthn`, released with the core like `db-postgres`): not every application needs a physical key, and it is not independently reviewed. The core no longer exports `createWebAuthn`. Run `npm install` once so the new workspace is linked.

## [0.1.519] — 2026-12-08
### Added
- `docs/internal/tokens-audit.md`: detailed audit of Kazakh (NCALayer, KAZTOKEN HTTP API, SIGEX QR and server verification) and Russian (Rutoken MFA / ECP 3.0 / Pass / Plugin, JaCarta, CryptoPro Browser plug-in, Sber) tokens and signing, GOST verification on a server (OpenSSL 4.0 removed engines), a common challenge-response frame, verified and unverified facts.

## [0.1.518] — 2026-12-08
### Changed
- WebAuthn: `rpId` is checked to be a valid domain and the user id must be 1..64 bytes (findings from the WPT browser tests); audit document has the WPT row.

## [0.1.517] — 2026-12-08
### Changed
- `docs/internal/webauthn-audit.md`: summary table of every audited source (functions, gaps, what we take), regional sources (NCALayer, SIGEX QR, asn1.js) read, conclusions; the WebAuthn module of 0.1.516 is marked a draft until the audit is finished (WPT archive still missing).

## [0.1.516] — 2026-12-08
### Added
- Physical key / passkey (WebAuthn, FIDO2) as a second factor: `createWebAuthn` in `auth` (own code on `node:crypto`, no dependency; attestation "none" only; keys ES256, EdDSA, RS256). Single-use challenges (2 minutes), key looked up by user + id, origin/RP ID/UP/UV/BE checks, signature counter rollback blocks the key (`webauthn.cloned`), key limit per user, tables `webauthn_credentials` and `webauthn_challenges`. Tests: software keys of all three kinds, every refusal, and a real recorded sign-in from SimpleWebAuthn (MIT). NOT independently reviewed and not yet wired into the sign-in flow, admin and CLI: keep it off in production.
- `docs/internal/webauthn-audit.md`: audit of SimpleWebAuthn, Yubico java-webauthn-server, go-webauthn, webauthn-rs (read-only; MPL/AGPL code not copied), unified check list, Russian/regional ecosystem facts (verified vs unverified).

## [0.1.515] — 2026-12-07
### Added
- Safe writes to 1С (D5): link table `integration_links` (integration, entity, our id -> Ref_Key, hash of the last data) and `createOnecSync().upsert()`: created once, `unchanged` for the same data (nothing sent), `updated`, `recreated` when 1С lost the record, `linked` (adopts an existing record found by a unique field, also the protection for two instances), `AMBIGUOUS` when the field is not unique, `LINK_NOT_SAVED` with the Ref_Key when the record was created but the link was not stored; simultaneous calls for one record in one process wait for each other. Tested against an imitation of 1С; not against a live base.

## [0.1.514] — 2026-12-07
### Added
- 1С HTTP services (D3): integration type `onec-http` (`createOnecHttp`): `get/post/put/delete/ping` over `https://<host>/<publication>/hs/<root URL>`, Basic auth, errors with the text of the service and hints for 401/404, path-climb refused, the password scrubbed from messages even if the service echoes it; a write carrying an `idempotencyKey` (`Idempotency-Key` header) is repeated after a network failure, a plain one is not. Works in the registry, `integrations test`, `doctor` and the admin page. The ready-made 1С module `docs/templates/onec-http-service.bsl` (ping, sample operation, replay protection through an information register) is written from the platform documentation and NOT tried on a live base.
### Fixed
- `integrations test`: the profile step of Bitrix24 no longer runs for other types (the `else` belonged to the wrong `if`).

## [0.1.513] — 2026-12-07
### Added
- Bitrix24 events (D8): `createBitrix24EventReceiver` takes outgoing webhooks and application event handlers: POST only, form body with nested fields (own small parser that refuses `__proto__`/`constructor`/`prototype` and deep nesting), application token compared in constant time (several tokens at once for a replacement, one per `member_id`, optional pin of the portal domain), answer 200 first and then the handler, repeated event dropped for 5 minutes, body limit 64 KB. Config: optional `eventToken` (`env:`) on both Bitrix24 integrations. Written after the current Bitrix24 documentation (no retries by Bitrix24, public https address, token in `auth[application_token]`); not tried against a live portal. The guide explains the setup step by step.

## [0.1.512] — 2026-12-07
### Added
- Privilege separation (A6): `supervise --run-as user[:group]` starts the application under another, unprivileged account (the supervisor runs as root; root as a target is refused; POSIX only). The control folder becomes 711 and the socket 666 so the application can reach it, the tokens stay 0600; `doctor` accepts that layout when `DAS_RUN_AS` is set. Names are read from `/etc/passwd` and `/etc/group` (`ops/run-as.js`). Tests check the uid/gid passed to the start, the folder and socket modes, and the refusal for a non-root supervisor; a real change of uid needs root and was not tried here. On Windows the service account is set in the service manager (operations guide).

## [0.1.511] — 2026-12-07
### Changed
- Type check baseline lowered from 1192 to 736 remarks (22 modules improved, none worse): free-form option objects and collaborators in JSDoc (`app`, `db`, `appConfig`, `logger` and the like) are described as `Record<string, any>` instead of `object`, and the option objects of the account pages got their parameter description. Parameters that have named fields keep `object` (the type checker requires it). The checker still does not see the shape of these objects; real types are the next step, module by module.

## [0.1.510] — 2026-12-07
### Added
- `doctor` check «Supervisor control files» on Windows (A7): reads the access list of the control folder with `icacls` and fails when Everyone, Users or Authenticated Users (English and Russian names) have access, showing the command that closes it. The operations guide now has the ready-made commands. Not tried on a live Windows machine; the listing parser is covered by tests with English and Russian samples.

## [0.1.509] — 2026-12-07
### Added
- The client template now carries `src-tauri/Cargo.lock` and `package-lock.json` (from a real Windows build: tauri 2.13.0, tauri-plugin-http 2.10.0, keyring 3.6.3, CLI 2.13.0); a test checks that they match the versions asked for.

## [0.1.508] — 2026-12-07
### Documentation
- `docs/internal/open-work.md`: the keyring 3.6 → 4.x move recorded as a planned task.

## [0.1.507] — 2026-12-07
### Changed
- Client: `tauri-plugin-http` raised to 2.10 (the online check showed 2.10.0). `scripts/check-client-deps.mjs` shows a deliberately skipped major version (keyring 3 -> 4) as `held` instead of an error.

## [0.1.506] — 2026-12-06
### Added
- Control of the Tauri/Rust client versions: `scripts/check-client-deps.mjs` (offline rules, also run by `release-check`; online comparison with crates.io and npm; `--strict`), Dependabot entries for `templates/client` (cargo with the tauri group, npm), test `check-client-deps.test.js`.
### Changed
- Client floors raised: tauri 2.13, tauri-build 2.8, tauri-plugin-http 2.8, keyring 3.6 (stays: keyring 4 needs code changes), `@tauri-apps/cli` ^2.13.0. The client README asks to commit `Cargo.lock` and `package-lock.json`.
### Documentation
- `docs/guide/11-development.md`: section on client versions.

## [0.1.505] — 2026-12-06
### Fixed
- Stale read in the asynchronous caches (F5): a ban check (`createBansAsync`) or a maintenance-mode read (`getAsync`) that had read the database BEFORE a ban was added or lifted, or maintenance switched, and finished AFTER it, wrote its older answer into the new cache; the change was then invisible for up to the cache time (5 s for bans, 2 s for maintenance). Writes and invalidations now bump a generation counter, and a read that began before one no longer stores its result. The synchronous variants never had the problem (one thread, whole-reference replacement). Tests reproduce the race with a database whose read is held back; they fail without the fix.
### Documentation
- Guide «Выпуски» (F9): a table of what must be visible outside before the first public tag (`SECURITY.md`, an honest CHANGELOG, CI and Scorecard badges, a look at the admin pages in a browser). The admin pages were opened in a browser on the workshop stand: «Устройства» with its new columns renders correctly.

## [0.1.504] — 2026-12-06
### Added
- Admin section «Интеграции» (D6, `createAdmin({ integrations })`): systems from `integrations.targets` with type, address and the NAME of the environment variable that holds the secret (never the secret), the last connection check with the failing step, «Проверить связь», and for Bitrix24 OAuth the authorization state, refresh-token days left and the «Авторизовать» button (portal round trip, one-time state bound to the administrator, return address shown on the page, `integrationsPublicUrl` behind a proxy). Audited (`admin.integration.test|authorize.start|authorize`). `buildIntegrations().lastResult(id)` keeps the newest check. Template and workshop switch the section on when integrations are configured. Not tried against a live portal.
- Audit catalogue: the new codes (`admin.integration.*`, `device.token.freeze|unfreeze|limits`) have names and phrases.
- `doctor` checks for integrations (D7, no call to the other system): secrets set in the environment, https instead of plain http, Bitrix24 OAuth authorized and refresh token not about to end (warning 14 days ahead, failure when run out). Russian texts included.

## [0.1.503] — 2026-12-06
### Added
- Device tokens (F6): a lifetime that can be extended (`setLimits`), a traffic quota (`quotaBytes`, counted by `bearerAuth` from Content-Length, approximate) and a freeze (`freeze`/`unfreeze`) that refuses the device with 403 `DEVICE_FROZEN` / `QUOTA_EXCEEDED` but keeps its record and history. New columns are added to an existing `device_tokens` table by themselves. Admin section «Устройства»: columns «Действует до» and «Трафик», buttons freeze/unfreeze and a limits form; console: `devices freeze|unfreeze|limits`. Every change is audited (`device.token.limits|freeze|unfreeze`).
- Supervisor (A8): the signed file list (`security.integrity`) is checked before EVERY start of the application — after a crash, a hang, `restart` and `start` — not only the first one. In `enforce` mode a mismatch puts the supervisor in the new state `blocked` (no restart loop, `supervisor status` shows the problems, the admin page names the state); `warn` logs and starts. A failing check counts as a refusal. Option `beforeLaunch` of `createSupervisor`; `integrityLaunchGate` for the `supervise` command.
### Changed
- The three old eslint warnings are gone (`placement.js`, `limits-store.js`, `session-revocation.test.js`); the roadmap marks F10 and F11 as done; the development guide no longer says to pin the SBOM and lockfile tools "when they work" (they are pinned).

## [0.1.502] — 2026-12-06
### Added
- Monitoring files (F11) in `docs/monitoring/`: a Zabbix 7.0 template (`zabbix-template.yaml`: one HTTP-agent item, dependent items for every gauge, macros, five triggers), Prometheus alert rules (`prometheus-alerts.yml`) and a Grafana dashboard (`grafana-dashboard.json`). Guide: Operations → Zabbix, Prometheus and Grafana. The files parse as valid YAML/JSON; the Zabbix import has not been tried against a live server.

## [0.1.501] — 2026-12-06
### Added
- `/zabbix` (F10): the gauges Prometheus reads, as one flat JSON document for a Zabbix HTTP-agent item (`observability.createZabbixEndpoint`, `combineGauges`; config `observability.zabbix`). Needs no extra package, closed like `/metrics` (allowed addresses or bearer token, else 404), a failing source gives `null`, and `?discovery=<name>` serves low-level discovery lists. Wired in the template and the workshop. Guide: Operations → Zabbix.

## [0.1.500] — 2026-12-06
### Changed (Scorecard)
- `release.yml`: the SBOM tool `@cyclonedx/cyclonedx-npm` is pinned to 7.0.1 (the options in use — `--omit`, `--package-lock-only`, `--workspace`, `--output-format`, `--output-file` — are in its current help). It first runs on the next tag, so check the SBOM step there.

## [0.1.499] — 2026-12-06
### Changed (Scorecard)
- `security.yml`: `lockfile-lint` is pinned to an exact version (5.1.1) instead of a major. `playwright` in `ci.yml` already resolves to the version in the lock file (`@playwright/test` dev dependency). The SBOM tool in `release.yml` stays at a major until its options are checked against the current major (the step only runs on a tag).

## [0.1.498] — 2026-12-06
### Changed (release contents, Scorecard)
- GitHub source archives of a release no longer carry tests, the workshop stand, internal plans and CI config (`export-ignore` in `.gitattributes`); the repository itself keeps everything. The npm package was already runtime-only (`src`, `assets`, LICENSE, README).
- Docker images: tests, e2e, the app template, scripts and `apps` are left out of the build context (`.dockerignore`).
- Docker base image is pinned by digest (`ARG NODE_IMAGE`) in both Dockerfiles, which clears the Scorecard Pinned-Dependencies Docker items; Dependabot updates tag and digest together.

## [0.1.497] — 2026-12-06
### Fixed
- The npm package did not include `assets/` (the core's logo files that `CORE_IDENTITY` reads), so an installed copy would have had no core logo on the About page. `assets` is now in `files` (the 0.7 MB changelog stays out of the package); a test checks that every folder the code reads next to `src` is published.

## [0.1.496] — 2026-12-06
### Changed (OpenSSF Scorecard)
- Workflows: every action is pinned to a commit hash (the tag stays in a comment; Dependabot updates both); `release.yml` no longer has write permissions for the whole workflow, only for the publish job.
- Release guide: a table of what raises the Scorecard result and which items need the owner's own settings (branch protection, reviews, Best Practices form).

## [0.1.495] — 2026-12-06
### Fixed
- README and the documentation pages showed the workshop example's placeholder «WS» mark instead of the core's own logo; they now use the hexagonal anvil (`packages/core/assets/brand/logo.png`, with the light/dark variant chosen by the viewer's theme).

## [0.1.494] — 2026-12-05
### Changed
- npm publishing: documentation and `release.yml` now prefer npm trusted publishing (OIDC, no stored token); the `NPM_TOKEN` path stays as a fallback because npm is restricting bypass-2FA tokens (account changes from August 2026, direct publishing from January 2027), with the stage-only token as a transition. Ready-made npm badge addresses are in the release guide.

## [0.1.493] — 2026-12-05
### Added
- Workflow `scorecard.yml` (OpenSSF Scorecard, `ossf/scorecard-action` v2.6.0): weekly and on every push to `main`; the result goes to Security → Code scanning and to the README badge. The first run needs a public repository.

## [0.1.492] — 2026-12-05
### Changed
- README: the technology block is now grouped (platform, security, files and documents, monitoring, client on Tauri and Rust, quality, delivery) with badges showing logo, name and version. It is generated from the `package.json` and `Cargo.toml` files by `npm run docs` (`scripts/deps-table.mjs`), so versions cannot drift; the unreadable row of large icons is gone.

## [0.1.491] — 2026-12-05
### Changed
- README: refreshed header (live badges for CI, security checks, core version, licence, last commit, code size; a wider technology icon row) and a new «На чём построено» table.

## [0.1.490] — 2026-12-05
### Fixed
- `examples/workshop/assets/brand/logo.svg` was invalid XML (`--` inside a comment), so GitHub showed a broken picture in the README; a test now checks every SVG of the repository.
### Added
- Doctor check «TLS на узлах кластера»: PostgreSQL вместе с `https.mode: self-signed` (каждый узел выпускал бы свой сертификат).
- Guide, «Кластер и перенос»: пример балансировщика (nginx, HAProxy) — TLS на балансировщике, `trustProxy`, SSE без буферизации, проверка живости по `/health`.

## [0.1.489] — 2026-12-05
### Fixed (CodeQL)
- Trailing-slash and space handling without quadratic regular expressions (update check, integrity list, S3/WebDAV backup paths, PostgreSQL `RETURNING`, `orderBy`, number parsing); all slashes of a package name are escaped; backslashes are escaped in generated Markdown/regular expressions.
- CodeQL no longer scans tests, browser tests and developer scripts (`.github/codeql/codeql-config.yml`).
- The remaining findings are false positives or intended behaviour; the reasons are listed in `docs/internal/open-work.md` (section "CodeQL").

## [0.1.488] — 2026-12-05
### Fixed
- Browser tests (`examples/workshop/e2e/start.js`) ran the synchronous migrator on the workshop's async migrations and could not start; now `runMigrationsAsync`.

## [0.1.487] — 2026-12-05

### Fixed
- CI: the Docker image now runs `apt-get upgrade` so the Trivy gate does not fail on Debian security fixes published after the Node image was built (libpam, zlib, libzstd).
- CI: the typecheck baseline was recorded on a copy of the packages instead of linked workspaces; rebased on the layout CI uses (the extra findings were already there, hidden by missing types).

### Added
- `migrate-host plan` / `migrate-host verify`: what to take to another machine and a check that everything arrived (read-only, secret values never printed).

## [0.1.486] — 2026-12-05
- `scripts/build-linux.ps1`: упаковка больше не выбрасывает вложенные папки `logs` (раньше пропадал `packages/core/src/logs`, и тесты в Linux-сборке падали); исключается только `logs` в корне проекта. `package-lock.json` взят из установки на Windows (npm install + audit fix: cross-spawn 7.1.2, 0 уязвимостей). Проверено на Linux: ядро 264 файла / 2281 тест.

## [0.1.485] — 2026-12-05
- Зависимости: нижние границы версий подняты до последних (dompurify 3.5.1, docx 9.16.2, i18next 27.2.10, nodemailer 10.6.3, ldapts 9.3.6, pg 8.23.1, jsdom 31.0.1, sharp 0.35.6, express-rate-limit 8.7.5, eslint 10.16.0, vitest 5.1.2, @playwright/test 1.65.2, @types/node 26.6.11, unpdf 2.2.3). Мажорных обновлений нет. **`package-lock.json` не пересобран** (реестр npm недоступен из среды сборки): перед коммитом выполните `npm install`, затем `node scripts/check-lock.mjs`.

## [0.1.484] — 2026-12-04
- Общее место для загрузок до конца (C3б): логотипы раздела «Оформление» (`appearance.uploadStore`, подпапка `branding`) и недельная чистка `uploads-gc` работают через общее хранилище; новая `files.removeOrphanUploadsFrom`, у хранилищ загрузок появился `list()`.

## [0.1.483] — 2026-12-04
- Общее хранилище загрузок (C3): `uploads.target` — id записи `storage.targets` (общая папка, S3, WebDAV, SFTP, rclone), куда идут загруженные файлы вместо папки узла. Новое в `files`: `createLocalUploadStore`, `createTargetUploadStore`, `createUploadStoreFromConfig`, `asUploadStore`, `removeUploadFrom`; `acceptUpload` и `sendUpload` принимают папку или хранилище. Мастерская использует его для логотипов активов. Диагностика: «Загрузки при PostgreSQL».

## [0.1.482] — 2026-12-04
- Диагностика (C2): «База на сетевом диске» (встроенная база на NFS/SMB/UNC — ошибка) и «Роль на встроенной базе» (раздельные роли только на одной машине). Руководство: глава «Кластер и перенос» (переезд одного экземпляра, active/active, чек-лист).

## [0.1.481] — 2026-12-04
- Диагностика (doctor): «Адрес прослушивания» (все интерфейсы без доверенного прокси — предупреждение) и «Адрес сайта» (в `email.baseUrl` IP вместо доменного имени — предупреждение). Руководство по эксплуатации: глава «Типичные ловушки эксплуатации».

## [0.1.480] — 2026-12-04
- Общие счётчики между процессами (B10): неудачные подтверждения пароля в админке (step-up) хранятся в базе и переживают перезапуск (`createStepUp({ persist })`, по умолчанию включено); строгий лимит запросов на вход использует общее хранилище при `security.rateLimit.store: database`.

## [0.1.479] — 2026-12-04
- Сброс кэша между процессами (B4): у `createMaintenance` появился `invalidate()`; в мастерской переключение режима обслуживания одним процессом сразу видят остальные (раньше — до 2 с). Проверено: политики и оформление в памяти не держатся.

## [0.1.478] — 2026-12-03
- Общий ограничитель запросов (B7): `http.createDbRateStore({ db })` — хранилище счётчиков для `createRateLimiter({ store })` в базе (SQLite и PostgreSQL, атомарное добавление; несколько процессов делят один бюджет). Настройка `security.rateLimit.store: memory|database` (по умолчанию `memory`), очистка задачей `rate-limits-gc`; подключено в мастерской и шаблоне.

## [0.1.477] — 2026-12-03
- Проверка выхода новой версии в самом ядре: модуль `updates` (`checkForUpdate`, `updatePlan`, `updateChecks`; источник — реестр npm или GitHub Releases, сравнение через `semver`, адрес проверяется как исходящий); команды `update check [--fail] [--json]` и `update plan`; проверка в `doctor` (`security.dependencyAudit.checkCoreUpdate`, по умолчанию включена, без сети только предупреждение); в «О системе» кнопка проверки показывает версию ядра и порядок обновления (копия, установка, миграции, `doctor`, перезапуск, откат). Ничего не устанавливается само.
- Выпуск приложений: в шаблон добавлены `.github/workflows/ci.yml` и `release.yml` (по тегу `v*`: проверка версии и записи журнала, тесты, `deps check`, образ в ghcr.io, архив исходников и SBOM на странице релиза) и `CHANGELOG.md`.
- Руководство `18-releases.md`: выпуск релиза пошагово (термины, подготовка репозитория, выпуск, разбор неудач, откат, выпуск приложения, как обновляется установленное).

## [0.1.476] — 2026-12-03
- Фоновые задачи ведущего работают на PostgreSQL: стандартные задачи (`registerStandardJobs`) очищают сессии, блокировки, метрики, токены сброса пароля, регистрации, очередь почты и журнал аудита через асинхронные варианты (на SQLite поведение прежнее); `logAuditAnchor` принимает асинхронный `anchor`. Мастерская и шаблон на PG запускают планировщик через `startAsync`, читают расписания через `applyAsync`, очередь почты — через `startAsync`, создают таблицу очереди. Резервные копии на PG делает `pg_dump` (`snapshotToAsync`). Тест `packages/db-postgres/test/standard-jobs.test.js` прогоняет каждую стандартную задачу на реальной PG. Ведущий один — задачи и очередь почты стартуют только при получении лидерства (`onGain`), останавливаются при потере.

## [0.1.475] — 2026-12-02
- Мастерская как кластер: тест `examples/workshop/test/cluster.pg.test.js` запускает три настоящих процесса приложения на одной PostgreSQL — сессия, выданная одним, действует на остальных; данные, записанные через один, читаются через другой; ведущий ровно один; после `kill -9` ведущего другой процесс берёт лидерство, остальные продолжают обслуживать ту же сессию.

## [0.1.474] — 2026-12-02
- Мастерская работает на PostgreSQL тем же кодом (`database.driver`): маршруты, записи, миграции, сид, журнал аудита, блокировки, режим обслуживания, страница уведомлений и состояние системы переведены на асинхронный доступ; добавлен `database.asyncView`; тест `server.pg.test.js`. Исправлено: вход не дожидался `bans.check` и отвечал `BANNED`. На SQLite поведение прежнее. Шаблон приложения (`templates/app`) переведён так же (заметки, миграция `async up`, маршруты, сервер, контекст). Перенос данных мастерской SQLite→PG проверен тестом `pg-copy.test.js` (журнал аудита с проверкой цепочки, продолжение идентификаторов).

## [0.1.473] — 2026-11-30
- Битрикс24 по OAuth: тип `bitrix24-oauth`, токены в базе (зашифрованы, привязаны к id), автообновление с одним обновлением на всех, повтор при `expired_token`; команды `integrations oauth-url|oauth-code|oauth-status`.
- Проверка кластера на настоящем PostgreSQL: `packages/db-postgres/test/cluster.test.js` (ведущий, обрыв соединения, события, три отдельных процесса, kill -9) и `scripts/pg-cluster.ps1`; тестовый мини-клиент понимает `NOTIFY`.
- Тестовые стенды `scripts/stands.ps1` (Nextcloud, MinIO в Docker; проверка WebDAV, S3, rclone) и `scripts/stands-check.mjs`.
- Страница зависимостей: для пакетов ядра показывается команда `npm update <пакеты>`; в доках — про даты в Excel.
- `SECURITY.md`: поддержка, пока у проекта есть куратор.
- `realtime.syncCacheAcrossProcesses`: сброс кэша во всех процессах после изменения (блокировки адресов в мастерской).
- `realtime.createSharedEventBus`: события доходят до подписчиков других процессов через `NOTIFY/LISTEN` PostgreSQL; мастерская использует её.
- Роль процесса `server.role` (`all|web|admin|worker`) и `http.adminOff()`: админка и периодические задачи можно разнести по процессам на общей базе.
- Ведущий экземпляр: `scheduler.createLeadership` (консультативная блокировка PostgreSQL на отдельном соединении; запасной подхватывает при падении). Сервер мастерской и шаблон запускают задачи и очередь писем только как ведущий.
Защита канала надсмотрщика, правки по результатам ваших прогонов.
- Надсмотрщик: два секрета (консоль — всё; веб — только status/restart, stop по `--web-stop`), блокировка после 5 неверных секретов, проверка прав файлов в `doctor`, админка прячет «Остановить», если веб-остановка выключена.
- Кнопки языка и темы — один общий ряд (`toolsRowHtml`) на всех страницах: шапка, вход, ошибки, политика.
- «О программе»: строка приложения с фиксированной плиткой значка, текст не налезает.
- `doctor`: сообщение о журнале аудита без опечатки и с русским переводом.
- Типы: JSDoc в новых модулях; база `typecheck` пересчитана.
- Тесты под Windows: rclone-заглушка пропускается, путь сравнивается через `path.resolve`, ожидание `kill` только на POSIX.

## [0.1.472] — 2026-11-30
Раздел админки «Защита установки».
### Added
- Страница `/control/protection` (параметр `protection` у `createAdmin`, `security.createProtectionAdmin`): состояние списка разрешённого и контроля целостности (режим, ключ, дата подписи, список расхождений; разовая сверка, даже если проверка при запуске выключена) и надсмотрщика (состояние, процесс, перезапуски, проверка состояния, последний выход).
- Кнопки «Перезапустить приложение» и «Остановить приложение» (остановка только с галочкой подтверждения; подтверждение входа; запись в аудит `admin.supervisor.restart` / `admin.supervisor.stop` делается ДО отправки команды). Подписывать список и файлы из веб-страницы нельзя намеренно (ключ вне сервера); `supervisor start` только из консоли.
- Паритет с консолью записан в таблицах 05-administration.md. Тесты (6): экранирование, подтверждение остановки, аудит, недоступный надсмотрщик, русские тексты, настоящий надсмотрщик.
### Next
- Админка отдельным процессом на общей базе (PostgreSQL как основной режим, планировщик в одном экземпляре).

## [0.1.471] — 2026-11-30
Проверка подписей пакетов и правила выкладки.
### Added
- `release-check.ps1`: шаг `audit-signatures` (`npm audit signatures`) после `npm ci`; инструкция проверки новой версии (шаг 2 и сводка) описывает его и что считать тревогой.
- Руководство, «Эксплуатация»: «Как выкладывать, чтобы подмена в `node_modules` не пережила выкладку» (чистая сборка с `npm ci`, только чтение, подписи, `node_modules/@das-forge/core` в `security.integrity.include`, оговорки модели разрешений Node.js).

## [0.1.470] — 2026-11-30
Контроль целостности файлов приложения.
### Added
- Настройка `security.integrity` (`mode` off/warn/enforce, `file`, `include`): подписанные SHA-256 файлов (`src`, `bin`, `package.json`, `package-lock.json` по умолчанию; можно добавить `node_modules/@das-forge/core`). Подпись тем же закрытым ключом, что у списка разрешённого. При запуске изменённый, добавленный или удалённый файл: `enforce` не даёт стартовать, `warn` пишет в журнал. Переводы строк в текстовых файлах приводятся к LF (Windows и Linux совпадают); `data`, `logs`, `.git` пропускаются.
- `security.assertIntegrity`, `checkIntegrity`, `collectFiles`, `signIntegrity`; подключено в мастерскую и шаблон.
- Консоль: `integrity lock --key` (запись в аудит `integrity.lock`), `integrity check [--json]` (код 3 при расхождении).
- Проверка doctor «Целостность файлов приложения».
- Руководство: порядок после обновления пакетов (npm ci, затем `integrity lock`, дифф в git). Тесты (9).
### Next
- Показ состояния списка разрешённого и целостности в админке (только чтение); кнопки перезапуска; админка отдельным процессом на общей базе.

## [0.1.469] — 2026-11-30
Защищённый список разрешённых модулей и интеграций.
### Added
- Настройка `security.allowlist` (`mode` off/warn/enforce, `file`, `publicKey`). Подписанный манифест (Ed25519, `node:crypto`, без пакетов): включённые модули, интеграции с типом и адресом, LDAP-сервер. При запуске настройки должны быть подмножеством манифеста (выключать можно, включать нельзя); `enforce` не даёт приложению стартовать.
- `security.assertAllowlist`, `checkAllowlist`, `signManifest`, `verifyManifest`, `surfaceOf`, `writeKeyPair`; подключено в мастерскую и шаблон приложения.
- Интеграции 1С и Битрикс24 привязаны к манифесту: тип и адрес берутся из подписанного списка (`NOT_ALLOWED` при подмене).
- Консоль: `allowlist keygen|sign|check|show` (подпись пишет запись в аудит `allowlist.sign`; ключи не перезаписываются; закрытый ключ предлагается увезти с сервера).
- Проверка doctor «Список разрешённых модулей» (в рабочем режиме предупреждает, если выключен; при несовпадении `fail`, в режиме `warn` предупреждение).
- Руководство: раздел в 03-configuration.md с порядком работы и пределами защиты. Тесты (11).
### Next
- Показ состояния списка в админке (только чтение), `integrity lock` (контрольные суммы файлов приложения), кнопки перезапуска и админка отдельным процессом.

## [0.1.468] — 2026-11-30
Надсмотрщик: перезапуск приложения при падении и при зависании.
### Added
- `app supervise`: запускает приложение дочерним процессом. Падение: перезапуск с растущей паузой (1 до 60 с, сброс после двух минут работы); больше 5 перезапусков за 5 минут: состояние `failed`, перезапуски прекращаются до `supervisor start`. Зависание: `GET /health` на локальный адрес каждые 15 с, после 4 сбоев подряд (первые 60 с не считаются) SIGTERM, через 35 с SIGKILL, перезапуск.
- Управление: `supervisor status|restart|stop|start [--json]` через сокет (именованный канал на Windows) в `data/supervisor` с секретом в файле (права 600), сравнение за постоянное время.
- `service print` по умолчанию печатает запуск через `supervise` (мастерская и шаблон).
- Тесты (14) на настоящих дочерних процессах: падение, «сдался», зависание, SIGKILL, льготный срок запуска, управление, неверный секрет.
### Changed
- Проверка безопасности: `rejectUnauthorized: false` допущено ещё в одном месте, `ops/supervisor.js` (проба только на loopback, ничего секретного не передаётся); `child_process` допущен там же.
### Next
- Кнопки «перезапустить/остановить» в админке и админка отдельным процессом на общей базе (PostgreSQL как основной режим, планировщик в одном экземпляре).

## [0.1.467] — 2026-11-30
Перезапуск приложения при падении: инструкция, готовые файлы, проверка.
### Added
- `service print --kind systemd|nssm [--name] [--workdir] [--node] [--entry] [--user]`: печатает готовый файл службы (systemd: `Restart=on-failure`, пауза, лимит быстрых перезапусков, ужесточение; NSSM: перезапуск при выходе, пауза, защита от частых перезапусков, лог с ротацией). Только печать; имена, пути и переменные проверяются (кавычки и переводы строк отвергаются).
- Проверка doctor «Перезапуск при падении» (`Process supervisor`): в рабочем режиме предупреждает, если процесс никто не перезапустит; распознаёт `DAS_SUPERVISED`, systemd, Kubernetes, pm2, Docker.
- Руководство: глава «Перезапуск при падении» в 10-operations.md.
### Next
- Супервизор с кнопками «перезапустить» и «остановить» в админке и админка отдельным процессом (общая база, для PostgreSQL основной режим; планировщик только в одном экземпляре).

## [0.1.466] — 2026-11-30
Настройки и консоль для интеграций.
### Added
- Ключ `integrations.targets` в настройках (типы `onec-odata` и `bitrix24-webhook`; пароль и адрес вебхука только ссылками `env:`; повторяющиеся имена отвергаются).
- `integrations.buildIntegrations(config)`: клиенты создаются при первом обращении (нет переменной окружения — ломается только это подключение), `list()` без секретов, `test(id)` по шагам.
- Консоль: `integrations list`, `integrations test [--id]` (мастерская и шаблон приложения).
- Руководство: раздел «Внешние системы» в 03-configuration.md с подготовкой 1С и Битрикс24.

## [0.1.465] — 2026-11-30
Первый слой интеграций: 1С (OData) и Битрикс24 (вебхуки), чтение и запись. Исследование — `docs/internal/research-1c-bitrix24.md`.
### Added
- `integrations` (`@das-forge/core/integrations`): общий HTTP-слой на встроенном `fetch` (таймаут, повторы с паузой и разбросом, `Retry-After`, повтор только безопасных запросов, `http` только для loopback и перечисленных узлов, секреты не попадают в сообщения). Своего клиента в списке зависимостей нет, пакетов не добавлено.
- `createOnecOData`: стандартный интерфейс OData 1С (платформа 8.3 и 8.5): чтение страницами и обходом, чтение по ключу, создание, изменение, удаление, проведение и отмена проведения, список имён из `$metadata` (имена объектов у каждой конфигурации свои, в коде их нет), проверка подключения с подсказками (роль `УдаленныйДоступOData`, имя публикации). Безопасный построитель `$filter` (двойные апострофы, `guid'..'`, `datetime'..'`, имена полей проверяются).
- `createBitrix24`: вебхуки облака и коробки; `batch` не более 50 команд, разбивка `batchAll`, проверка ошибки каждой команды, обход списков по `next`, ограничитель «дырявое ведро» на своей стороне (порог 50, 2 в секунду; отключается для коробки), ошибки `OPERATION_TIME_LIMIT` и пр. с признаком повтора; адрес вебхука в сообщениях скрыт.
- Тесты на поддельных серверах (14).
### Not yet
- Настройки `integrations` в конфиге, команды консоли, раздел админки, проверки doctor, OAuth Битрикс24, HTTP-сервисы 1С: следующие шаги.

## [0.1.464] — 2026-11-30
Пределы файловых журналов меняются из админки и из консоли без перезапуска.
### Added
- Раздел админки «Логи»: карточка «Пределы файловых журналов» (размер, число старых файлов, замена по возрасту, срок хранения) по каждому файлу из `logging.sinks`, с кнопками «Сохранить» и «Вернуть из настроек»; за повторным подтверждением входа; записи аудита `admin.logs.limits` и `admin.logs.limits.reset` (что было и что стало). Принимаются только файлы, названные в настройках, только целые числа в допустимых пределах.
- Консоль: `logs limits`, `logs limits-set <файл> [--max-mb] [--keep] [--rotate-days] [--max-age-days]`, `logs limits-reset <файл>` (те же записи аудита с пометкой `via: cli`).
- `logs.createLogLimitsStore({ db })`: правки лежат в `app_settings` (ключ `logs.fileLimits`), их видят все процессы с этой базой; приёмник спрашивает значения перед записью (кэш 30 секунд). Сбой базы настроек журнал не останавливает: действуют значения из файла настроек. Подключено в мастерской и шаблоне.
- `doctor` оценивает действующие пределы (с учётом правок из админки).
### Changed
- Приёмник `file`: при уменьшении `keep` лишние старые файлы удаляются при следующей проверке.
### Не проверено
- Форма в браузере не открывалась (проверена тестами на HTML). Работа через PostgreSQL проверена только по интерфейсу асинхронной базы, не на реальном PostgreSQL.
- Приёмники syslog и HTTP пределов не имеют (там нет файла); эти настройки меняются в файле настроек.

## [0.1.463] — 2026-11-29
Закрыт остаток находки F10 (срок хранения access-log) и добавлены настраиваемые пределы журналов по времени.
### Added
- `doctor`: для каждого приёмника логов типа `file` проверка «Размер файла журнала»: без `maxBytes` (по умолчанию 0) файл никогда не заменяется и растёт до заполнения диска, о чём предупреждает проверка; с `maxBytes` показывает размер и число хранимых старых файлов. Перевод по-русски.
- Пределы файлового журнала настраиваются по размеру, глубине и времени: к `maxBytes` и `keep` добавлены `rotateDays` (заменять файл, когда ему больше N суток) и `maxAgeDays` (удалять старые файлы по возрасту); `0` выключает предел. Сообщение `doctor` показывает действующие пределы. Таблица в руководстве (глава «Конфигурация»).
### Не проверено
- Проверка смотрит только на приёмник `file` из настроек. Файлы журналов, которые пишет сам веб-сервер или система (nginx, journald), она не видит: их ротация настраивается там.

## [0.1.462] — 2026-11-29
Паритет консоли и админки: закрыты пробелы, найденные при сверке в 0.1.457.
### Added
- `devices list [--user] [--limit] [--json]` и `devices revoke <id>` (`cli.registerDeviceCommands`).
- `password-policy show|set|reset` (`cli.registerPasswordPolicyCommands`): те же правила и те же записи аудита (`admin.passwordpolicy.set/reset`, с пометкой `via: cli`), что в админке; отказ при неверных значениях с кодом причины.
- `logs status` и `logs test` (`cli.registerLogsCommands`): куда идут строки журналов, счётчики, пробная строка в каждый приёмник; запись `admin.logs.test`.
- Мастерская: `alerts ack|mute|unmute` (в админке это три кнопки).
- Подключено в `examples/workshop/bin/app.js`; справка по-русски и примеры в `cli/help.js`. Таблица соответствия в руководстве (глава «Администрирование») обновлена; в `08-cli.md` добавлены строки.
### Не проверено
- Консольные команды проверены на подставных объектах и в памяти; на живой базе мастерской и с настоящими приёмниками логов не запускались. В шаблоне приложения (`templates/app`) новые команды не подключены: там нет токенов устройств и алертов; парольная политика и логи подключаются так же, как в мастерской, когда они нужны приложению.
- Остаются без консольного двойника «Оформление» и «Рассылка» (см. руководство).

## [0.1.461] — 2026-11-29
Этап 6 из шести по местам хранения: глава руководства.
### Added
- Глава 17 «Где лежат копии, логи и аудит»: схема «этот сервер → второй сервер → внешнее хранилище» (правило 3-2-1), таблица «что куда уходит», пример настройки (SFTP-NAS + Yandex Object Storage + syslog), порядок включения по шагам (ключ, места, проверка связи, первый прогон, проверка копий, учения по восстановлению), таблица проверок `doctor`, права на втором сервере и хранение версий, что делать при сбоях, чего не делать.
### Не проверено
- Пример настройки и порядок действий не прогонялись целиком на настоящих серверах (см. «Не проверено» в 0.1.458 про S3/WebDAV/rclone). Советы по правам и снимкам на втором сервере общие, под конкретный NAS их надо уточнить.

## [0.1.460] — 2026-11-29
Аудит внешних программ и пакетов: везде, где они упомянуты, сказано, откуда взять и как применить.
### Fixed
- Подсказка в админке «Хранилища» и руководство ошибочно говорили ставить `ssh2` отдельно: пакет входит в ядро. Убрано; сообщение «нужен ssh2» теперь советует повторить `npm ci`.
### Added
- Руководство, глава «Зависимости»: раздел «Что ставится отдельно: программы и пакеты» (таблица: Node.js, rclone, ffprobe, PostgreSQL и драйвер, документы PDF, pino-pretty, peer-пакеты express; откуда, как поставить, как проверить, что будет без них).
- Глава «Эксплуатация»: раздел «PostgreSQL вместо встроенной базы» (сервер, база и роль, пакеты, строка подключения, проверка); раздел про ffmpeg дополнен ссылками, командами для Linux и Windows и примером настройки.
- `doctor`, `health.externalToolChecks`: программа rclone (если есть место типа rclone), ffprobe (если включён media), драйвер PostgreSQL (если выбран postgres); в сообщениях ссылки, по-русски тоже.
### Changed
- Сообщения об ошибках «нет ffprobe» и «нет драйвера PostgreSQL» содержат ссылки на загрузку.
- Тест `external-tools` следит, чтобы сообщения содержали ссылки, а таблица в руководстве не потеряла программы. В список разрешённых `child_process` добавлен `health/checks/external.js` (запуск `<программа> version`).
### Не проверено
- Команды установки (`winget install Gyan.FFmpeg`, `Rclone.Rclone`, `apt`, `dnf`) и ссылки взяты из документации проектов по памяти, без проверки в сети: просмотри их на сайтах перед тем, как следовать.
- Инструкция по PostgreSQL не прогонялась с нуля на чистой машине.

## [0.1.459] — 2026-11-29
Внешние программы описаны там, где о них говорится.
### Added
- Внешние программы описаны там, где о них говорится: в руководстве раздел «rclone: установка и настройка» (откуда ставить, как настроить, где лежит `rclone.conf` и почему его надо закрыть), в админке «Хранилища» карточка «Что нужно установить отдельно» со ссылками (rclone — сайт установки, исходный код, `rclone config`; sftp — пакет ssh2), в тексте ошибки «rclone не установлен» и «нужен пакет ssh2» ссылки на источники.

## [0.1.458] — 2026-11-29
Этап 5 из шести по местам хранения: новые типы мест. Работает для копий и для копии журнала аудита.
### Added
- Тип `s3`: S3-совместимые хранилища (Yandex Object Storage, MinIO, Ceph, AWS). Подпись AWS Signature V4 написана на `node:crypto`, без SDK; пути в стиле `/bucket/key` или `bucket.host`; листинг со страницами; загрузка одним запросом с объявленным SHA-256 (сервер проверяет сам) и проверка размера.
- Тип `webdav`: Nextcloud/ownCloud, Яндекс.Диск, NAS. Загрузка под `.tmp`, проверка размера и чтения обратно по хешу, затем `MOVE`; подпапки создаются через `MKCOL`; вход паролем или токеном (`env:`).
- Тип `rclone`: установленная программа `rclone` и её remote (Google Drive, OneDrive, Dropbox и др.), без оболочки, с фиксированными аргументами; если программы нет — понятная ошибка.
- Общее: пароли только `env:`; `http` вне своего компьютера отказывается; адрес с логином внутри отказывается; в списках и админке адрес без секретов.
### Changed
- `listRemoteBackups` показывает копии на всех удалённых типах; задача копирования и «проверить связь» работают со всеми.
- Тесты, которые использовали `s3` как «ещё не реализованный» тип, переведены на неизвестный тип `ftp`; в списке разрешённых `child_process` добавлен `scheduler/backup-cloud.js` (запуск rclone).
### Не проверено
- Ни один из трёх типов не проверен на настоящем сервисе: S3 и WebDAV — на встроенных подставных серверах (подставной S3 сам проверяет подпись), rclone — на программе-заменителе с той же командной строкой. Яндекс, MinIO, Nextcloud и настоящий rclone надо попробовать вручную: `storage test --target <id>`.
- S3: нет составной загрузки (предел одного объекта 5 ГБ), не поддержаны временные учётные данные (session token) и шифрование на стороне сервера с отдельными заголовками.
- WebDAV: разбор ответов `PROPFIND` простой (по тегам), на необычных серверах возможны расхождения.

## [0.1.457] — 2026-11-29
Этап 4 из шести по местам хранения: проверки `doctor` и консольные команды для паритета с админкой.
### Added
- `doctor` (категория «Hardening»), `health.placementChecks`: копия есть на другом сервере; логи уходят вне сервера; журнал аудита вне сервера включён; для каждого места копии журнала — время последней успешной отправки (предупреждение, если старше 7 дней или не было вовсе, с текстом последней ошибки); ключ шифрования копий не лежит в папке копий (`DAS_BACKUP_KEY_FILE` внутри папки — сбой) и задан, если копии покидают сервер; ошибки реестра мест показываются как предупреждения. Тексты переведены.
- Команды `storage status [--json]` и `storage test [--target id] [--json]` (`cli.registerStorageCommands`), подключены в workshop и шаблоне: то же, что раздел админки «Хранилища».
- В руководстве таблица соответствия админки и консоли (глава «Администрирование»); пустые места таблицы (устройства, алерты, парольная политика, логи, оформление) — очередь.
### Fixed
- Сообщение `audit offsite run` называло старый ключ `backup.destinations`.
### Не проверено
- Проверки на реальной базе с PostgreSQL (читают таблицу `audit_offsite_state` через `db.get`); проверка «ключ рядом с копиями» понимает только `DAS_BACKUP_KEY_FILE` и папки мест типа local.

## [0.1.456] — 2026-11-29
Этап 3 из шести по местам хранения: раздел админки «Хранилища». Заодно убрана совместимость со старыми настройками (разрешено владельцем: проектов на ядре нет).
### Added
- Админка, раздел «Хранилища» (в «Управлении»; опция `createAdmin({storage})`, `storage.createStorageAdmin`): потоки «куда что уходит» с признаком «копия вне этого сервера» (словами, не цветом), места с типом, адресом и тем, кто их использует, отставание копии журнала на других серверах, ошибки настройки и кнопка «Проверить связь» (подключение, запись, список, чтение с сравнением, удаление; каждый шаг с временем и причиной сбоя; за step-up; запись в аудит `admin.storage.test`).
- `storage.testStorageTarget(destination)`.
### Changed (ломающее)
- `backup.destinations` удалён из настроек. Места описываются один раз в `storage.targets`, копии выбирают их по id в `backup.targets`, журнал на другие серверы — в `audit.offsite.targets`. Поле `purposes` убрано (за назначение отвечают списки id). `appConfig.backup.destinations` остаётся только вычисленным значением во время работы (его читают задача копирования, CLI и админка). В workshop и шаблоне приложения `app.config.js` переведён.
- Реестр проверяет `backup.targets` так же, как `audit.offsite.targets`.
### Не проверено
- Страница не открывалась в настоящем браузере (проверена тестами на HTML). Проверка связи по SFTP — на подставном ssh2. Правка мест из веб-страницы не сделана намеренно (см. руководство, раздел «Места хранения»).

## [0.1.455] — 2026-11-29
Этап 2 из шести по местам хранения: общий реестр.
### Added
- `storage.targets`: единый список мест хранения (`local`, `mount`, `sftp`) с назначениями `purposes` (`backup`, `audit`). Схема проверяется так же, как `backup.destinations`; повтор id и `s3`/`webdav` отклоняются при `config check`.
- `core/storage` (`./storage`): `buildStorageRegistry(appConfig)` читает `storage.targets`, `backup.destinations`, `audit.archiveDir`, `audit.offsite` и `logging.sinks` в одну картину: места, потоки («копии», «архив аудита», «аудит на другие серверы», «логи») и признак «есть копия вне этого сервера», плюс список ошибок конфигурации. Пароли и ключи в вывод не попадают (полное описание места недоступно при сериализации). `applyStorageRegistry(appConfig, baseDir)`: шаг запуска, который кладёт все места для копий в `backup.destinations` (их читают задача копирования, CLI и админка) и разрешает пути.
- `audit.offsite.targets` берёт места из реестра с назначением `audit`.
- В workshop и шаблоне приложения подключено (`ctx.storageRegistry`).
### Changed
- Старые настройки работают как раньше; миграция не нужна. `backup.destinations` без поля назначения обслуживает и копии, и аудит (как в 0.1.454).
### Не проверено
- Журналы (`logging.sinks`) пока только описываются в реестре, их настройка осталась прежней. Админка и `doctor` реестр ещё не используют (этапы 3 и 4).

## [0.1.454] — 2026-11-29
Этап 1 из шести по местам хранения: журнал аудита на других серверах.
### Added
- `audit.offsite` (`createAuditOffsite`, `auditOffsiteFromConfig`): каждый час (расписание настраивается) новые записи журнала уходят на выбранные места из `backup.destinations` (сетевой ресурс или SFTP) нумерованными сегментами `audit-seg-<от>-<до>.ndjson.gz[.enc]` с `.sha256`, в подпапку `audit/` (резервные копии не затрагиваются). Шифрование тем же контейнером, что у копий; без ключа журнал не отправляется, если не разрешено `allowUnencrypted`. У каждого места свой курсор: упавшее место не задерживает остальные и догоняет при следующем запуске.
- Проверка: `verify()` читает сегменты обратно и сверяет контрольную сумму, расшифровку, число строк, связи хэшей внутри сегмента и между сегментами, пропуски идентификаторов. Команды `audit offsite status|run|verify` и флаг `audit verify --offsite`.
- `audit.offsite.required`: `audit-gc` ничего не удаляет, пока записи не дошли до всех мест (в журнал приложения пишется предупреждение).
- Цели хранения (`createMountTarget`, `createSftpTarget`) принимают `subdir` и `filter` и умеют `fetch` (чтение файла обратно).
- В workshop и шаблоне приложения подключено (`ctx.auditOffsite`, задача `audit-offsite`, команды CLI).
### Не проверено
- SFTP проверен на подставном модуле ssh2 и на сетевом ресурсе (каталог), не на живом SSH-сервере. Журнал на PostgreSQL написан через асинхронный адаптер, но таблица состояния на PG не запускалась.
- Сегменты с зашифрованным содержимым читаются целиком в память при проверке (до 50 000 строк на сегмент).

## [0.1.453] — 2026-11-28
### Changed
- `docs/internal/open-work.md` сверен с кодом: находки F05 (отмена писем в очереди при стирании: подключена в `context.js` workshop и шаблона), F07 (файл `privacy export --out` только для владельца, без перезаписи без `--force`) и SSE-канал `lab` (в событии `user #id`, не логин) уже закрыты; остаток F10 — срок хранения файлов access-log. Кода не менялось.

## [0.1.452] — 2026-11-28
### Fixed
- Безопасность: синхронный `destroyUserSessions` (его зовут отключение пользователя, сброс пароля, смена роли, баны) не отзывал токены устройств: отключённый или забаненный человек оставался входящим в клиенте и на телефоне. Теперь, как и асинхронный вариант, он отзывает живые токены, если не щадится собственная сессия вызывающего; `devices: false` сохраняет прежнее поведение. Два запроса к сессиям слиты в один, число синхронных вызовов в файле не выросло.
- Русское название проверки «Administration listener» в `doctor`.
### Added
- Тест `device-token-sync-revocation`.
### Не проверено
- Путь для PostgreSQL не менялся (там уже асинхронные варианты). Отзыв токенов при смене пароля самим пользователем по-прежнему щадит его устройство и отзывается только маршрутом устройств.

## [0.1.451] — 2026-11-28
### Added
- Клиент: английский интерфейс. Все тексты окна вынесены в `ui/i18n.js` (русский и английский, запасной русский); язык берётся из системы, на вкладке «Учётная запись» можно выбрать свой (хранится на устройстве, применяется сразу). Коды ошибок сервера, подписи для скринридера и документы сервера идут на выбранном языке.
- Тесты `client-i18n` (одинаковые ключи и подстановки в обоих языках) и английская часть `scripts/client-a11y.mjs` (язык системы, свой выбор побеждает, русских строк нет, выбор переживает перезапуск).
### Не проверено
- Английские формулировки не вычитывал носитель языка. Вёрстка с длинными английскими строками на узком экране телефона отдельно не смотрелась. Тексты самих юридических документов приходят от сервера на языке, который он отдаёт.

## [0.1.450] — 2026-11-28
### Added
- Клиент: ручной выбор темы «Как в системе / Светлая / Тёмная» (вкладка «Учётная запись»), хранится на устройстве, цвета бренда сервера подбираются под выбранную тему.
- `scripts/client-a11y.mjs`: проверка окна клиента в настоящем Chromium в светлой и тёмной теме (фокус, имена, контраст 4.5:1 по всем текстам, цели не меньше 44 px, ручная тема и её сохранение).
### Changed
- Клиент (доступность): после смены экрана фокус на заголовке, у навигации есть имя, у кнопок «Отозвать»/«Удалить» имя содержит устройство или приложение, видимое кольцо фокуса, высота элементов не меньше 44 px, `lang` документа по языку системы, `aria-live` с основного блока убран (ошибки по-прежнему `role="alert"`), режим forced-colors.
### Не проверено
- Это проверка по правилам WCAG, а не axe-core (в песочнице нет реестра npm) и не скринридер. Окно Tauri (WebView2) отдельно не смотрелось. Английский интерфейс клиента ещё не сделан.

## [0.1.449] — 2026-11-28
### Added
- `doctor` (проверки защиты): предупреждение «Administration listener», если панель администрирования слушает не-loopback адрес (`server.admin.host`) без `server.admin.allowedNets`. Тест `health-admin-listener`.
### Не проверено
- Определить из процесса, что Docker опубликовал порт на `0.0.0.0`, нельзя; это закрывает тест `compose-ports` для наших файлов и глава 16 руководства для чужих.

## [0.1.448] — 2026-11-28
По разбору статей о защите сервера (Habr) и обсуждений под ними.
### Added
- Глава руководства `16-host-hardening.md`: первые 15 минут на сервере (ключи ed25519, `sshd_config.d/00-hardening.conf`, проверка `sshd -T`, ufw `limit`, баны через nftables, автообновления), WireGuard для SSH и админ-порта, port knocking как необязательный слой, итоговая таблица проверок.
- Тест `compose-ports`: порты в обоих `docker-compose.yml` публикуются только на `127.0.0.1` (Docker обходит ufw).
### Проверено
- Схема блокировок входа уже защищена от самоDoS: счётчики по паре «имя+адрес», по адресу и по имени (имя-блок не дольше часа, не действует на браузер с известным cookie устройства), рост паузы.
### Не проверено
- Команды главы 16 не запускались на живом сервере. Проверки `doctor` (открытые порты, `0.0.0.0` без белого списка) пока только в плане.

## [0.1.447] — 2026-11-28
### Changed
- Клиент (`templates/client`): токен входа хранится в системном хранилище (Windows Credential Manager, macOS Keychain, Secret Service на Linux), а не в `localStorage`. Три команды Rust (`secret_get`, `secret_set`, `secret_delete`) на крейте `keyring` 3, разрешено только имя `session`; в `localStorage` остаются адрес сервера и последнее оформление. Токен из прежней сборки переносится при первом запуске, копия стирается. Без хранилища (телефон, браузер) работает прежний `localStorage`; вкладка «О системе» показывает, где лежит токен. Новый `ui/storage.js` держит интерфейс `createClient` без изменений (чтение из памяти, записи в хранилище по очереди).
### Added
- Тесты `client-storage` (токен не попадает в `localStorage`, перезапуск, выход, миграция, порядок записей, отказ хранилища).
### Не проверено
- Rust-часть (`keyring`, `cargo check`) не собиралась: в песочнице нет crates.io; проверка у пользователя через `tauri-check.ps1`. Windows Credential Manager ограничивает запись 2560 байт: токен с датой (около 80 байт) помещается. macOS, Linux и Android не проверялись.

## [0.1.446] — 2026-11-28
По замечаниям после первого входа клиента в живой сервер.
### Added
- Обзор админки: плитка «Устройства (по токену)» — живые токены устройств (не отозванные и не просроченные). Раньше «Сессии» считали только браузерные сессии, а приложение и телефоны входят по токену и в счёте не видны.
- `GET /api/branding` (клиентский API, публичный, ETag/304): название компании, акцентные цвета для светлой и тёмной темы с читаемым цветом текста, почта поддержки и адреса логотипов (`logoBase`, по умолчанию `/branding/logo`). Описан в OpenAPI.
- Клиент (`templates/client`): подтягивает оформление сервера при запуске и при выборе адреса — заголовок окна, название и логотип в шапке, акцентный цвет (по светлой/тёмной теме системы, `--on-accent` для текста на кнопках); последнее оформление хранится и работает без связи, сохраняется после выхода. CSP клиента: `img-src 'self' blob:`.
### Не проверено
- Вид окна клиента с логотипом и акцентом (вёрстка и поведение WebView2 не открывались); контраст акцента задаёт администратор, текст на кнопке подбирается по яркости.

## [0.1.445] — 2026-11-28
### Fixed
- `.gitattributes`: общее правило `eol=lf` превращало `scripts/*.ps1` в LF при коммите, а тест и PowerShell 5.1 ждут CRLF с BOM; для `*.ps1` добавлено `text eol=crlf`.
- `.gitignore`: `target/`, `logs/`, `test-results/`, `playwright-report/`, `templates/client/src-tauri/gen/` и значок-заглушка не попадают в репозиторий.
### Не проверено
- Поведение на реальном репозитории пользователя (`git add` после распаковки архива).

## [0.1.444] — 2026-11-28
Первая настоящая сборка клиента Tauri у пользователя (Windows 10, Rust 1.99, WebView2): собралась, окно открылось, WebView2 поднялся.
### Added
- `scripts/demo-server.ps1`: пробный сервер (workshop) на этом компьютере с отдельными данными `~\forge-check\demo`, временный пароль администратора печатается в окно, `-Reset` начинает с чистой базы.
- `scripts/tauri-check.ps1 -InsecureDev`: только в рабочей копии включает `dangerous-settings` плагина HTTP и `ui/dev.js`, чтобы клиент принял самоподписанный сертификат локального сервера. В шаблоне выключено; тест следит, что `Cargo.toml` шаблона без `dangerous-settings`.
- `scripts/tauri-check.ps1 -CleanAfter`: после сборки удаляет кэш `target` (около 2 ГБ; нужен только готовый exe ~14 МБ, он копируется в `client-out`).
- `templates/client/ui/dev.js` (выключатель разработки, подключён в `index.html` до `app.js`).
### Fixed
- `scripts/pg-tests.ps1 -Docker`: пустой вывод проверки образа (`docker image inspect` на отсутствующем образе) давал «Невозможно вызвать метод для выражения со значением NULL».
### Не проверено
- Вход клиента в сервер (сертификат, CORS/preflight, `__TAURI__.http.fetch`), `-InsecureDev`, `demo-server.ps1` и `pg-tests.ps1 -Docker` на Windows.

## [0.1.443] — 2026-11-28
### Fixed
- `scripts/tauri-check.ps1` и `scripts/pg-tests.ps1` не запускались: PowerShell читает `"$rel: текст"` как переменную «диска» и отказывается разбирать скрипт (`InvalidVariableReferenceWithDrive`). Имена переменных перед двоеточием обёрнуты в `${}`. Тест `tauri-check-script` теперь ищет такие места во всех `.ps1`.
### Не проверено
- Дальнейшая работа скриптов на Windows: в песочнице нет PowerShell, разбор строк проверен только поиском по образцу.

## [0.1.442] — 2026-11-28
### Added
- `scripts/pg-tests.ps1 -Docker`: тесты PostgreSQL на временном контейнере `postgres` (порт 55432 на 127.0.0.1, `-DockerPort` меняет); тесты идут на самой машине, образ `node` не нужен. Образ скачивается до 4 раз с паузами, контейнер удаляется в конце.
### Fixed
- `scripts/docker-test.mjs`: образы (`node`, `postgres`) скачиваются заранее с четырьмя попытками; раньше одиночный `docker run` падал на первой сетевой ошибке («TLS handshake timeout» при получении токена Docker Hub в логе 0.1.436).
### Не проверено
- Оба сценария на Windows с Docker Desktop (в песочнице нет Docker и PowerShell).

## [0.1.441] — 2026-11-28
### Added
- `scripts/tauri-check.ps1`: сборка и проверка клиента на Tauri на Windows одной командой. Проверка среды (Node, Rust, Visual Studio Build Tools, WebView2, место на диске) и `-Install` для установки недостающего через winget; рабочая копия `templates\client` с сохранением `target`; проверки синтаксиса JS и JSON, ссылок `index.html`; значок-заглушка; `cargo check`, `cargo fmt`/`clippy` (замечания не останавливают); `tauri build` (`-Bundle` — установщики, `-DebugBuild`); запуск приложения, проверка процессов WebView2, скриншот окна; `-Server` разрешает адрес сервера в рабочей копии; `-Android` собирает APK; логи по шагам и архив `tauri-logs-<версия>-<дата>.zip`.
- Тест `tauri-check-script`: все `.ps1` проекта в UTF-8 с BOM, CRLF, скобки сбалансированы.
### Не проверено
- Сам скрипт: в песочнице нет PowerShell, Rust и Windows. Первая настоящая проверка — запуск у пользователя; PrintWindow для скриншота WebView2 может дать пустой кадр.

## [0.1.440] — 2026-11-27
### Added
- Шаблон клиента (`templates/client/ui`): вкладка «Безопасность» — список аутентификаторов, добавление приложения (ключ + подтверждение кодом), удаление, новые коды восстановления; везде запрашивается текущий пароль (step-up из 0.1.436). Вкладка «Устройства» («Мои устройства») уже была.
- Тест PostgreSQL клиентского API: принятие документов один раз на версию по HTTP с токеном устройства (`db-postgres/test/clients.test.js`).
### Не проверено
- Вкладка «Безопасность» в живом окне (Tauri/браузер): синтаксис проверен, серверные вызовы покрыты тестом `client-template`, но разметка не открывалась.

## [0.1.439] — 2026-11-27
### Fixed
- `createIncidentRegister` на PostgreSQL падал при создании (`db.all(...).some is not a function`): конструктор выполнял синхронный `PRAGMA`. Для базы, доступной только асинхронно (`isAsyncOnly`), шаг пропускается, таблицу создаёт `ensureIncidentTableAsync` при старте, как у остальных модулей. Три теста PostgreSQL (core, admin, admin-forms) падали из-за этого.
### Added
- Тесты PostgreSQL `db-postgres/test/clients.test.js`: токены устройств (выдача, проверка, отзыв, код сопряжения один раз) и лента синхронизации.
### Не проверено
- Все 54 PG-теста прошли на PostgreSQL 16 (сокет, мини-клиент); на PostgreSQL 19 у пользователя и с настоящим `pg` — ещё нет. `client-api` (`legal_acceptances`) на PostgreSQL не покрыт тестом.

## [0.1.438] — 2026-11-27
### Fixed
- `scripts/pg-tests.ps1`: шаг с тестами падал в PowerShell 5.1 с `NativeCommandError` на строке «npm notice» (stderr npm принимался за ошибку). Вывод теперь собирается как в `release-check.ps1`: `cmd /c "… 2>&1"` и построчная запись в `logs\pg-tests-result.txt`. В репозитории была старая версия без UTF-8-консоли; правка пользователя из 0.1.436 внесена.
### Не проверено
- Сам скрипт на Windows (в песочнице нет PowerShell).

## [0.1.437] — 2026-11-27
Исправления по логам Windows и PostgreSQL 19 (0.1.436).
### Fixed
- Админка: кнопки «Сбросить» (IP-баны), «Требовать смену пароля» и включение/выключение второго фактора по ролям использовали `onsubmit="confirm(...)"`; CSP (`script-src` с nonce) такие обработчики блокирует, e2e-тест «каждая страница админки открывается без ошибок» падал. Теперь `data-confirm` на кнопке (как везде). Новый тест `no-inline-handlers` ищет такие атрибуты во всех исходниках.
- `db-postgres`: сообщение об ошибке уникальности не находило столбец при русской локали сервера («Ключ "(name)"=(…)»). Разбор устойчив к обоим языкам; ядро по-прежнему получает «UNIQUE constraint failed: таблица.столбец».
- `db-postgres`: файлы тестов шли параллельно в одной базе и стирали схему друг другу («relation does not exist», взаимоблокировка); `fileParallelism: false`. Тест про `pg_dump` не ждёт ошибки про connectionString в режиме URL.
### Changed
- `scripts/typecheck-baseline.json` поднят до чисел с Windows (accounts 131, admin 103, client-api 9, device-tokens 19, http 39, sync 1): это замечания по типам нового кода 0.1.430–0.1.436, в песочнице tsc их не показывает. Долг: типизировать JSDoc.
### Не проверено
- Повторный прогон PostgreSQL и e2e на Windows; запуск `docker-test.ps1 -Postgres` упал на загрузке образа `node:26-bookworm-slim` (TLS handshake timeout сети, не код).

## [0.1.436] — 2026-11-27
Второй фактор для клиентов (С7) и закрытые дыры вокруг токенов устройств.
### Added
- Клиент может вести второй фактор в JSON теми же маршрутами (`/totp/authenticators`, `/totp/enroll/start|verify`, `/totp/authenticators/:id/remove`, `/recovery-codes/generate`); в `templates/client/ui/api.js`: `totpList`, `totpEnrollStart`, `totpEnrollVerify`, `totpRemove`, `recoveryCodes`.
- Событие журнала `auth.password_check`.
### Security
- Токен устройства больше не может подменить второй фактор: любые изменения (начать подключение, подтвердить, удалить, выдать коды восстановления) требуют повторно пароль (`currentPassword`; 403 `PASSWORD_REQUIRED`, 401 `WRONG_CURRENT_PASSWORD`). Раньше украденный токен мог отключить TOTP и выпустить свои коды восстановления. Из браузера (cookie-сессия) ничего не меняется.
- `POST /password/change` с токеном устройства не принимает «временный пароль» без текущего (раньше у владельца токена при `mustChangePassword` текущий пароль не спрашивался).
- «Выйти везде» (`destroyUserSessionsAsync`: сброс пароля, принудительный выход, блокировка, смена роли, CLI) теперь отзывает и токены устройств, если у приложения есть таблица `device_tokens`; `{ devices: false }` — не трогать. Синхронный `destroyUserSessions` токены не трогает (счётчик синхронных вызовов БД не позволяет добавить их).
### Fixed
- Клиент (`templates/client`) считал любой ответ 401 смертью токена и разлогинивал при неверном пароле; теперь только `INVALID_TOKEN`.
### Не проверено
- Экран управления вторым фактором в самом клиенте (есть методы, нет окна).
- Блокировка по числу неверных паролей при повторном вводе с токена устройства (шаг подтверждения сам по себе не считается в блокировку входа).

## [0.1.435] — 2026-11-27
По логу `release-check.ps1` на Windows (0.1.434): typecheck и 2 из 18 e2e.
### Fixed
- TS1064 в `deviceTokens.revoke`: прошлая правка не попала в нужную строку, теперь `@returns {Promise<number>}`.
- Страница входа говорила «неверный логин или пароль», когда сервер отвечал 429 (слишком много попыток). Теперь «Слишком много попыток. Подождите минуту» (и на шаге кода).
- Полосы заполнения на обзоре админки (`role="progressbar"`) без имени (axe `aria-progressbar-name`): добавлен `aria-label`.
- e2e: у тестового сервера (`DAS_E2E=1`) снят и лимит входа; тесты входят администратором десятки раз за минуту, из-за этого упал тест «every administration page opens» (в нём вход получал 429).
### Не проверено
- e2e на Windows после этих правок; остальные страницы админки под axe (после `/admin` тест остановился).

## [0.1.434] — 2026-11-27
Найдено первой настоящей проверкой `release-check.ps1` на Windows (0.1.433).
### Fixed
- Страница «О платформе» (`/about`) в workshop отвечала без заголовков безопасности (`nosniff`, CSP): была подключена раньше `securityHeaders`. Теперь после; тест на все публичные страницы.
- Бейдж `warn` («copyleft») в светлой теме не проходил контраст (axe `color-contrast`): цвета `warn` и `ok` светлой темы затемнены (`#92400e`, `#157a40`); пары состояний в `checkThemeContrast` теперь требуют 4.5, а не 3, потому что бейдж — мелкий текст.
- Ошибка `tsc` TS1064 в `deviceTokens.revoke` (`@returns {number}` у async-функции): `Promise<number>`.
- `release-check.ps1`, `docker-test.ps1`: кодировка консоли UTF-8 (русские буквы в логах превращались в «╨╛╤И╨╕»).
### Не проверено
- e2e и typecheck на Windows после этих правок.

## [0.1.433] — 2026-11-27
### Added
- `sync.createSync` (пункт С5): лента изменений для клиентов без сети. `GET /api/sync/snapshot/:entity`, `/api/sync/changes?since=`, `/api/sync/head`; поставщик записей на сущность (каждый видит только своё, скрытая запись приходит как `delete`); срок хранения и 410 `CURSOR_EXPIRED`; `entityHooks`; таблицы `change_feed`, `change_feed_meta`; описание в OpenAPI.
- `sync.etagOf`, `sync.conditionalGet` (304), `sync.checkIfMatch` (412 / 428).
- `registerStandardJobs({ deviceTokens, syncFeed })`: задачи `device-tokens-gc` и `sync-gc`.
- workshop: `assets` в ленте, ETag на `GET /assets/:id`, `If-Match` на `PATCH /assets/:id`.
- `templates/client`: `syncSnapshot`, `syncChanges`, `getRecord`, `updateRecord`; тест двух устройств, правки в офлайне и конфликта 412.
### Не проверено
- На PostgreSQL (запись в ленту может опередить фиксацию транзакции; описано в справочнике).
- Хранение записей на устройстве и очередь офлайн-правок в клиенте не сделаны: шаблон даёт только запросы.
- Хуки хранилища сущностей (`entityHooks`) проверены вызовом функций, не на настоящем хранилище с транзакцией.

## [0.1.432] — 2026-11-26
### Added
- `templates/client/`: минимальный клиент на Tauri 2 без фреймворка (вход подтверждением и по коду, лицензия, учётная запись и смена пароля, устройства, о системе, документы); `ui/api.js` без DOM и без Tauri.
- Тест `examples/workshop/test/client-template.test.js`: клиент против настоящего workshop (оба способа входа, лицензия, устройства, смена пароля, выход, отзыв устройства).
### Changed
- ESLint: для `templates/client/ui` включены глобальные имена веб-страницы.
### Не проверено
- Rust-часть и сам запуск `tauri dev` / Android: нет доступа к пакетам Rust, не собиралось.
- `window.__TAURI__.http.fetch` и CSP в `tauri.conf.json` — по документации, не в окне.
- Токен хранится в `localStorage`; хранилище ОС не выбрано.

## [0.1.431] — 2026-11-26
### Added
- `accounts.mountAccountRoutes({ deviceTokens })`: смена пароля (`POST /password/change`) и сброс пароля по письму отзывают токены устройств человека; устройство, с которого меняли пароль, остаётся. Без `deviceTokens` поведение прежнее.
- `deviceTokens.revoke({ userId, exceptId })`: отозвать все, кроме одного.
### Changed
- `POST /password/change` с токеном устройства не выдаёт cookie-сессию (клиент остаётся на своём токене).
- workshop: `deviceTokens` передан в учётные записи.
### Не проверено
- Сброс пароля по письму отдельным тестом не покрыт (код тот же вызов `revoke`).
- Смена второго фактора для клиента в JSON не делалась.

## [0.1.430] — 2026-11-26
### Added
- `clientApi.createClientApi` (пункт С7, серверная часть): `GET /api/legal`, `/api/legal/:kind`, `/api/me/legal`, `POST /api/me/legal/accept` (версия документа = хэш ru+en текстов; таблица `legal_acceptances`; журнал `legal.accept`), `/api/about`, `/api/about/components`, `/api/me/account`, `/api/me/devices`, `DELETE /api/me/devices/:id`; `requireAcceptance()` отвечает 428, пока обязательные документы не приняты. Всё описано в OpenAPI.
- workshop: подключено; тест полного пути клиента с токеном устройства.
### Не проверено
- Смена пароля и второго фактора для клиента в JSON ещё не сделана.
- Клиентом на Tauri не пробовалось; `requireAcceptance` в примере не включён.

## [0.1.429] — 2026-11-26
### Added
- Скрипты PowerShell в `scripts/`: `release-check.ps1` (распаковка релиза, все проверки, логи в один zip), `docker-test.ps1`, `build-linux.ps1` (Linux-сборка с node_modules по частям), `pg-tests.ps1` (восстановлен).
- `npm run docker:test -- --postgres`: тесты db-postgres на одноразовом PostgreSQL в Docker.
- `docs/guide/15-desktop-client.md`: инструкция по клиенту на Tauri.
### Fixed
- `docker:test` больше не вызывает устаревший `npm install-scripts approve argon2`.
### Не проверено
- Скрипты `.ps1` не запускались ни на Windows, ни в PowerShell вообще; режим `--postgres` и `build-linux.ps1` не запускались без Docker.
- Описание Tauri взято из документации, настоящий клиент не собирался.

## [0.1.428] — 2026-11-26
### Added
- `http.createApiDescription` (пункт С4): описание API в формате OpenAPI 3.1 из Zod-схем (`route`, `document`, `handler`) и `drift(app)`, показывающий настоящие маршруты без описания и устаревшие описания (для теста). Маршруты устройств описывают себя сами (`mountDeviceRoutes({ api })`). `http.listRoutes(app)`.
- `http.clientVersionGate`: минимальная версия клиента по имени (`X-Client-Name`, `X-Client-Version`): старый клиент получает `426 CLIENT_TOO_OLD` с `minVersion`, браузер не затрагивается, мусорная версия `400`; заголовок `X-API-Version` во всех ответах. `http.apiMetaHandler` (`GET /api/meta`, публичный: только версии).
- workshop: `/api/meta`, `/openapi.json` (только для вошедших), версия API 1.0.0, минимальные версии через `ctx.minClientVersions`.
### Changed
- `createCors`: по умолчанию разрешены заголовки запроса `Authorization`, `Idempotency-Key`, `traceparent`, `X-Client-Name`, `X-Client-Version` и видны `X-API-Version`, `X-Min-Client-Version`, `traceparent`. Без `Authorization` предварительный запрос (preflight) настольного клиента с токеном блокировался бы.
### Не проверено
- Документ OpenAPI не проверялся внешним валидатором и не открывался в Swagger UI/клиентских генераторах; настоящий клиент и preflight из Tauri не пробовались.
- Описаны только маршруты устройств; остальные маршруты примера и сущностей (`entities`) описываются по мере надобности, `drift` покажет, чего не хватает.

## [0.1.427] — 2026-11-26
### Added
- Маршруты устройств `deviceTokens.mountDeviceRoutes`: `POST /device/start`, `/device/poll`, `/device/redeem` (публичные), `GET /device/request`, `POST /device/approve`, `GET /device/me`, `POST /device/logout`. Тела проверяются строгими схемами Zod (чужие поля → 400), ошибки модуля превращаются в 404/403/429.
- Раздел админки «Устройства» (`createAdmin({ devices })`): все токены с владельцем, способом, адресом, последним входом и состоянием; «Отозвать» (с подтверждением и записью в аудит); форма «Привязать устройство по QR» (код показывается один раз ответом на POST, `Cache-Control: no-store`, адрес для QR из запроса или `devicesPublicUrl`). Поисковая запись, тексты ru/en, постраничный вывод.
- `deviceTokens.listAll` (все устройства страницей). В `examples/workshop` всё подключено: токены до CSRF, три публичных маршрута в `exemptPaths`, раздел в админке; тест `device-flow.test.js` на реальном стеке и страница `/admin/devices` в e2e `hardening`.
- `packages/core/CLAUDE.md` (правила кода ядра) и образец нового раздела админки.
### Changed
- `attachUser` не затирает пользователя, выставленного `bearerAuth`.
- Корневой `CLAUDE.md` сокращён до 27 строк (блоки «Всегда», «Никогда», «Выпуск версии»); правила кода вынесены в `packages/core/CLAUDE.md`.
### Не проверено
- Реальный клиент Tauri и Android: цепочка проверена только тестами, включая запрос с чужим Origin на реальном стеке. Для запросов клиента к остальным маршрутам нужно внести его адрес (`http://tauri.localhost`, `tauri://localhost`) в `security.cors.origins`, это не проверялось.
- Страница «Устройства» в браузере и первая проверка axe для неё; PostgreSQL.
- Токены по-прежнему не отзываются при смене пароля (решение за владельцем).

## [0.1.426] — 2026-11-26
### Changed
- Правила для агентов: `CLAUDE.md` обновлён (актуальный порядок выпуска, проверка на Windows, axe после `npm ci`, правила токенов/секретов, клиенты в отдельных репозиториях), добавлен `AGENTS.md` со ссылкой на него; в своде правил (раздел 4) убран шаг про `install-scripts`.
### Не проверено
- Только текст; код не менялся.

## [0.1.425] — 2026-11-26
### Added
- `deviceTokens` (новый модуль, пункты С1, С2, С2б из `docs/internal/open-work.md`): токены для программ и устройств вместо cookie. `createDeviceTokens({ db })` → `issueToken`, `verifyToken`, `listTokens`, `revoke`, `purge`, `bearerAuth({ loadUser })`.
- Вход нового устройства с подтверждением на уже вошедшем (по RFC 8628): `startApproval` (код вида `ABCD-2345`), `describeRequest`, `approve` (в том числе отказ), `pollApproval` (токен отдаётся один раз). Срок запроса 5 минут, не более 5 открытых запросов с одного адреса, не более 10 попыток кода в минуту, хук `canApprove` (например, требовать второй фактор от админов).
- Привязка по QR: `createPairing` (одноразовый код на 120 бит, 10 минут), `redeemPairing`, `pairingUri`/`parsePairingUri` (`dasforge://pair?s=<сервер>&c=<код>`).
- В базе только SHA-256 токенов и секретов (таблицы `device_tokens`, `device_grants`). События аудита `device.token.issue`, `device.token.revoke`, `device.pair.create`, `device.request.approve`, `device.request.deny`.
### Changed
- `csrfProtection` пропускает запросы, прошедшие `bearerAuth` (`req.authMethod === 'bearer'`): токен не передаётся браузером сам, а у Tauri/Android в заголовке Origin чужой адрес. Ставьте `bearerAuth` до `csrfProtection`.
### Не проверено
- Только модуль и тесты (10); маршрутов, страницы подтверждения и раздела «Устройства» в админке пока нет (пункт С3). Не гонялось на PostgreSQL и с реальным клиентом Tauri.
- Токены устройств не отзываются автоматически при смене пароля или блокировке учётной записи: блокировку ловит `loadUser`, смену пароля — нет. Решение нужно принять до подключения.

## [0.1.424] — 2026-11-26
### Changed
- Документация: «Проверка новой версии» (guide/13) переписана под фактический порядок: `lock:check` → `npm ci` → браузер и axe (axe ставится после каждого `npm ci`, иначе два теста пропускаются) → lint/typecheck/test → e2e. Убраны шаги про `install-scripts` и `argon2` (в 01-quick-start и CONTRIBUTING тоже); описаны база типов и новые e2e-файлы.
### Не проверено
- Результат `npm run test:e2e` на 0.1.423 и 0.1.424 пока не получен.

## [0.1.423] — 2026-11-25
### Added
- Браузерные тесты `examples/workshop/e2e/hardening.e2e.js` (7 сценариев): заголовки безопасности публичных страниц; без входа данные и админка закрыты; неверный пароль не входит и не выдаёт, что именно неверно; кнопка языка; первый Tab и видимая рамка фокуса; все страницы админки открываются без ошибок скриптов и консоли (в том числе блокировок CSP); обзор показывает «Data as of» и график p95.
### Не проверено
- Сценарии написаны без запуска (в моей среде нет стека для e2e): адреса страниц админки и селекторы взяты из соседних тестов, но возможны расхождения; сообщение об ошибке укажет, какое именно.

## [0.1.422] — 2026-11-25
### Added
- `scripts/typecheck-baseline.json`: база замечаний по типам, записанная на машине пользователя (1147 замечаний в 36 модулях); `npm run typecheck` теперь не даёт числу расти по модулям.
### Не проверено
- На моей машине типизатор видит 0 замечаний (другое окружение), поэтому рост я здесь проверить не могу — проверка работает у пользователя на Windows.

## [0.1.421] — 2026-11-25
### Fixed
- `.ods`: имена диапазонов (`names`) теперь в записи Excel (`S!$B$2:$B$3`), а не в записи ODF (`$S.$B$2:.$B$3`); функция `odsRef`.
- `.ods`: даты в свойствах книги (`created`, `modified`) без указания пояса читались как местное время сервера, и результат зависел от `TZ`. Теперь без пояса это UTC, как и у дат в ячейках.
- Доступность (первый запуск axe у пользователя): имя кнопки языка теперь начинается с видимого текста («RU: Switch to English»), WCAG 2.5.3; цвет акцента светлой темы `#2f6fdd` → `#2a63c4` (контраст ссылок на фоне страницы был 4,33:1, стало 5,2:1). Тесты на оба пункта.
### Проверено на настоящем LibreOffice 24.2
- Файл нашего писателя (скрытый лист, список в колонке, проверка целого числа, имя диапазона, свойства, ячейка `=cmd`) открывается в LibreOffice; сохранённые им `.ods`, `.xls` и повторный `.xlsx` читаются нашим читателем с теми же значениями. Проверки ввода и имена читаются из xlsx (и из xlsx, пересохранённого LibreOffice). Для `.xls` дополнения по-прежнему недоступны (EXTRAS_NOT_AVAILABLE), для `.ods` проверки ввода не читаются (EXTRAS_PARTIAL) — это известные границы.
### Не проверено
- Настоящий Microsoft Excel и файлы 1С по-прежнему не пробовались. Второй тест axe (страницы администрирования) не запускался: тесты идут по очереди, и первый упал. Нужен повторный `npm run test:e2e`.

## [0.1.420] — 2026-11-25
### Added
- Тест `security-invariants`: в маршрутах примера (workshop) и шаблона каждый POST/PUT/PATCH, читающий `req.body`, обязан идти через `validateBody` (аудит блока C; нарушений сейчас нет).
### Changed
- Карта регуляторов (руководство, раздел 12): добавлены статьи 152-ФЗ — ст. 19 (меры защиты) у идентификации, доступа и регистрации событий; ст. 14, 18.1, 20, 21 у прав субъекта; ст. 18 ч. 5 и ст. 12 у локализации и трансграничной передачи.
### Не проверено
- Номера статей 152-ФЗ даны по моим знаниям и не сверены юристом с действующей редакцией. Новый тест для примера и шаблона в урезанной сборке не запускался (там нет папок examples/templates); логика проверена отдельным скриптом на полном репозитории.

## [0.1.419] — 2026-11-25
### Added
- Панель «Обзор» показывает, на какое время данные («Данные на 12:00 UTC · графики складываются по часам, последний час неполный»), чтобы цифры не принимали за живые.
### Проверено по чек-листу админки (уже было)
- `prefers-reduced-motion` учтён в теме; сигналы о лимитах и инцидентах несут текст (не только цвет), инциденты — ссылкой на причину.
### Не проверено
- Пункты «202 принято против выполнено» и «потеря фокуса» не менялись; нужен просмотр на реальных экранах.

## [0.1.418] — 2026-11-25
### Added
- Метрики задержки в виде перцентилей: `metrics.observeLatency`, `periodQuantiles`/`periodQuantilesAsync`, `quantileFromBuckets`, `LATENCY_BOUNDS_MS`. Middleware метрик теперь считает запросы по корзинам времени; в админке рядом со средним — график p95 (среднее прячет редкие долгие ответы).
- `traceContext()` (W3C Trace Context): читает/создаёт `traceparent`, ставит `req.trace`, отдаёт заголовок в ответе; `currentTrace()`, `outboundTraceHeaders()`; `safeFetch` сам добавляет `traceparent` в исходящие запросы; access-лог пишет `traceId`.
### Не проверено
- Перцентили — оценка по корзинам (точность до ширины корзины); на реальной нагрузке и PostgreSQL не гонялось. `traceContext()` не включён по умолчанию — подключается вручную после `requestId()`.

## [0.1.417] — 2026-11-25
### Added
- Модуль `outbox` (`createOutbox`, `webhookHandler`, `signWebhook`, `generateWebhookSecret`, `ensureOutboxTableAsync`): сообщение пишется в таблицу в одной транзакции с изменением (`enqueue(topic, payload, { tx, dedupeKey, delayMs })`), фоновая отправка с повторами и растущими паузами, «мёртвые» сообщения (`deadLetters`, `retry`), `stats`, `purgeFinished`, ограничение времени обработчика, подхват строки упавшего процесса. Доставка «хотя бы один раз», стабильный номер сообщения для дедупликации у получателя.
- Вебхук-обработчик с подписью Standard Webhooks; проверка исходящего адреса как у остального ядра.
- Стандартная задача `outbox-gc` (`registerStandardJobs(…, { outbox })`).
- Руководство по модулям: раздел «Надёжная отправка: outbox».
### Не проверено
- На PostgreSQL не запускалось. Подпись проверена по описанию схемы Standard Webhooks, но не против чужой реализации получателя. Решение писать своё записано в `dependencies-target.md`.

## [0.1.416] — 2026-11-25
### Added
- `http.createIdempotency({ db })`: заголовок `Idempotency-Key` для маршрутов, которые нельзя выполнять дважды. Повтор получает тот же ответ, обработчик не запускается; другое тело с тем же ключом — 422; параллельный повтор — 409 с `Retry-After`; ключ раздельный по пользователям, хранится сутки, зависший освобождается через минуту; ответы 5xx, потоковые и большие не сохраняются; хранилище — база приложения (таблица `idempotency_keys`, `asyncDb`), `ensureIdempotencyTableAsync` для PostgreSQL.
- `http.findRoutesWithoutObjectGuard(app, { allow, params })`: маршруты с `:id` в адресе, у которых нет проверки принадлежности записи (кандидаты на BOLA), для теста рядом с `findUnguardedRoutes`.
- Руководство: раздел про `Idempotency-Key` и поиск кандидатов на BOLA (`docs/guide/14-handbook.md`).
### Не проверено
- На PostgreSQL не запускалось (ожидаемое поведение `ON CONFLICT DO NOTHING` и числа `BIGINT` в виде строк учтено, но не проверено). Нагрузочной проверки гонки двух процессов нет: защита опирается на уникальный ключ таблицы.
- Решение писать своё, а не брать пакет, записано в `dependencies-target.md`.

## [0.1.415] — 2026-11-25
### Added
- Писатель xlsx (`buildWorkbook`, `buildWorkbookStream`): `hidden` у листа и столбца; `validations` (проверка ввода по столбцу: целое, число, длина текста, дата; операторы между/не между/равно/больше и т. д.; сообщение об ошибке); `names` (именованные диапазоны и постоянные); свойства `subject`, `keywords`, `description`, `lastModifiedBy`. Всё читается обратно через `extras`. Проверки заранее: имя не как адрес ячейки и без повторов, лист в ссылке есть в книге, `max` не меньше `min`, хотя бы один лист виден.
### Не проверено
- Результат открывался только нашей читалкой, не настоящим Excel и LibreOffice. Особенно стоит посмотреть: сообщение об ошибке проверки ввода, именованные диапазоны, скрытый лист. Примечания и картинки не записываются (нужны дополнительные части файла).

## [0.1.414] — 2026-11-25
### Added
- Режим ячеек (`cells: true`) работает во всех читалках: `readXlsb`, `readXls`, `readOds` и `readSpreadsheet`. Запись ячейки та же, что для `.xlsx`; формула: в `.ods` текстом (OpenFormula, `formulaSyntax: 'openformula'`), в бинарных форматах признаком `hasFormula` (они хранят формулы токенами). У ячейки с формулой в любом формате есть `hasFormula: true`. Экспортирована `plainCell` для читалок своего формата.
- `extras: true` для `.ods`: гиперссылки (внутри и вне файла, `unsafe` для не-веб адресов), примечания с автором, именованные диапазоны и выражения, свойства книги (`meta.xml`). `readSpreadsheet` предупреждает `EXTRAS_PARTIAL` (что `.ods` не даёт: проверки данных, макет, объекты) или `EXTRAS_NOT_AVAILABLE` (xlsb, xls).
- Таблица «что даёт каждый формат» в `docs/guide/02-modules.md`.
### Changed
- Предупреждение `CELLS_NOT_AVAILABLE` больше не выдаётся (режим ячеек есть везде).
### Не проверено
- Проверено на файлах, собранных в тестах, не на настоящих файлах Excel, LibreOffice и 1С. Номер строки повторённых строк `.ods` считается по порядку в файле. Формат числа ячейки `.ods` не читается (он в стилях).

## [0.1.413] — 2026-11-24
### Added
- Читалка xlsx, `extras: true`: у листа `layout` (ширина и скрытость столбцов, закреплённые области, автофильтр, занятый диапазон, цвет вкладки, сетка, есть ли рисунки); у книги `objects` (число картинок, диаграмм, листов рисунков — по списку частей файла, без их открытия).
- `styles: true` вместе с `cells: true`: у записи ячейки `style` (жирный, курсив, подчёркивание, зачёркнутый, цвет текста, сплошная заливка, шрифт и размер, если не как в первом шрифте книги).
### Не проверено
- Проверено на файлах из тестов, не на настоящем Excel. Цвета темы и индексные отдаются как «theme:N» и «indexed:N» без перевода в RGB. Форматирование отдельных слов внутри ячейки и условное форматирование не читаются.

## [0.1.412] — 2026-11-24
### Added
- Читалка xlsx: `extras: true` (`readWorkbook`, `readSpreadsheet`). У листа: `hyperlinks` (цель или место внутри книги; внешние адреса только перечисляются, не `http(s)/mailto/tel/ftp` помечены `unsafe`), `comments` (примечания с автором), `validations` (проверки данных: значения выпадающего списка или диапазон, границы чисел). У книги: `names` (именованные диапазоны, область листа, скрытые, служебные) и `properties` (название, автор, даты, программа, организация). Для xlsb/xls/ods — предупреждение `EXTRAS_NOT_AVAILABLE` (будет в 0.1.413).
- Руководство по модулям: раздел про `extras`; в `open-work.md` отмечены сделанные X1–X5 и X10.
### Не проверено
- Проверено на файлах, собранных в тестах; не на файлах из настоящего Excel и LibreOffice (у них бывают расширения, например правила проверки в `extLst`, они не читаются). Свойства книги из `docProps` не открывались на файлах с нестандартными пространствами имён.

## [0.1.411] — 2026-11-24
### Added
- Тесты по свойствам (fast-check) для csv, xlsx и числовых форматов: `packages/core/test/property.test.js`; без установленной библиотеки пропускаются. Описание — `docs/guide/11-development.md`.
- Документация: режим ячеек xlsx и чтение CSV (`docs/guide/02-modules.md`).
### Fixed
- CSV: текст вида `'=1` (апостроф перед формулой) после записи с защитой и чтения с `unescapeFormulae` превращался в `=1`; теперь возвращается как был. `escapeFormula` добавляет ещё один апостроф в таком случае.
### Не проверено
- Проверено владельцем на Windows (Node 26): с настоящим fast-check 4.11 тесты по свойствам проходят (7 из 7), весь набор — 1957 пройдено, 3 пропущено (PostgreSQL и права файлов).
- `fast-check ^4.11.0` добавлен в devDependencies корня; lock-файл создан npm у владельца.

## [0.1.410] — 2026-11-24
### Added
- Читалка xlsx: режим ячеек `readWorkbook(buf, { cells: true })` (и `readSpreadsheet`). У листа появляется `cells`: адрес, строка, столбец, тип (`string/number/boolean/date/error/blank`), значение, текст формулы, общая формула (`sharedFormula`), формула массива, код формата числа, текст ошибки. `rows` не меняется. Для xlsb/xls/ods — предупреждение `CELLS_NOT_AVAILABLE` (будет в 0.1.413).
- CSV: разделитель определяется по первым 30 строкам (а не по одной), добавлен `|`, учитывается строка `sep=;`; старая кодировка определяется среди windows-1251, cp866, koi8-r (раньше всегда windows-1251; явный `fallbackEncoding` работает как раньше). Результат `parseCsv` получил `warnings`: `ENCODING_GUESSED`, `DELIMITER_GUESSED`, `SEP_HINT_USED`, `RAGGED_ROWS`.
### Changed
- `parseCsv` без явного `fallbackEncoding` больше не подставляет windows-1251 вслепую.
### Не проверено
- Определение кодировки проверено на русском тексте в 1251 и 866; на реальных выгрузках 1С и koi8-r не проверялось. Режим ячеек проверен на файлах, собранных в тестах, не на настоящем Excel.

## [0.1.409] — 2026-11-24
### Added
- `modules.createModuleRegistry().registerConfigured(entries, available)`: ключ конфигурации `modules: [{ name, enabled, options }]` теперь действует (раньше принимался, но ничего не делал). `enabled: false` пропускает запись; имя без фабрики и повтор имени — ошибки.
- Руководство «Как включать и выключать модули» (`docs/guide/02-modules.md`): карта «модуль → по умолчанию → как включить → как выключить».
### Changed
- Документация: устаревшие документы (находки аудита, пробелы, аудит Excel/CSV, IT Assets, исторический roadmap) перенесены в `docs/archive/`; «Шаблон приложения» и «Шаблоны» объединены; обновлены «Целевые зависимости»; добавлен `docs/internal/open-work.md` (что не завершено); из Unreleased убраны завершённые пункты.
- `package-lock.json` заменён файлом, сгенерированным npm у владельца (отличается только порядком ключей).
### Не проверено
- Таблица умолчаний в руководстве по модулям составлена по схеме конфигурации; сверьте с `config show` на реальном приложении.

## [0.1.408] — 2026-11-24
### Added
- Проверка доступности axe-core в браузерных тестах примера (`examples/workshop/e2e/a11y-axe.e2e.js`): публичные страницы в светлой и тёмной теме и основные страницы админки, правила WCAG 2.0/2.1/2.2 уровней A и AA. Пакет `@axe-core/playwright` намеренно не записан в `package.json` (чтобы не менять lock-файл): ставится на время запуска `npm install --no-save @axe-core/playwright`, без него тесты пропускаются.
### Не проверено
- Тест не запускался: в песочнице нет Playwright и доступа к npm; первый прогон может найти замечания (контраст, ARIA), которых проверка разметки не видит. Пришли вывод.

## [0.1.407] — 2026-11-24
### Added
- Читалка PDF для модуля `documents` — отдельным пакетом `@das-forge/documents-pdf` (поверх unpdf, выбор владельца; необязательная зависимость пакета, в ядре новых зависимостей нет). Ядро получило точку подключения: `readDocument(buffer, { readers: { pdf } })`, `isPdf(buffer)`, код `PDF_READER_MISSING`; `readDocumentIsolated` принимает `readerModules: { pdf: '<модуль>' }` и загружает читалку внутри своего потока. Те же правила, что у остальных читалок: шифрование и скрипты — отказ, ссылки не открываются, вложения перечисляются, скрытый текст (слой распознавания у сканов) и скан без текста отмечаются предупреждениями, лимиты страниц и символов.
- `scripts/version.mjs` выпускает новый пакет вместе с ядром; пакет добавлен в `package-lock.json` вручную (без запроса к реестру).
### Не проверено
- Читалка проверена только на подставной библиотеке (15 тестов); с настоящим unpdf/PDF.js не запускалась: нужно на машине с сетью `npm install unpdf` и прогнать на нескольких реальных PDF (текстовый, скан, защищённый паролем, с вложением, со скриптом). Запись пакета в `package-lock.json` сделана вручную: после `npm install` lock-файл может измениться — пришли его. Пакет пока не публикуется (`release.yml` публикует только ядро). Node 22.

## [0.1.406] — 2026-11-24
### Added
- `docs/internal/gost-r-56939-mapping.md`: таблица соответствия 25 процессов ГОСТ Р 56939—2024 тому, что есть в репозитории (есть / частично / нет), с перечнем недостающих регламентов и артефактов. Составлена по полному тексту стандарта; ссылки на номера процессов в справочнике сверены.
### Не проверено
- Это сопоставление, а не аудит; статусы определены по содержимому репозитория без внешней проверки; применимость стандарта определяет юрист/аудитор.

## [0.1.405] — 2026-11-24
### Added
- Шаблон «Политика поддержки и обновлений безопасности» (`docs/templates/support-policy.md`): срок поддержки версий, таблица версий, сроки исправления, оповещение об обновлениях. Предложение 2 из карты регуляторов закрыто для владельцев приложений; срок поддержки самого ядра по-прежнему решает владелец ядра.
### Не проверено
- Юристом не сверено: 5 лет и 10 лет по CRA даны как ориентиры из памяти, номера статей не приводятся; документ только заготовка.

## [0.1.404] — 2026-11-24
### Added
- Проверка разметки админки на доступность охватывает также разделы почты, задач и блокировок (безопасность). Замечаний нет.
### Не проверено
- Рассылка и часть служебных страниц не охвачены; Node 22.

## [0.1.403] — 2026-11-24
### Added
- Проверка разметки админки на доступность охватывает ещё разделы: оповещения, резервные копии, журналы (приёмники), внешний вид. Замечаний нет.
### Не проверено
- Не охвачены разделы почты, рассылки, задач и безопасности/блокировок (нужны свои настройки); Node 22.

## [0.1.402] — 2026-11-23
### Added
- Проверка разметки на доступность теперь охватывает страницы админки (`test/a11y-admin.test.js`): обзор, аудит и его сводка, пользователи, инциденты, обслуживание, объявление, настройки, политики; ru/en.
### Fixed
- Админка, «Сводка аудита»: заголовки шли h1 → h3 (пропущен уровень) — теперь h2 с прежним видом.
- Админка, «Политики»: у полей редактирования текстов не было подписи для экранного диктора — добавлен `aria-label` с названием текста и языком.
### Не проверено
- Песочница, Node 22. Охвачены не все разделы админки (резервные копии, почта, оповещения, журналы, внешний вид и др. требуют своих настроек и в проверку пока не включены); контраст и работа с экранным диктором вручную не проверялись.

## [0.1.401] — 2026-11-23
### Added
- Проверка разметки на доступность теперь охватывает и страницы учётных записей: вход, принудительная смена пароля, восстановление и сброс пароля, регистрация и её подтверждение (ru/en). Замечаний нет.
### Не проверено
- Админка и страница «Мой аккаунт» (`renderAccountBody`) этой проверкой пока не охвачены; Node 22.

## [0.1.400] — 2026-11-23
### Added
- Проверка разметки на доступность (`test/support/a11y-lint.js`, `test/a11y-markup.test.js`): язык страницы, заголовок, один h1 и порядок заголовков, alt у картинок, подписи полей, имена у кнопок и ссылок, повторяющиеся id, запрет масштабирования. Собственная лёгкая проверка без зависимостей — это малая часть того, что находит axe; контраст, порядок фокуса и экранный диктор по-прежнему проверяются вручную. Прогоняется по всем публичным страницам политик и «О платформе» на двух языках.
### Fixed
- `/policy/license`: на странице было два заголовка первого уровня (часть платформы и текст владельца) — заголовки платформенной части сдвинуты на уровень ниже.
### Не проверено
- Песочница, Node 22; проверка разметки не заменяет axe и ручную проверку с экранным диктором; админка и страницы входа ею пока не проверяются.

## [0.1.399] — 2026-11-23
### Added
- Шаблон приложения (`templates/app`): подключена публичная страница «О платформе» (`/about`, со ссылками на лицензию и на сообщение об уязвимости из `security.securityTxt`); в тесты шаблона добавлена проверка `/about` и `/policy/accessibility`.
### Не проверено
- Песочница, Node 22; тесты шаблона прогнаны на копии ядра из сборки; страницы в браузере не смотрелись.

## [0.1.398] — 2026-11-23
### Added
- Публичная страница «Заявление о доступности» (`/policy/accessibility`) — четвёртый вид текста политик (ru/en, заглушка по умолчанию, редактируется в разделе «Политики», ссылка в нижней навигации политик). Старые SQLite-таблицы `policy_texts` с тремя видами перестраиваются один раз с сохранением строк. Заготовка для заполнения — `docs/templates/accessibility-statement.md`.
### Не проверено
- Песочница, Node 22; PostgreSQL (в DDL новый вид добавлен, расширение CHECK `policy_texts_kind_check` при старте написано, но на живом PostgreSQL не запускалось); страница в браузере не смотрелась.

## [0.1.397] — 2026-11-23
### Added
- Публичная страница «О платформе» (`/about`): раздел «Сообщить об уязвимости». Для приложения: контакты и ссылка на правила из `security.securityTxt` (`mountAboutPage({ security })`; только `mailto:`, `https://`, `tel:`, остальное отбрасывается и экранируется); для самой платформы: ссылка на закрытое сообщение в репозитории ядра на GitHub (`coreSecurityLink: false` убирает). Workshop передаёт настройку. Тест в `about.test.js`; гайд «Разработка».
### Не проверено
- Песочница, Node 22; страница в браузере не смотрелась. В шаблоне приложения (`templates/app`) страница «О платформе» не подключена вообще, поэтому там раздела нет. Страница «Заявление о доступности» не сделана: нужен четвёртый вид текста в политиках с перестройкой таблицы (SQLite и PostgreSQL).

## [0.1.396] — 2026-11-23
### Added
- Шаблоны документов для владельца приложения (предложение 5 из карты регуляторов), `docs/templates/`: регламент реагирования на инциденты (роли, шаги, сроки уведомлений по режимам журнала инцидентов), политика приёма сообщений об уязвимостях, заявление о доступности, описание «как пользоваться». Заготовки с полями `[…]`.
### Не проверено
- Юристом не сверены: сроки и названия органов даны как ориентиры. Только документы, код не менялся.

## [0.1.395] — 2026-11-23
### Changed
- Проверка копии (`backup verify`, плановая `createBackupVerifyJob`) теперь идёт так далеко, как проверка при восстановлении (предложение 3 из карты регуляторов): кроме целостности файла проверяются триггеры, представления и виртуальные таблицы (только обычный код) и цепочка журнала аудита с печатью. Копия, которую восстановление отклонило бы, больше не считается здоровой при плановой проверке. Тест `backup-verify-deep.test.js`.
### Не проверено
- Песочница, Node 22. Не сделана проверка «поднять приложение на копии и пройти doctor»: проверяется база, а не приложение целиком. Для приложений, у которых копия заведомо содержит свои триггеры, сверка с живой базой при плановой проверке не делается (живой базы там нет), проверяется только отсутствие посторонних виртуальных таблиц. Не Node 26, не PostgreSQL (копии только SQLite).

## [0.1.394] — 2026-11-23
### Added
- Журнал инцидентов: режимы уведомления (предложение 1 из карты регуляторов). Кроме персональных данных инцидент может подпадать под КИИ (значимый объект: 3 ч, прочие: 24 ч), NIS2 и CRA (24 ч, 72 ч, итоговый отчёт через 720 ч); третий срок «итоговый отчёт» с отметкой об отправке. Если режимов несколько, каждый срок считается по самому раннему. Часы настраиваются (`createIncidentRegister({ regimes })`, `INCIDENT_REGIMES`). Админка: флажки режимов, колонка и поле итогового отчёта; консоль: `privacy incident declare --regime kii,nis2`. Таблица `security_incidents` получает столбцы `final_notice_at` и `regimes` сама (старые строки с персональными данными считаются режимом `pd`). Тесты `incident-regimes.test.js`.
### Fixed
- Проверка типов на Windows: у `inspectStagedDatabase` описание возвращаемого значения было `{...}`, а функция асинхронная (`Promise<...>`).
### Не проверено
- Сроки взяты из текстов норм на 2026-11 и юристом не сверялись: приказ ФСБ № 282, NIS2 ст. 23, CRA ст. 14 (для уязвимости, которую уже используют, итоговый отчёт привязан к исправлению, а не к обнаружению: журнал этого не считает). Не проверено на PostgreSQL (столбцы добавляются общей функцией `addColumnIfMissingAsync`), страница админки в браузере не смотрелась, только тесты.

## [0.1.393] — 2026-11-23
### Fixed
- Остаток замечаний CodeQL: имена `__proto__`, `constructor`, `prototype` больше не попадают ключами в поля форм админки (`onlyStrings`), в разбор cookie политик, в переопределения из окружения (`config/env.js`, отказ с понятной ошибкой) и в названия пространств и языков `i18n` (`util/unsafe-key.js`); адрес живой ленты журнала в странице админки вставляется в `<script>` с экранированием «<» (`\u003c`), так что даже `</script>` в запросе не закроет тег. Тест в `codeql-hardening.test.js`.
### Разобрано без изменения кода (закрывать на GitHub)
- Пути в бэкапах (#20–23, #60, #61): путь даёт только оператор консолью или планировщик по шаблону имени. CSRF (#16, #17): своя `csrfProtection` стоит следом. Пароль в баннере (#67, #68): только в терминал, иначе файл с правами владельца. Хеши токенов и журнала (#58, #59, #69). Гонка файлов в `sqlite-adapter` (#50: уже `wx`), `docker-start` (#51: стартовый скрипт одного процесса), `password-dictionary` (#62, #63: путь вводит администратор; можно только узнать существует ли файл и похож ли он на список), `upload-storage` (#52: имя создаёт сервер, проверка границы каталога есть), вывод ошибки при запуске (#53). Тесты и скрипты (#1–#15, #33, #46–#49, #55, #70 и подобные).
### Не проверено
- Песочница, Node 22; живой проверки страницы журнала в браузере не было (изменено только экранирование адреса). Не Node 26, не Windows, не PostgreSQL.

## [0.1.392] — 2026-11-23
### Fixed
- Разбор замечаний CodeQL (настоящие): случайные символы временного пароля и кодов восстановления теперь берутся через `crypto.randomInt` без смещения по модулю (`auth/bootstrap.js`, `auth/user-admin.js`, `auth/recovery-codes.js`, консольная `user-admin`); `util/trim-slashes.js` вместо `replace(/\/+$/, '')` (квадратичное время на длинной череде «/»: `accounts`, `admin`, `cors`, `backup-remote`, проверка зависимостей); адрес почты длиннее 254 знаков отклоняется до проверки шаблоном; хвост IPv4 в `safe-fetch` ищется только в последних 15 знаках; проверка формы SVG (`checkSvgShape`) идёт по `indexOf`, а не одним шаблоном (на «<a<a<a…» без «>» шаблон был квадратичным). Тесты `codeql-hardening.test.js`.
- Нестабильный тест `totp-encryption.test.js`: порча последнего знака base64 иногда не меняла байты (в последнем знаке есть неиспользуемые биты); теперь портится первый знак шифртекста.
### Не проверено
- Остальные замечания CodeQL (около 60) не разобраны: большая часть, по названиям, тесты и скрипты или ложные срабатывания (хеши токенов и журнала названы «хешами паролей»). Пути в бэкапах, CSRF в `server.js`, «clear-text logging» баннера запуска ещё надо прочесть. Песочница, Node 22; Node 26, Windows, PostgreSQL не проверялись.

## [0.1.391] — 2026-11-23
### Added
- Читалки текстовых документов и презентаций `documents` (запрос владельца 2026-11-22): `readDocument` для `.docx`, `.pptx`, `.odt`, `.odp` (текст, заголовки, таблицы, заметки, свойства), `inspectDocument` (только что несёт файл), `readDocumentIsolated` (отдельный поток). Без новых зависимостей: yauzl и XML-сканер таблиц. Отказ для шифрования и макросов, предупреждения о внешних ссылках и встроенных объектах (по желанию отказ), скрытый текст Word не выдаётся, пределы размера. Подпуть `@das-forge/core/documents`. Тесты `documents.test.js`; описание в гайде «Модули».
### Fixed
- Образ Docker (проверка Trivy): из образа убраны npm и corepack (запуск приложения их не использует; встроенные в них `undici` и `brace-expansion` давали 6 находок) и `typescript` (инструмент разработки; его Go-бинарник давал 15 находок). Из-за образа CI-задача «Docker image (Trivy)» падала.
- Тест `audit-cron.test.js`: пробный JWT собирается при выполнении, а не лежит в исходнике (gitleaks в CI нашёл в нём «секрет»).
### Не проверено
- Образ не собирался (в песочнице нет Docker): после сборки проверьте, что контейнер запускается и `/health` отвечает. Песочница, Node 22; файлы собраны в тестах руками, а не настоящими Word, PowerPoint, LibreOffice. Возможные расхождения: таблицы в презентациях со слиянием ячеек, поля и сноски Word, текст в рамках и фигурах `.docx` (не читается), порядок слайдов берётся по номеру файла, а не по `presentation.xml`. PDF не сделан (нужна библиотека, ждёт решения). Не Node 26, не Windows.

## [0.1.390] — 2026-11-22
### Documented
- Остаток аудита S-03 закрыт решением, а не кодом: при блокировке имени новое устройство не пускается и через второй фактор (иначе пароль подсказывает подбору). Описано в гайде «Безопасность». Поиск по номеру запроса в админке уже есть (фильтр «запрос» в журнале).
### Не проверено
- Только документация; кнопка «Снять» названа по коду, живой проверки в этом выпуске не было; команды `user unlock` в CLI нет.

## [0.1.389] — 2026-11-22
### Changed
- Боевая CSP без `'unsafe-inline'` для элементов `<style>` (аудит S-14): нужен nonce запроса; страницы ошибок и политик (`error-pages`, `policy`) его ставят. Атрибуты `style="…"` по-прежнему разрешены (`style-src-attr`). Опция `securityHeaders({ allowInlineStyleElements: true })` возвращает старое поведение. Тест в `csp-report.test.js`; гайд «Безопасность» обновлён.
### Не проверено
- Песочница, Node 22. Живой обход Workshop в Chromium (30 страниц, вход администратором): нарушений CSP нет; страницы `/ui/realtime` и `/ui/notifications` в обход не вошли (зависание SSE). Приложения с собственными `<style>` без nonce сломаются без опции. Не Node 26, не Windows. Блокирующий режим для атрибутов стилей не включён (~250 встроенных `style="…"`).

## [0.1.388] — 2026-11-22
### Added
- Печать журнала аудита (аудит R-01): `audit.sealKey` / `audit.previousSealKeys` (`DAS_AUDIT_SEAL_KEY`), столбец `seal` в `audit_log` (добавляется сам). Каждая новая запись получает HMAC-SHA256 хеша ключом вне базы; `verifyChain` и `verifyChainAsync` проверяют печать (неверная печать или запись без печати после первой запечатанной = нарушение; записи до включения печати допустимы; без ключа проверка сообщает `unverifiedSeals`). Функции `audit.setSealKeys`, `audit.sealingActive`; ключ ставится в `buildContext` Workshop и шаблона (CLI тоже печатает). Диагностика: «Печать журнала аудита» (предупреждение, пока ключа нет). Тесты `audit-seal.test.js`; описание в гайде «Безопасность» и «Конфигурация».
### Не проверено
- Песочница, Node 22. Асинхронная запись (`logAsync`, PostgreSQL) и асинхронная проверка используют ту же логику и в тестах отдельно не прогонялись; живой запуск Workshop с ключом: вход записан с печатью, проверка с верным ключом проходит, с чужим даёт «печать не сходится». Если приложение запустить без ключа после включения печати, записи без печати будут считаться нарушением: ключ должен быть у всех процессов (сервер, консоль, задания). Не Node 26, не Windows, не PostgreSQL.

## [0.1.387] — 2026-11-22
### Changed
- Секреты TOTP в базе привязаны к своей строке (аудит R-03): формат `enc:v2:iv:tag:ct`, номер аутентификатора входит в аутентифицируемые данные AES-GCM; шифртекст, скопированный в строку другого пользователя, не открывается (вход по такому фактору не проходит). `sealSecret(plain, key, { id })`, `openSecret(stored, key, { id })`, `auth.isBoundSecret`. Старые `enc:v1:` и открытые значения читаются, а `sealExistingTotpSecrets` (синхронный и асинхронный) переводит их в `enc:v2:`. **Необратимо для старых версий:** ядро до 0.1.387 не читает `enc:v2:`, поэтому перед обновлением делайте копию базы.
### Added
- Диагностика: «Ключ шифрования TOTP» предупреждает (не только при профиле «интернет»), если второй фактор включён, а `auth.totpEncryptionKey` не задан. Шаблон приложения: `docker-compose.yml` получил секрет `totp_key` (`DAS_TOTP_KEY_FILE`).
- Тесты: `totp-encryption.test.js` (привязка к строке, перенос шифртекста, перевод v1 и открытых), `host-guard.test.js` (предупреждение о ключе).
### Не проверено
- Песочница, Node 22. Отдельный ключ остаётся необязательным для существующих установок (решение «вариант A»): только предупреждение; для новых установок обязательность закреплена в шаблоне compose, а ядро не отказывается стартовать без ключа. Живой вход с TOTP на обновлённой базе с `enc:v1:` не прогонялся (проверены функции и перевод). Не Node 26, не Windows, не PostgreSQL.

## [0.1.386] — 2026-11-22
### Added
- Восстановление проверяет копию до замены базы (аудит R-02), шаг «Schema check» (`scheduler/backup-inspect.js`): копия открывается только на чтение с `trusted_schema = OFF`; триггеры, представления и виртуальные таблицы сверяются с рабочей базой (новое или изменённое отклоняет восстановление, ничего не меняется; без рабочей базы отклоняются только виртуальные таблицы кроме FTS5); цепочка журнала аудита в копии должна сходиться (`verifyChain(db, { readOnly: true })` не изменяет базу). Обход: `allowBrokenAuditChain` / `backup restore --yes --allow-broken-audit-chain`. Подключено в Workshop и шаблоне. Тест `restore-schema-check.test.js`; в гайде эксплуатации описан порядок проверки.
### Не проверено
- Песочница, Node 22. Проверка срабатывает при восстановлении через `restoreBackup` (тесты); живой запуск `backup restore` из консоли не прогонялся. Якорь цепочки, хранимый вне базы, при восстановлении не сверяется (приложение его не передаёт); восстановление на другую версию схемы с триггерами, добавленными позднейшей миграцией, не проверялось. Не Node 26, не Windows, не PostgreSQL.

## [0.1.385] — 2026-11-22
### Fixed
- Редакция журнала (аудит S-05): кроме имён ключей (`sid`, `sessionId`, `session_id`, `pwd`, `pin`, `credit_card`, `card_number`, `cvv`, `cvc`, `iban`, `jwt`, `bearer`) секреты скрываются и внутри текстовых значений: `Bearer …`/`Basic …`, JWT, `token=…`, `password: …`, `sid=…`. Новая функция `redactText`; ключи `ping`, `mapping`, `author` не трогаются. Длинные тексты (больше 8000 знаков) обрезаются. Тесты в `audit-cron.test.js`.
### Не проверено
- Песочница, Node 22. Шаблоны секретов в тексте не полны: нестандартный формат (например, пароль в свободной фразе «мой пароль такой-то») не распознаётся; в гайде это сказано.

## [0.1.384] — 2026-11-22
### Fixed
- Фильтр исходящих запросов (аудит S-04): IPv6-обёртки IPv4 (`::ffff:` в обеих записях, `::a.b.c.d`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`) проверяются как вложенный IPv4; в «всегда запрещённые» добавлены `198.18.0.0/15`, `192.0.0.0/24`, `100.100.100.200`, `fec0::/10`, `64:ff9b:1::/48`.
- CSV (аудит S-06): текст, который таблица прочтёт как формулу, ловится и после ведущих пробелов и невидимых символов (`\u200b`…), и в полноширинной записи (`＝ ＋ － ＠`); экранирование и обратное снятие апострофа согласованы.
- Восстановление из резервной копии (аудит S-07): `isSafeEntryName` отклоняет `:` (потоки NTFS), имена устройств Windows (`CON`, `NUL`, `COM1`… с расширением и без) и имена, заканчивающиеся точкой или пробелом.
- Тесты: `safe-fetch`, `csv`, новый `backup-entry-names.test.js`.
### Не проверено
- Песочница, Node 22. Исполняет ли Excel формулу после пробела или невидимого символа, не проверялось (экранирование с запасом безвредно: текст получает ведущий апостроф). Настоящий разбор адресов DNS-ответами и запись на Windows не проверялись, только функции.

## [0.1.383] — 2026-11-22
### Changed
- SSE закрыт по умолчанию (аудит S-18): без `authorize` поток открывается только вошедшему пользователю (раньше любому). Новые значения `authorize: 'any-authenticated'` и `'public'` (анонимные клиенты, только явным выбором). `maxClientsPerKey` по умолчанию 5 (было 0, без предела): один пользователь не займёт все 1000 потоков. **Несовместимость:** обработчик без `authorize`, который раньше обслуживал анонимов, теперь отвечает 403: укажите `authorize: 'public'`. Workshop называет `'any-authenticated'` явно.
- Тесты, где поток открывали без пользователя, получили `authorize: 'public'`; новые проверки в `sse-authz.test.js`.
### Не проверено
- Песочница, Node 22. Живая проверка: анонимный запрос к `/events/assets` → 401, вошедший получил пять потоков, шестой → 429; браузер (EventSource) не проверялся. Фильтрация событий по организации или роли не добавлена: события несут только тип и номер, права на данные проверяются при их загрузке.

## [0.1.382] — 2026-11-22
### Fixed
- Блокировки входа переживают перезапуск (аудит S-02, найдено живым тестом): сохранение счётчиков при остановке (`closeLockouts`) нигде не вызывалось, и неудачи последней секунды терялись. Workshop и шаблон теперь вызывают его в `onShutdown` (`createApp` возвращает `closeLockouts`). Живая проверка: 5 неверных паролей → 429, немедленный перезапуск → верный пароль всё ещё 429.
- Устаревший комментарий «всё состояние в памяти процесса» в `accounts` заменён описанием хранилища.
### Changed
- Вход со знакомого устройства (аудит S-03): блокировка «по имени со всех адресов» не останавливает браузер, чей cookie устройства известен этому пользователю; блокировки пары «имя + адрес» и адреса действуют, пароль проверяется. Новая функция `auth.isKnownDeviceAsync` (только чтение). Тест `login-known-device.test.js` (функция проверки cookie).
### Не проверено
- Песочница, Node 22. Обход блокировки по имени знакомым устройством живьём не проверен: при `trustProxy: false` нельзя подделать адреса клиентов, и до блокировки по имени срабатывает блокировка адреса; проверена только функция распознавания устройства. Не Node 26, не Windows, не PostgreSQL.

## [0.1.381] — 2026-11-22
### Added
- Второй фактор: настройка `auth.totp.requiredRoles` (минимум разработчика, по умолчанию пусто: ничего не навязывается). Правило обязательности теперь складывается из трёх источников через ИЛИ: функция `mfaRequiredForRole` в коде, эта настройка, переключатели администратора. Опция `mfaFixedRole` у `createAdmin`: роль, заданную разработчиком, администратор не может снять ни кнопкой (строка «Задано разработчиком»), ни прямым запросом (`msg=bad`). Подключено в Workshop и шаблоне. Тесты: `password-policy-admin`, `config-strict`. В гайде: раздел «Второй фактор: кто чем управляет», строка в таблице конфигурации (аудит S-15).
### Не проверено
- Песочница, Node 22. Вход пользователя, роль которого указана только в `requiredRoles`, живьём не проверялся (проверены схема, панель и отказ на снятие; `mfaNeededFor` читает ту же настройку, что и существующие переключатели). Блокировки входа в памяти и вход со знакомого устройства (S-02, S-03) этой версией не затронуты.

## [0.1.380] — 2026-11-22
### Added
- Проверка заголовка `Host` (аудит S-08): `http.hostGuard`, `http.hostPolicyFromConfig`, `http.normalizeHost`. Чужое имя получает `421` и страницу ошибки. Настройка `server.hostCheck`: `auto` (по умолчанию: проверка включается сама, когда задано имя в `server.allowedHosts` или `email.baseUrl`, иначе только предупреждает), `enforce`, `warn`, `off`. Подключено в Workshop и шаблоне после `errorResponder`; чужое имя пишется в журнал аудита как `security.host_rejected` (не чаще раза в минуту на имя).
- Переменные окружения `DAS_ALLOWED_HOSTS` (через запятую) и `DAS_HOST_CHECK`.
- Строка «Проверка имени сайта» в категории «Защита» диагностики (на русском тоже).
- Раздел «Проверка имени сайта» в гайде эксплуатации, строки в таблицах конфигурации и «если что-то не так». Тест `host-guard.test.js` (7 проверок).
### Changed
- `maturity-audit.md` больше не утверждает, что `allowedHosts` защищает приложение: раньше он работал только у слушателя редиректа.
### Не проверено
- Песочница, Node 22: ядро 1846 тестов, Workshop 134, шаблон 15; живая проверка в Workshop: без имён чужой Host → 200 (warn), с `DAS_ALLOWED_HOSTS` чужой → 421, свой → 200. Не Node 26, не Windows, не Docker (проверка состояния по `127.0.0.1` разрешена по коду), не за реальным обратным прокси с `X-Forwarded-Host`, не e2e Playwright. Тест на переменные окружения не написан.

## [0.1.379] — 2026-11-22
### Changed
- Страницы `/login` и `/forgot-password` отдаются с `Cache-Control: no-store` (опция `noStore` у `pageRoute`), чтобы форма с одноразовым полем не оседала в кэше браузера или прокси (аудит S-11).
- Workshop и шаблон приложения: `csrfProtection({ strictPaths: ['/login'] })` — вход без Origin, Sec-Fetch-Site и Referer отклоняется (аудит S-09). Побочный эффект: вход скриптом или curl без заголовка Origin теперь получает 403.
### Added
- Тест `accounts.test.js`: заголовок `no-store` на странице входа.
### Не проверено
- Песочница, Node 22: ядро 1839 тестов, workshop 134, шаблон 15 зелёные; живая проверка: GET /login — no-store, POST без Origin — 403, с Origin проходит CSRF. Не Node 26, не Windows, не e2e Playwright на этой версии.

## [0.1.378] — 2026-11-22
### Changed
- Читалки недоверенных файлов вынесены в рабочие потоки общего пула (продолжение 0.1.377): перекодирование изображений и HEIC, проверка архивов (`checkZipSafety`, `verifyZipData`), разбор CSV. `acceptUpload` и `validateUpload` используют изолированные версии сами; сырой файл остаётся в потоке, возвращается только проверенный результат. Таймаут 30 с, память до 1 ГБ на поток, пустая среда, очередь 16 (переполнение изображений — `IMAGE_BUSY`, 503, как раньше). Свой `reencode` в `acceptUpload` по-прежнему можно передать.
### Added
- `files.reencodeImageIsolated`, `checkZipSafetyIsolated`, `verifyZipDataIsolated`, `parseCsvIsolated`, `configureFileWorkers`, `closeWorkers`. Тест `files-isolated.test.js`: те же результаты, что у простых функций; бомба в пикселях, битый файл и лимиты CSV отклоняются, сервер продолжает работать.
### Не проверено
- Песочница, Node 22, твои зависимости (ядро 1839 тестов зелёные, workshop 134); не Node 26, не Windows, не PostgreSQL. Живая загрузка PNG-бомб 16000×16000 и 40000×40000 в Workshop отклонена; обычный PNG принят.
- Нативные библиотеки (`sharp`, `libheif`) в потоке работают, но предел памяти потока считает только кучу JavaScript, не нативную память `sharp`: защита от бомб держится на `maxInputPixels` и таймауте. HEIC живым файлом не проверялся.
- Читатели XLSX/XLS/ODS из `files` не вызываются, их по-прежнему изолирует `readSpreadsheetIsolated`, который вызывает приложение; DOCX в ядре только строится (`buildDocx`), чтения нет.

## [0.1.377] — 2026-11-22
### Fixed
- **Один SVG замораживал сервер (аудит S-01).** Очистка шла синхронно в главном потоке, время росло квадратично (30 000 вложенных `<g>` — больше минуты). Теперь `validateUpload` и загрузка файлов используют `sanitizeSvgIsolated`: проверка размера и формы за один линейный проход (вложенность до 64, до 5000 элементов, до 10 000 атрибутов), затем DOMPurify поверх jsdom в рабочем потоке из пула (2 потока, очередь 16, таймаут 20 с, память 256 МБ, пустая среда). Зависший поток останавливается и заменяется, переполнение очереди — отказ сразу.
### Added
- `files.createWorkerPool` — общий пул изолированных потоков для читалок недоверенных файлов (таймаут, лимит памяти, пустая среда, потолок очереди); `files.sanitizeSvgIsolated`, `closeSvgPool`, `checkSvgShape`.
### Changed
- Предел размера SVG по умолчанию 256 КиБ (был 1 МиБ); задаётся `svgMaxBytes`. Синхронный `sanitizeSvg` оставлен, помечен как блокирующий.
### Не проверено
- Песочница: Node 22, твои зависимости; не Node 26, не Windows. Живая атака на Workshop: 30 000 вложенных тегов, 40 000 атрибутов, 120 000 плоских элементов отклонены за 10–30 мс, 8 «тяжёлых, но допустимых» загрузок прошли, сервер отвечал за 7 мс. Но «тяжёлый, но укладывающийся в лимиты» SVG, который держит поток почти до таймаута, отдельно не строился.
- Другие читалки (изображения, HEIC, DOCX, архивы, XLSX-потоки, CSV) в воркеры пока не вынесены, кроме XLSX (уже было).

## [0.1.376] — 2026-11-22
### Fixed
- **Утечка через `total` в списках сущностей (аудит S-17).** Человек, состоящий в нескольких организациях с разными правами, мог по `total` подбирать значения полей в организации, где у него нет права `read` (`q=…`, `filter[x]=…`). Запрос списка теперь сам ограничен организациями с правом чтения (`readableTenants`, параметр `onlyTenants` у `store.list`, который только сужает); API и страницы используют его. Тест `entities-read-scope.test.js` (без правки падает 2 из 4).
- Проверка лицензий (S-12): `deps licenses` читает и старое поле `licenses` (`busboy`, `streamsearch`, `ssh2` и др.), шаг CI больше не падает на пакетах без поля `license`.
- Тест шаблона `/me` (S-13): ложное срабатывание на поле `mustChangePassword`; проверяются ключи и значения секретов, а не подстрока.
### Changed
- Временный пароль первого администратора: в консоль печатается только в интерактивном терминале (`DAS_BOOTSTRAP_PRINT=true` печатает всегда, `false` никогда); файл `first-run-admin.txt` удаляется сам после смены пароля (`auth.watchBootstrapCredentials`, проверка при запуске и раз в 30 секунд). Workshop и шаблон подключены.
### Не проверено
- Всё в песочнице (Node 22, настоящие зависимости твоей сборки). Не проверено на PostgreSQL и в браузере; удаление файла на Windows (права, занятый файл) не пробовалось.
- Стирание строки с паролем из терминала через 5 минут не сделано: консольную строку нельзя забрать обратно, поэтому в журналы и службы пароль теперь не печатается совсем.
- S-11 (`no-store` на `/login`), S-09 (`strictPaths`), S-08 (`Host`), S-01 (SVG) не тронуты.

## [0.1.375] — 2026-11-21
### Changed
- Справочник разработчика (`docs/guide/14-handbook.md`): таблица документов разбита по регионам (РФ, ЕС и Великобритания, США, международные), добавлены CRA, NIS2, DORA, EAA, ePrivacy, BSI, NIST SP 800-63-4 и другие; раздел 12 стал картой требований РФ, ЕС и США со статусом «есть / частично / нет» и колонкой «кто закрывает» (ядро, приложение, администратор, владелец); перечислены предложенные доработки.
- В `docs/internal/` добавлен сравнительный анализ требований РФ, ЕС и США (владелец, 2026-11-11).
### Не проверено
- Номера редакций и сроки по документам ЕС и США (кроме отмеченных в анализе как проверенные) даны по сведениям анализа и памяти; перед использованием в договоре сверять с первоисточником.
- Колонка «В ядре» составлена по коду и документам; соответствие требованиям она не доказывает.

## [0.1.374] — 2026-11-21
### Added
- Страницы ошибок: блок «Что можно сделать» (шаги под ситуацию: бан, лимит запросов, устаревшая форма/CSRF, нет входа, нет прав, не найдено, ошибка сервера, сервис недоступен), код запроса и сбор диагностики **с согласием**: данные показываются целиком, их можно скопировать или скачать файлом, страница ничего не отправляет сама. Пользователь пишет администратору на указанный адрес сам. Новый модуль `src/http/error-help.js`.
- Бан: отдельный текст «Доступ ограничен» (не «нет прав») и минимальная диагностика (код, код запроса, время; без пути и браузера).
- Лимит запросов (429): страница показывает, через сколько повторить (`Retry-After`).
- Админка → «Оформление»: поле «Почта поддержки» (`supportEmail` в настройках оформления); `branding.supportEmailOf(db)`; опция `supportEmail: (req) => string` у `errorResponder`, `notFoundHandler`, `errorPageHandler` и `maintenance.middleware`. Workshop подключён.
### Не проверено
- Только в песочнице (Node 22, Chromium из Playwright): страница 404 открыта, диагностика собрана и скачана. Страницы бана, 429, CSRF и 500 проверены тестами на разметку, но не глазами в браузере; в других браузерах сохранение файла не пробовалось.
- Письмо администратору не отправляется страницей: проверять нечего, но и нет проверки, что адрес достижим.

## [0.1.373] — 2026-11-21
### Fixed
- Устойчивость слоя сущностей по результатам атак на настоящем Express 5:
  унаследованные имена ключей (`__proto__`, `constructor`) больше не ломают
  проверку; огромный номер страницы ограничен; NUL в поиске `q` убирается;
  `readFilter` сам разбирает `filter[x]` независимо от парсера Express;
  `fields`/`cases` дескриптора без прототипа; контракт заголовка страниц
  (простой текст, экранирует приложение). Тест `entities-hardening.test.js`.
### Не проверено
- Атаки шли на Node 22 в песочнице, не на Node 26 и не на настоящем
  PostgreSQL. Не охвачены: SSRF при exposure=internet, XSS/CSRF админских
  форм, перечисление пользователей через сброс пароля и регистрацию.
- Низкий риск: вход принимает запросы без заголовка Origin.

## [0.1.372] — 2026-11-21
### Added
- **Проверка ввода сущности в двух местах — намеренно** (решение владельца): перед `entity.validate` слой доступа (`createEntityStore`: `create`, `update`) прогоняет ввод через строгую схему Zod, построенную из того же дескриптора (`zodSchemaOf(z, entity, 'create'|'update')`, `zodIssuesToErrors`). Ворота отсекают неизвестные поля, неверные типы, огромные строки и числа до хуков, транзакции и базы; потом работает полная проверка дескриптора. Нужны обе. Обычная ошибка показывается сразу с находками обоих слоёв; «злоупотребление» (слишком длинное, неизвестное поле) отклоняется воротами без дальнейшего разбора. Помечено в коде (`VALIDATION IS IN TWO PLACES ON PURPOSE`), в ADR-0012 и в руководстве.
- Тест `entities-zod.test.js` (6 проверок): ворота режут вредный ввод, не доходя до дескриптора (5 МБ строка, 10 000 лишних ключей), оба слоя вместе, виды, и «ворота никогда не строже дескриптора» на 2000 случайных входах (проверено на настоящем Zod v4 из песочницы).
### Fixed
- Поле, колонка которого совпадает с зарезервированным словом SQL (например `order`, `on`, `group`), теперь отвергается при описании сущности с понятным сообщением; раньше создание таблицы падало ошибкой SQL (нашёл новый тест).
### Не проверено
- Работа с Zod 4.6.x из вашего `node_modules` (в песочнице использовался Zod v4 из пакета 3.25, подпуть `zod/v4`); прошу прогнать `npm test`.
- Стоимость ворот под настоящей нагрузкой не измерялась (замерено только, что отклонение вредных тел занимает доли секунды).

## [0.1.371] — 2026-11-21
### Added
- Описания сущности для внешнего мира, из дескриптора (ADR-0012, D1; `@das-forge/core/entities`): `jsonSchemaOf(entity, 'record' | 'create' | 'update')` (JSON Schema 2020-12; секрет только на запись, виды через `if/then`, закрытый набор полей), `typeScriptOf(entities)` (текст `.d.ts`: `<Имя>` и `<Имя>Input`, у видов — объединение по виду), `openApiOf(entities, { title, version, basePath, security, securitySchemes })` (OpenAPI 3.1 для маршрутов `mountEntityApi`: список, запись, создание, изменение, удаление, восстановление, коды ошибок). Чистые функции без зависимостей. Тест `entities-schema.test.js` (4 проверки); сгенерированные типы дополнительно проверены настоящим `tsc --strict` (в том числе, что у роутера без `ip` — ошибка типов).
- Решение: схема строится самим кодом, а не Zod: правила проверки живут в дескрипторе, и вторая копия в Zod могла бы разойтись с ним. Zod-схему можно добавить, если понадобится.
### Fixed
- Предупреждение линтера `no-useless-assignment` в `about/index.js`.
### Не проверено
- JSON Schema и OpenAPI не прогонялись через настоящий валидатор (ajv, Redocly): проверялась только форма и тесты.
- Страницы документации API (Swagger UI) нет; команда `das` для выдачи схем не добавлена.

## [0.1.370] — 2026-11-21
### Added
- Изменения таблиц из описания сущности (ADR-0012, B3): `planEntitySync(db, entities)` сравнивает описание с базой и составляет план (ничего не меняет), `applyEntitySync(db, plan)` выполняет его одной транзакцией (`@das-forge/core/entities`). Только добавляет: новую таблицу, новую колонку, новый индекс; ничего не удаляет и не переписывает. Предупреждения: `column_not_in_descriptor` (лишняя колонка остаётся), `required_added_nullable` (обязательное поле добавлено в таблицу с данными — колонка создаётся без `NOT NULL`, заполнить и ужесточить вручную), `type_differs` (другой тип колонки, не меняется). Работает на SQLite и PostgreSQL.
- `entity.columns()` — список колонок таблицы по описанию; `ddl()` теперь строится из него.
- Тесты `entities-migrate.test.js` (SQLite) и `db-postgres/test/entities-migrate.test.js` (PostgreSQL, пропускается без настройки): по 5 проверок.
### Не проверено
- Нет команды в `das` для плана и применения (пока вызов из кода), нет учёта применённых планов и переименования колонок и полей.
- Переход существующих таблиц IT Assets на описания не делался.

## [0.1.369] — 2026-11-20
### Added
- Страницы сущности из описания (ADR-0012, B2, часть 2): `mountEntityPages(app, { entity, store, getScope, render, basePath, csrfField, readForm })` (`@das-forge/core/entities`): список с поиском и постраничным выводом («Развернуть» как в админке), форма создания, форма изменения (версия в скрытом поле), удаление и восстановление, показ удалённых. Поля по типам (деньги вводятся в основных единицах, флажок, список значений, секрет — поле пароля, пустой секрет при изменении не трогается); у вариантов показываются поля выбранного вида. Ошибки проверки выводятся у поля, введённое сохраняется; всё экранируется. Рамку страницы (`render`), вход и CSRF даёт приложение. Тест `entities-pages.test.js` (6 проверок, заглушка вместо Express).
- `entities/pages.js` добавлен в список файлов, читающих тело запроса (проверка `security-invariants`).
### Не проверено
- Вид страниц в браузере и настоящий Express (разбор формы: имя поля с `[]` не используется; повтор имени флажка приходит массивом, это учтено).
- Нет: поля `file` в форме, подтверждение удаления, переключатель организации, выбор значения `ref` из списка (пока ввод идентификатора), перевод подписей полей (берётся `label` поля, иначе имя).

## [0.1.368] — 2026-11-20
### Fixed
- Дубль ключа `system.backup_verify` в каталоге аудита (ошибка линтера и `tsc`): оставлена одна запись.
- Тест `security-invariants`: `entities/routes.js` добавлен в список файлов, которым разрешено читать `req.body` (тело проверяет описание сущности).
- Админка, «Словарь паролей»: результат проверки пароля и сообщение о добавлении были всплывающей плашкой (`adm-toast`, закреплена внизу экрана) и закрывали кнопку; теперь это обычный блок на странице. Кнопки «Подключить», «Добавить», «Проверить» выровнены по полю (у подписи убран нижний отступ). «Не больше» → «не больше».
- Страница «О платформе»: показывает логотип DAS-Forge (у платформы) и блок бренда приложения; в Workshop `brand` теперь передан. `brand` принимает строку (HTML блока) или `{ theme, html }`.
- Убраны неиспользуемые `q` (entities) и `THEME_TOKENS` (theme-data).
### Не проверено
- Вид страниц в браузере: проверено только по HTML и тестам; прошу открыть `/about` и «Парольная политика → Словарь».

## [0.1.367] — 2026-11-20
### Added
- JSON-интерфейс сущности из описания (ADR-0012, B2): `mountEntityApi(app, { entity, store, basePath, getScope })` (`@das-forge/core/entities`): список, одна запись, создание, изменение (версия в `If-Match` или `_version`), удаление, восстановление. Право из `entity.permissions` проверяется в организации записи; чужая организация выглядит как 404; ошибки: 400 организация не выбрана, 401, 403, 409 конфликт версии или уникальности, 422 проверка ввода. Тест `entities-routes.test.js` (3 проверки, заглушка вместо Express).
### Не проверено
- Работа на настоящем Express 5: в нём разбор запроса по умолчанию «простой», поэтому `?filter[status]=x` придёт строкой-ключом, а не объектом, пока приложение не включит расширенный разбор (`query parser`). Нужно проверить и, возможно, принимать плоский вид.
- Страниц (HTML) и OpenAPI из описания ещё нет; CSRF и вход остаются на приложении.

## [0.1.366] — 2026-11-20
### Added
- Мультиарендность, слой данных (ADR-0012): `@das-forge/core/tenancy` — `createTenancy(db)`: организации (`createTenant`, `renameTenant`, `setTenantActive`), группы доступа (`createGroup`, `setGroupTenants`, `setGroupMembers`, `setGroupRole`, `deleteGroup`) и `resolveScope({ userId, platformAdmin, activeTenantId, permissionsOfRole })`. Человек может состоять в нескольких группах и работать в нескольких организациях; администратор платформы видит все активные. Область (`scope`) — замороженный объект с меткой, подделать обычным объектом нельзя.
- Слой доступа к сущностям `createEntityStore(db, entity)` (`@das-forge/core/entities`): `list` (страницы до 200, фильтр только по `filterable`, поиск `LIKE` с экранированием только по `searchable`, сортировка только по `sortable`), `get`, `create`, `update` (оптимистичная блокировка по `version`, слияние полей варианта в `attrs`), `remove` (мягкое или настоящее удаление), `restore`, `ensureTable`; хуки до/после в одной транзакции. Условие по организации добавляет сам слой; запись чужой организации — «не найдена». Обычный объект вместо области отвергается.
- Тесты `tenancy-store.test.js` (SQLite) и `db-postgres/test/tenancy-store.test.js` (PostgreSQL, пропускается без настройки): по 23 проверки.
### Changed
- Записи 0.1.359–0.1.365 (A2 хранение счётчиков блокировок, A1 профили `lan`/`internet`, E3 «храповик» типов, ADR-0012 и разбор IT Assets, дескриптор сущности часть 1) отдельно в этот файл не вносились; см. раздел «Безопасность» и «Сущности» в `docs/guide`.
### Не проверено
- Настоящий `npm test` и `npm run test:e2e` пользователя для версий 0.1.337–0.1.366; здесь прогонялось на заглушках и на PostgreSQL 16.
- Не сделано: PostgreSQL RLS как второй рубеж, `tenant_id` в журнале аудита, файлы и настройки по организациям, переключатель организации в интерфейсе, шифрование поля `secret` при записи.
- Трактовка «организация определяется отдельной группой доступа» не подтверждена владельцем.

## [0.1.358] — 2026-11-19
### Added
- Счётчик синхронных вызовов БД (ADR-0010, E1): `npm run sync-db` (по модулям), `npm run sync-db:check` («храповик» по файлам против `scripts/sync-db-baseline.json`: рост числа или новый файл с вызовами — ошибка), `--update` после удаления вызовов. Тот же контроль — тест `sync-db-ratchet.test.js` в `npm test`. Исходное число: 432 вызова в 55 файлах (приёмники `db`, `tx`, `database`).
### Не проверено
- Счёт по регулярному выражению, не по разбору кода: вызов через другую переменную не виден. Для «храповика» важна граница, не точное число.
- Прогон настоящего PostgreSQL в CI (E1) не настраивался.

## [0.1.357] — 2026-11-19
### Added
- Тема и тексты как данные (D2): `ui.mountThemeData` (`/ui/theme.css` с токенами `--das-*`, `/ui/i18n/<язык>.json`, адреса по хешу `immutable`, `ETag`/304), `ui.checkThemeContrast`/`contrastRatio` (WCAG 2.2; светлая и тёмная — AA, высококонтрастная — AAA). Цвета тем не менялись: все пары уже проходили.
### Не проверено
- Реальный Express (в тесте поддельное приложение с `get`/`set`/`send`/`status`), загрузка файлов браузером, работа за прокси с кэшем. Маршруты ядро само не монтирует: приложение вызывает `mountThemeData`.

## [0.1.356] — 2026-11-19
### Added
- Формат копий DASBAK2: параметры scrypt (по умолчанию N=2^17, r=8, p=1) в заголовке, заголовок целиком в AAD; DASBAK1 читается по-прежнему; границы параметров из чужого файла (защита от исчерпания памяти).
- `createBackupVerifyJob`: проверка свежей копии каждого локального/смонтированного приёмника (расшифровка во временную папку, архив, `integrity_check`); ошибка при повреждении, неверном ключе, пустой папке. Запись аудита `system.backup_verify` в каталоге.
- `doctor`: «Стойкость ключа копий» (фраза короче 20 символов или подбираемая).
### Не проверено
- Тесты, которые создают настоящие копии (`backup-encryption`, `backup-verify-job` — три интеграционных теста): в песочнице нет `yauzl`/`yazl`, прогон на твоей машине обязателен. Проверено в песочнице: DASBAK1/2, заголовок, логика задачи на подставном проверяющем.
- Время scrypt на целевом оборудовании (здесь около 0,5 с; цель — не более 1 с).
- Регистрация задачи в расписании приложения и запись аудита из `onResult` ядро не делает сама.

## [0.1.355] — 2026-11-19
### Added
- `secret generate`: случайный секрет (`generateSecret`), проверка слабых секретов (`checkSecretStrength`): doctor предупреждает о подбираемом `auth.sessionSecret`; при `server.exposure: 'internet'` ошибка, если нет отдельного `auth.totpEncryptionKey`.
- `safeFetch` (`http/safe-fetch.js`): исходящие запросы проверяют адрес соединения (все ответы DNS, соединение с проверенным адресом, без перенаправлений, лимит размера). Конфигурация `server.outbound.allowPrivate/allowHosts`; для `internet` приватные сети запрещены по умолчанию. Потребители: приёмники журналов, оповещения, проверка реестра и версии Node.
### Не проверено
- Реальный `npm test` (zod/vitest/Express), реальный TLS-запрос через `safeFetch` к внешнему узлу, поведение за корпоративным прокси (`safeFetch` не читает переменные прокси, как и `fetch`).
- Приложение должно повторно проверить, что его получатели оповещений во внутренней сети есть в `outbound.allowHosts`, если включён `internet`.

## [0.1.354] — 2026-11-19
### Changed
- Руководство, «Проверка новой версии»: установочные скрипты `argon2`, `ssh2`, `cpu-features` уже разрешены в `package.json`, ручное одобрение нужно только если npm всё же об этом скажет. «Конфигурация» сверена со схемой: расхождений нет.

### Не проверено
- Чтение собранных страниц глазами.

## [0.1.353] — 2026-11-19
### Changed
- Руководство, «Справочник»: короче вступление без служебных пояснений; «Принципы, которые не обсуждаются» → «Принципы»; «Требования заказчика» → «Требования российских регуляторов» (заказчика у проекта нет); во втором факторе в чек-листе указано, что решает приложение.

### Не проверено
- Чтение собранных страниц глазами; содержательная сверка редакций стандартов не проводилась.

## [0.1.352] — 2026-11-19
### Changed
- Руководство: «Эксплуатация» только про эксплуатацию. Разделы о безопасности репозитория, подготовке репозитория к публикации и выпуске релиза перенесены в «Разработку ядра»; «Как обновить приложение» вошло в «Обновление»; ffmpeg перенесён ближе к концу; убран повтор в нумерации шагов.

### Не проверено
- Чтение собранных страниц глазами; построчная вычитка остальной части «Эксплуатации».

## [0.1.351] — 2026-11-19
### Fixed
- Тест `admin-listener` ждал `server.admin` равным `{}`, а с 0.1.341 схема отдаёт `{ allowedNets: [] }`: тест приведён к фактическому умолчанию.

### Не проверено
- Прогон на настоящем zod (в песочнице схема подменена); `npm test` у тебя.

## [0.1.350] — 2026-11-19
### Changed
- Руководство, «Модули»: раздел перечитан до конца; единые разделители между модулями; в таблицу вспомогательных функций добавлены `ipInNets`, `parseCidr`, `cidrHit`, `sessionWatchScript`, `MIN_WARN_MS`.

### Не проверено
- Чтение собранных страниц глазами.

## [0.1.349] — 2026-11-19
### Changed
- Руководство, «Модули»: раздел `xlsx` разбит на подразделы (запись, чтение, импорт строк, пределы) вместо сплошного потока абзацев; убрано противоречие в таблице форматов (гиперссылки и условное форматирование); выровнены разделители между модулями. Просмотрено построчно до `logs`.

### Не проверено
- Чтение собранных страниц глазами; остаток раздела (от `modules` до вспомогательных функций).

## [0.1.348] — 2026-11-19
### Changed
- Руководство, «Модули»: в сводную таблицу добавлены `notifications`, `about`, `media`; вступление раздела `database` говорит об обоих драйверах. Разделы от `config` до `realtime` перечитаны построчно.

### Не проверено
- Построчный просмотр оставшихся разделов (после `realtime`).

## [0.1.347] — 2026-11-18
### Changed
- Руководство, «Модули»: актуальные строки про `database` (PostgreSQL), баны сетей, `adminNets`, предупреждение об окончании сессии и маршруты `/session/*`.

### Не проверено
- Чтение глазами; остальные части раздела «Модули» ещё не просмотрены построчно.

## [0.1.346] — 2026-11-18
### Changed
- Руководство, «Администрирование»: опция `sessionWarnMs`, рекомендация про `server.admin.allowedNets`, пояснение, что «Почта» — журнал доставки без текстов писем.

### Не проверено
- Чтение глазами.

## [0.1.345] — 2026-11-18
### Changed
- Руководство, «Безопасность»: добавлена карта защит («от чего — чем — где настраивать»); раздел про баны и LDAP очищен от пометок аудита, исправлено устаревшее утверждение про сети IPv6.

### Не проверено
- Чтение глазами; `npm test` у тебя.

## [0.1.344] — 2026-11-18
### Changed
- Внутренние материалы (отчёты аудитов, сверки, правила разработки, исторический roadmap, пул зависимостей, замеры) перенесены из `docs/` в `docs/internal/` с оглавлением; на виду остаются `docs/guide/` (руководство) и `docs/adr/`. Ссылки в README, CONTRIBUTING, CLAUDE.md, шаблоне PR, руководстве и сборке документации обновлены.

### Не проверено
- Ссылки на собранных страницах `docs/pages` в браузере; `npm test` у тебя.

## [0.1.343] — 2026-11-18
### Changed
- Документация: README — перечень возможностей и состава репозитория вместо длинного вступления; убраны следы разбора («это решение принято при разборе», «что решил владелец», служебная оговорка про среду разработки); раздел про PostgreSQL в руководстве актуален (`createDatabase`, `db copy`); описаны `admin.allowedNets` и необязательный второй фактор.

### Не проверено
- Ссылки между страницами `docs/pages` после пересборки (`npm run docs` прошёл), чтение глазами: нужен твой просмотр.

## [0.1.342] — 2026-11-18
### Added
- Профиль экспозиции (A13/A14): `server.exposure: 'lan' | 'internet'` (по умолчанию `lan`). При `internet` `doctor` даёт ошибки
  «Выход в интернет: TLS / админка / регистрация»: самоподписанный сертификат, прокси без `trustProxy` (автобан забанил бы сам прокси),
  админка без `admin.allowedNets` и `admin.port`, регистрация без подтверждения почты.

### Не проверено
- Что профиль меняет умолчания (порог автобана, ловушки, регистрация): пока он только ужесточает `doctor`, умолчания не трогает; проверка «весь трафик с одного адреса» не сделана (нужны данные о запросах). `npm test` у тебя.

## [0.1.341] — 2026-11-18
### Added
- Админка только из заданных сетей (A8): `server.admin.allowedNets` (CIDR IPv4/IPv6 или одиночные адреса), `http.adminNets({ nets })`,
  `security.ipInNets()`. Из других адресов админка отвечает 404; неверная запись — ошибка при старте. Подключено в мастерской.

### Не проверено
- Работа на настоящем Express за прокси (нужен верный `trust proxy`); защита от самоблокировки при смене списка через интерфейс
  не нужна: список задаётся только в конфигурации. `npm test` у тебя.

## [0.1.340] — 2026-11-18
### Changed
- `prefers-reduced-motion: reduce`: анимации и переходы сокращаются до нуля везде (раньше только диалог и кнопки), включая графики и страницы приложений (B5).

### Не проверено
- Вид в живом браузере с включённым «уменьшить движение»; `npm test` у тебя.

## [0.1.339] — 2026-11-18
### Changed
- Общий CSS: `scrollbar-gutter: stable` (страница не прыгает), плавная прокрутка только без `prefers-reduced-motion`,
  `scroll-padding-top` под липкую шапку, блокировка прокрутки страницы под окном, единые правила картинок
  (`--adm-img-ratio`, `--adm-img-fit`, `--adm-img-position`; специфичность минимальная, логотипы не затронуты) (B1–B3, C4).
- Диалоги `admDialog`: `aria-labelledby`/`aria-describedby`, Tab и Shift+Tab не выходят из окна, Esc по-прежнему закрывает (C1, C3).

### Не проверено
- Вид и поведение в живых браузерах (прыжок страницы, фокус, скринридер); `npm test` у тебя.

## [0.1.338] — 2026-11-18
### Added
- Предупреждение об окончании сессии (WCAG 2.2.1, F3): за `auth.sessionWarnMs` (по умолчанию 2 мин, 0 — выкл., не меньше 20 с)
  страница показывает окно «Сессия скоро закончится» с кнопкой «Продолжить». Сервер: `GET /session/status`, `POST /session/extend`
  (не более `auth.sessionMaxExtensions`, не меньше 10, каждое продление в аудите `auth.session_extend`). В админке включено;
  `createAdmin({ sessionWarnMs })`, `renderAppShell({ sessionWarnMs })`, `sessionWatchScript()`.

### Не проверено
- Работа окна в живом браузере (таймеры, фокус, скринридер) и настоящий express-session: в песочнице проверены только скрипт, оболочка страницы и обработчики на подставной сессии.

## [0.1.337] — 2026-11-18
### Changed
- Мастерская больше не заставляет администратора включать второй фактор: политика включается `DAS_REQUIRE_ADMIN_2FA=1`
  (в ядре принуждение и раньше было опцией `mfaRequiredForRole`). Без неё `doctor` предупреждает, что у администраторов нет аутентификатора.
- Тест кодов восстановления учитывает `<code translate="no">`.

### Не проверено
- `npm test`, `npm run test:e2e` у тебя. Ключи FIDO/WebAuthn не реализованы (план — после 0.2.0), проверить физически нечем.

## [0.1.336] — 2026-11-18
### Changed
- Опасные подтверждения (`admDialog.confirm` с `danger`, окно удаления/обезличивания пользователя): фокус сразу на «Отмена»,
  а не на кнопке подтверждения (G3).

### Не проверено
- Поведение фокуса в живом браузере и со скринридером; `npm test` у тебя.

## [0.1.335] — 2026-11-18
### Added
- Баны целых сетей: `bans.ban({ kind: 'ip', value: '10.0.0.0/24' })` (IPv4 и IPv6, и в синхронном, и в асинхронном
  `createBans`; админка и `ban add` тоже). Проверка использует встроенный `node:net` `BlockList`; список активных сетей
  кешируется на `cacheMs`, адреса-одиночки проверяются как раньше.

### Не проверено
- Работа на настоящем PostgreSQL (в песочнице проверена только SQLite) и `npm test` у тебя.

## [0.1.334] — 2026-11-18
### Fixed
- Тесты: страница кодов восстановления (`<code translate="no">`) и локальный стенд мастерской — вход администратора
  теперь сам подтверждает аутентификатор (политика «админу нужен второй фактор»).

### Не проверено
- Прогон на твоей стороне: `npm test`, `npm run test:e2e`.

## [0.1.333] — 2026-11-18
### Added
- `doctor`, категория «Защита»: проверка «PostgreSQL TLS» при `database.driver: postgres`. Предупреждает, когда база на другом хосте, а соединение не зашифровано (нет `database.ssl: true` и `sslmode=require/verify-ca/verify-full` в строке подключения); не предупреждает для сокета и loopback; сообщает, если переменная со строкой подключения (`env:ИМЯ`) не задана. Строка подключения и пароль в отчёт не попадают. Русский перевод, тесты (`health-hardening`, `health-localize`); параметр `env` у `hardeningChecks` (по умолчанию `process.env`).
### Не проверено
- Проверка не запускалась с настоящим `doctor` приложения, только на самой функции; настоящие vitest, ESLint, tsc не запускались.
- Рекомендация `ssl: true` включает проверку сертификата сервера; для сертификата от собственного центра понадобится его добавить в доверенные (переменная `NODE_EXTRA_CA_CERTS`).

## [0.1.332] — 2026-11-18
Разбор первого настоящего запуска у вас (npm install, lint, typecheck, test, e2e на Windows, версия 0.1.331) и правки по нему.
### Fixed
- **Страница «Аккаунт» при обязательном втором факторе** (из-за этого «Администрирование» казалось нерабочим): администратор без подключённого аутентификатора по замыслу видит только страницу аккаунта, но пояснение стояло внутри скрытой вкладки, а открывалась вкладка «Смена пароля»; со стороны выглядело как циклическое перенаправление `/admin` → `/ui/account`. Теперь пояснение показывается над вкладками, сразу открывается вкладка «Двухфакторная аутентификация» (адрес перенаправления `…?msg=mfa#mfa`). Тест `accounts-pages`. Описание первого входа добавлено в `examples/workshop/README.md`.
- `db copy` не было в каталоге справки CLI (`cli/help.js`): падали два теста `cli-help`; запись добавлена (моя ошибка в 0.1.331).
- Тесты, устаревшие после прежних изменений: `email` (в списке сценариев нет `mfaRequired`), `password-policy` (примеры `abcdefghij` и `12345` лежат в словаре распространённых паролей и получают ещё и `COMMON`: взяты другие примеры), `branding-async` (у подставного описания производителя не было `getLogo`), `security-invariants` (`child_process` допущен в одном проверенном месте: `media/probe.js`, `execFile` по абсолютному пути, без оболочки, с таймаутом, ограничением вывода и урезанной средой).
- Мастерская, тесты: `routes.test.js` (17 падений) и SSE-проверка в `server.smoke.test.js` ждали полного доступа у администратора без второго фактора. Теперь вход администратора в тесте подтверждает аутентификатор и берёт свежую сессию, которую ядро выдаёт при этом; тесты самой регистрации фактора (`LAST_REQUIRED_FACTOR`, `mustEnrollMfa`) делают шаги вручную; SSE проверяется под оператором. Браузерные тесты (`e2e`, `DAS_E2E=1`) входят администратором без QR-кода: в этом режиме второй фактор не требуется (тем же переключателем уже снимается лимит запросов). Никогда не задавайте `DAS_E2E` вне тестов.
- `@das-forge/db-postgres`: добавлена зависимость разработки `vitest` (`vitest` не находился при `npm test` в этом пакете); в `src/index.js` комментарий `@ts-ignore` у необязательного `import('pg')` (typecheck падал, пока `pg` не установлен).
- Четыре предупреждения линтера (неиспользуемые импорты и переменные) убраны.
- Зависимости: взяты безопасные обновления без смены мажорных версий, которые подтянул `npm audit fix` на вашей машине: `eslint` 10.15.0, `minimatch` 11.0.9 (закрывает уязвимость minimatch), `@eslint/config-array` 0.23.6, `brace-expansion` 5.0.13, `@types/estree` 1.0.10. `vitest` остаётся `^5.1.0`: `npm audit fix --force` ставил `vitest` 3.1.4 (понижение, старее и с известными уязвимостями), так делать не нужно.
### Added
- Атрибуты форм (раздел G файла предложений): у полей логина, имени пользователя, адреса и значения бана `autocapitalize="off"`, `spellcheck="false"`, `autocorrect="off"`; у пароля и кодов `enterkeyhint="go"`; у полей поиска `enterkeyhint="search"`; значение бана и технические значения `<code>` в админке `translate="no"` (кроме страницы кодов восстановления); общее правило `[hidden]{display:none!important}` в базовых стилях. Тест `form-attributes.test.js`.
### Не проверено
- В моей среде нет настоящих Express и zod, поэтому правки мастерской (`routes.test.js`, `server.smoke.test.js`, `e2e`) я не запускал целиком: они написаны по тексту ваших отчётов и по коду ядра; проверка за вашим `npm test` и `npm run test:e2e`.
- Нужно ли `esbuild` и разрешение установочных скриптов: при `vitest` 5.1 `esbuild` в дереве нет; после чистой установки сообщение про блокировку скриптов должно исчезнуть.
- Оставшиеся 5 «высоких» замечаний `npm audit` (`picomatch` и цепочка `fdir`/`tinyglobby`/`vite`/`vitest`) относятся к инструментам разработки и не имеют исправленной версии; `npm audit fix --force` их не лечит.
- `pg` в зависимости не добавлен (приложения подключают его сами); тесты PostgreSQL с настоящим `pg` по-прежнему ждут `npm install -D pg --workspace=@das-forge/db-postgres`.
- Атрибуты форм на реальных телефонах не проверялись.

## [0.1.331] — 2026-11-17
### Added
- `copyDatabaseAsync(sqliteDb, target, { tables, skip, dryRun, batchSize, createMissing, onProgress })` (`database`): перенос всех таблиц из SQLite в другую базу (PostgreSQL). Сначала проверка без записи (целевые таблицы должны быть пустыми и содержать нужные колонки), затем копирование по таблицам в одной транзакции каждая, родительские таблицы раньше дочерних (по внешним ключам), двоичные данные, перенос счётчиков идентификаторов за скопированные значения, сверка числа строк. Недостающие таблицы создаются по определению источника. Не копируются полнотекстовые индексы и триггеры — отчёт говорит об этом.
- Команда `db copy --to ИМЯ_ПЕРЕМЕННОЙ [--dry-run] [--tables a,b] [--skip a,b] [--json]`; строка подключения берётся из переменной окружения и в аргументах не передаётся.
- Инструкция по переносу в `packages/db-postgres/README.md`.
- Тесты: `packages/db-postgres/test/copy.test.js` (пользователи, цепочка аудита после переноса, таблица с внешним ключом и двоичными данными на 1200 строк, продолжение счётчиков, отказ при непустой цели или нехватке колонки, пробный запуск), тест команды в `cli-operational.test.js`.
### Fixed
- Слой диалектов: колонка с именем `blob` превращалась в `bytea` (в определении и в запросах); теперь `BLOB` заменяется только как тип в `CREATE`/`ALTER`, после имени колонки.
### Не проверено
- Перенос шёл через мой тонкий клиент протокола на PostgreSQL 16 и базу в памяти; настоящий `pg` и большая промышленная база не проверялись; скорость на миллионах строк не измерялась.
- Команда `db copy` проверена только на ошибках ввода (нет `--to`, переменная не задана); полный проход идёт тестом библиотеки.
- В тесте передачи двоичных данных я доработал свой тестовый клиент (`mini-pg.js`); настоящий `pg` отправляет `Buffer` как `bytea` сам.
- В `cli-operational.test.js` три теста бэкапов падают в моём окружении и до изменений (проверено на старой копии).
- Настоящие vitest, ESLint, tsc не запускались.

## [0.1.330] — 2026-11-17
### Added
- Тест `packages/db-postgres/test/admin-forms.test.js`: формы панели администратора (POST) на живом PostgreSQL 16 — создание, отключение и включение пользователя, блокировка и снятие блокировки, настройки и сброс автобана по IP, объявление инцидента, заглушение и возврат оповещения. Проверяется и результат в базе (пользователь, число блокировок, запись об инциденте), и журнал аудита с целой цепочкой.
### Не проверено
- Остальные формы (смена роли и профиля, сброс пароля и MFA, удаление, квитирование оповещения, правка инцидента, политика документов, отзыв сессии, рассылка, расписания, настройки внешнего вида) на PostgreSQL не запускались.
- Формы вызывались подставными `req`/`res`, без настоящего Express, без CSRF и без браузера.
- Как раньше: настоящий `pg`, vitest, ESLint, tsc не запускались. Код ядра в этом выпуске не менялся.

## [0.1.329] — 2026-11-17
### Added
- Тест `packages/db-postgres/test/admin.test.js`: все страницы панели администратора без форм (обзор, поиск, аудит и его выгрузки CSV/JSON, сводка, живая лента, карточка события, безопасность, пользователи, неактивные, карточка пользователя, инциденты, оповещения) открываются на живом PostgreSQL 16 без ошибок и показывают данные из базы.
### Не проверено
- Маршруты с формами (POST: создание пользователя, блокировка, смена настроек) на PostgreSQL не запускались; страницы проверялись подставными `req`/`res`, без настоящего Express и без браузера.
- Как раньше: настоящий `pg` не запускался; настоящие vitest, ESLint, tsc не запускались. Код ядра в этом выпуске не менялся.

## [0.1.328] — 2026-11-17
### Added
- `createFtsIndexAsync(db, table, columns, opts)` и `tsEscape` (`database`): полнотекстовый поиск для обеих баз. На SQLite — прежний FTS5; на PostgreSQL — GIN-индекс по выражению `to_tsvector(config, колонки)` (без триггеров и второй копии текста, `config` — `simple` по умолчанию или `russian`). Результат того же вида, что у `createFtsIndex` (`searchSql`, `escapeQuery`, `rebuild`), плюс `searchAsync(текст, { limit, prefix, foldYo })`. Текст запроса очищается от операторов, поэтому поиск по `'; DROP …` или `a | b` безопасен.
- Тесты: `test/fts-async.test.js` (SQLite), `packages/db-postgres/test/fts.test.js` (PostgreSQL: слова, префиксы, несколько колонок, обновление и удаление строк, враждебный ввод, неверные аргументы).
### Не проверено
- Как раньше: PostgreSQL проверен через мой тонкий клиент протокола, настоящий `pg` не запускался; настоящие vitest, ESLint, tsc не запускались.
- Конфигурация `russian` (стемминг) на PostgreSQL не проверялась; ранжирование выдачи не сверялось с FTS5.
- В `uploads-fts.test.js` один тест падает в моём окружении и до изменений (проверено на старой копии).

## [0.1.327] — 2026-11-17
### Added
- Настройка `database.driver`: `node:sqlite` (по умолчанию) или `postgres`; для `postgres` обязательны `url` (ссылка `env:ИМЯ` на переменную со строкой подключения), необязательны `poolSize`, `ssl`, `statementTimeoutMs`.
- `createDatabase(config.database, { rootDir, env })` (`database`): открывает SQLite-файл или подключает пакет `@das-forge/db-postgres` (загружается только при `driver: postgres`).
- Тест `database-factory.test.js`; раздел `database` в `docs/guide/03-configuration.md`.
### Не проверено
- Схема конфигурации (`.refine` на обязательный `url`, `.prefault({})`) не запускалась с настоящим zod: в моём окружении zod заменён заглушкой, поэтому тест схемы и `config-strict` там падают (так же, как до изменения).
- Подключение через настоящий пакет `pg` не запускалось; мастерская по-прежнему только на SQLite.
- Настоящие vitest, ESLint, tsc не запускались.

## [0.1.326] — 2026-11-17
### Added
- Тест `packages/db-postgres/test/more.test.js`: баны пользователя и адреса (сессии пользователя завершаются, автобан после трёх неудач, цепочка аудита цела), асинхронное хранилище сессий express-session (`set/get/touch/destroy/length`, просроченная и отозванная сессия), карточка пользователя и список неактивных, сводка аудита (в т. ч. по дням) и проверки базы в `doctor` — всё выполнено на живом PostgreSQL 16.
- Из `admin` экспортируются `lastActivityByUser(Async)`, `inactiveUsers(Async)`, `userCard(Async)`.
### Не проверено
- Как в 0.1.325: проверка шла через мой тонкий клиент протокола, настоящий пакет `pg` не запускался; нужен ваш прогон с `DAS_TEST_POSTGRES_URL`.
- Страницы панели администратора и Express-маршруты на PostgreSQL не запускались; полнотекстовый поиск (FTS5) пока только для SQLite.
- Настоящие vitest, ESLint, tsc не запускались.

## [0.1.325] — 2026-11-17
### Added
- Новый пакет `@das-forge/db-postgres` (ADR-0010): драйвер PostgreSQL. `createPostgresDatabase({ connectionString | pool })` даёт ядру асинхронную базу (`get/all/run/exec/transaction`) поверх пула `pg`: запросы переводит слой диалектов, `run()` возвращает `lastInsertRowid` (через `RETURNING id`), нарушения ограничений получают текст SQLite (`UNIQUE constraint failed: …`), `BIGINT` приходит числом, транзакции идут по одному соединению (вложенные — точки сохранения), режимы `immediate`/`exclusive` берут `pg_advisory_xact_lock` (замена единственному писателю SQLite), `snapshotToAsync` делает `pg_dump` (проверка — `pg_restore --list`), `ping()`, `close()`. `pg` — необязательная peer-зависимость.
- `isAsyncOnly(db)` (`database`): конструкторы `createNotifications`, `createAlerts`, `createEmailQueue`, `createPolicy`, `createBans`, `createDbLastRunStore` не трогают базу синхронно, если она только асинхронная.
- `tableExistsAsync` (для обоих диалектов); схема аудита и пользователей для PostgreSQL: триггер «только добавление» на `audit_log` (функция plpgsql) и остальные таблицы через слой диалектов.
- Экспорт `@das-forge/core/notifications`; из `scheduler` экспортируются `createDbLastRunStore` и `ensureSchedulerStateTableAsync`.
- Тесты `packages/db-postgres/test` (драйвер, модули ядра на PostgreSQL, миграции): выполняются при заданной переменной `DAS_TEST_POSTGRES_URL`, иначе пропускаются; `scripts/version.mjs` ведёт версию драйвера вместе с ядром; запись пакета добавлена в `package-lock.json` вручную (`npm install` нормализует).
### Changed
- Слой диалектов: `INTEGER` → `BIGINT` для PostgreSQL (в ядре в `INTEGER` лежат миллисекунды и счётчики, а в PostgreSQL он 32-битный), автонумерация — `BIGINT GENERATED BY DEFAULT AS IDENTITY`.
- `ensureAuditTableAsync` и `ensureAuthTablesAsync` больше не отказываются работать на PostgreSQL.
### Fixed
- Метрики: `ON CONFLICT … SET value = value + …` было неоднозначным для PostgreSQL; колонка названа по таблице.
### Не проверено
- Драйвер и модули ядра прошли настоящий PostgreSQL 16 в песочнице, но через мой тонкий клиент протокола (`test/support/mini-pg.js`), а не через настоящий пакет `pg`: поведение `pg` (разбор типов, `release(err)`, SSL) не проверено; нужен ваш запуск с `DAS_TEST_POSTGRES_URL`.
- Не покрыто PostgreSQL-тестами: сессии Express, баны, админка, учётные записи (кроме регистрации), расписания, FTS5 (поиск), `INSERT OR REPLACE`, `pg_dump`.
- Настоящие vitest, ESLint, tsc не запускались; типизация пакета `db-postgres` в `tsconfig.typecheck.json` не включена.

## [0.1.324] — 2026-11-17
### Added
- ADR-0010, слой диалектов (`database/dialect.js`, экспорт из `database`): `translate(sql, 'postgres')` меняет `?` на `$1, $2…` (кавычки и комментарии не трогает), `datetime('now')`, `INTEGER PRIMARY KEY AUTOINCREMENT`, `BLOB`, `INSERT OR IGNORE`; `splitStatements`, `countPlaceholders`, `findSqliteOnly` (что в запросе всё ещё только для SQLite: PRAGMA, INSERT OR REPLACE, FTS5, strftime/julianday, rowid, GLOB, VACUUM, COLLATE NOCASE). Для SQLite запрос не меняется.
- `columnsAsync` / `hasColumnAsync` (`database/helpers-async.js`): колонки таблицы для обоих диалектов (`PRAGMA table_info` или `information_schema`).
- `scripts/sqlite-only-report.mjs`: список запросов ядра, которым ещё нужен SQLite (на сегодня 64 в 17 файлах; почти все — синхронные близнецы, адаптер SQLite, копии и `VACUUM`).
- Тест `dialect` (7 сценариев).
### Changed
- Проверки колонок в async-версиях `alerts`, `audit`, `auth`, `email/queue`, мигратора и `addColumnIfMissingAsync` идут через `hasColumnAsync`/`columnsAsync` вместо `PRAGMA table_info`.
### Не проверено
- Ветка PostgreSQL (`information_schema`, `translate`) проверена только на тексте запросов, сервера PostgreSQL нет; драйвер `@das-forge/db-postgres` ещё не написан.
- Настоящие vitest, ESLint, tsc не запускались; полный прогон «до/после» не повторялся, запускались затронутые тесты (alerts, audit, auth, email-queue, cli, migrator, helpers, accounts-flow).
- Не переведено на диалекты: `INSERT OR REPLACE`, FTS5, `VACUUM`, `PRAGMA integrity_check`, создание таблиц при старте.

## [0.1.323] — 2026-11-16
### Added
- ADR-0010, CLI: `runMigrationsAsync` и `migrationStatusAsync` (мигратор работает через `asyncDb`: `up()` может быть асинхронным, таблица `schema_migrations` создаётся и для PostgreSQL, копия базы перед миграцией через `snapshotToAsync`/`snapshotTo`); общие проверки (изменённая применённая миграция, порядок, пропущенная контрольная сумма) вынесены в одну функцию для обоих запусков.
- `archiveBeforeAsync` и `archiveAndPurgeAsync` (архив аудита перед очисткой через `asyncDb`).
- Тест `cli-async` (4 сценария: порядок и откат миграций, отказ при правке применённой, копия перед миграцией, архив и очистка аудита).
### Changed
- Команды CLI ждут результат через `await` и работают с синхронными и асинхронными объектами: `migrate`, `migrate status`, `db status`, `db integrity` (для PostgreSQL выдаёт подсказку про `pg_amcheck`), `health`, `maintenance`, `announcement`, `sessions`, `mail`, `audit` (в т. ч. `audit purge`), `ban`, `user *`, `privacy *`, `tasks run`.
### Fixed
- `ensureAuthTablesAsync` повторно удалял сессии со «старым» идентификатором в базе, уже подготовленной синхронным кодом; теперь очистка выполняется один раз на базу и процесс (общий признак с синхронной версией).
### Не проверено
- Все CLI-тесты «до/после» в песочнице без расхождений (кроме тестов, которые падают так же из-за моих заглушек vitest); настоящие vitest, ESLint, tsc не запускались.
- Ветка PostgreSQL мигратора (`information_schema`, `to_char(now())`) не запускалась: нет сервера.
- Запросы мигратора и CLI пока с `?` и SQLite-командами; слой диалектов будет следующим шагом.

## [0.1.322] — 2026-11-16
### Added
- ADR-0010, панель администратора целиком работает через `await`: разделы аудита, безопасности, пользователей, парольной политики, инцидентов, реестра, рассылки, обслуживания, объявления, оформления, алертов, задач, почты, логов, «О системе» и страница обзора.
- `asyncView(obj)` (`src/util/async-view.js`): вызов `await view.name(...)` берёт `nameAsync`, если он есть, иначе обычный `name`; так панель работает и с синхронными, и с асинхронными объектами (ipBan, bans, incidents, alerts, maintenance, announcement, notifications, metrics, очередь почты, парольная политика).
- `summarizeAuditAsync` (сводка аудита); общий SQL и чистые функции в `audit/summary.js`.
- Тесты `async-view`, `audit-summary-async`.
### Changed
- `page()` панели, плитки обзора, графики входов и `mailProblems` стали асинхронными; все записи аудита из панели идут через `logAsync`.
- Тест `admin` ждёт обработчики (`await`).
### Не проверено
- Все админские тесты прошли «до/после» в песочнице без расхождений (admin 8/0, audit-card 4/0, paging 7/0, ops 37/1, system 13/0, groups 10/0, bans-admin 10/0); `admin-appearance`, `password-policy-admin`, `password-dictionary` падают так же, как до правок (ограничения моих заглушек zod/сравнения ошибок).
- Настоящие Express, vitest, ESLint, tsc не запускались (пользователь до среды без ПК); PostgreSQL не пробовался.
- Несинхронные места, оставленные на потом: создание таблиц при старте, CLI, слой диалектов.

## [0.1.321] — 2026-11-16
### Added
- ADR-0010, admin, помощники данных: метрики по часам (`ensureMetricsTableAsync`, `flushAsync`, `seriesAsync`, `periodSeriesAsync`, `periodAverageAsync`, `purgeAsync`, `startAsync`, `closeAsync`; сброс счётчиков в одной транзакции, при сбое счётчики не теряются; параметр `createMetrics(db, { synchronous: false })` для асинхронной базы) и сведения о пользователях (`lastActivityByUserAsync`, `inactiveUsersAsync`, `userCardAsync`; список таблиц берётся из `sqlite_master` или `information_schema` по диалекту).
### Changed
- Метрики и сведения о пользователях: общий SQL и чистые функции (заполнение рядов, группировка, карта активности, список неактивных) для sync и async.
### Не проверено
- `metrics-async` (2/2) и `user-activity-async` (2/2) прошли только в песочнице; старый `metrics` 6/7 (как до правок: ограничение моей заглушки).
- Сами разделы панели администратора (`sections-*.js`) ещё читают базу синхронно: переводятся следующими шагами.
- Ветка PostgreSQL в `tableExistsAsync` не запускалась (нет сервера).
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.320] — 2026-11-16
### Changed
- ADR-0010, accounts, вторая часть: маршруты `mountAccountRoutes` (вход, TOTP, коды восстановления, смена и сброс пароля, регистрация, свой адрес почты, страницы) читают и пишут базу через асинхронный слой (`...Async`-функции auth, аудита, регистраций, связей с каталогом, политики паролей, ролей с обязательным вторым фактором, брендинга и распознавания устройств). Поведение на SQLite то же, ответы маршрутов те же. Письмо о сбросе пароля уходит после ответа клиенту (как и раньше), но теперь чуть позже: база отвечает асинхронно.
- Свой `ipBan` и свои страницы (`pages.*`) могут быть синхронными или асинхронными: результат ждётся через `await`.
- Запечатывание старых TOTP-секретов при старте идёт в фоне и не блокирует монтирование маршрутов.
### Fixed
- Каталог событий аудита: добавлены `privacy.incident.declare` и `privacy.incident.update` (до этого такие записи показывались сырым кодом).
- Пример в `requireObjectAccess` больше не использует настоящий код события.
### Added
- Сквозной тест `accounts-flow` (6 сценариев на поддельном запросе/ответе: вход, отказ, отключённая запись, смена пароля, сброс по почте, регистрация, свой адрес).
### Не проверено
- Общий прогон всех тестов ядра «до/после» в песочнице: расхождений нет (кроме улучшений в тестах, которые раньше не работали в моей среде). `accounts-flow` 6/6 на новой и на старой версии, accounts 7/7, accounts-directory 5/5, accounts-pages 12/12.
- В тесте `security-invariants` разрешён один новый файл (`audit/schema.js`: имена колонок из фиксированного списка). Тест «нет child_process» падал в песочнице и раньше (`media/probe.js`).
- Не проверялось: настоящий Express и express-session, настоящие otplib/argon2, настоящие vitest, ESLint, tsc (пользователь до среды без ПК).
- Монтирование маршрутов по-прежнему создаёт таблицы синхронно (нужен синхронный адаптер SQLite); для PostgreSQL это уйдёт на этапе диалектов.

## [0.1.319] — 2026-11-15
### Added
- ADR-0010, accounts, первая часть: хранилище регистраций (`ensureRegistrationsTableAsync`, `addAsync` — отмена прежней заявки того же адреса и запись новой в одной транзакции, `consumeAsync`, `recentAsync`, `purgeAsync`) и связи с каталогом LDAP/AD (`ensureDirectoryLinksTableAsync`, `getAsync`, `linkAsync`).
### Changed
- `directory_links`: вместо `INSERT OR REPLACE` — `INSERT ... ON CONFLICT(user_id) DO UPDATE` (работает и на PostgreSQL; строка та же).
- Регистрации и связи с каталогом: общие SQL-строки и проверки для sync и async.
### Не проверено
- `accounts-store-async` (3/3) прошёл только в песочнице; старые accounts-directory 5/5, accounts 7/7, accounts-pages 12/12 — как до правок (они идут через поддельное приложение, без настоящего Express).
- Сами маршруты accounts (`mountAccountRoutes`) ещё читают базу синхронно: переводятся следующим шагом.
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.318] — 2026-11-15
### Added
- ADR-0010: `databaseChecksAsync(db, { migrationsDir, migrationStatusFn })` — диагностика базы через `asyncDb`: соединение, целостность (`PRAGMA integrity_check` только для SQLite; на PostgreSQL помечается «не применимо»), ожидающие миграции (функция состояния миграций может быть асинхронной).
### Changed
- Кэш списка уязвимостей зависимостей (`dependencyChecks`) читается и пишется через `asyncDb`; поведение на SQLite то же.
- Общие функции формирования результатов `Integrity` и `Migrations` для sync и async.
### Не проверено
- `health-database-async` (3/3) прошёл только в песочнице; health 17/17, health-dependencies 9/12 (то же, что до правок: ограничения моей заглушки).
- Проверки hardening (администраторы без второго фактора, давность бэкапа) пока читают базу синхронно: переводятся вместе с accounts. Мигратор CLI тоже синхронный (этап CLI).
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.317] — 2026-11-15
### Added
- ADR-0010: `scheduler.startAsync()` — запуск планировщика, который читает время последнего запуска через `lastRunStore.getAsync` (асинхронная база) и так же догоняет пропущенные запуски. Общая проверка «запуск пропущен» для `start()` и `startAsync()`.
### Решение
- Бэкап и восстановление (`backup-ops`, `backup-job`) остаются на файловой модели SQLite (копия файла, `PRAGMA integrity_check`). Для PostgreSQL бэкап будет устроен иначе (`pg_dump`) и делается на этапе пакета `@das-forge/db-postgres`, а не переписыванием этих функций.
### Не проверено
- Новый тест `startAsync` (в `scheduler-async`, 5/5) прошёл только в песочнице; старый `scheduler` 8/19, как до правок.
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.316] — 2026-11-15
### Added
- ADR-0010: асинхронные близнецы планировщика: `ensureSchedulerStateTableAsync`, `createDbLastRunStore().getAsync/setAsync`, `createScheduleSetting().getAsync/setAsync/applyAsync`, `createTaskSchedules().applyAsync/setAsync/resetAsync/isOverriddenAsync`; проба здоровья `checkHealthAsync`.
### Changed
- Сервис писем ждёт `queue.enqueue(...)` через `await`: работает и с sync-, и с async-очередью.
- Планировщик не оставляет необработанного отказа, если `lastRunStore.set` вернул promise. Сам планировщик (запуск, догонялка пропущенных запусков) пока остаётся синхронным: ему нужен синхронный `get`.
- Расписания: общие проверки и разбор сохранённого значения для sync и async.
### Не проверено
- `scheduler-async` (4/4) прошёл только в песочнице; старые schedule-setting 5/5, task-schedules 6/6, health 17/17, scheduler 8/19 (то же, что до правок: песочница не умеет часть бэкап-кода).
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.315] — 2026-11-15
### Added
- ADR-0010: асинхронные близнецы очереди писем: `ensureEmailQueueTableAsync`, `enqueueAsync` (проверка лимита и запись в одной транзакции), `processDueAsync`, `startAsync`, `statsAsync`, `listAsync`, `purgeFinishedAsync`, `cancelForAddressAsync`, `cancelAsync`, `expireStaleAsync`. Флаг «идёт проход» общий с sync-версией: два прохода в одном процессе не пересекаются.
### Changed
- Очередь писем: весь SQL и чистые функции (разбор письма, значения вставки, маска адреса, строка списка) общие для sync и async.
### Не проверено
- `email-queue-async` (2/2) прошёл только в песочнице; старый `email-queue` 9/9 как до правок.
- Настоящие vitest, ESLint, tsc не запускались (пользователь до среды без ПК).

## [0.1.314] — 2026-11-15
### Added
- ADR-0010: асинхронные близнецы для текстов политик (`ensurePolicyTableAsync`, `getTextAsync`, `setTextAsync`, `resetTextAsync`; старая таблица без вида `license` перестраивается и в async-версии, строки сохраняются) и реестра инцидентов (`ensureIncidentTableAsync`, `declareAsync`, `updateAsync` в одной транзакции «прочитать + записать», `getAsync`, `listAsync`, `countAsync`, `overdueAsync`).
### Changed
- Политики и инциденты: общий SQL и чистые функции проверки/плана изменения для sync и async.
### Не проверено
- `policy-async` (2/2) и `incidents-async` (2/2) прошли только в песочнице; старые policy 14/14, incidents 4/5 (то же, что до правок: нехватка матчера в моей заглушке vitest).
- Настоящие vitest, ESLint, tsc не запускались.

## [0.1.313] — 2026-11-15
### Added
- ADR-0010: асинхронные близнецы для уведомлений (`ensureNotificationsTableAsync`, `notifyAsync`, `notifyManyAsync`, `notifyRoleAsync`, `prefsAsync`, `setPrefAsync`, `listAsync`, `unreadCountAsync`, `markReadAsync`, `markAllReadAsync`, `purgeAsync`) и алертов (`ensureAlertsTableAsync`, `raiseAsync`, `listAsync`, `countAsync`, `ackAsync`, `muteAsync`, `unmuteAsync`, `mutesAsync`, `escalateAsync`, `purgeAsync`, `onJobErrorAsync`, `checkAuditChainAsync`). Режим обслуживания учитывается и у sync-, и у async-объекта.
### Changed
- Уведомления и алерты: общие SQL и чистые функции (разбор, план записи, правила приглушения) для sync и async.
### Не проверено
- Новые тесты `notifications-async` (2/2) и `alerts-async` (2/2) прошли только в песочнице; старые alerts 11/11, notifications 10/11 (нехватка матчера в моей заглушке vitest).
- Настоящие vitest, ESLint, tsc не запускались.

## [0.1.312] — 2026-11-15
### Added
- ADR-0010, листовые модули: асинхронные близнецы для объявления (`getAsync`, `activeAsync`, `setAsync`, `clearAsync`, `bannerHtmlAsync`, `auditedAsync`), режима обслуживания (`getAsync`, `enableAsync`, `disableAsync`, `middlewareAsync`, `auditedAsync`), метрик-gauges и брендинга (`getCompanyBrandingAsync`, `setCompanyBrandingAsync`, `getEffectiveBrandingAsync`, `themeWithBrandingAsync`, `brandingHtmlAsync`, `brandBlockHtmlAsync`). Чистые части (разбор, план изменения, вывод HTML) вынесены и общие для sync и async.
- Запись брендинга в async-версии — одна транзакция «прочитать + записать».
### Changed
- Маршрут логотипа читает брендинг через async-слой.
### Не проверено
- Тесты `leaf-async` (5/5) в песочнице прошли; `branding-async` в песочнице не запускается (нет настоящего zod), старые тесты брендинга идентичны прежним (10/6 из-за заглушки zod).
- Всё это не прогонялось настоящими vitest, ESLint, tsc.

## [0.1.311]
### Добавлено
- Асинхронные баны и автобан адресов (ADR-0010, шаг 8): `security.createBansAsync` (`ban`, `lift`, `list`, `count`, `check`, `middleware`, `purge`), `security.ensureBansTableAsync`, `security.createIpBanPolicyAsync` (`get`, `set`, `reset`, `isIgnored`, `recordFailure`, `purge`, `schedule`). Те же таблицы, аудит и сроки, что у синхронных; кэш проверки на каждый запрос сохранён, промежуточная функция Express при сбое базы передаёт ошибку дальше, а не пропускает запрос молча.
### Изменено
- Правила автобана вынесены в общие чистые функции (`resolvePolicy`, `nextPolicy`, `isIgnoredBy`, `banTerm`), которыми пользуются обе версии. Поведение синхронных версий не менялось (их тесты дают те же результаты).
- Проверено и закрыто замечание из прошлых версий: начальные значения автобана лежат в `security.ipBan` (схема конфигурации и документация совпадают).
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/security-async.test.js` (7 тестов) прогнан на самодельной обвязке, проходит; `ip-ban` (17) и `bans-admin` (10) дают те же результаты, что до правок.
- Не сделано: admin, accounts, scheduler (`bans-gc`), health, CLI всё ещё вызывают синхронные баны; схема только для SQLite.

## [0.1.310]
### Добавлено
- Асинхронные политика паролей, словарь паролей и перешифрование секретов TOTP (ADR-0010, шаг 7): `createPasswordPolicyAsync` (`get`, `set`, `reset`, `check`, `checkFull`, `isExpired`), `createPasswordDictionaryAsync` (слова, файл утечек, `inspect`), `sealExistingTotpSecretsAsync`. Строка настроек общая с синхронными версиями.
- На этом перенос модуля auth на асинхронную базу закончен: у каждой функции, работающей с базой, есть `...Async`-двойник.
### Изменено
- Правила политики и словаря вынесены в общие чистые функции (`baseRules`, `effectiveRules`, `nextRules`, `parseStoredWords`, `planAddWords`, `inspectBlocklistFile`), которыми пользуются обе версии, чтобы они не расходились. Поведение синхронных версий не менялось (их тесты дают те же результаты).
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/auth-policy-async.test.js` (7 тестов) прогнан на самодельной обвязке, проходит.
- Не сделано: вызывающие модули (accounts, admin, CLI, scheduler, health) ещё на синхронных функциях auth; схема только для SQLite.

## [0.1.309]
### Добавлено
- Асинхронное администрирование учётных записей, роли с обязательным вторым фактором и хранилище сессий (ADR-0010, шаг 6): `listUsersAsync`, `getManagedUserAsync`, `createManagedUserAsync`, `renameUserAsync`, `setUserEmailAsync`, `changeUserRoleAsync`, `setUserDisabledAsync`, `resetUserPasswordAsync`, `forceUserLogoutAsync`, `requirePasswordChangeForAllAsync`, `removeUserAsync`, `resetUserMfaAsync`, `countActiveAdminsAsync`; `createMfaRoleStoreAsync`; `createSessionStoreAsync` (express-session, `isUserActive` может возвращать Promise); `branding.ensureSettingsTableAsync`. Те же правила и коды ошибок `UserAdminError` (в том числе защита последнего администратора, всё одной транзакцией).
### Изменено
- Список пользователей в асинхронной версии сортируется по `lower(username)` (без `COLLATE NOCASE` SQLite).
- `normalizeEmail`, `assertRole`, `publicShape` экспортируются из `user-admin.js`.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/auth-admin-async.test.js` (8 тестов) прогнан на самодельной обвязке, проходит; sync-тесты `user-admin`, `session-store` дают те же результаты, что до правок. Хранилище сессий проверено на подставном классе Store, не на настоящем express-session.
- Не сделано: `secret-box` (шифрование секретов, функция sealExistingTotpSecrets), `password-policy-store`, `password-dictionary` и `password-blocklist` ещё синхронные; вызывающие модули (accounts, admin, CLI) тоже.

## [0.1.308]
### Добавлено
- Асинхронные второй фактор, коды восстановления, сброс пароля и известные устройства (ADR-0010, шаг 5): `startTotpEnrollmentAsync`, `verifyTotpEnrollmentAsync`, `verifyTotpLoginAsync` (защита от повтора кода), `removeAuthenticatorAsync`, `listAuthenticatorsAsync`, `purgeExpiredPendingAuthenticatorsAsync`, `generateRecoveryCodesAsync`, `verifyAndConsumeRecoveryCodeAsync`, `countRemainingRecoveryCodesAsync`, `createPasswordResetTokenAsync`, `peekPasswordResetTokenAsync`, `consumePasswordResetTokenAsync`, `purgePasswordResetTokensAsync`, `recognizeDeviceAsync`, `ensureDeviceTableAsync`. Таблицы и правила те же; токены сброса совместимы с синхронными (тот же хэш).
### Изменено
- Асинхронные версии пишут время ISO-строкой из JavaScript, а не `datetime('now')` SQLite (одинаково на любой базе); `INSERT OR IGNORE` заменён на `ON CONFLICT DO NOTHING`.
- Общие мелочи вынесены для повторного использования: `rowToAuthenticator`, `randomCode`, `hashResetToken`, `hashDevice` теперь экспортируются из своих файлов.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/auth-factors-async.test.js` (7 тестов) прогнан на самодельной обвязке с подставками вместо otplib и argon2 (самодельные TOTP по RFC 6238 и scrypt), проходит. Настоящие otplib и argon2 в песочнице не запускались.
- Не сделано: session-store, user-admin, secret-box, mfa-roles, словарь и политика паролей в auth ещё синхронные.

## [0.1.307]
### Добавлено
- Асинхронные пользователи, сессии и история паролей (ADR-0010, шаг 4): `ensureAuthTablesAsync`, `countUsersAsync`, `findUserByUsernameAsync`/`ByEmailAsync`/`ByIdAsync`, `createUserAsync`, `updatePasswordHashAsync`, `setUserRoleAsync` (роль и отзыв сессий в одной транзакции), `setTotpSecretAsync`, `anonymizeUserAsync`, `deleteUserAsync`, `destroyUserSessionsAsync`, `purgeExpiredSessionsAsync`, `recordPasswordAsync`, `recentPasswordHashesAsync`, `passwordExpiredAsync`. Те же таблицы и поведение, что у синхронных; работают внутри `asyncDb(...).transaction`.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/auth-async.test.js` (7 тестов) прогнан на самодельной обвязке, проходит; старые auth-тесты дают те же результаты, что до правок.
- Не сделано: остальное в auth (authenticators, recovery-codes, password-reset, devices, session-store, user-admin, secret-box, mfa-roles, словарь и политика паролей) ещё на синхронных вызовах; схема только для SQLite; таблицы создавать при старте вне транзакции.

## [0.1.306]
### Добавлено
- `http.requireObjectAccess` — защита доступа к объекту (IDOR/BOLA): `parseId`, загрузка, решение `allow`, одинаковый ответ 404 для чужого и несуществующего, хук `onDenied`, объект в `req.object`.
- `http.readPaging` — размер страницы и смещение с потолком.
- `http.checkAccessMatrix`, `http.assertAccessMatrix` — проверка «владелец / другой пользователь / аноним» для списка маршрутов.
- `http.markGuard`, `http.isGuard`, `http.findUnguardedRoutes` — поиск маршрутов без защиты; `requireAuth`, `requirePermission` теперь помечены как защита (работают как раньше).
- Справочник: раздел 3.1 описывает эти средства.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/object-access.test.js` (7 тестов) прогнан на самодельной обвязке, проходит.
- `findUnguardedRoutes` проверен на подставной структуре; как он видит вложенные маршрутизаторы настоящего Express 5 (поля слоя `path`), не проверено.
- Автоматического подключения проверки в `security-invariants` нет: приложение ставит её в свои тесты само.

## [0.1.305]
### Добавлено
- Асинхронный журнал аудита (ADR-0010, шаг 3): `logAsync`, `tailAsync`, `queryAsync`, `pageAsync`, `countAsync`, `verifyChainAsync`, `anchorAsync`, `eraseSubjectsAsync`, `purgeOlderThanAsync`, `purgePersonalDataAsync`, `ensureAuditTableAsync`. Те же строки и та же цепочка хэшей, что у синхронных: их можно смешивать на время перехода. Работают внутри `asyncDb(...).transaction` и откатываются вместе с ней. Псевдонимы читаются один раз на пачку строк.
- Справочник: раздел 3.1 «Доступ к объектам (IDOR, BOLA)» (по разбору статьи Хабра): признаки, правила, ложные защиты, обязательные тесты двух учётных записей.
### Изменено
- `asyncDb(x)` возвращает `x` без изменений, если это уже асинхронная база или её транзакция (раньше оборачивал повторно и ломал вложенные вызовы).
- Общие части вынесены, чтобы синхронная и асинхронная версии не расходились: SQL создания таблиц (`AUDIT_DDL`), `whereFrom`, `notifyListeners`, `newPseudonym`.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/audit-async.test.js` (7 тестов), `db-helpers-async` и `async-database` прогнаны на самодельной обвязке, проходят; старые audit-тесты дают те же результаты, что до правок.
- Не сделано: архив аудита (`archiveBefore`) и вызовы аудита из остальных модулей остались синхронными; схема аудита только в виде SQLite (PostgreSQL в слое диалекта). Таблицы нужно создавать при старте до открытия транзакции.

## [0.1.304]
### Добавлено
- Асинхронные двойники помощников БД (ADR-0010, шаг 2): `upsertAsync`, `addColumnIfMissingAsync`, `addUpdatedAtTriggerAsync`, `addSoftDeleteAsync`, `softDeleteAsync`, `restoreDeletedAsync`, `purgeDeletedAsync`, `rebuildTableAsync`. Принимают любую базу (`asyncDb` применяется сам), учитывают `dialect`: время и проверка колонки для SQLite и PostgreSQL; то, что умеет только SQLite (ручные триггеры, пересборка таблицы), на другом диалекте даёт понятную ошибку до появления слоя диалекта. Старые синхронные помощники остаются.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/db-helpers-async.test.js` (6 тестов на SQLite) прогнан на самодельной обвязке, проходит. Ветка PostgreSQL проверена только подставным объектом, без настоящего сервера.
- Не сделано: `createFtsIndex` (FTS5) и сами модули (audit, auth …) ещё на синхронных вызовах.

## [0.1.303]
### Добавлено
- Модуль `media` (звук и видео), по умолчанию выключен (`media.enabled`): выключенный отвечает `MEDIA_DISABLED`. Определение формата по первым байтам (mp4, m4a, webm, ogg, mp3, aac, wav, flac; mkv, mov, ogv, avi только по явному разрешению), потоковый приём на диск с лимитом размера и без файлов-остатков при сбое, раздача с `Range` (206, 416, ETag, If-None-Match, If-Range, HEAD, один диапазон за запрос), заголовки защиты, имена только выданные ядром.
- Адаптер `ffprobe` (внешняя программа, не часть ядра): без оболочки, с таймаутом и пределом вывода, результат сводится к малому набору фактов; лимит длительности; без программы модуль работает.
- Настройки `media.*` в конфигурации, экспорт `media` и `@das-forge/core/media`.
- В руководстве: раздел «media» (02-modules) и «ffmpeg для звука и видео» (10-operations: установка, лицензия, безопасность, объёмы). ADR-0011 принят, пункты 1–3 реализованы.
### Не проверено
- Под настоящим vitest, lint, typecheck не запускалось; `test/media.test.js` (22 теста: форматы, Range, приём, настоящий HTTP-сервер, адаптер с подставной программой) прогнан на самодельной обвязке, проходит.
- С настоящим ffmpeg/ffprobe и реальными файлами (подставная программа отдаёт заготовленный JSON); Windows (запуск программы с урезанным окружением, `SystemRoot`).
- Не сделано: перекодирование, превью-кадры, HLS, внешние хранилища, проверка ffprobe в `doctor`, квота на каталог `media.dir`.

## [0.1.302]
### Добавлено
- Тема «высокая контрастность» для слабовидящих: `data-theme="contrast"`, чёрный фон, белый текст, жёлтый акцент, любая пара цветов не ниже 7:1 (WCAG AAA), толстые рамки и кольцо фокуса, подчёркнутые ссылки, без анимации; токены приложения в неё не попадают. Включается сама, если система просит больше контраста (`prefers-contrast: more`), а пользователь ничего не выбирал.
- Кнопка-переключатель в шапке теперь идёт по кругу: светлая, тёмная, высокая контрастность (третья иконка). На странице учётной записи четыре выбора: как в системе, светлая, тёмная, высокая контрастность. Логотипы тёмного варианта показываются и в ней.
- В справочнике разработчика: перевод в момент разработки, альтернативный текст (alt, aria-label, SVG, диаграммы, QR), правила работы с тремя темами.
### Не проверено
- Вид страниц в режиме в браузере (контраст рассчитан и проверен тестом, но не глазами); совместимость с системной высокой контрастностью Windows (`forced-colors`); цвета собственных страниц приложений, если у них жёсткие значения вне токенов.
- Тесты `ui-theme-errors`, `ui-locale-theme`, `accounts-pages` прогнаны на самодельной обвязке (проходят); под настоящим vitest, lint и typecheck не запускались.

## [0.1.301]
### Добавлено
- Руководство, раздел 14 «Справочник разработчика: стандарты, безопасность, доступность»: на какие документы опираемся (NIST, ФСТЭК, ISO/IEC, OWASP, W3C, RFC, ГОСТ Р, 152-ФЗ, GDPR; текстом, без гиперссылок), принципы, нулевое доверие, пароли и второй фактор, персональные данные, журналы, криптография, доступность (WCAG 2.2 AA и чек-лист), безопасная разработка и цепочка поставок, эксплуатация, стиль кода, API, интерфейса и текстов, карта требований заказчика в России, чек-лист перед выпуском приложения.
### Не проверено
- Номера и редакции стандартов написаны по знаниям на момент написания, сверка с первоисточниками не проводилась (в справочнике это оговорено); ссылка на методический документ ФСТЭК от 12.04.2026 дана по сведениям владельца проекта.
- Полный аудит интерфейса ядра на WCAG 2.2 AA не проводился; перечень сделанного проверен по коду.

## [0.1.300]
### Добавлено
- `database.asyncDb(db)`: асинхронный доступ к любой базе (`get/all/run/exec/transaction`, `dialect`), первый шаг к PostgreSQL. Транзакции с `await` внутри идут по одной, запросы со стороны ждут завершения, вложенные это savepoint; `atomicAsync(db, fn)`; `assertAsyncDatabase`. Тесты: `test/async-database.test.js` (потеря обновления при 12 параллельных транзакциях, откат, вложенность, ожидание чужих запросов).
### Изменено
- ADR-0010 принят: асинхронный контракт во всём ядре, поэтапно (SQLite и PostgreSQL равноправны); порядок и переходный период описаны. ADR-0011 (звук и видео) без изменений.
### Не проверено
- Запуск под настоящим vitest; тест прогнан на самодельной обвязке (7 из 7). Ни один модуль ядра пока не переведён на асинхронный доступ; драйвера Postgres нет.
- Поведение при настоящих параллельных запросах HTTP.

## [0.1.299]
### Добавлено
- ADR-0010 «Адаптация под PostgreSQL» (предложено): по коду контракт `DatabaseAdapter` синхронный, 367 вызовов в 55 файлах; описаны варианты и порядок работ. Прежняя запись в дорожной карте («контракт уже достаточен») не подтвердилась.
- ADR-0011 «Модули звука и видео и ffmpeg» (предложено): подключаемый модуль, выключен по умолчанию, ffmpeg как внешняя программа через адаптер.
- В свод правил (раздел «Открытое») внесены обе задачи.
### Не проверено
- Реализации нет, только решения; объём работ по Postgres взят из подсчёта вызовов, драйвер `pg` и Node 26 не проверялись.

## [0.1.298]
### Добавлено
- Автоматический бан IP (`security.createIpBanPolicy`): неудачные входы считаются по адресу, после порога адрес банится на срок `baseBanMs × factor ^ число прошлых автобанов` (не больше `maxBanMs`); бан хранится в базе и переживает перезапуск (раньше блокировка по IP жила в памяти).
- Рецидивисты: несколько автобанов за окно поднимают срок до `recidiveBanMs`. Память о банах не может быть короче предельного срока.
- Настройки (секция `security.ipBan` и блок «Автоматический бан адресов» на странице «Безопасность»): правка без перезапуска, шаг подтверждения, защита от одновременной правки, аудит «было / стало» (`admin.ipban.set`, `admin.ipban.reset`), таблица реальных сроков.
- Список исключений: адреса и сети (IPv4, IPv6, CIDR), никогда не банятся автоматически; по умолчанию `127.0.0.0/8` и `::1`.
- `mountAccountRoutes({ ipBan })`, `registerStandardJobs({ ipBan })`, `createAdmin({ ipBan })`; в примере Workshop всё подключено.
### Изменено
- «Нельзя забанить свой адрес» учитывает любую запись адреса (`::ffff:1.2.3.4` и `1.2.3.4` — один адрес).
### Не проверено
- Запуск `npm test`, `lint`, `typecheck`: в песочнице нет vitest, zod, express. `test/ip-ban.test.js` прогнан на самодельной обвязке только в части модуля (11 из 11); блок админки и проверка связи с входом написаны, но не запускались.
- Подбор порогов по реальному трафику; бан IPv6 целым адресом (не по сети /56); выгрузка банов во внешний файл для Fail2ban (A15) не делалась.

## [0.1.297]
### Добавлено
- Словарь паролей в три слоя: встроенный список (`auth.BUILTIN_WORDS`, ~370 слов, его нельзя отключить), свои слова администратора и файл утёкших паролей. Проверка ловит и «замаскированные» варианты (`Password2024!`, `P@ssw0rd`, `Привет123`): регистр, цифры и знаки по краям, похожие знаки.
- Блок «Словарь паролей» на странице «Парольная политика»: состояние, подключение файла по пути на сервере (формат и сортировка проверяются до подключения), редактируемый список своих слов (постранично, «Развернуть»), проверка пароля по словарям (пароль не сохраняется и не попадает в адрес и журнал).
- Аудит: `admin.passworddict.words_add`, `words_remove`, `file_set`, `file_clear`.
- `auth.createPasswordDictionary`, `auth.matchesDictionary`, `auth.dictionaryCandidates`; у `createPasswordPolicy` появилось поле `dictionary`.
### Изменено
- Прежний короткий список типовых паролей в `checkPasswordPolicy` заменён общим словарём; параметр `words` добавляет свои слова.
### Не проверено
- Запуск `npm test` и `lint`/`typecheck` (в песочнице нет vitest, zod, express): новый файл `test/password-dictionary.test.js` прогнан только по частям (без блока админки) на самодельной обвязке, 11 из 11; блок админки не запускался.
- Вид блока в браузере. Файл утёкших паролей в несколько гигабайт не пробовался: проверен малый файл.

## [0.1.296]
### Изменено
- «Политика паролей» в админке: убраны профили «NIST»/«ФСТЭК» и абзац про ФСТЭК; остались числовые поля (длина, длина для администраторов, классы, срок, история). Хранилище по-прежнему понимает `profile`, страница его не показывает.
- Блок «Второй фактор по ролям»: переключатель «обязателен» для каждой роли, без перезапуска, запись в аудит `admin.mfaroles.set`. При включении письмо «требуется настроить второй фактор» тем, у кого есть почта и нет фактора.
- Пользователь роли с обязательным фактором при следующем входе попадает только на страницу настройки (403 `MFA_ENROLL_REQUIRED` для остальных путей). Требование `mfaRequiredForRole` приложения сохраняется, настройка только ужесточает.
- На странице описано, как хранятся пароли.
### Добавлено
- `auth.createMfaRoleStore`, сценарий письма `mfaRequired`, тесты (страница, переключатель, повреждённая строка, защита путей).
### Не проверено
- Тесты, линтер и typecheck не запускались (нет vitest/zod/express в песочнице); проверен только синтаксис.
- Вид страницы и письмо в браузере/почте.

## [0.1.295]

### Added

- `examples/workshop`: роль `viewer` (только чтение страниц, помеченных `read:basic`; без изменений и без администрирования). Шаблон приложения уже содержит такую роль под именем `user`, поэтому там без изменений.

### Не проверено

- `npm test` и e2e на этой версии. В тестах workshop список ролей в форме создания пользователя не проверяется.

## [0.1.294]

### Fixed

- Тест `password-policy-admin.test.js` (zero-trust, 0.1.293) упал в подготовке: `set({ minLength: 14 })` без `adminMinLength: 14` нарушал правило «минимум администратора не меньше общего». Тест исправлен, код политики не менялся.

### Dependencies

- В корневой `package.json` записано одобрение скриптов установки (`allowScripts`: `argon2@0.45.2`, `cpu-features@0.0.10`, `ssh2@1.17.0`), его создал `npm install-scripts approve` на машине владельца. `package-lock.json` заменён присланным.

### Documentation

- `01-quick-start.md`, `04-security.md`: про `allowScripts`.

### Не проверено

- `npm test` на этой версии (в среде разработки нет `vitest`). Прогон 0.1.293 на машине владельца: lint чисто, typecheck ok, 1464 теста (1 упал, исправлен), workshop 134/134, e2e 9/9.

## [0.1.293]

### Fixed

- Аудит V-06 (чтение из БД по принципу zero-trust):
  - политика паролей: сохранённые числа принимаются только в границах, которые проверяет `set()` (`password-policy-store.js`); повреждённая или подменённая запись (`minLength: 1`) больше не ослабляет правила, значение берётся из конфигурации;
  - сессии: строка, не являющаяся JSON-объектом, удаляется, посетитель входит заново (раньше `get` отдавал ошибку на каждый запрос);
  - очередь писем: повреждённое тело письма сразу `failed` с кодом `BAD_PAYLOAD`, без попыток отправки и повторов.
- Тесты: `password-policy-admin`, `session-store`, `email-queue`.

### Documentation

- `docs/development-rules.md`: из «Открытого» убраны сделанные пункты (GitHub Private vulnerability reporting, закрытие Dependabot PR).
- `docs/audit-validation.md`: статус V-06.

### Не проверено

- Новые тесты и весь набор не запускались в среде разработки (нет `vitest`).

## [0.1.292]

### Fixed

- Аудит валидации V-09: `Last-Event-ID` из SSE-запроса передаётся в `getReplay` не длиннее 128 знаков (`realtime/sse-transport.js`), тест в `sse-authz.test.js`.

### Documentation

- `docs/audit-validation.md`: второй проход: `config/env.js`, LDAP, исходящие webhooks, `X-Forwarded-For`, cookie `das_device`, `csp-report`, SSE. Остальное в порядке (подробно в файле).

### Не проверено

- Новый тест SSE и весь набор не запускались в среде разработки (нет `vitest`); ждём прогон на машине владельца.

## [0.1.291]

### Fixed

- Аудит валидации V-02: `readForm` всегда возвращает значения-строки; из JSON-тела числа и булевы превращаются в текст, списки и объекты в пустую строку (`admin/sections.js`).
- V-04: общий помощник `util/parse-id.js` (`parseId`: только цифры, число не меньше 1); вместо четырёх разных проверок номера из адреса. В `POST /totp/authenticators/:id/remove` неверный номер даёт 404 `NOT_FOUND`.
- V-07: `z.email()` и `z.url()` вместо устаревших `z.string().email()` и `.url()` в `config/schema.js` и `auth/schema.js`.

### Added

- V-08: проверки в `security-invariants.test.js` (`req.body` читается только в четырёх проверенных местах; в `accounts` каждый POST с `req.body` проходит `validateBody`); тест `parse-id.test.js`.
- `release.yml`: перед публикацией выполняются `npm run lint` и `npm run typecheck`.

### Documentation

- `docs/audit-validation.md`: статус находок; V-03 и V-05 сняты (ошибка аудита: проверки там уже есть), V-01 пересмотрена.

### Не проверено

- Тесты и lint на этой версии (в среде разработки нет `zod`, `vitest`, `eslint`): ждём прогон на машине владельца. Особенно `z.email()`/`z.url()` в схемах.

## [0.1.290]

### Documentation

- `docs/audit-validation.md`: аудит проверки входных данных, схем Zod и zero-trust (первый проход, чтением кода): 8 находок V-01..V-08, список просмотренного и непросмотренного. Код не менялся.

## [0.1.289]

### Documentation

- Единый свод правил разработки `docs/development-rules.md`: собраны правила из `CLAUDE.md`, `CONTRIBUTING.md`, `engineering-rules.md`, ADR и указаний владельца (работа, проверка и отчёты, выпуск, зависимости, код, данные, интерфейс, подтверждения, открытые вопросы).
- `CLAUDE.md`: исправлено расхождение по зависимостям (раньше «обновлять по правилу первая/вторая цифра» и «подтверждение до установки»; теперь свежие версии берутся сразу), добавлены правило пагинации и `typecheck`.
- `CONTRIBUTING.md`: перед pull request добавлены `lint` и `typecheck`.

## [0.1.288]

### Documentation

- Руководство по проверке новой версии (`docs/guide/13-new-version.md`): добавлен шаг `npm run typecheck` и ожидаемый результат.

## [0.1.287]

### Fixed

- Первый прогон `typecheck` и lint на машине пользователя нашёл настоящие ошибки:
  - `admin/sections-ops.js`: в словарях текстов ключ `status` повторялся (в `ru` и в `en`). Второй значок затирал первый, и в таблице врача колонка могла называться «Состояние» вместо «Статус». Колонка таблицы журналов переименована в `state`.
  - JSDoc: тип `import('…/database/adapter.js')` указывал на модуль, а не на тип (10 мест), теперь `object`; `@returns` у async-функции `bootstrap.js` записан как `Promise<…>`; в `zip-verify.js` значение по умолчанию в JSDoc с пробелом (`500 MiB`) ломало разбор.
  - `image-pipeline.js`: подавлено замечание об отсутствии типов у `libheif-js/wasm-bundle`.
  - тест `admin-ops.test.js`: лишнее присваивание.
- `package-lock.json` заменён присланным (typescript 7.0.2).

## [0.1.286]

### Dependencies

- `typescript` поднят до ^7.0.2 (последняя на npm; в 0.1.285 по ошибке стояла ^6.0.3). Запуск `bin/tsc` как Node-скрипта работает и в 7.x (проверено на 7.0.2).

## [0.1.285]

### Added

- G-01, вторая половина: `npm run typecheck` (`scripts/typecheck.mjs`, `tsconfig.typecheck.json`) гоняет `tsc` по JS-коду ядра и примера и считает ошибкой только настоящие баги: неизвестное имя, несуществующий экспорт, битый импорт (то, на чём мы ловили регрессию 0.1.272). Остальные замечания по типам не считаются: код не размечен типами, их сотни. Шаг добавлен в CI после `lint`.
- devDependencies: `typescript` ^7.0.2, `@types/node` ^26.0.0 (вторая версия не проверена по реестру, без доступа к нему).

## [0.1.284]
### Fixed
- Три теста 0.1.283 (по логу): код `audit.personal_data.purge` внесён в каталог
  событий; `tasks list` и `tasks run` внесены в справочник CLI.
### Dependencies
- Lock-файл заменён присланным с машины с реестром (ESLint 10.14.0,
  vitest 5.1.0 в нём подтверждены установкой).
- По PR #7 Dependabot (группа minor-and-patch): `semver` ^7.8.6,
  `express-rate-limit` ^8.7.3, `@prometheus-io/client` 0.16.1 (точная),
  `supertest` ^7.3.2, `@playwright/test` ^1.65.0. Версии взяты из PR;
  у semver (7.8.6) и prometheus (0.16.1) подтверждены реестром, остальные
  не перепроверены (ответы реестра в моём окружении расходились с вашим
  lock). После `npm install` потребуется `npx playwright install chromium`
  и новый `package-lock.json`.

### Lint

- ESLint 10: убраны неиспользуемые переменные и импорты, добавлен `cause` при повторном выбросе ошибок, убраны лишние присваивания (production-код, шаблон, workshop, тесты, `scripts/audit-bench.mjs`).

## [0.1.283]
### Added
- G-13: команды `tasks list [--json]` и `tasks run <имя>`
  (`cli.registerTasksCommands(cli, { scheduler, auditLog })`). Список не
  запускает ничего; `run` исполняет задачу в процессе консоли с тем же
  замком и защитой от наложения, что у сервера, и пишет `cli.tasks.run`
  (результат, время) от имени `cli/<пользователь ОС>`. Неизвестное имя —
  код 2 и перечень известных задач, сбой задачи — код 1.
- В `examples/workshop/bin/app.js` и `templates/app/bin/app.js` подключены
  стандартные задачи уборки (сессии, аудит, стирание персональных данных,
  баны, почта, токены); задачи, которым нужен работающий сервер (метрики,
  оповещения), и резервная копия — не вошли (для копии есть `backup`).
### Tests
- `cli-tasks.test.js` (5).

## [0.1.282]
### Added
- G-13: страница «Логи» стала страницей приёмников: куда пишет каждый
  (файл, адрес без параметров и ключей, syslog `протокол://хост:порт`), какие
  потоки и минимальный уровень принимает, состояние («работает» /
  «сбой, копится очередь» / «теряет строки»), счётчики и последняя ошибка;
  список выводится стандартным постраничным блоком. Кнопка «Проверить
  приёмники» (`POST /admin/logs/test`, через step-up, запись `admin.logs.test`):
  тестовая строка уходит в каждый приёмник напрямую, в обход фильтров, и
  результат показан по каждому (доставлено / не доставлено и причина).
- `createLogDestination()` получил `describe()` и `test({ timeoutMs })`.
- Менять приёмники из интерфейса не стали сознательно: адреса и ключи
  остаются в конфигурации (`logs.sinks`), изменение требует перезапуска.
### Tests
- `admin-ops.test.js`: страница показывает адрес и фильтры и не показывает
  ключи; кнопка проверки доходит до файла, мёртвый адрес отмечен сбоем,
  запись в журнале.

## [0.1.281]
### Dependencies
- `vitest` ^5.0.5 → ^5.1.0 (ядро, workshop, шаблон). Проверено по реестру
  npm: `latest` = 5.1.0, выпущена 2 ноября, `engines.node`
  `^22.12 || ^24 || >=26`, vite-peer `^6.4 || ^7 || ^8` (в lock уже
  подходящий). В заметках релиза breaking changes нет; изменения по
  умолчанию касаются только browser-режима (порт 23315, трассировка при
  сбое), он у нас не используется.
- `eslint` остаётся на 10.x (решение владельца: проектов на ядре пока нет,
  откат на 9.x не нужен). `npm audit`: 3 умеренные находки в `minimatch`
  (DoS при разборе шаблонов) через `eslint` — только инструмент
  разработки, в приложение не попадает; исправление есть только через
  откат на eslint 9, поэтому принято как известный риск до выхода
  патча в eslint 10.
- Lock-файл в архиве отстаёт от `package.json` (генерируется на машине с
  доступом к реестру): после `npm install` нужно прислать обновлённый
  `package-lock.json`.

## [0.1.280]
### Added
- G-13: раздельные сроки хранения аудита. Настройка `audit.personalDataDays`
  (0 = выключено) и задача `audit-personal-gc` (03:55): настоящие логины и IP
  за псевдонимами, не встречавшиеся N дней, стираются; строка остаётся,
  поля читаются «[erased]», цепочка хешей остаётся валидной. Срок самих
  строк — прежний `audit.retentionDays`. Функция `audit.purgePersonalData`,
  запись `audit.personal_data.purge` в журнале. Параметр
  `auditPersonalDataDays` у `registerStandardJobs` (подключён в шаблоне и в
  workshop).
- ADR 0009 с обоснованием (требования 152-ФЗ, GDPR, рекомендация CNIL,
  PCI DSS, приказы ФСТЭК №21/№239; что не проверено — перечислено в ADR).
### Fixed
- Тест G-03 в `admin-ops.test.js` (0.1.270) стоял вне блока, где определены
  `manage`/`byName`/`actor`: падал `ReferenceError` и давал 8 ошибок ESLint
  `no-undef`. Перенесён внутрь блока.
- Живая консоль: нижняя часть теперь имеет собственную верхнюю линию «=»
  (раньше за верхнюю принималась линия из вывода журнала, которая уезжала
  вверх вместе с логами и оставляла две пустые строки). Порядок: «=», одна
  пустая строка, надпись, одна пустая строка, «=», строки ответа, приглашение.
  Высота закреплённой части +3 строки. Тест раскладки в `live-console.test.js`.
### Limits
- Срок считается от последнего появления значения; свободный текст в `meta`
  не псевдонимизируется; старые строки до псевдонимов уходят по
  `retentionDays`.
### Tests
- `audit-personal-data.test.js` (4): стирание, цепочка цела, свежее остаётся,
  запись в журнале, проверка параметра, задача включается только при сроке.

## [0.1.279]
### Added
- G-13: отдельное право на чувствительные поля аудита —
  `createAdmin({ auditAccess: { read, export, sensitive } })`. Без `sensitive`
  читатель не видит IP, `meta` и «что изменилось» (список, карточка события,
  живая лента), список IP в сводке; выгрузка без колонок `ip` и `meta`, в
  журнале выгрузки пометка `withoutSensitive`. Администраторы видят всё; если
  `sensitive` не задан — поведение прежнее (обратная совместимость).
### Tests
- `audit-auditor.test.js`: 4 новых случая (скрытие во всех представлениях,
  показ с правом и администратору, выгрузка, обратная совместимость).

## [0.1.278]
### Changed
- G-13 (контакты): `SECURITY.md` и `CODE_OF_CONDUCT.md` — вместо заглушек
  адрес проекта DAS-Forge (по решению автора), приватная форма GitHub
  остаётся основной. `LICENSE` без изменений («DAS-Forge contributors»).
- `templates/app/SECURITY.md`: отдельное место для контакта автора
  приложения (`<SECURITY_CONTACT>`, `<APP_NAME>`), `release:check` ядра его не
  проверяет (проверяет только корень репозитория).

## [0.1.277]
### Tests / Docs
- G-12: замер фильтров аудита на 1 000 000 строк: все ≤ 162 мс
  (`docs/performance-budget.md`, там же бюджет «до 0,5 с на страницу» и
  не измеренное). `requestId` и `result` идут полным сканом (55–63 мс) —
  индексы не добавлялись сознательно (цена записи каждой строки аудита).
- `scripts/audit-bench.mjs` — повторяемый замер.
- `test/audit-query-plan.test.js`: `actor`, `action`, `entity+entityId`,
  `since/until` обязаны использовать индекс (EXPLAIN QUERY PLAN).

## [0.1.276]
### Changed (CI, по PR от Dependabot #1–#5)
- `actions/checkout` v4 → v7, `actions/setup-node` v4 → v7,
  `github/codeql-action` v3 → v4, `gitleaks/gitleaks-action` v2 → v3,
  `aquasecurity/trivy-action` 0.28.0 → v0.36.0 (теги теперь с `v`).
  Релизы прочитаны: v7 checkout блокирует checkout форков в
  `pull_request_target`/`workflow_run` (мы их не используем); setup-node v6+
  кэширует только npm (у нас `cache: npm` явно); gitleaks v3 — только Node 24,
  входы те же; Node 20 на GitHub-раннерах убирают 16.09.2026, v2/v3-старые
  действия перестали бы работать; trivy 0.36.0 без breaking changes.
- Не проверено запуском: результат первого прогона CI на GitHub.
### Process
- Правило обновлений: свежие версии берём сразу (чтение changelog — шаг
  работы, а не повод отложить); осторожность — только когда changelog
  показывает несовместимость с нашим кодом.

## [0.1.275]
### Fixed
- Регрессия 0.1.272: в `health/checks/dependencies.js` импорт
  `../http/outbound.js` вместо `../../http/outbound.js` — ядро не
  загружалось целиком (37 файлов тестов, 3 теста lazy-imports). Причина
  моей ошибки: после правки проверил только `node --check` (синтаксис), а не
  загрузку модуля. Исправлено.
### Tests
- `imports-resolve.test.js`: каждый относительный импорт в `src/` и `test/`
  указывает на существующий файл.
### Process
- Правило проверки изменения: после правки файла — реальный импорт модуля,
  а не только `node --check`.

## [0.1.274]
### Fixed
- G-11: кнопка «Выйти» (`ui/shell.js`) молча глотала сбой запроса `/logout` и
  всё равно уходила на `/login`, хотя сессия могла остаться живой. Теперь при
  ошибке сети или ответе не-2xx кнопка снова активна и показывается
  сообщение (`ui.signOutFailed`, ru/en); редирект — только при успехе.
  Пустые `catch` вокруг `localStorage` оставлены осознанно.
### Tests
- `ui-locale-theme.test.js`: скрипт выхода не содержит пустого catch,
  сообщает об ошибке и является корректным JS (обе локали).

## [0.1.273]
### Tests
- G-10: `test/audit-chain-property.test.js` — свойства цепочки аудита на
  случайных последовательностях (5 фиксированных зёрен, воспроизводимо, без
  новой зависимости): любая последовательность проверяется; изменение любого
  поля любой строки находится именно на ней; удаление средней строки
  находится на следующей; обрезка хвоста видна только через `anchor`;
  retention старых строк не ломает проверку. Объёмный тест: 4300 строк
  через границу страницы 2000, поломка на второй странице, грубый порог
  времени против квадратичного обхода.
- Нагрузочные тесты HTTP и property-based библиотека (`fast-check`) не
  добавлялись: библиотека — новая зависимость, нужно согласие.

## [0.1.272]
### Security
- G-08: адреса из конфигурации проверяются перед исходящим запросом
  (`src/http/outbound.js`: `assertOutboundUrl`, `isBlockedHost`).
  Запрещены link-local (169.254.0.0/16, fe80::/10, в т.ч. десятичная/hex/
  octal записи и IPv4 внутри IPv6) и имена метаданных облака
  (`metadata.google.internal`, `fd00:ec2::254`). Подключено к `webhookChannel`
  (только https), HTTP-приёмнику логов (https/http, `redirect:'error'`) и
  адресу реестра в `findVulnerabilities`.
- Решение: loopback и частные сети (10.x, 192.168.x) разрешены намеренно —
  сборщики логов внутри сети компании. DNS-имена не резолвятся и не
  проверяются (остаточный риск, DNS rebinding).

## [0.1.271]

### Added
- CI now runs the licence check of the production dependencies (`app deps licenses`, already in the core CLI) on every build; before, nobody ran it. The first read of the lock file found 284 packages: 270 on the allowed list, the LGPL families `sharp`/libvips and `libheif-js` reviewed and allowed explicitly, a few packages without a licence field in the lock (their real licence is read from `node_modules` in CI). The result and the rule for new copyleft packages are in `docs/guide/12-dependencies.md`. (G-07)

### Changed
- `deps licenses` marks copyleft licences in its output (the long-unused `COPYLEFT` pattern is used now).

## [0.1.270]

### Added
- `docs/adr/`: template and eight decision records restored from the development log (core = mechanism / app = meaning, audit pseudonyms, erase = anonymize, single-zip backup, polling live feed, i18next, password policy defaults, ports and HTTPS only). (G-06)
- `CLAUDE.md` in the repository root: working rules for an AI agent (language, checks, report labels, release steps, code rules). (G-09)

## [0.1.269]

### Added
- A form is sent once (G-05): in the shared page script (`ui/modal.js`, loaded by every admin and app page) a POST form swallows a second submit within 8 seconds and keeps its buttons disabled meanwhile. The buttons are disabled only after the browser has collected the form, so the pressed button's value is still sent; they unlock after 8 s or when the page is restored from the back/forward cache. Forms that handle their own submit (`fetch`), GET forms and forms marked `data-multi` are left alone. Tests: stand-in page in `ui-modal.test.js`, browser scenario "double click on Create" in `admin-users.e2e.js`.

### Changed
- `privacy/incidents.update` reads the incident, changes it and writes it back whole: now one transaction (rest of G-04). The other places the first pass left open turned out to be safe (see `docs/gaps-core.md`).

## [0.1.268]

### Changed
- "Read, decide, write" sequences are now single transactions that take the write lock first (new helper `database/atomic.js`, `atomic(db, fn)`; G-04). Two processes on one database file (the server and a CLI command) can no longer both pass a check and both write: demoting, disabling or removing the last administrator, removing the last required second factor, banning the same address twice. Also all-or-nothing now: role change together with ending the user's sessions, "require a password change for everyone", a ban together with its ended sessions and audit line, lifting bans with their audit lines, a registration request together with cancelling the older one for the same address.
- Pseudonyms in the audit log: if another process added the same value between our check and our insert, its pseudonym is used instead of failing the audit write on the UNIQUE constraint.
- One-time tokens (password reset, recovery codes, registration, TOTP step) were already safe: the UPDATE is the check. Verified by reading, left as they are.

## [0.1.267]

### Added
- The protection against a lost update (G-03) now covers the settings pages too: password policy, appearance (the name form and the colour form each have their own fingerprint) and announcement. A form saved after someone else changed the same values is refused with "another administrator has changed this ..." and nothing is applied. Generic helper `admin/edit-version.js` (`fingerprint`, `versionField`, `isStale`); forms without the fingerprint are not checked. Maintenance mode needs nothing: it only switches on/off.

## [0.1.266]

### Added
- Two administrators no longer overwrite each other's edits of an account (G-03). The "edit login/e-mail" and "change role" forms carry a fingerprint of the account (`_v`, `userVersion()`); if the account was changed after the form was opened, saving is refused with the message "another administrator has changed this account" and nothing is applied. A form without the fingerprint is not checked, so old pages and scripts keep working. No database change.

### Changed
- ESLint: `no-control-regex` is off (the core strips control characters from input with such expressions on purpose; the first run reported 19 false errors); `no-console` is off in tests and scripts; one misplaced `eslint-disable` in `cli/cli.js` moved to the line it was meant for; four now-needless `no-control-regex` directives removed.

## [0.1.265]

### Added
- Guide "Проверка новой версии" (`docs/guide/13-new-version.md`): step by step what to do with a new archive opened in a clean folder (install, approve install scripts, lock check, lint, tests), with a full section on the browser (e2e) scenarios: one-time browser install, run, what each scenario checks, how to read a failure.

## [0.1.264]

### Fixed
- First real ESLint run found two duplicate-key bugs: on the backups page a missing backup was reported as "User not found" (the users text overwrote the backup text; now `eb_NOT_FOUND`); on the public policy pages the footer link "Licence agreement" was labelled just "Licence" (the table column header overwrote it; the column now has its own `licenseCol`).

### Changed
- ESLint config: `no-console` and `no-control-regex` switched on (the code already carried directives for them, which ESLint reported as unused); `new Function` allowed in tests only; one stale directive removed from `auth/auth-provider.js`. A duplicate key now fails CI, which is the regression guard for both bugs. (G-01)

## [0.1.263]

### Added
- ESLint 10 as the only new (dev) dependency: `eslint.config.js` at the repository root, `npm run lint`, and a lint step in CI. Real mistakes (undefined names, duplicate keys, unreachable code, `eval`) fail the build; unused values and empty blocks only warn. Run `npm install` once to update `package-lock.json` (until then `npm run lock:check` and `npm ci` will refuse the lock file). (G-01, audit 2.4)

## [0.1.262]

### Changed
- Pauses before retries now have a random half ("equal jitter"): mail queue, direct mail sending and log sinks. After a shared outage the clients no longer retry at the same instant. New helper `util/backoff.js` (`backoffDelay`); `createEmailQueue` and `createEmailService` accept `random` for tests. (G-02, audit 2.4)

## [0.1.261]

- Аудит, этап D: подпись объекта на момент события. `audit.log` для `entity: 'user'` сам находит логин по номеру и кладёт его в `meta.username` (псевдоним, стирается вместе с остальными данными человека); для остального есть параметр `entityLabel` (`meta.target`). В таблице и карточке рядом с номером объекта показано его имя, запись читается после переименования и удаления.

## [0.1.260]

- Роль «аудитор» (аудит, этап D): параметр `auditAccess` в `createAdmin` (`{ read, export }`). Пользователь с правом чтения без `admin.access` видит только раздел «Аудит» (журнал, сводка, карточка, живая лента) и урезанное меню; выгрузка CSV/JSON требует отдельного права `export`, кнопки без него скрыты. В workshop: роль `auditor` (права `audit.read`, `audit.export`). Отдельное право на чувствительные поля (IP, `meta`) не сделано.

## [0.1.259]

- Админка, «Конфигурация» (аудит R-17): колонка «Источник» (файл настроек, переменная окружения, умолчание), пометка «отличается от умолчания» и галочка «Только заданные и изменённые». Включается, когда приложение передаёт в `createAdmin` отчёт загрузчика (`configSources`, его заполняет `loadConfig({ report })`); без него страница как прежде. Секреты по-прежнему скрыты.

## [0.1.258]

- Живая консоль сервера (`liveConsole`): в окне консоли журнал идёт выше, а внизу закреплены надпись DAS FORGE, линия «=», область ответа и строка ввода с командами `/health`, `/status`, `/help`, `/clear`, `/stop`. Включается только в настоящем терминале достаточного размера; `DAS_CONSOLE=plain` выключает. Журнал в виде pino-pretty теперь пишется через `process.stdout.write`, чтобы полоса оставалась на месте. Стартовый баннер при живой консоли без надписи (она уже закреплена внизу).

## [0.1.257]

- Баннер при старте по замечаниям: верхняя линия «=» убрана, «=» стоит между логотипом и надписью, после надписи и после строк; вокруг каждого блока по одной пустой строке.

## [0.1.256]

- Баннер при старте: сверху линия из «=», под ней логотип (наковальня), под ним надпись «DAS FORGE» (оба по центру), снова «=», затем адреса и вход, внизу «=». Все строки с отступом в два пробела. `ui.renderBanner(rows, { logo: false })` убирает высокий логотип.

## [0.1.255]

- Живая лента аудита больше не использует `insertAdjacentHTML`: строки разбираются через `DOMParser` и добавляются как узлы (тест `security-invariants` разрешает разметку в страницах только для QR-кода).

## [0.1.254]

- CLI `config show [текст] [--changed] [--json]` (аудит R-09 и R-17): действующая конфигурация с источником каждого значения (файл, переменная окружения, умолчание) и пометкой «отличается от умолчания»; секреты скрыты. В ядре: `config.describeSources`, `config.schemaDefaults`; `loadConfig` принимает `report` и заполняет его (что пришло из файла, какие настройки задала переменная окружения, без значений).

## [0.1.253]

- Баннер при старте: сверху ASCII-надпись «DAS FORGE», под ней линия из «=», затем адреса, вход и (при первом запуске) логин и временный пароль, внизу снова «=». Вместо прежней рамки ╔═╗. В ядре: `ui.DAS_FORGE_WORDMARK`, `ui.DAS_FORGE_LOGO` (круглый логотип, пока нигде не показывается) и `ui.renderBanner(rows)` для своих приложений.

## [0.1.252]

- Аудит, этап C: «Живая лента» в журнале. Галочка под таблицей; пока включена, новые события подгружаются сверху раз в 5 секунд с учётом фильтра (`GET /admin/audit/live?after=<номер>`, нужно то же право, что и для журнала). Не на страницах «Дальше →».

## [0.1.251]

- Документация: как вызывать CLI при запущенном сервере (второе окно консоли, `npm run cli -- …`) — в главах «Командная строка», «Быстрый старт» и README примера.
- Доктор: у проверки «Audit archive» появилось русское название (падал тест health-localize).

## [0.1.250]

- CLI (аудит R-09, продолжение): `announcement show|set|clear`, `mail queue` (счётчики и последние строки без текста писем), `mail purge --days N`, `audit purge --before <дата> --yes [--archive-dir <папка>]`. Всё записывается в аудит; удаление аудита требует `--yes`.

## [0.1.249]
### Added
- Журнал аудита, этап E (R-14): архив перед очисткой. `audit.archiveBefore(db, before, {dir})` пишет строки старше срока в `audit-<от>-<до>.ndjson.gz` (все столбцы с хешами, в конце строка-итог с числом записей и хешем последней) и рядом `.sha256`; `audit.verifyArchive(file)` проверяет контрольную сумму и итог; `audit.archiveAndPurge(...)` удаляет строки только после того, как архив записан и проверен (иначе ошибка и ничего не удалено), а запись `audit.purge` называет файл, число строк и хеш. Новая настройка `audit.archiveDir` (пусто = без архива) подхвачена задачей `audit-gc` (`registerStandardJobs({ auditArchiveDir })`), в workshop подключена.
- Доктор («Безопасность»): предупреждение «Audit archive», если в production старые записи удаляются, архива нет, а зеркало журнала не `full` — история пропадёт безвозвратно.
### Decision
- Раздельные сроки хранения («входы и отказы дольше остального») внутри одной цепочки хешей не сделаны: удаление записей из середины ломает проверку цепочки (`verifyChain` покажет «строка удалена»). Варианты: поставить общий срок по самой долгой категории, а остальное уносить в архив; либо отдельная таблица/цепочка для безопасности — это отдельное решение.
- Не сделано в этапе E: управление приёмниками журналов из админки (добавление, тестовая строка, статус).

## [0.1.248]
### Added
- Журнал аудита, этап D (часть): стандарт `meta.changes = { поле: { from, to } }` и помощник `audit.diffChanges(before, after, {fields, secret})` — в записи попадает только то, что изменилось; значения полей с именами `password`, `secret`, `token`, `key`, `hash`, `totp`, `recovery`, `cookie` и т. п. (и перечисленные в `secret`) заменяются на «••••», длинные обрезаются. Карточка события показывает таблицу «Было → Стало». Парольная политика теперь пишет изменения в этом виде.
- Результат записи `denied` («Отказано» — запрещено правилами доступа, а не сбой) наряду с `success` и `failure`; в таблице и сводке он считается не-успехом.
- Остаётся от этапа D: подпись цели на момент события (логин после удаления пользователя), разделение прав просмотра/выгрузки/чувствительных полей и роль «аудитор».

## [0.1.247]
### Added
- Журнал аудита, этап C (часть): вкладка «Сводка» (`/admin/audit/summary`, период 24 часа / 7 / 30 суток): события, входы, неудачные входы, блокировки, новые устройства, действия админов, сколько человек вошло; столбчатый график неудачных входов по дням; списки «адреса» и «имена» с наибольшим числом неудачных входов и частые действия (по названиям из каталога). Расчёт — `audit.summarizeAudit(db, {since, until})`. Адреса показаны так, как записаны в журнале (по умолчанию обезличены).
- Остаётся от этапа C: живая лента событий.

## [0.1.246]
### Fixed
- Workshop: доктор «Application» писал «health.applicationChecks is not a function or its return value is not iterable» — функция асинхронная, её результат разворачивали как массив без `await`.
- «О системе → Зависимости»: локальный пакет (`file:`, `link:`, `workspace:`) показывается как «локальный пакет», а не как «не удалось связаться с реестром».

## [0.1.245]
### Changed
- `otplib` ^13.6.0 и `docx` ^9.15.3. Прочитано. otplib 13.6: `hooks` передаются в `generateSync`; секреты не попадают в тексты ошибок разбора URI, параметры генерации проверяются; ключи в base64/latin1/ascii читаются как заявлено. Строгая проверка алгоритма (sha1/sha256/sha512, иначе ошибка) введена ещё в 13.5, мы используем стандартный sha1 — ничего не меняется. docx 9.14–9.15: новые возможности (подписи, защита документа, ImagePatch, `readTheme`) нам не нужны; исправления: символы, недопустимые в XML 1.0, вырезаются, строка таблицы без ячеек не пишется, картинки в пакете именуются `image1.png`, как в Word (раньше — по хешу, Word для веба показывал пустой квадрат), типы больше не меняют глобальные объявления, `patchDocument` быстрее на больших файлах. Ломающих изменений нет.

## [0.1.244]
### Changed
- `jsdom` ^31.0.0 и `i18next` ^27.0.1 (в ядре, workshop и шаблоне). Прочитано: jsdom 31 — другой backend картинок (`@napi-rs/canvas`), новый разбор CSS, разбор страницы останавливается на блокирующих скриптах; очистка SVG делает `new JSDOM('')` без скриптов и картинок, поэтому код не менялся. i18next 27 — `fallbackLng` по умолчанию `false`, пустой перевод считается отсутствующим, `/` больше не экранируется, объект без `returnObjects` считается отсутствующим ключом, нужен Node 22+; ядро задаёт `fallbackLng` явно и теперь так же явно `returnEmptyString: false`. После обновления выполните `npm install`, затем `npm test`: особенно `svg-external`, `serve-upload`, `files`, `i18n*`.

## [0.1.243]
### Added
- Журнал аудита, этап B — каталог событий (`audit/catalog.js`): для каждого кода действия — название на двух языках, категория, важность и фраза («{актор} завершил все сессии пользователя {цель}»). В ядре описано около 70 действий; приложения добавляют свои через `audit.registerEvents({...})`. Неизвестное действие показывается кодом, как раньше. Каталог применяется только при чтении, цепочка хешей и старые записи не затронуты.
- Таблица аудита показывает название действия (код — мелко под ним) и метку «!» у важных; карточка события — фразу и категорию. Тест следит, чтобы каждый код действия в исходниках ядра был в каталоге.

## [0.1.242]
### Fixed
- Workshop: страница «Блокировки входа» давала 500 — `routes.js` не отдавал `lockouts`/`unlockLockout` приложению (аудит R-08, моя ошибка при подключении).
- Workshop: доктор в «О системе» писал «jobScheduler is not defined» — планировщик берётся из `schedulerHolder`.
- Админка: общий лимит запросов по умолчанию 100 → 300 в минуту на адрес: страницы админки и фоновые запросы считались, и при быстрой работе приходила 429.
- «О системе → Зависимости»: значок «актуально / есть обновление» вынесен в отдельный столбец «Состояние», больше не липнет к номеру версии.
### Changed
- Поиск по разделам админки: ищет сразу на двух языках (имена разделов и слова-подсказки), терпим к окончаниям («входил» находит «входили»), находит параметры конфигурации по русским и английским словам («порт», «лимит запросов») и ведёт на страницу конфигурации с фильтром; тот же поиск работает в самой таблице конфигурации. Найдены также страницы «Не входили давно» и «Блокировки входа».
- Аудит: поле «Действие» ищет по части текста (`task` находит все действия с `task`); «Кто» остаётся точным.
- Минимальные версии: `argon2` ^0.45.2 (исправлен порядок параметров в PHC-строке хеша), `nodemailer` ^10.4.0 (в 10.2–10.4 нет ломающих изменений; добавлено `close({ force: true })` для пула).
### Not changed (ждёт решения)
- `jsdom` 30 → 31 и `i18next` 26 → 27 — крупные версии с ломающими изменениями; `otplib` 13.6 и `docx` 9.15 — списки изменений не удалось прочитать.

## [0.1.241]
### Fixed
- Справка CLI: описания команд `maintenance *` и `sessions *` (из 0.1.238) добавлены в каталог; два теста `cli-help` падали из-за их отсутствия.

## [0.1.240]
### Added
- Алерты (аудит R-11, R-12): квитирование (`ack`), заглушение ключа на срок (`mute`/`unmute`, до 30 суток), тишина на время режима обслуживания (опция `maintenance`) — заглушённый алерт записывается и считается, но не рассылается; кнопки на странице «Алерты».
- Второй канал: опция `channels` и `webhookChannel({url})` (только https, без переходов по редиректам, тайм-аут); достаточно одного сработавшего канала, ошибки каждого пишутся в `notify_error`.
- Эскалация `escalate({afterMs})`: критичные алерты без квитирования повторно уходят по всем каналам; пульс `heartbeat(url)` на внешний монитор; оба включаются в `alerts.watch(scheduler, { escalateAfterMs, heartbeatUrl })`.
- Новые колонки таблицы `alerts` добавляются сами при старте.

## [0.1.239]
### Added
- Блокировки входа (аудит R-08): `createFailureTracker().list()`; `accounts` отдаёт `lockouts()` и `unlockLockout(kind, key)`; в разделе «Пользователи» новая страница «Блокировки входа» со списком действующих блокировок (имя+адрес, имя, адрес, второй фактор) и кнопкой «Снять» (подтверждение пароля, запись `admin.user.unlock`). Включается опцией `userManagement.lockouts: { list, unlock }`, в workshop подключено.
### Decision
- Счётчики остаются в памяти процесса: перезапуск их обнуляет, это сказано на странице. В БД не пишем — иначе записью в базу можно было бы забивать диск неверными входами; долговременные запреты уже есть в `ban`. Из CLI блокировки не снять (это другой процесс, у него своя память) — для этого есть страница админки или перезапуск.

## [0.1.238]
### Added
- CLI (аудит R-09, часть): `maintenance status|on|off` (режим хранится в БД, работающий сервер подхватывает его за пару секунд; пишется в журнал) и `sessions list|revoke <имя>` (кто вошёл — числом сессий, без идентификаторов; выход пользователя везде, запись `admin.user.force_logout` с `via: cli`). Подключено в шаблон и в workshop. Остальные команды R-09 (tasks, config, mail, alerts, audit purge, объявления) — следующими версиями.

## [0.1.237]
### Added
- R-07: карточка пользователя в админке (`GET /admin/users/:id`: даты входа, активности и смены пароля, второй фактор, сессии без идентификаторов, устройства, последние события) и отчёт «давно не входили» (`/admin/users/inactive?days=N`) с массовым отключением (`stepUp`, письмо, журнал, пропуск последнего администратора и себя). `admin/user-activity.js`. Тесты в `admin-ops.test.js` (3).

## [0.1.236]
### Added
- R-06: действия «Сбросить второй фактор» и «Выпустить новые коды восстановления» в карточке пользователя (`stepUp`, журнал, не на себя); `auth.resetUserMfa`.
- R-22: пользователю уходит письмо о действиях администратора над его учётной записью: отключение/включение (готовые шаблоны `accountBanned`/`accountUnbanned`), смена роли, временный пароль, завершение сессий, сброс второго фактора, новые коды (`systemNotice`). В письмах нет паролей и кодов; сбой письма не мешает действию; в журнале `notified`. Тесты в `admin-ops.test.js` (3).

## [0.1.235]
### Added
- R-05: перед применением ожидающих миграций делается согласованная копия базы (`pre-migrate-<время>-v<версия>.db`, `VACUUM INTO` + `integrity_check`), хранятся `keep` (5) последних; не удалась копия — не применяется ничего. `runMigrations(db, dir, { backupDir, keep, skipBackup, onBackup })`, `migrate --no-backup` (отказ явный и пишется в журнал `db.premigrate.*`). Включено в workshop (при старте и в CLI) и шаблоне. Тесты: `migrator.test.js` (5).

## [0.1.234]
### Added
- R-04: `http.createTlsReloader` — горячая замена сертификата без перезапуска: сигнал SIGHUP (не Windows) и проверка времени изменения файлов раз в минуту. Новая пара сначала проверяется (`tls.createSecureContext`), неподходящая отклоняется, прежняя продолжает работать; журнал `tls.reload`. Подключено в workshop (основной и административный listener). Тест: `tls-reload.test.js` (3).

## [0.1.233]
### Added
- R-01: `admin.createStepUp` — готовое повторное подтверждение для опасных действий администратора (пароль + код TOTP, срок `maxAgeMs`, страница `/admin/confirm`, блокировка после 5 ошибок, возврат только на путь своего сайта, журнал `admin.stepup`). `security.stepUp.{enabled,maxAgeMinutes}`; doctor в production предупреждает, если выключено. Подключено в workshop (выключено по умолчанию). Тесты: `admin-step-up.test.js` (6), `security-checks.test.js`.

## [0.1.232]
### Added
- R-10: раздел «Почта» админки — кнопка «Отменить» у ожидающего письма (`queue.cancel(id)`, содержимое стирается) и «Очистить завершённые» (старше суток); оба действия идут через `stepUp` и пишутся в журнал (`admin.mail.cancel`, `admin.mail.purge`). Повтор неудавшихся не добавлен намеренно: содержимое письма стирается сразу после отправки или отказа. Тест в `admin-system.test.js`.

## [0.1.231]
### Added
- R-19: `security.secretsRotation` (`maxAgeDays`, `sessionSecretCreatedAt`, `totpKeyCreatedAt`, `backupKeyCreatedAt`); doctor проверяет возраст заданных ключей и предупреждает о старых. Без даты — «не записана» (ok), старые конфигурации не меняются. Тесты: `security-checks.test.js` (3).

## [0.1.230]
### Added
- R-18: на странице «Конфигурация» админки — список переменных окружения: какие заданы и откуда (`env`, `_FILE`, обе), без значений; переменные `DAS_*`, которые ничто не читает (опечатка), с подсказкой «возможно, имелась в виду …». `config.describeEnv`. Поиск страницы действует и на этот список. Тесты в `admin-system.test.js` (2).

## [0.1.229]
### Added
- R-02: `scheduler.registerStandardJobs(scheduler, {...})` — уборка сессий, журнала, банов, метрик, токенов/регистраций и отправленной почты одним вызовом; `standardJobsChecks` — проверка в doctor «Задачи очистки» (предупреждение, если не подключено). workshop и шаблон приложения переведены на него. Тесты: `standard-jobs.test.js` (5).

## [0.1.228]
### Fixed
- R-03 (внешний аудит): место копий `s3`/`webdav` отклоняется схемой с понятной ошибкой уже в `config check` (раньше принималось и падало при каждой копии).
- R-16: `cert renew` оставляет `*.bak-<время>` рядом с заменённой парой и сохраняет срок действия прежнего сертификата (раньше всегда 365 дней, без копии).

## [0.1.227]
### Added
- Вход через LDAP/AD в приложении: `accounts.mountAccountRoutes({ directory })`, привязка `directory_links`, создание записи при первом входе, аудит `auth.directory.provision`. Локальные аккаунты не затрагиваются, сбой каталога не блокирует пользователей.
- workshop: необязательный блок `ldap` в `app.config.js` (схема ядра `LdapConfigSchema`). Тесты: `accounts-directory.test.js` (5).

## [0.1.226]
### Added
- Prometheus: выгрузка состояния — `das_bans_active`, `das_security_incidents_open`, `das_alerts_24h`, `das_maintenance_mode`
  (`registerCoreGauges` принимает `maintenance`; workshop подключает). Тест в `metrics.test.js`.

## [0.1.225]
### Fixed
- Тесты после 0.1.222/0.1.224: выгрузка журнала (потоковая) — фейковый `res` получил `write`;
  плитка миграций показывается только при ожидающих — тест обновлён;
  `security-invariants`: две проверенные интерполяции (ряд `?` по числу id, константный фрагмент WHERE) внесены в список.

## [0.1.224]
### Changed
- Обзор админки: плитка «Миграции» показывается только пока есть неприменённые; вместо неё PID процесса, куча Node, нагрузка CPU за минуту (не на Windows), свободная и общая память системы, свободное место на диске с базой.

## [0.1.223]
### Added
- Публичная страница «О платформе» (`about.mountAboutPage`, `/about`): описание, версии ядра и приложений с их логотипами и ссылками на репозитории, лицензия MIT и держатель прав, автор, исходный код. Строка «Powered by DAS-Forge <версия>» на всех страницах ведёт на неё.
- `examples/workshop` подключает страницу (автор взят из владельца репозитория, замените при необходимости).

## [0.1.222]
### Added
- Журнал аудита: карточка события (`/admin/audit/event/<номер>`) со всеми полями, подробностями (`meta`) таблицей, хешами и переходами «все события запроса», «история объекта», «действия пользователя»; новые фильтры по объекту, номеру объекта и запросу (`audit.query({ requestId })`); кнопки периода «Сегодня» и «7 дней».
### Changed
- Выгрузка журнала (CSV и JSON) идёт потоком по частям и больше не обрезается на 5000 строках; в неё добавлены `meta`, `hash`, `prevHash`; в журнал пишется одна запись `admin.audit.export` с числом строк и форматом.

## [0.1.221]
### Changed
- Формы фильтров и создания (раздел «Пользователи» и остальные `adm-filters`): поля растягиваются в ряд, кнопки «Найти» и «Создать» стоят на одной линии с полями и той же высоты, а не падают на вторую строку.

## [0.1.220]
### Added
- Самостоятельная регистрация (`auth.registration`, по умолчанию выключена): страницы `/register` и `/register/confirm`, ссылка «Регистрация» на странице входа. Учётная запись создаётся только после перехода по ссылке из письма (переключатель `requireEmailConfirmation`). Фильтры от ботов: скрытое поле, минимальное время заполнения, лимиты на адрес и на e-mail; занятый логин или e-mail не раскрывается. Всё пишется в аудит (`auth.registration_requested`, `auth.registration_bot`, `auth.registered`).
### Changed
- Подсказка у курсора на графиках показывает только значение (без подписи оси).

## [0.1.219]
### Changed
- Графики: у указателя мыши появляется компактная подпись со значением под курсором (метка и число), она следует за мышью и работает и в развёрнутом графике. Раньше значение показывала только медленная подсказка браузера.

## [0.1.218]
### Added
- Обзор админки: у счётчиков (пользователи, сессии, записи аудита, база, память) можно задать лимит (`createAdmin({ limits })`): показывается «значение из лимита» и полоса, жёлтая с 80 %, красная со 100 %, сверху заметка «Близко к лимиту» или «Лимит превышен».
- `examples/workshop` задаёт демонстрационные лимиты (база 1 ГБ, аудит 5 млн записей, сессии 10 000).

## [0.1.217]
### Changed
- Блокировка входа жёстче: пятая неудача блокирует на 5 минут (было 30 с), каждая следующая удваивает до 24 часов (было 15 минут); счётчик обнуляется после суток тишины (`security.lockout.resetAfterMs`). Общий бюджет по одному логину ограничен часом, чтобы блокировку нельзя было использовать против владельца.
- Шапка страницы переносится на узком экране: переключатели языка и темы больше не обрезаются; кнопка «Выйти» той же высоты, что соседние.
- Внешний аудит ядра лежит в `docs/audit-core-external.md`.

## [0.1.216]
### Added
- Модуль `notifications`: общий приёмник уведомлений людям (`notify`, `notifyRole`, чтение и отметка только владельцем, безопасные ссылки, очистка), личный выбор категорий и минимальной важности (`setPref`), страница `mountNotificationsPage`, колокольчик `bellHtml` с числом непрочитанных.
- Шапка: `renderAppShell({ bellHtml, userBadge })` — колокольчик и значок типа учётной записи; `createAdmin({ notifications })` показывает их и в админке.
- `createAlerts({ onRaised })`: хук на каждый новый алерт.
- `examples/workshop`: колокольчик, страница `/ui/notifications` с настройкой «Безопасность» и «Работа системы»; новые алерты уходят администраторам.
### Fixed
- e2e мастерской: общий лимит запросов отвечал 429 на частые переходы; сервер e2e его поднимает (`DAS_E2E=1`, только `e2e/start.js`).

## [0.1.215]
### Added
- Поиск по разделам админки: поле над меню на каждой странице и страница `/admin/search?q=`; по названию и по словам, под которыми раздел ищут (RU/EN, `src/admin/search.js`), в обеих областях при `controlPath`. `renderAppShell({ navTopHtml })` — слот над меню.

## [0.1.214]
### Added
- Меню администрирования разбито на группы (Безопасность, Система, Обслуживание, Прочее; «Пользователи» сразу под «Обзором»); `renderAppShell`: пункт навигации `{ heading }` — заголовок группы, не ссылка.
- `createAdmin({ controlPath })`: область «Управление приложением» (по умолчанию выключена). Резервные копии, режим обслуживания, объявление, задачи, почта и рассылка переезжают под `controlPath` со своим меню, меткой и начальной страницей; оповещения о них остаются на «Обзоре» и ведут в новую область.
### Changed
- `examples/workshop` включает `controlPath: '/control'`; ссылки и e2e обновлены.

## [0.1.213]
### Added
- Раздел «Инциденты»: важность цветным значком (высокая красный, средняя янтарный, низкая синий).
- «Обзор» админки: оповещение об открытых инцидентах безопасности со ссылкой в раздел; красное, если есть инцидент высокой важности или просрочен срок уведомления, янтарное в остальных случаях; нет открытых — оповещения нет.

## [0.1.212]
### Added
- Графики на обзоре админки: клик по графику (или кнопка ⤢ в заголовке, с клавиатуры Enter) открывает его крупно в диалоге; Esc, клик мимо и «Закрыть» закрывают. График в диалоге — копия SVG, не разбор текста.
- Значение при наведении теперь легко поймать: у столбцов область наведения на всю высоту графика (короткий столбец так же доступен, как высокий), у точек линии круг радиусом 9, под курсором лёгкая подсветка. Подпись `<title>` с меткой и значением осталась.
- Тексты: `chartExpand` (админка), `dialogClose` (RU/EN).

## [0.1.211]
### Changed
- Страница `/policy/license` состоит из двух частей: неизменяемая часть платформы (пояснение и оригинальный текст MIT, держатель прав — `createPolicy({ platformCopyright })`, по умолчанию `DAS-Forge contributors`) и под ней редактируемое соглашение владельца приложения. Правка соглашения часть платформы не убирает. Экспорт `PLATFORM_LICENSE`, `MIT_TEXT`.

## [0.1.210]
### Fixed
- Workshop: на страницах приложения имя пользователя в шапке было простым текстом, а название приложения не вело на главную. Теперь имя ведёт в настройки учётной записи (`/ui/account`), название приложения — на главную (`/ui`), как уже было в админке. Тест в `examples/workshop`.

## [0.1.209]
### Added
- `audit.logSpreadsheetImport(db, ctx, { buffer, fileName, read, mapped, error })`: запись об импорте таблицы в журнал аудита (SHA-256 и размер файла, число прочитанных, принятых и отклонённых строк, счётчики кодов ошибок; без значений ячеек).

## [0.1.208]
### Added
- `mapRows(..., { schema })`: второй шаг проверки схемой Zod (или любым объектом с `safeParse`); ошибки `SCHEMA` (по столбцу замечания) и `SCHEMA_ERROR`; результат разбора возвращается как данные строки.
### Changed
- `mapRows`: ключи `unique` запоминаются только у принятой строки (раньше запоминались и у отклонённой по другому столбцу).

## [0.1.207]
### Added
- `skipHiddenColumns` для `.xlsx` (`readWorkbook`, `streamSheet`): значения скрытых столбцов не читаются, столбцы остаются на местах пустыми. Для `.ods`, `.xlsb`, `.xls` — `BAD_OPTION`.

## [0.1.206]
### Added
- `dates: 'serial'` у чтения `.xlsx`, `.xlsb`, `.xls` и `streamSheet`: номер дня вместо даты (для `.ods` — `BAD_OPTION`).
- `xlsx.WRITE_LIMITS` и `xlsx.LIMIT_NOTES`.
### Changed
- Все пределы вынесены в `src/xlsx/limits.js`; `DEFAULT_LIMITS` и `STREAM_LIMITS` теперь заморожены (значения не менялись).

## [0.1.205]
### Added
- Писатель: гиперссылки. Ячейка `{ value, link }`, внешняя ссылка только `https:`, `http:`, `mailto:`; остальное, адрес с логином и паролем, пробелы, длиннее 2000 знаков, больше 65 530 ссылок на лист — `BAD_LINK`. Часть связей листа пишется в обычной и потоковой сборке.

## [0.1.204]
### Fixed
- Число в ячейке с форматом «Текст» (`@`) в `display` показывалось пустой строкой; теперь как «Общий».
- Формат с годом эры `e` (например `[$-404]e/m/d`, Тайвань) показывал букву `e`; теперь год эры (113 для 2024).
### Changed
- Писатель отказывает (`BAD_SHEET`), если `merges` задевает строку заголовка при включённом автофильтре: Excel показывает такие заголовки пустыми. Нужен `autoFilter: false` или объединение ниже заголовка.

## [0.1.203]
### Added
- `xlsx.streamSheet(buffer, opts)`: построчное чтение одного листа `.xlsx`; лист распаковывается по ходу, строки не копятся (на 300 тысячах строк пик памяти около 100 МБ вместо около 600 МБ). Те же отказы и проверки архива, `limits.maxSheetBytes`, `STREAM_LIMITS`, `NO_SUCH_SHEET`, CDATA в потоковом листе не принимается.
- `xlsx.buildWorkbookStream(book)`: потоковая запись книги из итерируемых и асинхронно итерируемых `rows`; ошибка посреди выгрузки обрывает поток.
- Зип-слой: `stream` и `writeStream` (yauzl/yazl), `maxPartBytes` у `read`; в XML — построчная порционная подача `streamTokens`.
### Changed
- Разбор строк листа вынесен в отдельный автомат (`RowParser`), общий для обычного и потокового чтения; результат `readWorkbook` не изменился (сверено на ~98 700 ячеек).

## [0.1.202]
### Added
- `buildWorkbook`: `conditional` — цвет ячеек по правилу (условное форматирование): `equals`, `notEquals`, больше/меньше, `between`, `contains`, стиль из `bold`, `italic`, `color`, `fill`, `border`. Статус сохраняет цвет по значению и после правки человеком. Неясное правило — `BAD_SHEET`/`BAD_STYLE`.

## [0.1.201]
### Added
- `buildWorkbook`: стили из безопасного набора (`style`/`headerStyle` столбца и `style` ячейки: жирный, курсив, перенос, цвет и заливка из палитры или `#RRGGBB`, рамка, выравнивание), `merges` (объединение ячеек), `freezeColumns`, `tabColor`, `print` (ориентация, бумага, по ширине страницы, повтор заголовка). Недопустимый стиль — `BAD_STYLE`; пересекающиеся объединения — `BAD_SHEET`.
- Формулы: префикс `_xlfn.` для функций новее Excel 2007 (вне кавычек); функции, возвращающие массив, отклоняются (`BAD_FORMULA`).

## [0.1.200]
### Added
- `readWorkbook` отдаёт для каждого листа `tables` (таблицы Excel: имя, диапазон, есть ли строка заголовков и итогов, имена столбцов). `mapRows(rows, spec, { table })` берёт первую строку таблицы за заголовок, читает только её ячейки без итоговой строки; номера строк в ошибках остаются листовыми.
- `mapRows`: `index` у столбца (номер с 0 или буквы), `header: false` и `firstRow` для листов без заголовка, `headerRow` (номер строки заголовка прямо), `validate(значение, запись)` (код ошибки или `false`), `hint` в `NOT_ALLOWED` с ближайшим допустимым значением («Используеться» → «Используется»).
### Docs
- Полная сверка документации: таблица «читаем / пишем / отказываем» в руководстве, описание таблиц Excel и новых опций `mapRows`, зависимости, раздел 0 аудита открытых таблиц, `doc-audit.md`, `roadmap-gaps.md`.

## [0.1.199]
### Added
- Чтение «как показано»: опции `display: true` и `locale: 'en'|'ru'` у `readWorkbook`, `readOds`, `readXlsb`, `readXls`, `readSpreadsheet`, `readSpreadsheetIsolated` добавляют к листу матрицу `shown` (текст ячейки, как её видит человек) рядом с типизированными `rows`.
- Движок числовых форматов `xlsx/numfmt.js` (`createFormatter`): разделы и условия, `0 # ?`, тысячи и масштаб запятыми, проценты, `E+`, дроби, даты/время (`m` — минута или месяц по соседям, `[h]`, доли секунд, AM/PM), системные `[$-F800]`/`[$-F400]`, русские месяцы и разделители, ошибки Excel по коду (`#N/A`).
- Сверка с LibreOffice на ~98 700 ячеек реальных файлов (xlsx против ods, xls и xlsb против xlsx): расхождения только там, где LibreOffice сам иной (случайные числа, пересчёт ошибок, 1900-й год, нулевой результат строковых формул в его xls).

## [0.1.198]
### Added
- `xlsx.readSpreadsheetIsolated` — чтение файла в отдельном потоке: потолок памяти (`RESOURCE_LIMIT`), время (`TIMEOUT`), пустое окружение, остановка по `signal`; для файлов от посторонних.
- `readSpreadsheet`: `timeoutMs` (`TIMEOUT`) и `hiddenSheets: 'include'|'skip'` с предупреждениями `HIDDEN_SHEETS_READ` / `HIDDEN_SHEETS_SKIPPED`.
### Fixed
- `mapRows`: `pattern` запускался на тексте любой длины (риск ReDoS на ячейке до 32 767 знаков) — теперь сначала проверка длины (`max` столбца, иначе 1000); `pattern` с флагом `g`/`y` на разных строках давал разные ответы — флаги отбрасываются.
### Tests
- Вспомогательные заглушки для потоковых тестов вынесены в `test/helpers/` (`fake-zip.js`, `hang-zip.js`, `oom-zip.js`).

## [0.1.197]
### Fixed
- **CSV для Excel.** Выгрузки реестра обработки и журнала аудита из админки открывались в русском Excel кракозябрами и в одной колонке: файл был без метки UTF-8 и с запятой вместо `;`. Теперь `writeCsv(rows, { excel: 'ru' })` пишет метку UTF-8 и `;` (для `en` — запятую); админка берёт язык интерфейса, `privacy registry --format csv` — язык реестра. `delimiter` и `bom` по‑прежнему главнее. Читатель `parseCsv` понимает такой файл без настроек.

## [0.1.196]
### Added
- `xlsx.readXls` — чтение `.xls` (Excel 97–2003, BIFF8): собственный разбор контейнера OLE2 (`cfb.js`: проверка каждого сектора и цепочки, петли, выход за файл, ложные размеры, малые потоки) и записей с проверкой границ; общие строки с `CONTINUE` и сменой 8/16 бит, даты по формату, RK/MULRK, результаты формул (число, строка, логическое), объединения, скрытые листы и строки; отказ для зашифрованных, с макросами, с внешними ссылками (опция `externalLinks`), Excel 5 и старше.
- `readSpreadsheet` узнаёт `.xls` (`format: 'xls'`); зашифрованный `.xlsx` (тот же контейнер) отклоняется как `ENCRYPTED`.
### Fixed
- `readXlsb`: число RK с дробной частью и старшим битом (отрицательные и большие) приводило к исключению `ERR_OUT_OF_RANGE` вместо значения.
### Verified
- 8 `.xls` из набора hucre (юникод, даты, разреженные листы, общие строки, формулы): значения совпали с xlsx, который из них сделал LibreOffice; ваши реальные таблицы (заявки, «Титова», объекты), сохранённые в `.xls`, читаются идентично исходным `.xlsx`, включая скрытые листы; 6000 уникальных строк с кириллицей и юникодом (продолжения `CONTINUE`).
- Фаззинг `.xls` (400 случаев по контейнеру и записям): только `XlsxError`.

## [0.1.195]
### Added
- `xlsx.readOds` — чтение `.ods` (OpenDocument): типы значений, даты и время, повторы строк и ячеек без раскрытия пустых, объединения, скрытые листы (по стилю), заметки/рисунки/вложенные таблицы не попадают в текст; отказ для зашифрованных, с макросами (Basic/Scripts), с внешними таблицами, с типом документа.
- `xlsx.readXlsb` — чтение `.xlsb` (двоичный Excel): запись за записью с проверкой границ, числа RK, общие строки, даты по формату, 1904, скрытые листы/строки, объединения; повреждённый файл — `BAD_BINARY`.
- `xlsx.readSpreadsheet` — один вход для `.xlsx/.xlsm`, `.xlsb`, `.ods` по содержимому файла; результат того же вида + `format`.
- Параметр `externalLinks: 'refuse'|'ignore'` у всех читателей (по умолчанию отказ; `ignore` читает сохранённые значения и добавляет `EXTERNAL_LINKS_IGNORED`).
### Verified
- На присланных файлах: пять `.ods` и три `.xlsb` читаются; `sample_1.ods` дал те же значения, что и xlsx, который из него сделал LibreOffice; `.xlsb` совпал с LibreOffice во всём, что тот вычислил (результаты динамических массивов LibreOffice не выдаёт, Excel их хранит — мы читаем сохранённые).
- Фаззинг (по 300 случаев) для `.xlsb` и `.ods`: любая порча даёт `XlsxError`, ни падений, ни зависаний.

## [0.1.194]
### Fixed
- **`xlsx`: порча текста на записи.** Текст вида `_x0041_` Excel читает как букву «A» (так же читал и наш читатель), поэтому при записи и чтении текст менялся. Теперь начало такой последовательности экранируется (`_x005F_`); проверено круговым чтением и в LibreOffice. Касается текста ячеек, заголовков и строковых результатов формул.
### Added
- `xlsx`: имя листа «History» (без учёта регистра) зарезервировано в Excel — теперь `BAD_SHEET`.
### Documentation
- `docs/spreadsheet-audit.md`: проверки при записи (имена листов, экранирование XML, пределы) и устройство zip‑читателя в hucre, ExcelJS и excelize разобраны по присланному коду; «по памяти» осталось только про сторонние библиотеки без исходников.

## [0.1.193]
### Changed
- `xlsx`: словарь атрибутов XML строится без прототипа (`Object.create(null)`): имена приходят из файла.
### Documentation
- `docs/spreadsheet-audit.md`: SheetJS 0.20.3 разобран по коду (размеры из заголовка zip, отсутствие пределов, проглатывание ошибок, `sanitizeLinks` только против `javascript:`), таблица сравнения дополнена.

## [0.1.192]
### Fixed
- Тест `sendTest` проверял выключенную почту, передав готовый транспорт, а сервис с транспортом считается включённым (так задумано для тестов). Теперь выключенный сервис создаётся без транспорта. Код не менялся.
### Проверено
- Прогон 0.1.190 у владельца: ядро 1149 из 1150 (единственное падение — этот тест), workshop 133 из 133; блок xlsx с настоящими yauzl/yazl выполнился и прошёл.

## [0.1.191]
### Added
- Модуль `csv` (`@das-forge/core/csv`): `writeCsv` с защитой от формул по умолчанию, BOM, разделитель `;`; `parseCsv` с разбором кодировки (BOM, UTF-8, запасная windows-1251), автоопределением разделителя и пределами; `escapeFormula`/`unescapeFormula`.
- `docs/spreadsheet-audit.md`: аудит hucre, ExcelJS, excelize и SheetJS (по коду; SheetJS — только каркас) и список переносимого в ядро.
- `xlsx`: предел текста ячейки при чтении (32 767, `CELL_TOO_LONG`), ошибка на часть, не помещающуюся в строку; фаззинг читателя (400 случаев с зерном); тест `__proto__` в заголовке.
### Fixed
- **Безопасность:** `audit export --format csv` в CLI не защищал от формул (имя `actor` задают пользователи). Теперь все три CSV-экспорта (аудит в админке, реестр обработки, CLI) идут через `csv.writeCsv`.
- Писатель xlsx: начало текста с перевода строки или `|` тоже получает стиль «текст».
### Не проверено
- Реальные yauzl/yazl, открытие файлов в Excel; SheetJS по коду.

## [0.1.190]
### Changed
- `xlsx`: имена частей архива приводятся к одному виду (регистр, `\\`, ведущий `/`) — по образцу excelize; макрос и внешние ссылки нельзя спрятать необычным написанием пути.
### Documentation
- Раздел «xlsx» в `docs/guide/02-modules.md` описывает всё из 0.1.188–0.1.190.
### Сверка с открытыми проектами (исходники пересмотрены)
- excelize (Go): лимиты распаковки, нормализация имён частей, ошибка 1900 года, набор встроенных форматов дат — совпадает с нашим; временные файлы для больших листов у нас не нужны (лимит 20 000 строк).
- ExcelJS: лимитов на размер нет вовсе, `_xHHHH_` не декодируются, формат `[h]:mm` читается как дата — у нас это исправлено.
- hucre: предел степени сжатия 1032:1 (потолок deflate) вместо нашего 500 — меньше ложных отказов; длина формата числа ограничена 255 знаками; границы по ячейкам при редком заполнении (A1 и XFD1048576) у нас закрыты пределами строк и столбцов.
- SheetJS: на GitHub остался только каркас (исходники переехали на git.sheetjs.com), не разобран.

## [0.1.189]
### Changed
- `xlsx`: разбор XML заменён линейным сканером (без регулярок: нет задержек на специально составленном входе); невалидный XML — `BAD_XML`; любые префиксы пространств имён (`x:row`), ячейки без адреса, книга ищется через `_rels/.rels`, листы-диаграммы пропускаются (`NON_WORKSHEET_SKIPPED`).
- Архив проверяется до распаковки: дубли имён (`DUPLICATE_ENTRY`), заявленный размер, степень сжатия (`ZIP_BOMB`).
- `readWorkbook`: опции `skipHiddenRows`, `signal` (отмена; чтение уступает циклу событий).
- `mapRows`: десятичная запятая/точка и разделители тысяч, номер дня Excel в столбце-дате, `default`, `unique` (`DUPLICATE`), `normalize`, `duplicateColumns`.
- `buildWorkbook`: выпадающие списки (`list`), свойства документа (`title`, `creator`, `created`), пересчёт формул при открытии, кэш текстовых и логических значений формул.
### Не проверено
- Реальные yauzl/yazl, `checkArchive` на настоящем архиве, открытие файлов в самом Excel.

## [0.1.188]
### Fixed
- `xlsx.readWorkbook`: ложный отказ «MACROS» для обычных файлов procure-it (в шаблоне Excel есть тип по умолчанию для `.bin` с `macroEnabled`). Теперь решает тип главной части и реальные части с макросами.
- Время без даты читалось как `null` (теперь `Date` на 1899-12-30), длительность `[ч]:мм` читалась как дата (теперь число), сутки 1–60 в системе 1900 сдвигались на день.
### Added
- `readWorkbook`: опция `macros: 'ignore'` для `.xlsm` (макросы не открываются и не запускаются), `merges` в листе и `fillMergedCells`.
- Тесты на файлах из openpyxl, xlsxwriter, LibreOffice, Excel (.xlsm таблица оборудования IT Assets: 3 листа, 345/383/97 записей; 15 файлов procure-it).
### Не проверено
- Реальные yauzl/yazl и открытие сгенерированных файлов в самом Excel.

## [0.1.187] — текущая версия
### Добавлено
- Модуль `xlsx`: выгрузка и загрузка Excel без внешней библиотеки (на yauzl/yazl). `buildWorkbook` (форматы столбцов, формулы только в виде `{ formula, value }` с проверкой, текст всегда как текст, одинаковые данные дают одинаковый файл), `readWorkbook` (строгие лимиты, отказ для макросов, внешних ссылок, зашифрованных и старых файлов, XML с DOCTYPE и сущностями; формулы не вычисляются), `mapRows` (сопоставление строк с полями для импорта с ошибками по строкам и столбцам). Экспорт `@das-forge/core/xlsx`.
- Тест `xlsx` (17 проверок): на подставном архиве проходит в любой среде, блок с настоящими yauzl/yazl работает там, где они установлены.
- Не проверено: блок теста с настоящими yauzl/yazl и открытие созданного файла в Excel и LibreOffice (в песочнице их нет).

## [0.1.186]
### Добавлено
- «Обзор» админки: выбор периода (24 часа, 7 дней, 30 дней) и больше графиков: запросы, ошибки 4xx, ошибки 5xx, среднее время ответа, успешные и неудачные входы (по журналу аудита), активные сессии, размер базы, очередь почты. Часы без данных остаются пустыми (линия прерывается), а не падают в ноль.
- `createMetrics`: `set(имя, значение)` для уровней (последнее значение за час), `periodSeries(имя, период, { mode })`, `periodAverage(суммы, число, период)`; middleware пишет время запроса `http.ms` и ошибки 4xx. Панель замеряет сессии, размер базы и очередь почты раз в 5 минут.
- Workshop: главная страница стала витриной (живые показатели, группы возможностей со ссылками по правам, «Что попробовать»), тест `home.test.js`.
- Не проверено: вид графиков и главной в браузере; тесты `admin`, `admin-ops`, `i18n-core-catalog` и тесты workshop (`home`, `messages`, `no-english-in-ru`) проходят в песочнице.

## [0.1.185]
### Добавлено
- Раздел админки «Реестр обработки» (опция `processingRegistry`): таблица реестра на языке интерфейса, список модулей без цели или основания, скачивание md/csv/json (аудит `admin.registry.export`). Подключено в workshop и шаблоне; пространство имён `admin-registry` в каталоге переводов.
- e2e `admin-paging.e2e.js`: постраничный список и кнопка «Развернуть» на 27 инцидентах, раздел «Реестр обработки» и его CSV.
- Не проверено: e2e не запускались (возможен лимит запросов при 27 подряд созданных инцидентах); e2e рассылки не сделан, потому что в e2e-сервере почта выключена.

## [0.1.184]
### Добавлено
- Раздел «Почта»: форма «Проверка отправки». `email.service.sendTest({ to, locale })` отправляет одно письмо сразу, минуя очередь, и возвращает настоящий результат; в админке видно «отправлено» или код ошибки (без текста ответа сервера). Нужно повторное подтверждение пароля; аудит `admin.mail.test` с сокращённым адресом. Тесты в `admin-ops` и `email`.
- В `docs/roadmap-gaps.md` раздел «Очередь работ» со всеми запланированными и не доведёнными пунктами.
- Не проверено: письмо через настоящий SMTP-сервер.

## [0.1.183]
### Добавлено
- Справка по всем командам CLI (`help`, `<команда> --help`): описание, использование, параметры и примеры, на русском и английском (`packages/core/src/cli/help.js`). Язык: `--lang ru|en`, иначе язык системы. Заголовки списка, предупреждение о неизвестном параметре и сообщение о неизвестной команде тоже двуязычны. Тест `cli-help`: у каждой команды есть справка.
- Не сделано: сообщения, которые команды печатают при работе (результаты, ошибки), остаются английскими, кроме `doctor` и `privacy registry`.
- Не проверено: вывод справки в консоли Windows (кодировка кириллицы).

## [0.1.182]
### Добавлено
- Диагностика на русском: `health.localizeDoctor(отчёт, locale)` переводит категории, названия и сообщения всех проверок ядра (среда, база, хранилища, безопасность, защита, приложение, зависимости, сертификат, почта). Раздел «О системе» показывает отчёт на языке интерфейса; `doctor --lang ru|en` (по умолчанию язык системы) для текста, `--json` остаётся английским. Названия проверок в данных не меняются.
- Тест `health-localize`: каждое название проверки, написанное в ядре, имеет русский перевод.
- Не проверено: вид раздела «О системе» в браузере, `doctor` на Windows.

## [0.1.181]
### Исправлено
- «Политики»: переключатель RU/EN над текстами менял язык всего интерфейса (параметр `?lang=` обрабатывается общим механизмом языка). Теперь он использует отдельный параметр `?textlang=` и только выбирает, на каком языке редактируется текст; язык интерфейса остаётся прежним. Тест добавлен.
- Не проверено: поведение в браузере.

## [0.1.180]
### Документация
- Сверка кода и руководств скриптом (действия аудита, команды CLI, опции `createAdmin`, пространства имён, разделы настроек, ссылки): добавлен модуль `observability` в «Модули ядра», описаны вкладки языков и текст лицензии в `policy`.
- `docs/maturity-audit.md` приведён к 0.1.180 (инциденты, реестр обработки, метрики, рассылка, постраничные списки, отдельный порт админки); в `docs/doc-audit.md` раздел «Сверка 0.1.180».
- Не проверено: сборка страниц `docs/pages` и переходы по ссылкам в браузере.

## [0.1.179]
### Добавлено
- Метрики Prometheus: модуль `observability` (`createPrometheusMetrics`, `registerCoreGauges`), `GET /metrics` за настройкой `observability.metrics.enabled` (выключено). Счётчик и длительность запросов по шаблону маршрута, метрики процесса, сессии, очередь почты, возраст последней копии. Эндпоинт открыт только адресам из `allowIps` (по умолчанию эта машина) или владельцу токена (`observability.metrics.token`), остальным 404. Подключено в workshop и шаблоне.
- Зависимость `@prometheus-io/client` `0.16.0` (точная версия, подгружается только при включённых метриках).
### Исправлено
- Окно смены пароля и страница учётной записи показывали «минимум 8 символов»: длина берётся из действующей парольной политики (для администраторов — их длина), в тексте и в ограничении поля.
- Диагностика («Последняя копия», «Проверка цепочки аудита») не видела того, что сделано руками: время последней копии теперь берётся как позднейшее из записи задачи и самого свежего файла копии; успешная «Проверить цепочку» на странице «Аудит» записывается как проверка. Сама диагностика по-прежнему только читает.
- e2e: раздел «Почта» существует только при включённой почте, сценарий больше не требует его без неё; добавлены «Инциденты», «Парольная политика», «Политики».
### Не проверено
- Версия `0.16.0` и совместимость API с настоящим пакетом: в моей среде нет доступа к реестру npm, тесты идут на заглушке клиента. После `npm install` обновится `package-lock.json` (без этого `check-lock` и `npm ci` будут жаловаться). Работа `/metrics` на настоящем сервере и в Prometheus. Полный `npm test`.

## [0.1.178]
### Добавлено
- Реестр обработки персональных данных: `privacy.buildProcessingRegistry({ moduleRegistry, config })` и `privacy.formatProcessingRegistry(..., { format, lang })`; записи платформы со сроками из настроек и записи модулей из `dataSubject.purpose|legalBasis|retentionDays`; пробелы перечисляются.
- Команда `privacy registry [--format md|csv|json] [--lang ru|en] [--out файл]` (опции `registryFn`, `formatRegistryFn` в `registerPrivacyCommands`); подключено в workshop и шаблоне.
### Не проверено
- Полный `npm test`. Тексты записей платформы (цели, основания, сроки) нужно сверить с юристом.

## [0.1.177]
### Добавлено
- Админка: раздел «Рассылка» (`/admin/broadcast`): служебное письмо всем действующим пользователям с адресом или одной роли, отдельное письмо каждому через очередь почты; «Отправить тест мне»; подтверждение перед отправкой; в аудит `admin.broadcast.send|test` (без текста письма). Тексты ru и en.
### Не проверено
- Отправка настоящим SMTP-сервером, вид раздела в браузере, полный `npm test`.

## [0.1.176]
### Добавлено
- Пагинация во всех длинных списках админки (пользователи, аудит, баны, сессии, инциденты, алерты, очередь почты): по 25 строк, «Назад/Вперёд», «Показано N из M» и кнопка «Развернуть» с подгрузкой при прокрутке (`admin/paging.js`). Источники получили `offset` и счётчики (`bans.count`, `alerts.count`, `incidents.count`, `queue.list({ offset })`).
- «Политики»: третий текст «Лицензионное соглашение» (заглушка ru/en, страница `/policy/license`, ссылка в подвале); старая таблица текстов перестраивается при первом запуске без потери записей.
- «Политики»: один язык за раз с переключателем RU/EN вместо четырёх блоков.
- Админский слушатель (`server.admin.port`) при адресе по умолчанию слушает и `127.0.0.1`, и `::1` (`http.listenAdmin`), так что `localhost` работает при любом разрешении имени.
- Стартовая шапка показывает адрес админки на её порту (и `localhost`), а не на основном.
### Изменено
- Окна «Действия» в списке пользователей обрабатывают нажатия через общий обработчик, поэтому работают и в строках, подгруженных при прокрутке.
### Не проверено
- Работа «Развернуть» и подгрузки в настоящем браузере (в том числе окна «Действия» в подгруженных строках), два слушателя админки на настоящем сервере, перестройка таблицы политик на существующей базе. Полный `npm test`.

## [0.1.175]
### Добавлено
- Реестр инцидентов безопасности: `privacy.createIncidentRegister(db, { firstNoticeHours, detailsHours })`: заведение, обновление, список, просроченные сроки; в аудит `privacy.incident.declare|update`.
- Админка: раздел «Инциденты» (опция `createAdmin({ incidents })`), тексты ru и en.
- Команды `privacy incident declare|list|show|update` (опция `incidents` в `registerPrivacyCommands`). Подключено в workshop и шаблоне.
### Не проверено
- Полный `npm test`, вид раздела в браузере. Сроки 24/72 часа нужно сверить с юристом.

## [0.1.174]
### Добавлено
- Админка, «Пользователи»: действие «Снять блокировку входа» (`POST /admin/users/:id/unlock`) при наличии `userManagement.onUnlock`; в аудит `admin.user.unlock`. Тексты ru и en. В примере workshop хук сбрасывает счётчики неудачных входов.
### Исправлено
- Тест `release-check`: пока в `SECURITY.md` и `CODE_OF_CONDUCT.md` не подставлены контакты, допустимы только замечания про заглушки; любые другие замечания по-прежнему проваливают тест.
### Не проверено
- Полный `npm test`, вид окна «Действия» в браузере, снятие реальной блокировки после серии неверных паролей.

## [0.1.173]
### Добавлено
- Отдельный слушатель администрирования: `server.admin.port` (и `server.admin.host`, по умолчанию `127.0.0.1`). Панель отвечает только там, на адресе приложения пути `/admin` дают 404. `http.resolveAdminListener`, `http.adminGate`; подключено в workshop и шаблоне, закрывается при остановке. Раньше параметры `server.admin.*` числились в схеме, но ничего не делали.
- Проверка диагностики «Administration address» (категория Hardening): предупреждение, если приложение слушает не только loopback, а панель не вынесена.
- Действия консольных команд пишутся от имени `cli/<пользователь ОС>` (`cli.cliActor`), раньше просто `cli`.
### Не проверено
- Работа двух слушателей на настоящем сервере (запуск, 404 на основном порту, вход на порту админки, остановка), туннель SSH, Docker с закрытым портом; полный `npm test`.

## [0.1.172]
### Добавлено
- `docs/roadmap-gaps.md`: сверка первоначальной дорожной карты с кодом: что сделано (в том числе иначе), что не сделано и стоит решить, что ждёт приложений платформы, предлагаемая очередь.
### Удалено
- Параметр конфигурации `security.adminMtls`: в схеме и документации он числился, но поведения за ним не было (параметр без действия создаёт ложное чувство защиты). Конфигурация с этим ключом теперь отвергается как опечатка.
### Не проверено
- Сверка выполнена чтением плана и поиском по коду, без запуска; пункт «нет» значит «в коде нет ни реализации, ни упоминания». Тест `config-strict` после удаления ключа в среде разработки не прогонялся (`toBeInstanceOf` в моей заглушке не работает): проверьте на вашем `npm test`.

## [0.1.171]
### Добавлено
- Файлы для публичного репозитория: `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, шаблоны issue (ошибка, предложение; пустые issue выключены, уязвимости ведут на приватную форму), шаблон pull request, `.github/CODEOWNERS` (закомментирован). Ссылки на них в README.
- `release:check` теперь требует наличия этих файлов и отсутствия заглушек `<SECURITY_CONTACT>` и `<CONDUCT_CONTACT>`.
- В «Эксплуатации» раздел «Подготовка репозитория к публикации»: что уже лежит и что остаётся сделать в настройках GitHub.
### Не проверено
- Шаблоны issue и pull request GitHub не отрисовывались (проверьте на своём репозитории: форма «Ошибка» и меню «New issue»); `release:check` с заглушками в действии. Тексты кодекса поведения и правил участия — на ваше чтение: они от лица проекта.

## [0.1.170]
### Изменено
- Сверка и расширение документации (каждая 10-я сборка): справочник событий журнала в «Безопасности» (все события ядра), таймауты SMTP в «Конфигурации», разделы о парольной политике, известных устройствах и `deps` в «Модулях ядра», строка «См. также» со ссылками в конце каждого руководства, запись о сверке в `docs/doc-audit.md`. Сверка выполнена сценарием: события журнала, команды CLI, ключи конфигурации и опции `createAdmin` теперь все упомянуты в руководствах; битых ссылок между Markdown-файлами нет.
### Не проверено
- Текст читался и сопоставлялся с кодом, но не запускался; описания страниц админки (внешний вид) — по коду, не по браузеру.

## [0.1.169]
### Добавлено
- CLI `deps`: `list`, `licenses [--allow]`, `audit`, `outdated [--fail]`, `check` (флаги `--dev`, `--json`). Лицензии берутся из lock-файла (при отсутствии — из `package.json` пакета), SPDX-выражения (`OR`, `AND`, скобки) разбираются; уязвимости — от того же сервиса советов реестра, что и диагностика; принятые `security.dependencyAudit.ignore` не считаются. Код 3 при проблемах, код 1, если реестр недоступен. `cli.registerDepsCommands`, `cli.judgeLicense`, `cli.lockLicenses`; подключено в workshop и в шаблоне.
### Не проверено
- Настоящий реестр (в среде разработки недоступен): ответы подставлены тестами; запуск `app deps check` в вашей сети (прокси, `NODE_USE_ENV_PROXY`); полный `npm test`.

## [0.1.168]
### Изменено
- `docs/maturity-audit.md` приведён в соответствие с кодом: парольная политика, CSP в режиме отчёта и `Clear-Site-Data` перенесены в «Что есть», в списке до 0.2.0 остаётся только онлайн-проверка паролей (ждёт решения владельца).
### Не проверено
- Только текст документа; код не менялся.

## [0.1.167]
### Добавлено
- CSP в режиме отчёта: `security.csp.reportOnly`, `securityHeaders({ reportOnly })` отправляет `Content-Security-Policy-Report-Only` без `'unsafe-inline'` для стилей; приёмник `http.cspReports` (204 всегда, тело до 8 КБ, дедупликация раз в час, не больше 60 в минуту), аудит `security.csp_violation`. Оба приложения (workshop и шаблон) подключены, путь исключён из проверки CSRF.
- `auth.clearSiteDataOnLogout` (по умолчанию выключено): `Clear-Site-Data: "cache", "storage"` при выходе по HTTPS.
### Не проверено
- Заголовок отчётного режима и приём отчётов в настоящем браузере (в среде разработки `helmet` заглушён, поэтому один тест заголовка проверяется только на вашем `npm test`); реальное поведение `Clear-Site-Data` в браузерах.

## [0.1.166]
### Добавлено
- Срок действия пароля (`maxAgeDays`, в разделе «Парольная политика» и в `auth.passwordPolicy`): по умолчанию 0 — без ограничения. При включении просроченный пароль при входе превращается в принудительную смену (аудит `auth.password_expired`); часы стартуют с первого входа после включения. Колонка `users.password_changed_at`.
- Запрет повторов (`historyCount`, 0–24): новый пароль не должен совпадать с текущим и последними паролями; хранятся только хеши (таблица `password_history`). Коды `REUSED`.
- Список утёкших паролей из локального файла (`auth.passwordBlocklistFile`, формат «Pwned Passwords», двоичный поиск по диску, ничего не отправляется): код `LEAKED`. `auth.createPasswordBlocklist`.
- Профиль «ФСТЭК» включает срок 90 дней и запрет повтора последних 12 паролей.
- Онлайн-проверка по внешнему сервису не добавлена (требует вашего решения: исходящий запрос).
### Не проверено
- Вход с просроченным паролем через настоящее приложение и форма смены после него; список утёкших паролей на реальном файле в гигабайты (в тесте — файлы до 500 строк); полный `npm test`.

## [0.1.165]
### Добавлено
- Раздел админки «Парольная политика» (`/admin/password-policy`, опция `createAdmin({ passwordPolicy })`): профили «NIST» и «ФСТЭК» (ориентир), минимальная длина, длина для администраторов, число обязательных классов символов; сохраняется в `app_settings` и действует сразу. Кнопки «Потребовать смену пароля» у всех или только у администраторов (разлогин плюс принудительная смена). Аудит `admin.passwordpolicy.*`.
- `auth.createPasswordPolicy({ db, config, appName })`: `get`, `set`, `reset`, `check`; `auth.PASSWORD_PROFILES`, `auth.PasswordPolicyError`, `auth.characterClasses`.
- Новые проверки пароля: `TOO_FEW_CLASSES`, `CONTAINS_CONTEXT` (логин, часть e-mail до «@», название приложения). Страницы смены и сброса пароля показывают причину; страница аккаунта больше не пишет «неверный текущий пароль» на слабый новый.
- `requirePasswordChangeForAll(db, { roles, exceptId })`.
### Изменено
- Минимальная длина пароля по умолчанию 12 (было 8) для всех; `auth.passwordPolicy` получила `adminMinLength` и `requireClasses`. Существующие пароли не проверяются задним числом.
### Не проверено
- Страница раздела в браузере (вид формы, подтверждение кнопок); сквозная смена пароля по новым правилам через настоящее приложение; полный `npm test`. В среде разработки прогнаны новые тесты (12) и соседние наборы.

## [0.1.164]
### Добавлено
- `auth.hostCookiePrefix`: cookie сессии `__Host-das_session` (только HTTPS, `Secure` принудительно, очистка при выходе тоже с `Secure`). `http.sessionCookieName({ hostPrefix })`.
- `/.well-known/security.txt` (RFC 9116): `security.securityTxt`, `http.securityTxt()`; отдаётся только при заданном контакте.
- Письмо о входе с нового устройства: cookie `das_device` (в базе хеш, таблица `login_devices`), сценарий `newDeviceLogin`, `emailService.sendNewDeviceLogin`, аудит `auth.login.new_device`, опция `auth.newDeviceNotice`. Первый браузер учётной записи запоминается без письма.
- Cookie `das_device` добавлена в текст политики cookie.
### Не проверено
- Весь вход через настоящее приложение (создание cookie `das_device` и письмо) в среде разработки не прогонялся: модульные тесты есть, сквозной сценарий — на вашем `npm test`/в браузере; `__Host-` cookie в реальном браузере по HTTPS; письмо через настоящий SMTP.

## [0.1.163]
### Добавлено
- `docs/maturity-audit.md`: аудит зрелости ядра перед первым релизом: вывод, что есть по областям, что закрыть до 0.2.0 (префикс `__Host-`, `security.txt`, уведомление о новом устройстве, проверка пароля по базе утёкших, CSP в режиме отчёта, `Clear-Site-Data`), что после (пароль-ключи, CSP без `unsafe-inline` для стилей, Trusted Types), таблица защиты от подделки, сверка с планом.
### Не проверено
- Выводы сделаны чтением кода; на живом сервере не проверялись. Состояние уязвимостей зависимостей и статус Node 26 как LTS из среды разработки не проверить (нет сети): перед релизом `npm audit --omit=dev`, `npm audit signatures` и сверка с `nodejs.org`.

## [0.1.162]
### Добавлено
- `SECURITY.md`: порядок сообщения об уязвимости, сроки, область, безопасная гавань (контакт — `<SECURITY_CONTACT>`, заменить перед публикацией).
- `.github/dependabot.yml`: еженедельные обновления npm, GitHub Actions, Docker.
- `.github/workflows/security.yml`: `npm audit`, `npm audit signatures`, `lockfile-lint`, CodeQL, gitleaks, Trivy по образу Docker; на push, pull request и раз в неделю.
- `release.yml`: SBOM CycloneDX, прикладывается к GitHub Release.
- Документация: «Безопасность репозитория и релиза» со списком шагов вне репозитория.
### Не проверено
- Ни один из новых файлов не запускался (нет GitHub и сети): версии действий (`codeql-action@v3`, `gitleaks-action@v2`, `trivy-action@0.28.0`) и параметры `cyclonedx-npm` с `--workspace` и `--package-lock-only` нужно подтвердить первым запуском; действия не закреплены на хеши (команда в документации).

## [0.1.161]
### Добавлено
- Диагностика, категория «Hardening» (`health.hardeningChecks`): запуск от root, права файла базы, ключа сертификата и каталога данных, администраторы без второго фактора, возраст последней копии и проверки цепочки аудита, широкое или несогласованное доверие прокси, куча, задержка цикла событий.
- `security-invariants.test.js`: запрет опасных конструкций в исходниках ядра с перечнем проверенных исключений.
- Причина сбоя сети теперь видна: `health.fetchErrorText` показывает код (`ENOTFOUND`, `ETIMEDOUT`, ошибка сертификата) вместо «fetch failed» и подсказывает про прокси (`NODE_USE_ENV_PROXY`, `NODE_EXTRA_CA_CERTS`). Работает в диагностике зависимостей, проверке версии Node и «О системе».
### Изменено
- `VACUUM INTO` принимает путь параметром (снимок базы, рабочий поток снимка, восстановление).
- Имена файлов приёмников `mount` и `sftp` проходят `assertPlainName`.
- Вставка QR (`innerHTML`) помечена как доверенная.
### Не проверено
- Реальная работа за прокси (`NODE_USE_ENV_PROXY`): в среде разработки нет прокси; проверки прав файлов на Windows пропускаются, на POSIX проверены только в среде разработки; запрос к себе за заголовками не реализован.

## [0.1.160]
### Добавлено
- «Задачи»: расписание словами (`scheduler.describeCron`), форма смены расписания из админки (`scheduler.createTaskSchedules`, `scheduler.reschedule`), «Вернуть исходное», аудит `admin.task.schedule` и `admin.task.schedule_reset`. Опции `taskSchedules`, `managedTasks`.
- «Резервные копии»: кнопка «Проверить» у каждой копии (`backups.verify`, `POST /admin/backups/verify`, аудит `admin.backup.verify`).
- «Обзор»: плитка «Миграции» (опция `migrations`).
- В документации закреплён принцип: приложение расширяет админку ядра, а не пишет свою (`05-administration.md`, `11-development.md`).
### Изменено
- Workshop: страницы «Система» и «Журнал аудита» и пункты «Пользователи», «Журнал аудита», «Система» убраны из меню приложения и главной; всё это только в администрировании. Маршруты `/audit` и `/system/*` (JSON) остались.
### Не проверено
- Форма расписания, кнопка «Проверить» и плитка «Миграции» в браузере; полный `npm test`; проверка настоящей копии (в среде разработки нет `yazl`, тест использует подмену).

## [0.1.159]
### Добавлено
- Админка, «Резервные копии»: карточка автобэкапа (вкл/выкл, время суток, следующий запуск, срок хранения, места назначения), `POST /admin/backups/schedule`, аудит `admin.backup.schedule`. Опции `backups.schedule` и `backups.info`.
- Шапка админки: кнопка «Выйти», имя пользователя ведёт в настройки учётной записи (`accountUrl`), логотип и название ведут в приложение, метка «Администрирование» под логотипом. `renderAppShell`: `homeUrl`, `accountUrl`, `showLogout`, `badge`.
- Кнопка выхода на странице учётной записи выделена акцентом.
- «О системе»: причина недоступности реестра во всплывающей подсказке значка; таймаут проверки обновлений 10 с.
- `health.findLockFile`; `storageChecks` принимает `{ path, optional }`.
### Изменено
- Проверка уязвимостей ищет `package-lock.json` и в родительских каталогах (приложение внутри workspace).
- Отсутствующий каталог локального приёмника бэкапа — предупреждение, а не ошибка.
### Не проверено
- Новые элементы шапки и карточка автобэкапа в браузере; полный `npm test`; ссылка на аккаунт и выход при `appUrl`/`accountUrl`, отличных от значений по умолчанию.

## [0.1.158]
### Добавлено
- Диагностика: категория «Dependencies». `health.dependencyChecks` сверяет `package-lock.json` с базой советов реестра npm (критические и высокие дают ошибку, средние предупреждение, принятые в `security.dependencyAudit.ignore` не учитываются до даты); без сети показывает последний успешный результат с датой или «не проверено» и пишет причину в журнал. `health.nodeVersionChecks` предупреждает, если для ветки Node.js вышла версия с исправлениями безопасности. Новая зависимость ядра `semver` для сравнения версий с диапазонами.
- Конфигурация `security.dependencyAudit` (`enabled`, `ignore`, `checkNode`).
- `scheduler.createScheduleSetting`: задача, которую администратор включает и переносит на другое время суток; выбор хранится в базе. Раздел «О системе»: переключатель автоматической диагностики (аудит `admin.doctor.schedule`).
### Изменено
- `alerts.doctorSchedule` по умолчанию раз в сутки (`5 3 * * *`), раньше раз в час. Workshop и шаблон регистрируют задачу `alerts-doctor` через `createScheduleSetting`.
### Не проверено
- Запрос к настоящему реестру npm и `nodejs.org` (в среде разработки нет сети: тесты используют подменённый `fetchFn`); формат ответа bulk-эндпоинта сверен по документации и по памяти.
- Раздел «О системе» с переключателем в браузере, полный `npm test`.

## [0.1.157]
### Изменено
- Админка, «О системе»: две таблицы зависимостей, приложения и ядра. У зависимостей ядра (включая peer) показаны назначение, требуемая и установленная версия, лицензия, пометки «peer» и «необязательна», «не установлена». Проверка обновлений охватывает обе таблицы; для зависимостей ядра предлагается обновить ядро, а не ставить пакеты по одному. Отключается `about.coreDependencies: false`.
- Новый файл `admin/dependencies.js`: описание назначения каждой зависимости ядра (`DEPENDENCY_PURPOSE`) и `readCoreDependencies()`.
### Добавлено
- Руководство «Зависимости» (`docs/guide/12-dependencies.md`): таблицы ядра, шаблона, разработки и `overrides` собираются из `package.json` командой `npm run docs` (`scripts/deps-table.mjs`).
- Тест `dependencies.test.js`: у каждой зависимости ядра есть описание на двух языках, лишних описаний нет, документация перечисляет все пакеты. В `lazy-imports.test.js` добавлены `nodemailer`, `multer`, `express-session`, `pino-pretty`.
### Не проверено
- Страница «О системе» с двумя таблицами в браузере и проверка обновлений с настоящим реестром npm; полный `npm test`, `lazy-imports` (в среде разработки не запускался).

## [0.1.156]
### Добавлено
- Модуль `announcement` (`@das-forge/core/announcement`): объявление над страницами приложения; текст, важность (`info`, `warning`, `critical`), срок показа; читатель скрывает баннер крестиком (кроме `critical`).
- Админка: раздел «Объявление» (`/admin/announcement`, опция `announcement`), аудит `admin.announcement.set` и `admin.announcement.clear`; баннер над страницами админки.
- `ui.renderAppShell`: параметр `bannerHtml`. Workshop и шаблон выводят баннер на своих страницах.
### Не проверено
- Вид баннера внутри страниц workshop и переключение «скрыть» в браузере; полный `npm test`, `npm run test:template`.

## [0.1.155]
### Исправлено
- Диагностика «Port availability» внутри работающего сервера (раздел «О системе», плановая диагностика) больше не даёт предупреждения: занятый порт там — норма. Параметр `inProcess` у `health.applicationChecks`; workshop и шаблон передают его.
### Не проверено
- Раздел «О системе» в запущенном приложении; полный `npm test`.

## [0.1.154]
### Изменено
- Кнопка темы в шапке переключает только светлая ↔ тёмная (пока выбора нет, показывает системную тему); режим «как в системе» выбирается на странице «Аккаунт».
- Страница «Аккаунт»: мини-меню из четырёх частей (пароль, e-mail, интерфейс, двухфакторная аутентификация); без скрипта видны все части.
### Не проверено
- Вид мини-меню и переключение частей, кнопка темы в браузере; полный `npm test`.

## [0.1.153]
### Добавлено
- Страница «Аккаунт»: блок «Интерфейс» с выбором языка и темы (хранится в браузере, согласован с переключателями в шапке).
### Не проверено
- Вид блока и переключение темы и языка в браузере; полный `npm test`.

## [0.1.152]
### Добавлено
- Сценарии в браузере `examples/workshop/e2e/admin-sections.e2e.js`: страницы входа, новые разделы админки, журнал входов и экспорт JSON, режим обслуживания.
- Шаг e2e в CI (Ubuntu, Chromium) и команда `npm run test:e2e` в корне.
- Руководство по разработке описывает e2e.
### Не проверено
- Новые сценарии не запускались (в среде разработки нет express и реестра npm): селекторы сверены с разметкой, но первый прогон — ваш.
- Шаг CI не выполнялся.

## [0.1.151]
### Добавлено
- Аудит в админке: вкладка «Входы» (события `auth.login*`) и экспорт в JSON (`/admin/audit.json`) рядом с CSV; оба учитывают фильтр.
- `audit.query/page/count`: фильтр `actionPrefix`.
### Не проверено
- Полный `npm test` и вид вкладки «Входы» в браузере.

## [0.1.150]
### Добавлено
- Админка: разделы «Задачи» (`/admin/tasks`, запуск вручную, аудит `admin.task.run`), «Почта» (`/admin/mail`, счётчики и последние письма с маскировкой адресов), «Конфигурация» (`/admin/config`, только чтение, секреты скрыты). Опции `scheduler`, `mail`, `config`.
- Предупреждения на «Обзоре» о сбойных задачах и неотправленных письмах.
- `queue.list()` в очереди писем.
- Документация: страницы `docs/pages/*.html` для CHANGELOG, аудитов, roadmap и README; ссылки на `.md` кликабельны. Руководства дополнены и сверены с кодом, исправлен значок лицензии (MIT).
- Шаблон и workshop подключают задачи, почту и конфигурацию.
### Не проверено
- Полный `npm test` (в среде разработки нет реестра npm; выполнены тесты на заглушках), `npm run test:template`, e2e.
- Новые разделы и ссылки в документации в браузере владельца.

## [0.1.149]
### Added
- Страницы учётной записи в ядре (`accounts`): вход в два шага, «Забыли пароль», новый пароль по ссылке, обязательная смена временного пароля и «Аккаунт» (пароль, e-mail, аутентификаторы, коды восстановления). Тексты ru/en в `ACCOUNT_TEXTS`, пространство имён `accounts` для `i18n.setTextOverrides` и опция `texts`; свою страницу можно подставить через `pages` или выключить значением `false`; бренд приложения и строка «Powered by DAS-Forge» стоят на всех страницах.
- Опции `appName`, `vendorIdentity`, `theme`, `brand`, `accountShell`, `accountPath`.

### Changed
- Workshop и шаблон приложения больше не хранят свои страницы входа, сброса и аккаунта и их тексты. Workshop передаёт `accountShell`, шаблон получил вход, «Забыли пароль» и смену пароля из ядра.

### Не проверено
- В песочнице проходят `accounts` (6), `accounts-pages` (8), каталог текстов, `messages` и `no-english-in-ru` workshop; 69 из 82 тестов `routes.test.js` workshop (остальные 13 — TOTP и лимитер, заглушки песочницы). Страницу входа я смотрел в Chromium. `templates/app` тесты в песочнице не запускались. Полный `npm test`, `npm run test:template`, e2e и вход в браузере не проверялись.

## [0.1.148]
### Added
- Модуль `accounts` (`@das-forge/core/accounts`): `mountAccountRoutes()` даёт приложению вход (пароль, TOTP, код восстановления), выход, `/me`, смену и сброс пароля, свою почту, подключение TOTP и коды восстановления вместе с лимитами, блокировками и обязательной сменой временного пароля. Страницы остаются за приложением (`pages`).

### Changed
- Workshop и шаблон приложения подключают эти маршруты из ядра вместо своей копии. Шаблон получил двухшаговый вход, сброс пароля по почте, TOTP и коды восстановления; вход возвращает `mfaRequired`.

### Не проверено
- Новый `accounts.test.js` (6) и 69 из 82 тестов `routes.test.js` workshop проходят в песочнице; остальные 13 используют TOTP и лимитер запросов, которые в песочнице заменены заглушками. `templates/app/test/app.test.js` в песочнице не запускался (нет `cookie-parser`). Полный `npm test`, `npm run test:template` и e2e не запускались.

## [0.1.147]
### Changed
- Даты в админке: `<time>` и скрипт, который показывает их в часовом поясе браузера в порядке языка (`27.10.2026 20:57:40`); без JavaScript остаётся UTC. Помощники `ui.timeHtml`, `ui.TIME_SCRIPT`.
- Пустые таблицы (аудит, баны, сессии, копии, пользователи) объясняют, что делать, например «Банов нет. Добавьте адрес или логин выше.»
- Широкие таблицы прокручиваются внутри карточки на телефоне; заголовки таблиц без верхнего регистра.
- Аудит: результат «Успех»/«Ошибка» на русском; фильтр выровнен; «Повторов» показывает «—» вместо 0.
- Графики: целочисленные данные получают целые отметки оси.
- Кнопка языка и кнопка темы одной высоты; кнопка выбора файла в «Оформлении» оформлена как остальные кнопки; кнопки-ссылки без подчёркивания.
- Заголовок «Обзора» совпадает с названием пункта меню.

### Fixed
- Тест планировщика зависел от секунд реальных часов (при старте на 59-й секунде срабатывали два тика за 61 с); время теперь задано.

### Не проверено
- Тесты `admin-ops`, `admin`, `alerts`, `ui*` и новый `ui-time-tables` проходят в песочнице; страницу аудита смотрел в Chromium (ПК и 390 px). Исправленный тест планировщика в песочнице не запускался (нет настоящего vitest). Полный `npm test`, e2e и преобразование дат в разных часовых поясах не проверялись.

## [0.1.146]
### Added
- Единый блок бренда «логотип приложения + название» на всех страницах: оболочка, меню админки (опция `vendorIdentity`), страницы входа, ошибок и обслуживания. `branding.brandBlockHtml(db, vendorIdentity)`.
- Маленькая строка «Powered by DAS-Forge» с логотипом ядра на каждой странице (`ui.poweredByHtml`).
- Страницы всех статусов 4xx и 5xx из списка MDN (ru/en) в `ERROR_CATALOG`; страницы ошибок принимают `brand`.
- Режим обслуживания: модуль `maintenance` (`@das-forge/core/maintenance`), раздел админки «Режим обслуживания», страница-заглушка 503 с `Retry-After`, администраторы и `/health`, `/login*` остаются доступны; заметка на «Обзоре».

### Changed
- Workshop и шаблон приложения подключают бренд, «Powered by» и режим обслуживания; собственные `brandHtml` из их `createAdmin` убраны.

### Не проверено
- Тесты `maintenance`, `ui*`, `admin*`, каталог ошибок и тексты workshop проходят в песочнице; страницы ошибок и обслуживания я смотрел в Chromium на статической отрисовке. Полный `npm test`, e2e и режим обслуживания в живом браузере не запускались.

## [0.1.145]
### Changed
- «Пользователи» (админка): «Действия» открываются окном поверх страницы (формы разделены линиями, опасное действие выделено), форма создания и поиск выровнены. Удаление и обезличивание подтверждаются предупреждающим окном с кнопкой, которая активируется через 5 секунд. Workshop включает `allowDelete`: есть выбор между «обезличить» и «удалить полностью». E2E-сценарий обновлён.

### Не проверено
- Тесты `admin-ops` проходят в песочнице; отрисовку и таймер окна я проверил в Chromium на статической странице, e2e-сценарий в песочнице не запускался.

## [0.1.144]
### Fixed
- «Пользователи» (админка): обезличенная запись (`deleted-user-N`) показывается как «обезличен» без кнопок, действия над ней отклоняются; меню «Действия» открывается панелью поверх таблицы и больше не растягивает колонки; заголовок формы создания на своей строке. Добавлен `auth.isAnonymizedUser`.

### Не проверено
- Тесты `admin-ops`, `user-admin`, `i18n-core-catalog` проходят в песочнице; внешний вид панели в браузере не проверялся.

## [0.1.143]
### Added
- Раздел «Пользователи» админки ядра управляет учётными записями (опция `userManagement`): создание, логин и e-mail, роль, сброс пароля (временный или ссылкой на почту), выход из всех сессий (`forceUserLogout`, с требованием сменить пароль), обезличивание или удаление. Без JavaScript, с аудитом, защитой последнего администратора и собственной записи.

### Changed
- Workshop использует этот раздел: собственные `/admin/users` API, страница `/ui/users`, их тексты и тесты удалены (правила проверяются тестами ядра `admin-ops`, `user-admin`); `registerRoutes` возвращает `forgetLoginFailures(username)`. E2E-сценарий `admin-users` переписан под раздел ядра.

### Не проверено
- Тесты ядра `admin-ops`, `admin`, `user-admin`, `i18n-core-catalog` и workshop `messages`, `no-english-in-ru` проходят в песочнице. Полный `npm test` (в том числе `routes.test.js` после удаления блоков), `server.smoke.test.js`, e2e и вид раздела в браузере не запускались.

## [0.1.142]
### Added
- Шаблон приложения `templates/app`: сборка `context.js`, `server.js` с описанным порядком обработчиков, вход с блокировками, ровным временем ответа и сменой временного пароля, роли и права, пример данных (заметки: SQL, миграция, API с проверкой прав, страница), админ-панель, политики, оформление, копии, алерты, переводы ru/en на i18next, CLI, `doctor`, `Dockerfile` и `docker-compose.yml` для отдельного приложения, README (как переименовать, как убрать пример, как обновлять ядро), тесты (по настоящему HTTP-стеку и текстов). Не рабочее пространство: зависимость `@das-forge/core` указывает диапазон выпущенной версии.
- `npm run test:template` (`scripts/test-template.mjs`): копирует шаблон, подставляет `file:`-путь к `packages/core`, ставит зависимости, гоняет его тесты; шаг добавлен в CI.
- `npm run docker:test` (`scripts/docker-test.mjs`, `--core`, `--image`) — тесты в чистом Linux-контейнере из любой оболочки; `npm run docker:start|docker:logs|docker:stop` (`scripts/docker-start.mjs`) — запуск workshop в Docker одной командой: создаёт секрет сессии, собирает, ждёт `/health`, печатает адрес и что делать дальше.
- Документация: раздел «Доступ из локальной сети» («Эксплуатация»): адрес и `allowedHosts`, брандмауэр Windows, ufw и firewalld, сертификат на адрес сервера, Docker напрямую и через TLS-прокси, проверка и таблица неполадок; раздел «Шаблон приложения» («Workshop»); Docker-команды в «Эксплуатации», скрипты в «Разработке».
- Не проверено: тесты шаблона `app.test.js` (нужны настоящие express и argon2; прошли `messages.test.js` шаблона 6/6 и тесты скриптов core на заглушках), `npm run test:template` и шаг CI целиком, запуск `docker:start` и `docker:test` (в песочнице нет Docker), `Dockerfile` шаблона, команды раздела «Доступ из локальной сети» (проверены чтением кода, не запуском).

## [0.1.141]
### Changed
- Workshop: последние тексты переведены на каталог i18next (главная страница, «Отчёты», заголовки окон страниц входа и приложения). Старый словарь `src/i18n.js` и его тесты (`i18n.test.js`, `i18n-coverage.test.js`) удалены; вместо них `no-english-in-ru.test.js`: в русских страницах нет английских слов в видимом тексте, и ни один файл не подключает старый словарь. Заголовок окна «Аудит» теперь «Журнал аудита».
- Playwright: `locale: 'en-US'` в конфигурации, сценарии нажимают кнопки по английским названиям.
### Added
- Workshop: команды `alerts test [--severity] [--key] [--message]` и `alerts list [--limit] [--json]` (`src/alerts-commands.js`) — рабочий пример алертов: настоящий алерт проходит путь сервера (запись, лог, письмо в очередь), команда сообщает, ушло ли письмо. Тест `alerts-commands.test.js`.
- Ядро: путь импорта `@das-forge/core/alerts` (раньше модуль был доступен только из корня пакета).
### Fixed
- Документация сверена с кодом: в «Модулях» появился раздел `alerts`, упомянуты `scheduler onError`, `createFailureTracker({ onLock })`, `createI18nSync`; «Переводы» и «Workshop» описывают единственный механизм переводов; пример «Свои команды» в «CLI» показывал несуществующий интерфейс (`run({ args, flags, out })`), теперь настоящий `handler({ positionals, flags })`; в «Эксплуатации» добавлена пошаговая проверка алертов. Автоматически сверены: ссылки на файлы, переменные окружения, разделы конфигурации, команды CLI, маршруты админки, npm-скрипты.
- Не проверено: полный `npm test` (в песочнице прошли `messages` 11/11, `no-english-in-ru`, `alerts-commands` 5/5 на заглушках), вид главной и «Отчётов» в браузере, `alerts test` против настоящей почты и работающего сервера, сценарии Playwright.

## [0.1.140]
### Changed
- Workshop: страница «Пользователи» переведена на каталог i18next (группа `users`): заголовки, поля, таблица, кнопки, диалоги и сообщения скрипта; подстановки в тексты (`{u}`, `{to}`, `{n}`, `{total}`) делает функция `fmt` в браузере, имя пользователя в текст не вклеивается. На старом словаре `i18n.js` остались главная страница, «Отчёты», заголовки окон и пункты меню в `routes.js`.
### Fixed
- `renderUsersBody`: список ролей попадал в inline-скрипт через `JSON.stringify` без экранирования `<`; теперь через `scriptTexts`.
- Не проверено: полный `npm test` workshop, вид страницы в браузере на обоих языках. Сообщения об ошибках, которые возвращает API (`data.message`), остаются на языке сервера: перевод ответов API не делался.

## [0.1.139]
### Changed
- Workshop: страницы «Аудит», «Система и обслуживание» и «Лаборатория реального времени» переведены на каталог i18next (группы `audit`, `system`, `realtime`). Тексты браузерных скриптов передаются JSON, результат аудита (`success`/`failure`) показывается словом на языке страницы, счётчики без склонений («Записей по фильтру: N»), значения из данных экранируются. `renderAuditBody`, `renderSystemBody`, `renderRealtimeBody` принимают `locale`. На старом словаре осталась страница «Пользователи».
- Не проверено: полный `npm test` workshop и вид трёх страниц в браузере на обоих языках; в песочнице прошли `messages` (9/9), `i18n-coverage` (3/3), `i18n` (4/4).

## [0.1.138]
### Changed
- Документация («Эксплуатация» → Docker): команда запуска тестов в контейнере дана в виде для PowerShell (`${PWD}`; запись `$PWD:` там ломает путь) и с вариантами для bash и cmd; объяснено, почему копия делается без `node_modules`.
- Не проверено: сама команда в этой версии не запускалась (в песочнице нет Docker), она совпадает с той, что вы используете.

## [0.1.137]
### Changed
- Workshop: страница «Аккаунт» (смена пароля, e-mail, аутентификаторы, коды восстановления) переведена на каталог i18next (группа `account` в `messages.js`); тексты браузерного скрипта передаются JSON, статус аутентификатора переведён, имя и неизвестный статус экранируются. `renderAccountBody` принимает `locale`. Тест каталога проверяет ключи `account.*`, рендер на двух языках и отсутствие английских фраз в русском скрипте.
- Не проверено: полный прогон `npm test` workshop, вид страницы в браузере на обоих языках.

## [0.1.136]
### Added
- Выпуск релизов на npm: workflow `.github/workflows/release.yml` (тег `v*` → проверки, тесты, `npm publish`, GitHub Release с записью из CHANGELOG), `scripts/release-check.mjs` и `npm run release:check` (версия x.y.z, тег = версия, запись в CHANGELOG, MIT, `publishConfig`), `publishConfig.access: public` у пакета ядра. Правила в документации («Эксплуатация» → «Релизы и обновление ядра»): промежуточные сборки не публикуются, релизы — по тегам, приложения обновляются `npm update`.
- Не проверено: сам workflow (ни разу не запускался: нужны аккаунт npm, организация `@das-forge`, секрет `NPM_TOKEN` и первый тег), публикация и проверка provenance.

## [0.1.135]
### Fixed
- QR-код для TOTP не показывался (белая область в любой теме): `qrcode` отдаёт SVG только с `viewBox`, без ширины и высоты, и вставленный в блок `width: fit-content` он схлопывался. `qr.generateQrSvg` теперь пишет `width`/`height` в корневой `<svg>` (параметр `size`, по умолчанию 256; `0` — не добавлять); экспортирована `qr.withSize`.
- Не проверено: тесты `qr.test.js` (нужны настоящие `qrcode` и `sharp`), вид QR на странице «Аккаунт» → «Добавить аутентификатор».

## [0.1.134]
### Added
- `i18n.createI18nSync({ i18next, namespaces })`: тот же каталог, но создаётся синхронно (для страниц, которые строятся в синхронных фабриках); i18next передаётся модулем, `initAsync: false`.
### Changed
- workshop: страницы входа, принудительной смены пароля, «Забыли пароль» и сброса пароля переведены на каталог текстов (`src/messages.js`, пространство `workshop`); тексты для их браузерных скриптов встраиваются как JSON (`scriptTexts`). Остальные страницы пока идут через словарь `i18n.js`. Workshop теперь объявляет зависимость `i18next ^26.5.10`.
- Не проверено: работа с настоящим i18next (в песочнице он подменён; проверяет ваш `npm test`: `messages.test.js`, `i18n.test.js`), синхронная инициализация `initAsync: false` на реальном пакете, вид страниц в браузере.

## [0.1.133]
### Added
- Алерты: модуль `alerts` (`createAlerts`: запись в таблицу `alerts`, строка лога, письмо на `security.incidentContacts`, защита от повторов `cooldownMinutes`, `raise` не бросает исключений). Источники: `onJobError` для `createScheduler({ onError })` (упавшая копия — критично), `lockoutWatcher` для `createFailureTracker({ onLock })` (волна блокировок входа), `checkAuditChain`, `checkDoctor`, `watch` (периодические проверки и очистка). Раздел админки «Алерты» (`createAdmin({ alerts })`), конфигурация `alerts`, подключено в workshop. `security.incidentContacts` теперь действительно используется (раньше только лежал в схеме).
- `createScheduler({ onError })` и `createFailureTracker({ onLock })` — новые необязательные обратные вызовы.
- «Оформление»: предпросмотр двух макетов меню внутри карточки «Цвет акцента», над выбором цвета (шапка, вкладки, карточки с акцентной полосой, кнопка); обновляется при вводе названия, выборе цвета и файла до сохранения.
- Не проверено: полный `npm test`; тест планировщика с таймерами (`onError`) и запуск workshop; вид предпросмотра и страницы «Алерты» в браузере. В песочнице прошли `alerts` (11), `admin-ops`, `admin`, `admin-appearance`, `i18n-core-catalog`.

## [0.1.132]
### Added
- «Оформление»: живой предпросмотр двух макетов меню (светлая и тёмная тема) — логотип, название, активный пункт, ссылка, кнопка; обновляется при вводе названия, выборе цвета и выборе файла до сохранения.
- Не проверено: вид и работа скрипта в браузере (серверная часть и разметка проверены тестом `admin-appearance`); полный `npm test`.

## [0.1.131]
### Fixed
- Лицензия: в `package.json` ядра было `UNLICENSED` и не было файла лицензии, из-за чего «О системе» показывала «UNLICENSED». Теперь везде `MIT`, в корне и в пакете ядра лежит `LICENSE` (правообладатель указан как «DAS-Forge contributors» — замените на нужное имя), в README раздел «Лицензия».
- workshop: `/admin/users` отдавал голый JSON, потому что API приложения лежит на том же пути, что и раздел «Пользователи» ядра. Раздел ядра у workshop выключен (`users: false`), в меню админки ссылка ведёт на страницу `/ui/users`. Правило добавлено в документацию.
- Не проверено: запуск workshop и его тесты (в песочнице нет express; проверен только синтаксис). Пункт «Пользователи» в меню админки нужно открыть в браузере.

## [0.1.130]
### Changed
- Перенос на каталог текстов: оболочка (`renderAppShell`), переключатель языка, кнопка темы, кнопки диалогов и ссылка «Назад» на публичных страницах берут тексты из пространства `ui` (`ui.UI_TEXTS`, `ui.uiTexts(locale)`), которое входит в `i18n.coreNamespaces()` и переопределяется через `setTextOverrides`. Скрипт диалогов собирается функцией `ui.modalScript()` (тексты обоих языков внутри, язык выбирает `<html lang>`); `MODAL_SCRIPT` оставлен для совместимости.
- Пустая навигация в русской оболочке теперь показывает «(навигация не задана)».
- Не проверено: полный `npm test` (в песочнице прогнаны `ui-texts`, `ui`, `ui-modal`, `ui-lang-login`, `ui-locale-theme`, `ui-theme-errors`, `i18n-core-catalog`).

## [0.1.129]
### Security
- Минимальные версии подняты до проверенных `npm audit` (0 уязвимостей, 873 + 137 тестов): express ^5.3.0 (в peer и в workshop), zod ^4.6.7, dompurify ^3.4.17, jsdom ^30.1.3, express-rate-limit ^8.7.1, uuid ^14.0.3, libheif-js ^1.23.5, docx ^9.13.0, i18next ^26.5.10, pino-pretty ^13.2.0, vitest ^5.0.5, supertest ^7.3.1, Playwright ^1.64.1.
- Корневой `overrides`: `body-parser ^2.4.0` (GHSA-27r3-jxmh-p828, отказ в обслуживании) и `proxy-addr ^2.0.8`.
- `package-lock.json` — тот, что собран и проверен на машине владельца (`lock:check` проходит).
- Не проверено: тесты на точных новых минимумах не гонялись (версии совпадают с теми, что стояли в проверенном lock).

## [0.1.128]
### Security
- Минимальные версии зависимостей подняты: sharp ^0.35.5, multer ^2.5.0, nodemailer ^10.1.7, zod ^4.6.5, argon2 ^0.45.1, dompurify ^3.4.16, jsdom ^30.1.1; корневой `overrides` задаёт `proxy-addr ^2.0.8` (транзитивная зависимость Express, подмена IP через IPv4-mapped IPv6).
- Не проверено: реестр npm из песочницы недоступен, версии взяты из публичных отчётов и `docs/dependencies-target.md`. `package-lock.json` нужно пересобрать (`npm install`), затем `npm audit` и `npm test`.

## [0.1.127]
### Security
- Тема: токены с `url()`, `image-set()`, `expression()` и `@import` отклоняются (раньше `url(//хост/…)` проходил проверку и мог подгружать ресурс с чужого хоста); `cssUrl` — только путь или `https://`.
- Аудит 0.1.91–0.1.97 завершён: раздача логотипов (nosniff, sandbox-CSP, SVG не исполняется) в порядке.
- Не проверено: полный `npm test` (в песочнице прогнан `ui-theme-errors.test.js`, 11/11).

## [0.1.126]
### Security
- Раздел «О системе»: версия из ответа реестра npm принимается только в виде обычного semver (иначе «нет данных»), чтобы в готовую команду `npm install` не попадала произвольная строка.
- Аудит разделов users/backups и `errorResponder` — замечаний нет.
- Не проверено: полный `npm test` (в песочнице прогнан `admin-ops.test.js`, 8/8).

## [0.1.125]

Аудит функций 0.1.91–0.1.97 (LDAP, баны):
- LDAP: `allowPlaintext` (по умолчанию `false`); конфигурация с `ldap://` без `startTls` отклоняется схемой (пароли шли бы открытым текстом); имя пользователя подставляется в фильтр функцией — `$&`, `$'` в имени больше не искажают фильтр; остановка выдачи на лимите (`SizeLimitExceeded`, код 4) — `AMBIGUOUS`, а не `UNAVAILABLE`; незавершённое STARTTLS-соединение закрывается. Тесты в `ldap.test.js` (11, проходят).
- Баны: `/login` в workshop не создаёт сессию забаненному имени (`bans.check`, аудит `auth.login` / `banned`, ответ 403 `BANNED`); `registerRoutes` принимает `bans`. Тест в `routes.test.js`.
- Документация «Безопасность»: раздел «Баны и LDAP: что учтено при аудите» (в том числе: бан IPv6 — по точному адресу, кэш банов до `cacheMs`).
- Не проверено: `routes.test.js` и сервер workshop здесь не запускались (нет express и др.), только проверка синтаксиса; прошу `npm test`.

## [0.1.124]

- I11: `npm run lock:check` (`scripts/check-lock.mjs`) — каждая зависимость каждого рабочего пространства есть в `package-lock.json` и её версия удовлетворяет диапазону (`^`, `~`, точная, `>=`, `x`, `||`); шаг CI до `npm ci`. Тест `check-lock.test.js` (3, проходят). Скрипт сейчас сообщает, что `i18next@^26.5.7` нет в lock (его нельзя установить в среде разработки): закоммитьте `package-lock.json` после своего `npm install`.
- Workshop: тест полноты охватывает и заголовки/подписи в `routes.js` (`i18n-coverage.test.js`, 3 проверки, проходят).
- Документация «Разработка ядра»: раздел «Lock-файл».
- Не проверено: CI не запускался; проверка версий упрощённая (теги и git-адреса не оцениваются).

## [0.1.123]

- Тест `data-durability.test.js` («never leaves a backup-*.zip…»): сломанный адаптер подменял только `snapshotTo`, а плановая копия с 0.1.116 использует `snapshotToAsync` — тест не ломал копию. Теперь подменяются оба метода. Ошибка в тесте, не в коде.
- Ваш прогон 0.1.122: ядро 864 passed / 3 skipped (один упавший — этот), workshop 135/135.

## [0.1.122]

- Workshop: словарь дополнен («Backups», «Running...», «Verifying...»); тест `i18n-coverage.test.js` сканирует `pages.js` и падает, если у английского текста (текстовый узел, диалог, заголовок, placeholder, `aria-label`) нет русской записи (2 проверки, проходят). Одинаковые на обоих языках названия (`E-mail`, `MFA`, `Workshop`, `Realtime Lab`) перечислены в тесте явно.
- Документация «Переводы» описывает проверку.
- Не проверено: сканирование `routes.js` (сообщения API) не добавлялось; перевод вызовов на `t()` и словаря оболочки ещё впереди; тесты целиком не запускались.

## [0.1.121]

- Защита от захода по HTTP: слушатель редиректа отвечает `426` на запросы не GET/HEAD (не обрабатывает и не перенаправляет; `redirectUnsafeMethods: true` возвращает 308); `onRedirect({ ip, method, path, host, count, refused })` — не чаще раза в `notifyEveryMs` на адрес, без query-строки; workshop пишет обращения в поток `security` с сокращённым адресом.
- `http.securityHeaders({ hsts: { preload } })`: токен `preload` только вместе с `includeSubDomains` и сроком не меньше года, иначе ошибка.
- doctor: проверка «HTTP to HTTPS» (перенаправление есть / выключено — предупреждение / совпадает с портом HTTPS — ошибка / за прокси).
- Документация: «Безопасность» → «Заход по HTTP» (все слои, вариант с закрытым портом на межсетевом экране, `upgrade-insecure-requests` не включён), «Конфигурация».
- Тесты: `http-redirect.test.js` (8, проходят), `http-hsts-doctor.test.js` (не запускался: нужен helmet; проверка doctor вручную дала ok/warn/fail/ok).
- Не проверено: журнал безопасности workshop на реальном pino, `http-hsts-doctor.test.js`; прошу `npm test`.

## [0.1.120]

- Схема портов платформы: HTTPS `9N02`, HTTP `9N01` только с перенаправлением на HTTPS, следующее приложение +100 (workshop 9002/9001, IT Assets 9102/9101). `http.createHttpRedirectServer` (308 на тот же путь, Host верят только для `allowedHosts`, `localhost` и loopback — не открытый редирект), `http.resolveRedirectPort`; конфигурация `server.httpRedirectPort` (по умолчанию `port − 1` при собственном TLS, `false` — выключить) и `server.allowedHosts`.
- Workshop: порт 9002, слушатель редиректа на 9001, закрывается при остановке; Dockerfile и `docker-compose.yml` на 9002; документация («Конфигурация», «Быстрый старт», «Разработка») и README обновлены.
- Тест `http-redirect.test.js` (5, проходят): порт редиректа, 308 для GET и POST, подделанный Host, порт 443.
- Не проверено: запуск workshop на 9002/9001 целиком, e2e (Playwright использует 4399, редирект на 4398); `config-strict.test.js` в моей среде частично падает из-за нехватки `toBeInstanceOf` в заглушке vitest, не из-за изменений.

## [0.1.119]

- `i18n.setTextOverrides(map)`, `getTextOverrides`, `pickTexts`: замена отдельных текстов ядра для всего процесса — админка, страницы ошибок (по полям кода), интерфейс страниц политик, письма (сценарием). `createAdmin({ texts })` сильнее. `errorText`/`renderErrorPage` читают каталог через `catalogFor`.
- Тесты в `i18n-core-catalog.test.js` (11, проходят); `policy`, `admin*`, `ui-*`, `email`, `i18n` проходят.
- Не проверено: `http.test.js` (страницы ошибок) здесь не запускался (нет express); тесты целиком не запускались.

## [0.1.118]

- `adapter.pageByExample(table, example, { pageSize, cursor, orderBy, direction, withTotal })` и экспорт `database.pageByExample`: keyset-пагинация, устойчивая к вставкам и удалениям, непрозрачный курсор (подделка отклоняется, значения параметризованы). Тест `page-by-example.test.js` (4, проходят). B17 закрыт.
- Не проверено: остальные тесты базы не запускались целиком; прошу `npm test`.

## [0.1.117]

- Оболочка: ссылка «К содержимому» (`.adm-skip`, видна при фокусе), `<main id="adm-main" tabindex="-1">`; подпись меню и `translate()` ищут перевод только среди собственных ключей (ключи вроде `constructor`, `toString` больше не дают функции прототипа) — E04, E07.
- Страницы ошибок: название приложения в `alt` логотипа экранируется (E06).
- Тест в `ui-locale-theme.test.js` (7 проверок, проходят).
- Не проверено: `http.test.js` (страницы ошибок) здесь не запускался (нет express); прошу `npm test`.

## [0.1.116]

- I03: `adapter.snapshotToAsync(file, { check })` — `VACUUM INTO` и `integrity_check` копии в рабочем потоке (`database/snapshot-worker.js`); плановое резервное копирование его использует, event loop не блокируется на время копии. В памяти — прежняя синхронная копия. Тест `snapshot-async.test.js` (3, проходят).
- Не проверено: тесты резервных копий (`backup-*`, `scheduler`, `cli-operational`) здесь не запускались — нет пакетов в среде; прошу `npm test`. Рабочий поток читает файл базы отдельным соединением только для чтения (WAL).

## [0.1.115]

- CI: `permissions: contents: read`, `concurrency`, `timeout-minutes`, одобрение `argon2 cpu-features ssh2`, шаг `version:check` (J04 частично).
- «Эксплуатация»: сбой восстановления `uploads` (L05), закрепление образа и действий CI, лицензия `libheif-js` (J03, J05 — действия на вашей стороне).
- Не проверено: CI не запускался; SHA-пины и digest образа получить нельзя (нет доступа к GitHub и Docker Hub).

## [0.1.114]

- F10: `logs.accessLog(logger, { ipMode })` — `full` (по умолчанию), `truncate` (IPv4 /24, IPv6 /48), `none`; `logs.anonymizeIp`. Workshop пишет access-log с `truncate`, полный адрес остаётся в аудите. SSE-канал `lab` в workshop отдаёт псевдоним `user #<id>`, а не логин. Тест `logs-ip.test.js` (4 проверки, проходят).
- Документация и статусы аудита обновлены.
- Не проверено: передача `ipMode` через pino-http и обновлённый тест `lab` в workshop здесь не выполнялись (нет pino, express); прошу `npm test`.

## [0.1.113]

- K03: блокировка входа в workshop по паре (логин, адрес) — посторонний блокирует только свой адрес; общий бюджет по логину ×6 и запись в аудит `auth.lockout`; `createFailureTracker().resetPrefix(prefix)` (сброс пароля снимает блокировки логина). Тест «a stranger cannot lock the real user out» и `resetPrefix` в `http-failure-tracker.test.js`.
- K06: `csrfProtection({ strictPaths })` — на указанных путях запрос без Origin, Referer и Sec-Fetch-Site отклоняется и без cookie. Тест в `http-hardening.test.js`. В workshop не включено (тесты и API-вход идут без заголовков).
- Документация «Безопасность» обновлена.
- Не проверено: новые тесты здесь не выполнялись (в среде нет `express-rate-limit`, `express`), только проверка синтаксиса; прошу `npm test`.

## [0.1.112]

- `createAdmin({ texts })`: приложение заменяет отдельные тексты админки по пространствам каталога (`admin-overview`, `admin-audit`, `admin-ops`, `admin-appearance`) на любом языке, остальные остаются встроенными (`src/i18n/overrides.js`, `pickTexts`). Тест в `admin-ops.test.js`.
- Документация: «Переводы» и «Администрирование» описывают `texts`.
- Не проверено: тексты оболочки, политик, страниц ошибок и писем пока без такого переопределения; вызовы `t()` на i18next в админке не вводились (админка собирается синхронно, i18next асинхронный — выбрано переопределение без него); тесты целиком не запускались.

## [0.1.111]

- `i18n.coreNamespaces()` (`src/i18n/catalog.js`): все тексты ядра (обзор, аудит и безопасность, операции и оформление админки, интерфейс и тексты политик, страницы ошибок, письма) как пространства имён i18next. Словари экспортированы из своих модулей (`OVERVIEW_TEXTS`, `AUDIT_SECURITY_TEXTS`, `OPS_TEXTS`, `APPEARANCE_TEXTS`, `POLICY_UI_TEXTS`, `EMAIL_TEXTS`), сами тексты не менялись.
- Тест `i18n-core-catalog.test.js`: в каждом пространстве ключи `ru` и `en` совпадают, пустых текстов нет (9 проверок, проходят).
- Документация: раздел «Переводы» описывает каталог и проверку полноты.
- Не проверено: тексты на местах пока читаются по-старому (`L[locale]`), перевод на вызовы `t()` и словарей оболочки/workshop ещё впереди; `lazy-imports.test.js` в среде разработки падает и без этих изменений (заглушки нативных пакетов), у вас должен проходить; тесты целиком не запускались.

## [0.1.110]

- Единый источник версии: `packages/core/package.json`; `CORE_VERSION` (`src/version.js`, экспорт ядра); `scripts/version.mjs` (`get|set|stamp|check`) обновляет `package-lock.json` и метки `<!--core-version-->` в документации. Workshop берёт версию из `CORE_VERSION`.
- Документация переписана: `docs/guide/` (11 разделов: быстрый старт, модули, конфигурация, безопасность, администрирование, переводы, темы и оформление, CLI, workshop, эксплуатация, разработка), без «когда добавлено». `docs/index.html` собирается `npm run docs` (`scripts/build-docs.mjs`) с шапкой: логотип, версия ядра, значки shields.io и skill-icons.
- README — короткая главная; `docs/admin-panel.md`, `docs/app-theme-guide.md`, `docs/docker-desktop.md` влиты в руководства и удалены; `docs/doc-audit.md` — пробелы и места, требующие внимания; статусы в `docs/audit-findings.md` обновлены (K04, K05, F05, F07, F09 закрыты).
- README workshop очищен от истории этапов.
- Не проверено: сборщик документации использует собственный конвертер Markdown (не `marked`); значки и skill-icons требуют интернета и не просматривались; тесты ядра и workshop не запускались целиком (нет express, pino, sharp, jsdom, otplib); в `package-lock.json` нет i18next до `npm install`.

## [0.1.109]

- Админка → «Оформление» (`createAdmin({ appearance: { uploadsDir, fallbackName } })`): название, логотип для светлой и тёмной темы (PNG/JPG/SVG через `files.acceptUpload`, файлы в `uploads/branding/`), цвет акцента отдельно для светлой и тёмной темы (проверка `#rrggbb`, цвет текста на кнопках считается по контрасту), сброс. Всё пишется в аудит (`admin.appearance.*`).
- `branding`: поля `logoFile`, `logoFileDark`, `accent`, `accentDark`; `themeWithBranding(db, baseTheme)`, `brandingHtml(db, {fallbackName})`, `mountLogoRoute` (публичный `GET /branding/logo/:theme`, нужен странице входа), `readableOn`, `brandingUploadDir`.
- Выбранные название, логотип и акцент применяются ко всем страницам админки; в workshop — к меню приложения и страницам входа/смены пароля.
- Не проверено: загрузка логотипа с настоящим sharp/SVG-санитайзером (в песочнице тест с подменой перекодировки), страницы workshop (нужен express), вид в браузере.

## [0.1.108]

- Новый модуль `@das-forge/core/i18n` (`createI18n`) на i18next ^26.5.7: ru/en, пространства имён, экранирование подстановок, `translator(locale)`, `addNamespace`, `missingKeys()` (ключи, которых нет в одном из языков), Express-middleware `req.t` / `res.locals.t`. Библиотека подгружается лениво.
- `docs/dependencies-target.md`: i18next добавлен.
- Это первый этап: словари админки/политики/ошибок и страницы workshop ещё НЕ перенесены на i18next (следующие сборки).
- Не проверено: работа с настоящим i18next (в песочнице нет реестра npm; тесты идут с заглушкой), `package-lock.json` не содержит i18next - его обновит `npm install`.

## [0.1.107]

- Все автоматически генерируемые пароли (первый админ, временные из админки и CLI, сброс) теперь 24 символа.
- Не проверено: тесты workshop (нужен express); в песочнице проверено только `user-admin`.

## [0.1.106]

- Исправлено (регрессия 0.1.105): кэш `attachUser({revalidate})` был по пользователю и отдавал старый снимок сессии (с `mustChangePassword`), из-за чего после смены пароля любой раздел снова вёл на `/ui/password`. Теперь кэш по сессии и сверяется со снимком.
- Пароль первого администратора — 24 символа (временные пароли из админки по-прежнему 16).
- Тесты workshop: ожидания под русский интерфейс; проверка редиректа браузера идёт через `/assets`.
- Не проверено: тесты workshop (нужен express), браузер.

## [0.1.105]

- K04: `createSessionStore({ isUserActive })` — `set` не записывает сессию удалённого/отключённого пользователя, поздний запрос не «воскресит» отозванную сессию.
- K05: `http.attachUser({ revalidate(id, snapshot), cacheMs=30000 })` — роль и блокировка перечитываются из источника истины (кэш 30 с); `null` = пользователь не авторизован.
- Workshop подключает оба механизма.
- Не проверено: тесты workshop (нужен express); `session-revocation` падает в моей песочнице только из-за заглушки otplib. K03 и K06 не тронуты.

## [0.1.104]

- Консоль: одна компактная строка на запрос/аудит (`GET /admin 401 15ms`), без многострочных trace.
- Тема: одна глобальная иконка (авто/светлая/тёмная) на всех страницах, включая ошибки, политику и страницы входа; выбор хранится в браузере.
- Язык: единый выбор, запоминается в cookie `das_lang` (`ui.localeMiddleware()`), применяется везде; страницы workshop переведены (`src/i18n.js`).
- Меню приложения со ссылками Админ-панель/Система; в админке «← В приложение», «Назад» на странице политики.
- Админка → «О системе»: Health + диагностика (doctor) + проверка зависимостей с последними версиями и готовой командой `npm install`.
- Workshop: раздел E-mail в аккаунте; принудительная смена временного пароля на `/ui/password` без ввода текущего.
- Баннер запуска: версии приложения и ядра, двуязычные «логин / login», «пароль / password», текст про смену пароля RU, пропуск строки, EN.
- Не проверено: тесты workshop (routes/smoke, нужен express), вид pino-pretty в терминале, отрисовка в браузере, doctor в реальном окружении.

## [0.1.103]
Оформление и модальные окна (по замечанию «странно с дизайном»).
- `ui.MODAL_SCRIPT`: `admDialog.alert/confirm/prompt` (Promise) на `<dialog>` вместо браузерных alert/confirm/prompt; `data-confirm="текст"` на кнопке спрашивает перед действием. Фокус, Esc и клик по фону, анимация (отключается при `prefers-reduced-motion`), текст только через `textContent`. Подключается в `renderAppShell` (с nonce).
- Стиль: обычные поля, кнопки, таблицы, списки и код внутри `.adm-content` оформляются без классов, так что старые страницы выглядят единообразно; главная кнопка формы акцентная; карточки и таблицы с рамкой и тенью; шапка и боковая панель прилипают при прокрутке.
- Светлая тема: боковая панель светлая (раньше оставалась тёмной); активный пункт подсвечен цветом акцента. Приложения по-прежнему меняют токены `--adm-nav*` у себя.
- Подвал (ссылки политики) в колонке `.adm-foot`.
- Подтверждения через модалку: «Снять бан»/отзыв сессий в «Безопасности», сброс текста политики; в workshop переименование, e-mail, временный пароль, ссылка сброса, удаление пользователя, ошибка «нужен хотя бы один аутентификатор».
- Тесты: `ui-modal.test.js` (4).
- Не проверено: вид в браузере (светлая и тёмная темы, модалки), работа `showModal` в Chrome/Firefox, смоук workshop. Перевод страницы аккаунта (E01–E07) не сделан.

## [0.1.102]
По скриншотам браузера после 0.1.101.
- workshop: пока пароль временный, браузер при открытии любой страницы переходит на `/ui/account` (смена пароля), а не видит JSON `PASSWORD_CHANGE_REQUIRED`; скрипты и fetch() получают прежний 403 JSON.
- `renderAppShell`: нижние ссылки политики и баннер внутри `.adm-main`, а не рядом с шапкой (раньше уезжали вправо); в шапке кнопка языка.
- Не сделано: страница аккаунта и формы остаются на английском, оформление кнопок в светлой/тёмной теме неровное — это пункты E01–E07.
- Не проверено: смоук/routes workshop здесь не запускались (нет express); вид в браузере.

## [0.1.101]
По замечаниям первого запуска workshop в браузере.
- Логи: ответы 4xx пишутся как `info` (429 — `warn`), а не `warn`; `GET /favicon.ico` отвечает 204. Раньше каждый 404 давал длинный WARN в консоли.
- workshop: `GET /` ведёт на `/ui` (есть сессия) или на `/login`, поэтому «На главную» больше не 404; корень и favicon разрешены и при обязательной смене пароля.
- Страница 401: кнопка «Войти / Sign in» на `/login` (опция `loginUrl` у `errorResponder`, `notFoundHandler`, `errorPageHandler`).
- Язык: вместо двух ссылок «RU · EN» одна кнопка с флагом текущего языка (`ui.langSwitchHtml`, SVG без шрифтов и картинок), на страницах политики и на страницах ошибок.
- Старт workshop: баннер в консоли с адресом, входом, `/admin` и, при первом запуске, логином и временным паролем (файл `first-run-admin.txt` по-прежнему пишется). `DAS_BOOTSTRAP_PRINT=false` скрывает пароль. Это сознательное изменение решения A16 по вашей просьбе.
- Тесты: `ui-lang-login.test.js` (4), `banner.test.js` (3), смоук корня/favicon, правка теста уровня логов.
- Не проверено: `ops-hardening.test.js` и смоук workshop здесь не запускались (нет pino/express); вид кнопки и баннера в браузере и консоли Windows.

## [0.1.100]
Только документация, код не менялся.
- README: модули `admin/ security/ policy/ ldap/`, команды `ban add|lift|list` и `privacy reapply-erasures` (сверено со всеми 37 командами), раздел «Доработки 0.1.91–0.1.99», новый «Дальше», таблица актуальных документов (`docs/roadmap.md` — исторический).
- `docs/index.html`: версия, 0.1.91–0.1.100, итоги последнего прогона (0.1.98).
- `docs/audit-findings.md`: «Статус на 0.1.100»; закрыты F06, F08, L04, B16, I08–I10.
- `docs/admin-panel.md`, `docs/dependencies-target.md` приведены в соответствие.
- Не проверено: ничего не запускалось (документация); решение по D04/D05/D11 ждёт подтверждения владельца.

## [0.1.99]
### Fixed
- `http.errorResponder`: страницу ошибки получает только клиент, явно просящий `text/html` (браузер всегда просит);
  curl, скрипты и `fetch()` без `Accept` по-прежнему получают JSON (в 0.1.97 они получали HTML — это ловил smoke-тест workshop
  «protected route without a session is 401 JSON»).
### Added (аудит I08, I09, I10)
- **I08** `sanitizeSvg(svg, {maxBytes})`: SVG больше 1 МиБ (по умолчанию) отклоняется ДО построения DOM (`code: 'SVG_TOO_LARGE'`);
  `validateUpload`/`acceptUpload` принимают `svgMaxBytes`. JSDOM по-прежнему создаётся на каждый вызов — осознанно (нет общего
  состояния между загрузками); нагрузку ограничивают размер файла и лимиты параллелизма.
- **I09** квота загрузок: использование каталога кэшируется на 2 с (`quota.cacheMs`, `0` = каждый раз сканировать), `acceptUpload`
  добавляет сохранённый файл к кэшу (`files.noteUploadStored`), `files.invalidateUploadUsage(dir)` и `removeOrphanUploads`
  сбрасывают кэш. Побочный эффект: запись из другого процесса видна не позднее чем через TTL.
- **I10** SSE: `createSseHandler({reauthorize, reauthorizeMs = 60000})` — открытый поток периодически перепроверяется; при `false`
  или ошибке отправляется `event: unauthorized` и поток закрывается (слот освобождается). Workshop проверяет по базе, что сессия жива и
  пользователь не отключён. Лимит потоков на пользователя уже был (C06).
- I11 (устаревание lock-файла) — организационный пункт, кодом не закрывается; I03 остаётся открытым.
### Not verified
- `audit-wave-o.test.js` (4 проверки) — в песочнице; `reauthorize` в живом workshop (SSE через сокет) — ваш `npm test`.
- Ваш прогон 0.1.98: ядро 794 passed / 3 skipped; workshop 120 из 121 (единственный сбой — исправление выше).

## [0.1.98]
### Fixed / Added (аудит F06, F08, L04, B16)
- **F06** `privacy.exportUserData` теперь отдаёт и данные ядра о человеке (`core`): сессии (даты, без идентификаторов и cookie),
  способы входа (тип/статус, без секретов) и его записи аудита (по логину, с учётом псевдонимов; до 5000). Новые необязательные
  параметры `auditQueryFn`, `listAuthenticatorsFn`; workshop их передаёт. Записи аудита, где человек только объект (`entity user`),
  в выгрузку не входят.
- **F08** журнал стираний `privacy.createErasureLedger(file)`: маленький файл рядом с базой (`.erasures.jsonl`, права 0600),
  в нём id пользователя + солёный хэш логина (не сам логин) и режим. `eraseUserData({erasureLedger})` записывает туда стирание;
  после `backup restore` старой копии `reapply()` стирает этих людей заново (только если в восстановленной базе совпали и id, и хэш
  логина — чужая учётка не тронется; повтор безопасен). Workshop делает это при каждом старте сервера и командой
  `privacy reapply-erasures`. Файл журнала копируйте отдельно от копий базы.
- **L04** `server.trustProxy` принимает `false | true (один хоп) | число хопов (2–10, CDN + nginx) | список адресов/подсетей`
  (`'10.0.0.0/8'`, `'loopback'`…); `DAS_TRUST_PROXY=2` или `=10.0.0.0/8,loopback`. Express-овское `true` по-прежнему не
  используется. `1`/`yes` — один хоп, как раньше.
- **B16** `scheduler.resolveDestinations(destinations, baseDir)`: единый резолвер относительных путей `local`/`mount` и `privateKeyFile`
  sftp; workshop вызывает его один раз в контексте (раньше обрабатывался только `local`), дубль в админке убран.
### Not verified
- `privacy-wave-n.test.js` (8 проверок) — в песочнице; старт сервера с `reapplyErasures`, команда CLI и реальный `backup restore`
  с последующим стартом — на вашем `npm test` и ручной проверке.

## [0.1.97]
### Added — единая точка для ошибок 4xx/5xx и политика/cookie
- `http.errorResponder(vendorIdentity, {locale, theme, bodyEnd})` — middleware (ставится после `requestId()`): охранные слои
  (`requireAuth`, `requirePermission`, CSRF, лимитер запросов, `validateBody/validateQuery`, баны) отвечают через общий
  `http.sendError`: браузеру — брендированная страница из каталога ru/en, API-клиенту (Accept JSON, JSON-тело, путь `/api/`) —
  прежний JSON; для 429 сохраняется `Retry-After`. Без `errorResponder` поведение прежнее (чистый JSON). `renderErrorPage`,
  `notFoundHandler`, `errorPageHandler` принимают `bodyEnd`/`bodyEndHtml` (подвал и баннер).
- Модуль `policy` (`@das-forge/core/policy`): `createPolicy({db, appName, theme, dependencySources})`.
  - Публичные страницы `/policy` (политика использования), `/policy/cookies`, `/policy/components` (пакеты, версии, лицензии из
    установленных package.json; GPL/LGPL/AGPL помечены «копилефт», ссылки на тексты GNU и SPDX); язык `?lang=` / `Accept-Language`.
  - Тексты по умолчанию ru/en (шаблон платформы, со ссылками на компоненты и лицензии, в т.ч. GPL) — это шаблон, не юридически
    утверждённый текст; приложение заменяет его своим.
  - Баннер cookie «Принять / Отказаться» без JS (две формы), выбор в cookie `das_consent` (180 дней, SameSite=Lax, Secure по
    `req.secure`), `consentOf(req)` для приложений с необязательными cookie; возврат только на путь своего сайта (нет open redirect).
    Платформа сама необязательных cookie не ставит. `pageEnd(req,res)` = ссылки на политики + баннер для оболочки, страниц ошибок и админки.
  - Админ-раздел «Политики» (`/admin/policy`): правка текста политики использования и cookie отдельно для RU и EN (поле + загрузка
    из файла .md/.txt, до 100 000 знаков), «Вернуть шаблон»; разметка: заголовки, списки, **жирный**, ссылки http(s)/mailto/относительные,
    HTML не поддерживается (экранируется); каждое сохранение/сброс пишется в аудит.
- `renderAppShell(..., bodyEndHtml)`; `createAdmin({policy, bodyEnd})`. Workshop подключает ответчик, политику и баннер.
### Not verified
- `policy.test.js` (11 проверок) — в песочнице; `http-hardening`/`http`/workshop smoke там не запускаются (нет express и др.):
  нужен ваш `npm test` и просмотр `/policy`, баннера и страницы 401/403 в браузере. Юридический текст шаблона не проверялся.

## [0.1.96]
### Docs
- `docs/app-theme-guide.md`: как приложение подставляет свой вид в `/admin`, страницы ошибок и каркас — через
  `theme.tokens` / `darkTokens` / `cssUrl`, таблица сопоставления CSS-переменных четырёх приложений с токенами
  ядра. Палитры приложений в ядро **не** входят: это зона приложения (ядро даёт только механизм из 0.1.91).
- Код не менялся (пресеты тем, начатые и откатанные в этой сборке, в архив не попали).

## [0.1.95]
### Added — `core/ldap` (вход через LDAP / Active Directory)
- `ldap.createLdapAuthenticator(config, {env, bindPassword, ldapts, readFile})` → `authenticate(username, password)` и
  `testConnection()`. Поток search+bind как в it-assets и net-monitor, пакет `ldapts` ^9.2.0 (загружается только при
  первом входе; без него — понятная ошибка). Схема настроек `ldap.LdapConfigSchema`: url `ldap(s)://`, `startTls`,
  `bindDn`, `bindPassword` (только `env:NAME`), `baseDn`, `userFilter` (с одним `{{username}}`), атрибуты имени/почты/групп,
  `roleMapping` (первое совпадение по порядку списка), `defaultRole`, `tlsCaFile`, таймауты.
- Ужесточено по сравнению с приложениями: пустой пароль отклоняется до обращения к серверу (иначе bind с пустым
  паролем — анонимный и «успешный»); 0 или >1 найденных записей = отказ (net-monitor брал первую); имя
  экранируется по RFC 4515 (`Filter.escape`); TLS проверяется всегда, отключение только явным `insecureTls: true`.
- Результат: `{ok:true, dn, username, displayName, email, groups, role}` или `{ok:false, code}` с кодами
  `DISABLED | INVALID_INPUT | NOT_FOUND | AMBIGUOUS | BAD_PASSWORD | UNAVAILABLE` — пользователю показывать одно
  сообщение, различие нужно для журнала. Локальную учётку создаёт/находит приложение.
- Зависимость `ldapts` добавлена в package.json и вручную в package-lock.json (записи взяты из lock it-assets).
### Not verified
- `ldap.test.js` (8 проверок) идёт на подставном `ldapts`; настоящий сервер (AD/OpenLDAP), StartTLS и имя ошибки
  неверного пароля в реальном `ldapts` не проверялись — нужен ваш прогон против тестового каталога и `npm ci`.

## [0.1.94]
### Added — остальные разделы `/admin` (шаг 4)
- «Пользователи» (`/admin/users`): список с поиском, статус, MFA, кнопки «Отключить / Включить» поверх
  `auth.setUserDisabled` (себя отключить нельзя, последнего администратора — тоже, сессии отключённого
  завершаются); действия пишутся в аудит. Включается по умолчанию, `users: false` — выключить.
- «Резервные копии» (`/admin/backups`): список по всем хранилищам (`backups.list`) и кнопка «Запустить сейчас»
  (`backups.run`, пишется в аудит).
- «Логи» (`/admin/logs`): счётчики приёмников логов (отправлено, потеряно, в резервный файл, в очереди, сбои,
  последняя ошибка) из `logDestination.stats()`.
- «О системе» (`/admin/about`): приложение, ядро, Node, платформа; таблица зависимостей из package.json с
  установленной версией и лицензией; кнопка «Проверить обновления» — запрос к реестру npm только по нажатию
  (таймаут 5 с, 5 параллельных, ошибки показываются как «реестр недоступен»); сравнение версий —
  собственное `compareVersions` по x.y.z (без пакета semver, для сравнения «новее/нет» этого достаточно).
- Экспорт: `admin.compareVersions`, `readDependencies`, `checkLatest`. Workshop подключает все разделы.
### Not verified
- `admin-ops.test.js` (5 проверок) — в песочнице; живой сервер, реальный запрос к npm и список копий на
  реальных хранилищах — ваш `npm test` и ручной просмотр. Скачивание лицензий (как в atlas) не делал.

## [0.1.93]
### Added — баны, «Аудит» и «Безопасность» в `/admin` (шаг 3)
- Модуль `security` (`@das-forge/core/security`): таблица `security_bans(kind ip|user, value, reason, created_by,
  created_at, expires_at, lifted_at, lifted_by)`; `createBans(db)` → `ban / lift / list / check / middleware / purge`.
  Срок бана необязателен (`30m`, `2h`, `7d`), снятие не удаляет строку (история), IPv4-mapped IPv6 = тот же IPv4,
  бан пользователя завершает его сессии, каждый бан/снятие пишется в аудит (`security.ban`, `security.unban`).
  `bans.middleware()` ставится после `attachUser()` и отвечает 403 (`{error:'BANNED'}` / «Access denied.»);
  проверка кэшируется на 5 с, поэтому бан из CLI доходит до работающего сервера за несколько секунд.
- CLI: `ban add <ip|user> <значение> [--reason] [--duration]`, `ban lift <ip|user> <значение>`,
  `ban list [--all] [--json]` (`cli.registerBanCommands`).
- `/admin/audit`: фильтры (кто, действие, результат, период), постраничный просмотр (keyset), кнопка проверки
  цепочки, выгрузка CSV до 5000 строк (защита от формул в Excel; сама выгрузка пишется в аудит).
- `/admin/security`: активные баны с формой «Забанить» и «Снять», список сессий с «Завершить» (в адресе —
  хэш идентификатора, не сам cookie); защита от самоблокировки (нельзя забанить себя и свой IP);
  действия пишутся в аудит. Формы — обычный HTML (urlencoded читается встроенным разбором, лимит 16 КБ);
  CSRF — общий `csrfProtection`. Параметр `stepUp` — место для повторной проверки (например, свежий MFA).
- Workshop: баны подключены после `attachUser`, CLI `ban`, задание `bans-gc`.
### Not verified
- Тест `bans-admin.test.js` (9 проверок) пройден в песочнице; живой сервер, формы в браузере и CSRF на POST
  формах `/admin/security` — только ваш `npm test` и ручной просмотр. `stepUp` в workshop не подключён.
- Баны по IP работают за прокси только при верном `trust proxy` (иначе `req.ip` — адрес прокси).

## [0.1.92]
### Added — раздел `/admin`, шаг 2 (`docs/admin-panel.md`)
- Новый модуль `@das-forge/core/admin` (`admin.*`): `createAdmin({db, metrics, dbFilePath, theme, brandHtml, sections, permission})`
  и `mount(app, {requireAuth, requirePermission})` — `GET /admin` только после входа и с правом `admin.access`
  (401 без входа, 403 без права; CSRF для POST-действий даёт общий `csrfProtection`). Страница «Обзор»:
  время работы, память, размер базы, пользователи, сессии, записи аудита, версия Node и два графика
  (запросы и ошибки 5xx по часам за 24 ч, UTC). Тема и каркас — из 0.1.91; язык `?lang=` / `req.locale`.
  Дальнейшие разделы подключаются через `sections` (следующие сборки).
- `createMetrics(db)`: таблица `metrics_hourly(bucket, name, value)`, счётчики копятся в памяти и пишутся пачкой
  (по умолчанию раз в 10 с), `inc/flush/series/purge/middleware/close`; middleware считает `http.requests`,
  `http.4xx`, `http.5xx`. Хранение 35 дней, очистка — задание `metrics-gc` в workshop.
- `svgBarChart` / `svgLineChart`: серверные SVG без зависимостей, цвета из токенов темы (светлая/тёмная и палитра
  приложения), `role="img"`, `<title>` и текстовое резюме, всё экранируется.
- Workshop: право `admin.access` у роли admin, ссылка «Admin» на `/ui`, счётчики на всех запросах, остановка
  метрик при выключении сервера.
### Not verified
- Тест `admin.test.js` (5 проверок) пройден в песочнице; подключение в workshop (`server.js`) проверено только
  на синтаксис — нужен ваш `npm test` и взгляд на `/admin` в браузере.

## [0.1.91]
### Added — тема и каркас (проект: `docs/admin-panel.md`, шаг 1)
- `ui/theme.js`: одна лёгкая таблица стилей на семантических токенах `--adm-*` (светлая и тёмная схемы по
  `prefers-color-scheme`, принудительно через `data-theme`), компоненты: боковая панель, шапка, карточка, сетка,
  таблица, бейджи ok/warn/danger/info, кнопки, поля с ошибкой, `<dialog>`, уведомление; без внешних шрифтов и
  CDN. Приложение подтягивает свой вид без правки ядра: `theme.tokens` / `theme.darkTokens` (значение может быть
  `var(--своя-переменная)`) и `theme.cssUrl` (свой CSS после базового). Значения токенов проверяются — `;`, `}`,
  разметка отвергаются. Экспорт: `ui.themeHead`, `ui.tokenCss`, `ui.THEME_TOKENS`, `ui.BASE_CSS`, `ui.THEME_SCRIPT`.
- `ui.renderAppShell`: новые необязательные параметры `theme`, `user`, `brandHtml`, `nonce`; шапка с именем
  пользователя и кнопкой темы (auto → светлая → тёмная, выбор в localStorage, без него тоже работает),
  `aria-current` у активного пункта. Старые вызовы работают как раньше. Inline-скрипт получает nonce CSP —
  workshop передаёт `res.locals.cspNonce` и пользователя во всех страницах `/ui/*`.
- Каталог страниц ошибок `http/error-catalog.js` (ru/en): 400, 401, 403, 404, 405, 408, 409, 413, 415, 422, 429,
  500, 502, 503, 504 + общие «4xx»/«5xx», у каждой заголовок, пояснение и что делать. Язык: `req.locale`, затем
  `Accept-Language`, затем `opts.locale` (строка или функция). Экспорт: `http.ERROR_CATALOG`, `errorText`,
  `resolveLocale`.
### Changed
- `renderErrorPage({…, hint, locale, theme})`: подсказка, ссылка «На главную / Home», `lang` по языку, тема приложения;
  подпись «код запроса / request id».
- `notFoundHandler(vendor, {locale, theme})` и `errorPageHandler(vendor, {logger, locale, theme})` берут тексты из
  каталога; 404 теперь отвечает JSON `{error:'NOT_FOUND', message, fields, requestId}` API-клиентам (Accept JSON,
  тело JSON, путь `/api/…`), браузеру — страница. Для 429 и 503 в JSON-ответе добавлен `Retry-After`.
  Формат прежних JSON-ответов (`INTERNAL_ERROR`/`REQUEST_ERROR`) не менялся.
### Not verified
- Тесты `http` и `ops-hardening` в песочнице не запускались (нет express-rate-limit/helmet): ждём ваш `npm test`.
  Внешний вид в браузере не просматривался (нет скриншотов); проверены HTML и токены тестами.

## [0.1.90]
### Changed
- **D07** по результатам разбора приложений (этап H): `bcryptScheme` и пакет `bcryptjs` удалены (0.1.88 была
  ошибкой предположения — ни одно приложение не использует bcrypt; it-assets его уже убрал). Вместо этого
  `auth.scryptSaltColumnScheme()` — точный старый формат atlas и net-monitor: `crypto.scrypt(пароль, соль, 64)`
  с параметрами Node по умолчанию, соль — строка из колонки `users.salt`, хеш — 128 hex. Соль передаётся через новый
  параметр `verifyPassword(stored, plain, { legacySchemes, legacyContext: { salt } })`; схема асинхронная. Успешный
  вход помечается `needsRehash` (миграция на argon2id). Формат взят из кода приложений и проверен тестом на
  `crypto.scryptSync`; на реальных строках БД не проверялся. `package-lock.json` приведён в соответствие.
### Docs (сверка, каждый 10-й билд)
- README: раздел «Доработки 0.1.81–0.1.90», новый «Дальше»; `docs/index.html` (версия, статус запусков, новый блок);
  `docs/dependencies-target.md` (разбор приложений); `docs/audit-findings.md` («Этап H», статусы);
  новый `docs/admin-panel.md` — проект админ-раздела (доступ, разделы, бан/разбан, графики, тема приложения).

## [0.1.89]
### Added
- **J01** `package-lock.json` в корне репозитория (присланный владельцем, снят на
  0.1.87; запись `bcryptjs` 3.0.3 и поля `packages/core` добавлены вручную по
  данным реестра npm, `npm ls --package-lock-only` без ошибок). Dockerfile сам
  выберет `npm ci`. После вашего `npm install`/`npm ci` пришлите обновлённый
  файл, если npm что-то в нём поправит.
### Not verified
- `npm ci` на этом lock-файле не запускался (в песочнице нет сети): если он
  ругнётся на рассинхрон, `npm install` перепишет файл — пришлите результат.

## [0.1.88]
### Added
- **D07** `auth.bcryptScheme()` — legacy-схема для bcrypt-хешей (`$2a$`/`$2b$`/`$2y$`,
  it-assets): чистый JS `bcryptjs` ^3.0.3 (версия сверена по npm; optional peer,
  грузится при первом использовании, без нативной сборки). Подключается как любая
  другая схема: `verifyPassword(stored, plain, { legacySchemes: [auth.bcryptScheme()] })`;
  успешный вход помечается `needsRehash` и переезжает на argon2id. Строки длиннее
  72 байт отвергаются (bcrypt обрезает вход). `verifyPassword` теперь ждёт
  `scheme.verify` (схемы могут быть асинхронными).
- Единый формат: все старые хеши, независимо от схемы, мигрируют на argon2id при
  следующем успешном входе (массового сброса нет). Реальных образцов хешей
  четырёх приложений нет (решение владельца: унифицировать); `pbkdf2Scheme` и
  `scryptScheme` остаются шаблонами, параметры подставляются при порте по
  реальным данным.
### Not verified
- bcrypt проверен на подставном модуле `compare` (в песочнице нет `bcryptjs`);
  на реальном `bcryptjs` и настоящих хешах — только ваш `npm test` после
  `npm install`.

## [0.1.87]
### Fixed
- **I07** обработка изображений (`files.reencodeImage`, а значит и `acceptUpload`)
  идёт через шлюз: одновременно не больше `uploads.imageProcessing.maxConcurrent`
  (2), следующие ждут в очереди до `maxQueue` (16), дальше `ImageBusyError`
  (`code: 'IMAGE_BUSY'`, `status: 503`). Раньше десяток одновременных загрузок
  HEIC по 50 Мпикс мог исчерпать память. `acceptUpload` больше не превращает
  перегрузку в «плохую картинку» (400): ошибка проходит как есть; workshop
  отвечает 503 + `Retry-After`. Новые экспорты: `configureImageConcurrency`,
  `imageConcurrencyStats`, `withImageSlot`, `ImageBusyError`; workshop
  применяет конфиг на старте.

## [0.1.86]
### Fixed
- **I05** индекс `idx_audit_log_created_iso` по тому же выражению, по которому
  фильтры `since`/`until` приводят время к ISO (старые строки до 0.1.28 хранят
  `YYYY-MM-DD HH:MM:SS`). План запроса с условием по дате использует индекс
  (`count()` и выборки без сортировки). Ограничение: для `query/page` с
  `ORDER BY id DESC LIMIT n` SQLite на маленькой таблице всё равно может идти по
  первичному ключу — на больших таблицах решает планировщик; если станет
  медленно, помогает `ANALYZE`.

## [0.1.85]
### Fixed
- **I02/K07** `createFailureTracker`: при заполнении таблицы вытесняются только
  незаблокированные ключи (раньше флуд мусорными ключами снимал блокировку с
  атакующего); если заблокированы все — уходит блокировка, истекающая раньше
  всех, память остаётся ограниченной. Новый `http.clientKey(ip)` группирует IPv6
  по /56 (как общий лимитер); workshop использует его для `loginIpFailures`.
- **I04** `audit.verifyChain` читает журнал страницами по 2000 строк (раньше —
  весь `audit_log` в память); результат и обнаружение разрыва те же.
- Тест `backup-remote` «тот же диск» на Windows падал: проверка устройства там
  намеренно пропускается, тест теперь это учитывает.
### Verified by owner (прогон 0.1.84)
- Docker (node:26): core 732/732, workshop 121/121; Windows: всё зелёное, кроме
  теста выше. `ssh2` просит одобрить install-script — SFTP работает и без него
  (чистый JS), одобрять нужно только ради нативного ускорения шифрования.

## [0.1.84]
### Fixed — `backup restore` при работающем сервере (G02)
Восстановление подменяет файл базы: живой сервер продолжал писать в отвязанный
файл, а его `-wal` удалялся — данные терялись молча.
- Сервер держит замок `<каталог базы>/.server.lock` (pid) всю жизнь процесса;
  второй сервер на ту же базу не стартует.
- `scheduler.restoreBackup({ serverLockFile })`: при живом владельце замка
  возвращает `{ok:false, steps:[{name:'Check server', …}]}` и ничего не трогает;
  на время восстановления сам держит замок, поэтому сервер не запустится
  посреди восстановления. Замок мёртвого процесса (после падения) считается
  свободным; замок с собственным pid (контейнер перезапустился с тем же pid)
  сервер забирает (`takeOverSelf`).
- `acquireFileLock(file, {staleMs: Infinity, takeOverSelf})`, `readLockOwner(file)`.
- В workshop подключено (`ctx.serverLockFile`, `bin/app.js` restore, `server.js`);
  для `:memory:` замка нет.
### Not verified
- Реальный запуск `npm start` + `backup restore` рядом (нужен ваш прогон).
  Замок завязан на pid: при общем томе между разными хостами/контейнерами с
  разными pid-пространствами он не защищает.

## [0.1.83]
### Added — удалённые приёмники бэкапов (L01)
Копия рядом с базой гибнет вместе с машиной. Новые типы `backup.destinations`:
- `mount` — каталог на смонтированном сетевом диске (NFS/SMB). Корень **не
  создаётся** (иначе незамонтированный диск молча заполнит локальный), путь на
  том же устройстве, что каталог данных, отвергается (кроме
  `config.allowSameDevice` для тестов; на Windows эта проверка пропускается),
  `config.markerFile` требует файл-метку в корне шары.
- `sftp` — через пакет `ssh2` (^1.17.0, версия сверена по npm; грузится только
  при использовании). `config`: `host`, `port`(22), `username`, `hostKeySha256`
  (обязателен, формат `SHA256:…` из `ssh-keygen -lf` или hex — доверия «с первого
  раза» нет), `remotePath` (должен существовать), один из `privateKey`
  (`env:NAME`) / `privateKeyFile` / `password` (`env:NAME`), `passphrase`
  (`env:NAME`), `verify` (`hash`|`size`). Литералы паролей в конфиге схема отвергает.
- Общие правила: архив собирается один раз в приватной временной папке и уходит
  во все удалённые приёмники; загрузка идёт в `<имя>.tmp`, проверяется (размер и по
  умолчанию SHA-256, прочитанный обратно с приёмника) и только потом
  переименовывается — оборванная передача не оставляет «хорошего» файла;
  без `backup.encryptionKey` отправка за пределы машины отказывается
  (`allowUnencrypted: true` в `config` приёмника снимает запрет); срок хранения
  считается для каждого приёмника отдельно (новейшие `minKeep` не удаляются);
  сбой одного приёмника не мешает остальным (ошибка job содержит `results`).
- `backup list` показывает копии mount и SFTP (`scheduler.listRemoteBackups`);
  `backup verify`/`restore` для SFTP требуют сначала скачать файл (скачивание в CLI
  пока нет).
- Пример:
  ```js
  backup: { encryptionKey: undefined /* DAS_BACKUP_KEY */, retentionDays: 30, destinations: [
    { id: 'local', type: 'local', path: 'data/backups' },
    { id: 'nas', type: 'mount', path: '/mnt/nas/backups', config: { markerFile: '.mounted' } },
    { id: 'offsite', type: 'sftp', config: { host: 'bk.example.com', username: 'das',
        hostKeySha256: 'SHA256:...', remotePath: '/srv/backups', privateKeyFile: '/run/secrets/bk_key' } },
  ] }
  ```
### Not verified
- Реальный сервер SFTP не запускался: загрузка проверена на подставном модуле
  ssh2, который повторяет вызовы (`connect`, `sftp`, `fastPut`, `stat`, `rename`,
  `readdir`, `createReadStream`) поверх локальной папки. Проверку подписи
  host key (`hostHash`/`hostVerifier`) нужно подтвердить на реальном сервере.
- `npm install` нужен, чтобы подтянуть `ssh2`.

## [0.1.82]
### Changed — журнал аудита хранит псевдонимы, а не логины и IP (F03)
Раньше логин и IP в `audit_log` нельзя было стереть: таблица append-only и
защищена хеш-цепочкой. Теперь:
- в строку пишется случайный псевдоним (`~a:…` для логина, `~i:…` для IP), а
  настоящие значения лежат в новой таблице `audit_subjects`. Хеш цепочки
  считается от псевдонима, поэтому цепочка остаётся валидной.
- То же для `meta`: значения ключей `username`, `login`, `user`, `email`,
  `actor` и `ip`, `ipAddress`, `remoteAddress` (рекурсивно).
- `'system'` и `'cli'` — не персональные данные, пишутся как есть.
- `log/tail/query/page/count` по-прежнему принимают и возвращают настоящие
  значения (фильтр `actor: 'alice'` работает). Стёртый субъект читается как
  `[erased]`.
- `audit.eraseSubjects(db, {usernames, ips, exclusiveIps})` удаляет связи.
  `privacy.eraseUserData` вызывает её сама (параметр `eraseAuditSubjectsFn`,
  в workshop подключён), результат — в поле `auditSubjects`. IP стирается, только
  если встречается исключительно в строках этого пользователя (общий адрес
  других людей остаётся).
- Retention вместе со строками удаляет связи, не использованные с момента среза.
- Подписчики `audit.onEntry` и зеркало логов (`full`) получают сырую запись с
  псевдонимами: наружу персональные данные не уходят даже в режиме `full`.
### Ограничения (честно)
- Строки, записанные до 0.1.82, содержат логин и IP открытым текстом, стереть
  их нельзя (правка сломает цепочку); они уйдут по `audit.retentionDays`.
- После стирания значение может остаться в свободных страницах файла SQLite и
  в старых бэкапах; для базы — `VACUUM`, для бэкапов — их срок хранения.
- Не проверено вживую: `npm test` на вашей машине (здесь 6 новых тестов и
  прежние аудит-тесты зелёные в песочнице).

## [0.1.81]
### Added — приёмники логов за пределы машины
Логи теперь можно направлять не только в stdout, но и на другую машину
(при взломе хоста локальные файлы удаляют). Без нового пакета: `node:net`,
`node:tls`, `node:dgram`, `fetch`, `node:fs`.
- `logs.createLogDestination({sinks, buffer, localFallback, appName})` — объект,
  в который пишет pino; каждая строка идёт во все приёмники, чьи `streams`
  (`app`, `access`, `audit`, `security`) и `minLevel` её принимают. Поток строки
  определяется по полю `"stream"` (`logger.child({stream: 'audit'})`), строки
  `msg: "request"` — `access`, остальное — `app`.
- Приёмники: `stdout`; `file` (в т.ч. на сетевой диск; права 0600, ротация
  `maxBytes`/`keep`); `syslog` (RFC 5424, UDP / TCP с octet-counting / TLS с
  проверкой сертификата, `caFile`); `http` (форматы `ndjson`, `loki`,
  `elastic-bulk`, `splunk-hec`, заголовки вида `env:NAME`, https обязателен кроме
  localhost).
- Буфер: запись строки никогда не ждёт сеть и не бросает исключение; очередь до
  `buffer.maxLines` (10 000), повторы с нарастающей паузой, при переполнении —
  отбрасывание старых (`drop-oldest`) или новых строк со счётчиком и, если задан
  `logging.localFallback`, запись в локальный файл (0600, с лимитом). 5xx, 408, 429
  и сетевые сбои повторяются; прочий 4xx отбрасывает пачку (не повторять вечно).
  `destination.stats()` — sent/dropped/spilled/queued/failures/lastError;
  `/system/status` в workshop показывает `logSinks`; `close()` на остановке
  доставляет остаток.
- Конфиг `logging {sinks, buffer, localFallback, auditMirror, auditAnchorSchedule}`.
  Пример:
  ```js
  logging: {
    sinks: [
      { type: 'stdout' },
      { type: 'syslog', host: 'logs.example.com', protocol: 'tls', caFile: '/etc/ssl/log-ca.pem' },
      { type: 'http', url: 'https://loki.example.com/loki/api/v1/push', format: 'loki',
        labels: { app: 'workshop' }, headers: { Authorization: 'env:LOKI_TOKEN' }, streams: ['app', 'audit'] },
    ],
    localFallback: { path: 'data/logs/fallback.ndjson' },
  }
  ```
- Журнал аудита наружу: `audit.onEntry(fn)` и `logs.mirrorAuditToLogs`
  (`logging.auditMirror`: `minimal` по умолчанию — только id, hash, prevHash,
  action, result, время, без логина/IP/деталей; `full` — вся запись; `off`).
  Задача `audit-anchor` (по умолчанию каждый час в :05) пишет в поток `audit`
  «голову» цепочки; CLI `audit anchor` печатает её, `audit verify
  [--anchor-id N --anchor-hash H]` проверяет цепочку и сверку с якорем из
  удалённого лога (код 3 при нарушении — вырезанный хвост или переписанная
  история).
### Not verified
- TLS-вариант syslog и реальные Loki/Elastic/Splunk/rsyslog не запускались;
  TCP/UDP/HTTP проверены на локальных серверах в тестах.
### Not done
- F03 (стирание PII из журнала аудита задним числом): режим `minimal` не
  отправляет PII наружу, но локальные строки `audit_log` по-прежнему содержат
  логин/IP до срока `audit.retentionDays`; нужен ваш выбор модели (см. ответ).

## [0.1.80]
### Docs
- Синхронизация документов (раз в 10 сборок): `README.md` (раздел «Что добавилось
  в 0.1.71–0.1.79», честная проверка, «Дальше»), `docs/index.html`,
  `docs/dependencies-target.md` (yauzl единственный, сессии только express-session,
  решение по `ssh2` и приёмникам логов), `docs/audit-findings.md` (повторный аудит
  0.1.77, статусы, проект приёмников логов). Код не менялся.

## [0.1.79]
### Security / Fixed (повторный аудит 0.1.77)
- **F02**: срок хранения аудита подключён — `audit.retentionDays` (по
  умолчанию 365, 0 = бессрочно) и `audit.purgeBatchSize`; в workshop
  ежедневная задача `audit-gc` (03:50) с записью `audit.purge` в журнал.
- **I06**: `purgeOlderThan` удаляет пакетами (`batchSize`, 5000), а не одним
  `DELETE` на всю таблицу.
- **F09**: задача `password-resets-gc` чистит просроченные токены сброса.
- **F05**: очередь почты — `cancelForAddress(address)` (отмена ожидающих писем
  стираемого человека, тело стирается), TTL ожидания `pendingTtlHours`
  (72 ч, письмо снимается со статусом `EXPIRED`), хеши адресов хранятся только
  пока письмо ждёт. В workshop erase вызывает отмену.
- **I01**: общий лимит параллельных операций argon2
  (`auth.argon2.maxConcurrent`=2, `maxQueue`=64); сверх очереди —
  `PasswordBusyError` (HTTP 503). В Dockerfile `UV_THREADPOOL_SIZE=8`.
- **K02**: ключ шифрования TOTP — список (первый шифрует, все расшифровывают);
  `auth.totpEncryptionKey` (+ `DAS_TOTP_KEY`) и
  `auth.previousTotpEncryptionKeys`; workshop также читает
  `previousSessionSecrets`, поэтому ротация `sessionSecret` больше не блокирует
  TOTP; при старте секреты перешифровываются под текущий ключ. Секрет, который
  нечем расшифровать, делает фактор непроверяемым (предупреждение в консоли), а не
  500 при входе.

## [0.1.78]
### Security / Fixed (повторный аудит 0.1.77)
- CLI **G01**: `--yes=false` и другие булевы флаги со значением разбираются
  (true/1/yes/on, false/0/no/off), мусор — ошибка (код 2); `-y` = `--yes`;
  `--hard` больше не съедает следующее слово; деструктивные команды требуют
  `=== true`.
- CLI **G03**: `audit export` выгружает журнал постранично целиком (раньше
  молча обрезал до 1000 строк); `--limit` ограничивает общее число.
- CLI **G04/F07**: файлы `audit export` и `privacy export --out` создаются с
  правами 0600 и не перезаписывают существующие без `--force`.
- CLI **G05**: проверка типов значений флагов (`flagString`, `flagInt`);
  `--user` без значения и `--days abc` — ошибка использования, а не падение.
- CLI **G06**: `cert generate --force` сохраняет прежние `cert.pem`/`key.pem`
  как `*.bak-<время>`.
- CLI **G08**: ошибки команд печатают `code`, `--verbose` — стек; ошибка
  без `message` больше не роняет обработчик.
- **K01**: recovery-код нельзя использовать дважды при параллельных
  запросах (`UPDATE … AND used_at IS NULL`, успех только при `changes===1`).
- **K08**: перевыпуск recovery-кодов — одна транзакция.
- **F01**: `anonymizeUser` удаляет аутентификаторы, секреты TOTP, recovery-коды,
  токены сброса и сессии пользователя.
- **L02**: после `restore` удаляются восстановленные сессии и открытые токены
  сброса пароля (шаг «Revoke sessions»).
- **L03**: страховочная копия `*.pre-restore-*` создаётся с правами 0600.
- **F04**: поле логина в workshop ограничено 128 символами.
- **J02**: `secrets/` добавлен в `.gitignore` и `.dockerignore`.

## [0.1.77]
### Fixed
- workshop: переименование собственной учётной записи сохраняет сессию
  явно (`req.session.save`) — `/me` сразу показывает новый логин.
- test `db-normalize`: убрано ложное допущение, что без нормализации
  boolean не биндится (на Node 26 биндится).

## [0.1.76]
### Added
- Постоянная очередь писем (ваше решение «нужна»): `email.createEmailQueue({db,
  send, maxAttempts=6, baseDelayMs=60000, lockMs, maxPending, batchSize})`,
  таблица `email_queue` создаётся сама. Письмо сначала записывается в БД и уходит
  в фоне: вызывающий не ждёт SMTP, временный сбой или перезапуск письма не
  теряют. Повторы с удваивающимися паузами (60 с, 120 с, …) до `maxAttempts`;
  отказ, который позже не исправится (`EMAIL_REJECTED`, постоянный 5xx), —
  провал сразу; ошибки входа повторяются (оператор может поправить пароль в
  конфиге). Строка, взятая упавшим процессом (`sending` дольше `lockMs`),
  подхватывается снова; захват атомарный (несколько процессов не отправят
  дважды). Тело письма (в нём ссылка сброса) стирается сразу после отправки или
  окончательного провала — остаются сценарий, маскированные адреса, число
  попыток и код ошибки. `enqueue`, `processDue`, `start/stop` (таймер
  `unref`), `stats`, `purgeFinished`; переполнение — `EMAIL_QUEUE_FULL`.
- `createEmailService({queue})`: сценарии (`sendPasswordReset` и др.)
  возвращают `{sent: false, queued: true, queueId}` вместо отправки внутри
  вызова; очередь доставляет через новый `service.sendRaw(mail)` (с
  внутренними повторами 0.1.72). Без `queue` поведение прежнее.
- Конфиг `email.queue {enabled=true, maxAttempts, baseDelayMs, intervalMs=15000,
  keepFinishedDays=7}`. Workshop при включённой почте создаёт очередь
  (`ctx.emailQueue`), запускает цикл в `server.js`, чистит завершённые строки
  задачей `email-queue-gc` (04:40) и останавливает цикл при выключении.
- Тесты `email-queue.test.js` (8, на реальном SQLite с фальшивым временем и
  отправкой). Реальный SMTP по-прежнему не проверялся.
### Changed
- В workshop при включённой почте письма уходят асинхронно: ответ админ-API
  `reset-password` (mode `email`) означает «поставлено в очередь», а ошибка
  SMTP (прежний 502 `EMAIL_FAILED`) теперь видна в логе очереди и в
  `email_queue.last_error`, а не в ответе. Отключить: `email.queue.enabled: false`.
- 0.1.75 больше не текущая.

## [0.1.75]
### Added
- Нормализация значений в адаптере БД — включаемая опция (ваше решение), по
  умолчанию выключена: `createSqliteAdapter({normalizeValues: true})` или
  `database.normalizeValues: true` в конфиге (workshop передаёт её адаптеру).
  Запись: `Date` → ISO-8601 UTC строка, `boolean` → 1/0, невалидная `Date` —
  `RangeError`. Чтение: колонки с ОБЪЯВЛЕННЫМ типом BOOLEAN → `true/false`,
  DATE/DATETIME/TIMESTAMP → `Date` (текст `YYYY-MM-DD HH:MM:SS` без зоны —
  как пишет `datetime('now')` — читается как UTC; нераспознанное остаётся как
  есть). Выражения (`strftime(...)`, `id + 1`) типа не имеют и возвращаются
  без изменений. Чтение требует `StatementSync.columns()` (Node 23.11+; проект
  на 26). Затрагивает `run/get/all`, а значит и `queryByExample`/`countByExample`.
  Тест `db-normalize.test.js` (5), прогнан на реальном `node:sqlite`.
### Changed
- 0.1.74 больше не текущая.

## [0.1.74]
Свой читатель оглавления ZIP заменён на yauzl (ваше решение «только yauzl»).
### Changed (ломающее изменение API)
- Удалён `files/zip-reader.js` (свой разбор central directory, ZIP64 и т.д.).
  Заявленные размеры и имена теперь читает `yauzl` лениво, по одной записи,
  без распаковки: новый `files/zip-inspect.js` (`inspectZip`, `listZipEntries`,
  `detectOfficeType`).
- **Асинхронными стали** `files.checkZipSafety`, `files.assertSafeOfficeFile` и
  `files.validateUpload` (раньше синхронные) — вызывающим нужен `await`.
  `acceptUpload` уже был асинхронным и обновлён.
- Удалены экспорты `parseZipEntries` и `parseZipArchive` (вместо них
  `listZipEntries`, тоже асинхронная).
- Проверка числа записей теперь по объявленному в архиве количеству, без
  чтения оглавления целиком. Усечённое или противоречивое оглавление,
  небезопасные имена (`..`, абсолютные пути) и повреждённый архив отклоняются
  самим yauzl: причина читается как «archive cannot be read (…)» вместо прежних
  «truncated or inconsistent» / «unsafe entry name». Шифрованные записи,
  коэффициент сжатия и суммарный размер проверяются как раньше.
### Tests
- `files.test.js` и `zip-verify.test.js` переведены на async; в песочнице они
  идут на упрощённой заглушке yauzl, так что настоящую проверку даст ваш
  `npm test` (SVG-тесты там дополнительно требуют jsdom).
### Changed
- 0.1.73 больше не текущая.

## [0.1.73]
Переход на express-session, шаг 3 из 3: удалён старый самописный сессионный код.
### Removed (ломающее изменение API)
- `auth.createSession`, `auth.verifySession`, `auth.destroySession`, `auth.regenerateSession`.
- `http.sessionMiddleware`, `http.setSessionCookie`, `http.clearSessionCookie`.
- Методы `createSession / verifySession / destroySession / regenerateSession`
  у `AuthProvider`; контракт `assertAuthProvider` теперь требует только
  `hashPassword` и `verifyPassword`. `createAuthProvider` по-прежнему принимает
  `sessionTtlMs` / `sessionIdleTimeoutMs`, но игнорирует их (чтобы существующие
  вызовы не ломались).
- Остаётся: `createSessionStore` + `http.createSessionMiddleware / attachUser /
  establishSession / endSession`, а также общие `hashSessionId`,
  `destroyUserSessions`, `purgeExpiredSessions`; `requireAuth` и
  `requirePermission` не менялись.
- Приложениям, вызывавшим старые функции, нужно перейти на express-session
  (образец — workshop 0.1.66).
### Tests
- Удалены тесты старого механизма (`session-middleware-parser`, блоки в
  `auth.test.js`, `http.test.js`, `session-idle`, `session-hash`); idle-timeout,
  срок жизни и touch покрыты `session-store.test.js` и реальным HTTP в
  `server.smoke.test.js`. Остальным тестам нужны только «строка сессии есть /
  нет» — для этого `test/helpers/session-fixtures.js` пишет и читает те же
  строки (хэш id, те же колонки), что и настоящее хранилище.
### Changed
- 0.1.72 больше не текущая.

## [0.1.72]
### Added
- Почта: повтор отправки при временных сбоях. `email.retry {attempts=3,
  baseDelayMs=500}` — паузы удваиваются (500, 1000 мс). Повторяются только
  сетевые ошибки (`ECONNECTION`, `ETIMEDOUT`, `ESOCKET`, `ECONNREFUSED`, `EDNS`)
  и временные ответы SMTP 4xx; отказ входа (`EAUTH`), получателей
  (`EENVELOPE`) и постоянные 5xx не повторяются. После последней попытки —
  прежний `EmailError` с кодом. В лог пишутся сценарий и номер попытки, без
  адреса и ссылки. Опция `sleep` у `createEmailService` для тестов.
  Тесты в `email.test.js` (+3, всего 19, прогнаны на подставном транспорте).
### Not done
- Постоянная очередь писем (переживает перезапуск) не сделана: повтор идёт в
  памяти и блокирует вызывающего на время попыток. Нужна ли очередь в БД с
  фоновой отправкой — решение за вами. Реальный SMTP по-прежнему не проверялся.
### Changed
- 0.1.71 больше не текущая.

## [0.1.71]
Остатки аудита B17 (данные).
### Added
- `database.rebuildTable(db, table, createSql, {copy})` — перестройка таблицы
  по документированной процедуре SQLite (удалить/переименовать колонку, сменить
  тип, добавить ограничение): создаётся `<table>__new`, строки копируются
  (общие колонки по имени, `copy` — SQL-выражения для новых), старая таблица
  удаляется, индексы и триггеры пересоздаются, затем `foreign_key_check`;
  при нарушении всё откатывается. `foreign_keys` на время выключается и
  возвращается. Представления не пересоздаются (делать в той же миграции).
  Тест `db-rebuild.test.js` (3).
- Шифрование бэкапов: `backup.encryptionKey` (фраза от 16 символов; env
  `DAS_BACKUP_KEY` / `DAS_BACKUP_KEY_FILE`). Бэкап пишется как
  `backup-<ts>.zip.enc` (AES-256-GCM, ключ из scrypt, заголовок входит в
  аутентификацию, потоковая запись); незашифрованный zip рядом не остаётся.
  `verifyBackupFile(createAdapterFn, file, {encryptionKey})` и `restoreBackup({..., encryptionKey})`
  расшифровывают во временную папку и удаляют её; без ключа — понятный отказ;
  неверный ключ неотличим от повреждённого файла (GCM), открытый текст на
  диске не остаётся. `listBackups` показывает `encrypted`; retention и список
  понимают `.zip.enc`. Экспорт: `scheduler.encryptBackupFile / decryptBackupFile /
  isEncryptedBackup / BackupCryptoError`. Workshop передаёт ключ в job,
  `backup verify/restore` и `/system/backup/verify`. Тест `backup-encryption.test.js` (5).
### Not done
- Нормализация Date/boolean в адаптере не делалась: меняет типы значений,
  которые уже читают приложения, — нужно ваше решение.
### Changed
- 0.1.70 больше не текущая.

## [0.1.70]
### Added
- E2E на Playwright (`examples/workshop/e2e`, `playwright.config.js`, скрипт
  `test:e2e`, dev-зависимость `@playwright/test ^1.63.0`): сервер на
  одноразовой базе с известным админом (`e2e/start.js`), сценарии — аноним не
  открывает `/ui/users`; админ создаёт, переименовывает, сбрасывает пароль и
  удаляет учётку в браузере; свою учётку отключить/понизить нельзя. Файлы
  `*.e2e.js`, vitest их не подхватывает. **Не запускались** (нет пакетов в
  среде разработки): перед первым запуском `npx playwright install chromium`.
### Docs
- Синхронизация документов (каждый 10-й билд): `README.md`,
  `docs/index.html`, `docs/audit-findings.md` («Статус исправлений на 0.1.70»),
  `docs/dependencies-target.md`. `docs/roadmap.md` по решению заморожен.
### Changed
- 0.1.69 больше не текущая.

## [0.1.69]
### Added
- HEIC/HEIF-загрузки (iPhone): `libheif-js` (WASM, без нативного бинаря)
  декодирует в RGBA, дальше обязательный re-encode через sharp; по
  умолчанию результат — JPEG (`outputFormat` переопределяет). Определение
  по `ftyp`-бренду в `detectFileType` (`heic`), `acceptUpload` принимает
  `heic` в `allowedTypes`. Лимит пикселей проверяется ДО выделения буфера.
  Экспорт `decodeHeic`. Загрузка ленивая.
- `buildDocx(report)` (`@das-forge/core/files`): отчёт .docx на пакете
  `docx` из обычных данных (заголовок, абзацы, списки, таблицы); управляющие
  символы вычищаются, объекты в ячейках отклоняются. Загрузка ленивая.
- Зависимости: `libheif-js ^1.23.2`, `docx ^9.8.1`.
- Тесты `heic-docx.test.js` (8, на подставных модулях); `lazy-imports`
  теперь блокирует и `libheif-js`, `docx`.
### Changed
- 0.1.68 больше не текущая.

## [0.1.68]
### Added
- Управление учётными записями (ядро): `auth/user-admin.js` —
  `listUsers`, `createManagedUser`, `renameUser`, `setUserEmail`,
  `changeUserRole`, `setUserDisabled`, `resetUserPassword`, `removeUser`
  (anonymize|delete), `generateTempPassword`. Защита последнего активного
  админа, уникальность логина (без учёта регистра), префикс
  `deleted-user-` зарезервирован, сессии отзываются при
  rename/role/disable/reset. Хэши паролей наружу не отдаются.
- CLI: `user list|create|rename|set-role|set-email|disable|enable|delete`,
  `reset-password` через общий домен; аудит с актором `cli`.
- Workshop: админ-API `GET/POST /admin/users`, `PATCH/DELETE
  /admin/users/:id`, `POST /admin/users/:id/reset-password`
  (временный пароль или ссылка по e-mail, токен во фрагменте URL),
  страница `/ui/users`; запрет self-role/disable/reset/delete (409
  SELF_ACTION); аудит `admin.user.*` без секретов.
- Тесты: `user-admin.test.js` (11), `cli-user-admin.test.js` (7),
  workshop `routes.test.js` — блок «account administration API» и
  тест `/ui/users`.
### Changed
- `GET /admin/users` теперь возвращает `{items,total,limit,offset}`.

## [0.1.67]

Пакеты из общего списка проекта вместо самописного:
- **multer ^2.4.0**: `files.createMultipartUpload({maxBytes, field})` — один файл из multipart в память под жёстким лимитом, результат в `req.upload`; отказы JSON (415 / 413 / 400 UNEXPECTED_FIELD, NO_FILE, TOO_MANY_PARTS, MALFORMED_MULTIPART). Загружается лениво. Workshop: `POST /assets/:id/logo` теперь принимает multipart (поле `logo`) вместо сырого тела; прежний `requireContentType`/`express.raw` удалены. ВАЖНО для клиентов: загрузка логотипа — `multipart/form-data`.
- **uuid ^14.0.2**: `v4()` вместо `crypto.randomUUID()` (request id, имена загружаемых файлов, logger, workshop).
- **pino-pretty ^13.1.3** (optional peer + dev): `logs.createLogger({pretty: true})` — читаемый вывод для терминала; без пакета откат на JSON с предупреждением. Workshop включает его только вне production и в интерактивном терминале.
- **supertest ^7.3.0** (dev, workshop): загрузка логотипа проверяется по реальному HTTP (аутентификация, PNG принят, не multipart → 415, неверное поле, нет файла, «HTML под видом image/png», превышение 2 МБ → 413).
- **jsqr ^1.4.0** (dev, core): тест QR теперь рисует настоящий SVG через sharp и декодирует его обратно — совпадение с исходным текстом (URL, otpauth://, уровень H).
- Тест `multipart.test.js` (заглушка multer, маппинг ошибок).
- Не подключено пока: libheif-js и docx (появятся вместе с кодом, который их использует), playwright (e2e).

## [0.1.66]

Переход на express-session, шаг 2 из 3 — workshop:
- `server.js`: `http.createSessionMiddleware` (подписанная cookie, хранилище SQLite) + `http.attachUser()` вместо `http.sessionMiddleware({authProvider})`; ключ подписи из `auth.sessionSecret`, `auth.previousSessionSecrets` только проверяют; задача `sessions-gc` раз в час.
- `routes.js`: вход/выход/MFA/смена пароля работают через `req.session` (`establishSession` — новый id при каждом входе, `endSession`). Промежуточная MFA-сессия хранит `mfaPending` и `pendingUserId` (без `user`/`userId`, поэтому `requireAuth` её не пропускает). Cookie `Secure` определяется как `secure: 'auto'` (по `req.secure`; за прокси нужен `trustProxy`).
- Тесты: `test/helpers/fake-express-session.js` — заглушка модуля поверх настоящего хранилища ядра для быстрых тестов маршрутов; в `server.smoke.test.js` новая группа по реальному HTTP: подпись, подделка подписи, голый id, в БД только хеши, выход, повторный вход.
- ВАЖНО при обновлении: cookie прежнего формата недействительны, нужен повторный вход. Требуется `npm install` (express-session).
- Шаг 3 (0.1.67): удалить `createSession/verifySession/regenerateSession`, `http.sessionMiddleware`, `setSessionCookie/clearSessionCookie` и методы сессий в `AuthProvider`.

## [0.1.65]

Переход на express-session, шаг 1 из 3 (добавлено, существующий код не тронут):
- `auth.createSessionStore({db, ttlMs, idleTimeoutMs, touchIntervalMs})` — хранилище express-session в SQLite на той же таблице `sessions`: ключ — хеш id (A11), `user_id` берётся из `session.userId`/`pendingUserId` (отзыв всех сессий пользователя работает как раньше), абсолютный срок из cookie, idle-timeout, throttled `touch`, `purgeExpired()`.
- `http.createSessionMiddleware({store, secret, ttlMs})` — подписанная HttpOnly/SameSite=Lax cookie. Ключ подписи выводится из `auth.sessionSecret` через HKDF (тот же секрет шифрует TOTP — один ключ на две задачи не используем). Поддержана ротация: `auth.previousSessionSecrets`.
- `http.attachUser()`, `http.establishSession(req, {userId, user, data, maxAgeMs})` (новый id при входе), `http.endSession(req, res)`.
- `auth.purgeExpiredSessions(db, {idleTimeoutMs})`.
- Таблица `sessions`: `user_id` теперь допускает NULL (одноразовая перестройка таблицы при первом обращении).
- `express-session ^1.19.0` — optional peer-зависимость ядра, зависимость workshop; загружается лениво.
- Шаг 2 (0.1.66): workshop и его тесты переходят на `req.session`; шаг 3 (0.1.67): удаляются старые `createSession/verifySession/sessionMiddleware`.
- Тест `session-store.test.js`.

## [0.1.64]

Сессии (аудит A11):
- В БД хранится `h1:` + SHA-256 идентификатора сессии, а не сам идентификатор: утечка БД или бэкапа больше не даёт готовых cookie. Браузеру по-прежнему уходит исходный id (256 бит, хеш без соли достаточен). `createSession`/`verifySession`/`destroySession`/`destroyUserSessions`/`regenerateSession` принимают и возвращают исходный id; новый экспорт `auth.hashSessionId`.
- `verifySession` отбрасывает пустой, нестроковый и длиннее 256 символов id до запроса в БД; хеш из БД в роли cookie не работает.
- ВАЖНО при обновлении: сессии, созданные до 0.1.64 (лежали под сырым id), удаляются при первом обращении к БД — пользователям нужно войти заново.
- Подпись cookie через `sessionSecret` сознательно не добавлена: id случайный и проверяется по БД, HMAC ничего не добавил бы. `sessionSecret` используется для шифрования TOTP.
- Тест `session-hash.test.js`.

## [0.1.63]

Workshop (ядро не менялось):
- Страницы `/forgot-password` и `/reset-password`; ссылка «Forgot your password?» на странице входа. Токен читается только из фрагмента URL и сразу убирается из адресной строки; `/reset-password` отдаётся с `Referrer-Policy: no-referrer` и `Cache-Control: no-store`.
- Тесты: nonce и заголовки в `routes.test.js` и в `server.smoke.test.js` (реальный Express).

## [0.1.62]

База данных (аудит B17):
- Кэш prepared statements в адаптере (LRU, `statementCacheSize`, по умолчанию 128, 0 — выкл.); сбрасывается при любом DDL; `db.statementCacheStats()`.
- `queryByExample`: массив → `IN`; операторы `gt/gte/lt/lte/ne/eq/in/notIn/like/notLike/contains/startsWith/between`; `offset`, несколько `orderBy`; `deleted: 'exclude'|'only'`. Неизвестный оператор — ошибка. Новое: `countByExample`, `likeEscape`.
- Хелперы: `addUpdatedAtTrigger`, `addSoftDelete`, `softDelete`, `restoreDeleted`, `purgeDeleted`.
- Тест `db-b17.test.js`.

## [0.1.61] 
Исправления по вашему прогону 0.1.60 на Windows (core 591 passed / 2 failed, workshop 94 passed / 5 failed).
- **Конфиг (C07):** `.strictObject` не был применён к вложенным объектам, записанным в две строки
  (`z\n.object(`): `server.https`, `server.admin`, `security.rateLimit/loginRateLimit/lockout`,
  `auth.passwordPolicy/argon2`, `performance.budgets` по-прежнему молча принимали опечатки. Теперь все
  объекты схемы строгие (тест `config-strict` это и поймал).
- **workshop `routes.js`:** `appConfig.auth`/`email`/`uploads` читались без запасного значения — второй
  набор тестов с урезанным `appConfig` падал (5 тестов). Теперь срок сессии (8 ч), политика паролей и
  `baseUrl` берутся с безопасными значениями по умолчанию.
- **Тест SVG:** DOMPurify по SVG-профилю удаляет `<use>` целиком, поэтому проверка «`href="#a"` остаётся» была
  неверной; тест теперь проверяет главное — внешних ссылок в результате нет, обычные фигуры целы.
  (Выяснилось попутно: `<use>` для локальных ссылок в загруженных SVG недоступен.)

## [0.1.60]
### 0.1.60 — сброс пароля по почте, почта в `doctor`; исправлена упаковка архива
- **Упаковка:** в присылаемом `das-forge-core.zip` с 0.1.4x лежал вложенный старый
  `das-forge-core/das-forge-core.zip` (забытый файл в папке проекта попадал в каждую сборку).
  Файл удалён, сборка теперь исключает любые архивы (`*.zip`, `*.tar*`, `*.tgz`), `node_modules` и `.git`;
  проверено: во вложенном списке файлов архивов нет.
- Ядро: `auth.createPasswordResetToken / peekPasswordResetToken / consumePasswordResetToken /
  purgePasswordResetTokens` — одноразовые токены (в БД только SHA-256, срок жизни, новый токен
  отменяет прежние, погашение атомарно), таблица `password_resets`; `auth.findUserByEmail`
  (без учёта регистра; `null`, если адрес общий у нескольких учёток).
- Ядро: `email.emailChecks(config, service)` — проверки для `doctor`: «SMTP reachable», предупреждения
  про выключенную проверку сертификата и шифрование, SPF/DMARC домена отправителя. Не бросает исключений.
- Конфиг: `email.baseUrl` (обязателен при `email.enabled`) — из него строятся ссылки в письмах.
- workshop: `POST /password/forgot {login}` — всегда одинаковый 202 (логин или e-mail; не говорит,
  существует ли учётка), письмо отправляется ПОСЛЕ ответа (нет разницы по времени); токен в
  **фрагменте** ссылки (`…/reset-password#token=…`) — не попадает в логи и Referer; `POST /password/reset
  {token, newPassword}` — пароль проверяется политикой ДО погашения токена (слабый пароль не сжигает
  ссылку), затем смена пароля, выход со всех устройств, снятие блокировки, письмо «пароль изменён».
  Отключённая учётка и учётка без адреса письма не получают. Лимит `loginRateLimit` на оба маршрута.
  Категория `Integrations` в `app doctor`.
- Страницы `/reset-password` в workshop **нет**: ссылка ведёт на неё, страница (читает `#token` и шлёт
  `POST /password/reset`) — задача UI приложения.
- Тесты: `test/password-reset.test.js` (10, прогнаны на реальном SQLite) и 6 в
  `examples/workshop/test/routes.test.js` (forgot/reset) — **не прогонялись** (нет express/argon2/zod в
  песочнице). Реальная отправка письма по-прежнему не проверена.

## [0.1.59]
### 0.1.59 — системная почта (`core/email`, nodemailer)
- Новый подпуть `@das-forge/core/email` (и `core.email`), пакет `nodemailer` ^10.1.2 (сверено на npm;
  грузится лениво — приложения без почты его не требуют).
- `createEmailService({config, logger, transport?, overrides?, brandName?})`: именованные
  сценарии с обязательными полями — `sendAlert` (info/warning/critical), `sendPasswordReset`,
  `sendPasswordChanged`, `sendEmailVerification`, `sendAccountBanned/Unbanned`, `sendUserInvited`,
  `sendSystemNotice`; шаблоны ru/en (язык: `locale` вызова → `email.locale` → ru). Приложение
  может переопределить вид сценария (`overrides`), но не убрать сам сценарий.
- Безопасность: адреса — только «голые» (без `Name <a@b>`, без перевода строки/запятой, до 20),
  ссылки только http(s), всё в HTML экранируется, переводы строк из темы вырезаются; в лог
  попадают сценарий и маскированный адрес, но не тело/ссылка; лимит писем на получателя и
  сценарий (по умолчанию 5 в час; критичный alert не ограничивается); ошибки транспорта —
  `EmailError` с кодом (`EMAIL_AUTH`, `EMAIL_UNREACHABLE`, `EMAIL_REJECTED`, `EMAIL_SEND_FAILED`) без
  секретов в тексте; заголовки `Auto-Submitted`/`X-Auto-Response-Suppress`.
- SMTP: STARTTLS обязателен по умолчанию (`requireTLS`), проверка сертификата включена, DKIM из
  конфига (`privateKey` или `privateKeyFile`). `verify()` для doctor не бросает исключений.
- `email.checkMailDomainDns(domain)` — проверка SPF/DMARC (нет записи, `+all`/`?all`, `p=none`).
  **В `doctor` пока не подключена** — это отдельный шаг вместе с проверкой «SMTP reachable».
- Конфиг `email {enabled=false, from, replyTo, locale, smtp{host,port=587,secure,requireTLS,
  rejectUnauthorized,auth{user,pass},таймауты}, dkim, rateLimit}`; при `enabled` обязательны `from` и
  `smtp.host`; пароль SMTP из окружения: `DAS_SMTP_PASSWORD` (или `DAS_SMTP_PASSWORD_FILE`).
- Тесты: `test/email.test.js` (16, прогнаны на фейковом транспорте и фейковом DNS-резолвере),
  `test/config-strict.test.js` (+3 про email, **не прогонялись** — нет zod). Реальная отправка через
  nodemailer/SMTP **нигде не проверялась** (нет пакета и сети).
- Не сделано: очередь/повторы при временной недоступности SMTP, письма из workshop
  (сброс пароля и т.п. требуют маршрутов с токенами — отдельная задача), подключение к `doctor`.

## [0.1.58]
### 0.1.58 — compression и защита от забытого cookie-parser
- Новый пакет `compression` ^1.8.2 (в ядре): `http.createCompression({threshold=1024, level})`.
  SSE (`text/event-stream`, по заголовку ответа или по `Accept` запроса) не сжимается никогда —
  иначе gzip буферизовал бы события; ответ можно исключить заголовком `X-No-Compression`.
  Подключён в workshop после `securityHeaders`.
- `sessionMiddleware`: если пришёл заголовок `Cookie`, а `req.cookies` не заполнен (забыт
  `cookie-parser`), один раз пишет предупреждение — раньше это выглядело как «все аноним».
- Тесты: `test/session-middleware-parser.test.js` (2, прогнаны), `test/compression.test.js` (6) —
  **не прогонялись** (нет пакета `compression` в песочнице).
- Решения по списку пакетов: `express-session` и `uuid` в ядро не берём (свои сессии в SQLite;
  `crypto.randomUUID()`); `cookie-parser` остаётся peer-зависимостью.

## [0.1.57]
### 0.1.57 — serialize: режим allowlist (аудит A19)
- `serialize(entity, {viewerPermissions, fieldPermissions, strict: true})`: карта становится
  белым списком — не перечисленное поле отбрасывается (новая колонка в таблице остаётся
  приватной, пока её не открыли). Значение карты `true` = видно всем, строка = нужное право.
  Режим по умолчанию не изменился (неперечисленное — видно), поведение старых вызовов то же.
- `http.findUnmappedFields(rowOrRows, map)` — для теста покрытия: какие поля карта не
  упоминает (в strict они пропадут, в обычном режиме — утекут всем).
- Исправлено попутно: имена вроде `constructor`/`toString` в данных больше не принимались
  за записи карты прав (брался `Object.prototype`), ключ `__proto__` остаётся обычными данными.
- workshop: `/me` отдаёт данные пользователя через strict-allowlist
  (`id, username, role, permissions, mustChangePassword`).
- Тесты: `test/serialize-strict.test.js` (6, прогнаны). Тесты workshop `/me` не прогонялись.

## [0.1.56]
### 0.1.56 — строгий конфиг (аудит C07)
- Все объекты схемы конфига — `z.strictObject`: опечатка или устаревший ключ
  (`sever.port`, `server.prot`) — ошибка старта, а не молчаливое игнорирование.
  `ConfigValidationError.fields` содержит по одному полю на каждый неизвестный ключ с полным
  путём (`server.prot`) и сообщением «Unknown setting …».
- **Для приложений:** свои настройки добавляются расширением схемы:
  `ApplicationConfigSchema.extend({ mailer: z.strictObject({...}) })` и передаются как
  `loadConfig({schema})` / `validateConfig(obj, {schema})`. Конфиг с лишними ключами,
  который раньше молча проходил, теперь не запустится — это и есть цель.
- Тесты: `test/config-strict.test.js` (4) — **не прогонялись** (в песочнице нет zod); я сверил
  вручную, что все ключи из `env.js`, workshop-конфига, smoke-теста и `config.test.js` есть в схеме.
- Оставлено как есть: тип направления бэкапа `s3/sftp/webdav` схема по-прежнему принимает
  (сам бэкап для них падает с понятной ошибкой, остальные направления пишутся). Сузить до
  `local` — отдельное решение: нужны ли эти типы вашим приложениям.

## [0.1.55]
### 0.1.55 — отдача файлов и SVG (аудит B11)
- Новое: `files.sendUpload(res, storageDir, storedName, {downloadName, inline})` и
  `uploadResponseHeaders(...)`. Тип ответа берётся из расширения сохранённого имени (там
  определённый по содержимому тип), не от клиента. Всегда: `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`,
  `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: private, no-cache`.
  Картинки (png/jpg/webp/gif/svg) — inline, остальное (pdf, zip, неизвестное) — всегда
  `attachment`, неизвестное как `application/octet-stream`. Имя для скачивания чистится
  (кавычки, переводы строк, пути), не-ASCII кодируется по RFC 5987. Неверное имя/нет файла → `false` (отвечайте 404).
- Определение SVG: допускаются BOM, `<?xml?>`, комментарии и `<!DOCTYPE>` перед `<svg`
  (Inkscape/Illustrator раньше отвергались).
- `sanitizeSvg`: ссылки `href`/`xlink:href` не на `#id` удаляются (`<use>`/`<image>` на внешние
  ресурсы), `@import` и внешние `url()` в `<style>` и `style=""` вычищаются, `url(#градиент)`
  остаётся; SVG с `<!ENTITY` отклоняется.
- Тесты: `test/serve-upload.test.js` (7, прогнаны на реальном HTTP-сервере);
  `test/svg-external.test.js` (5) **не прогонялись** — в песочнице нет jsdom/dompurify. Тест с
  `url(#g)` зависит от того, оставит ли DOMPurify атрибут `style` — если упадёт, это находка.

## [0.1.54]
### 0.1.54 — квоты и сборка сиротских файлов (аудит B13)
- `acceptUpload({quota: {maxTotalBytes, maxFiles}})`: при превышении — `Error` с
  `code: 'QUOTA_EXCEEDED'`, файл не пишется; проверка стоит прямо перед синхронной записью,
  поэтому две параллельные загрузки не проходят обе. `0`/не задано = без лимита.
- `files.getUploadUsage`, `assertUploadQuota`, `findOrphanUploads(dir, referencedNames,
  {minAgeMs=1ч})`, `removeOrphanUploads(..., {dryRun})`: считаются и удаляются только файлы вида
  `<uuid>.<ext>` (и просроченные `.tmp` от упавшей записи); чужие файлы и свежие (файл пишется
  раньше строки в БД) не трогаются.
- Конфиг `uploads {maxTotalBytes = 1 ГиБ, maxFiles = 20000}`. workshop: 507 `STORAGE_FULL`
  при переполнении; еженедельная задача `uploads-gc` (вс 04:30) удаляет неиспользуемые файлы.
  Тесты: `test/upload-quota.test.js` (7, прогнаны на реальной ФС).
- Замечание по B13: `POST /assets/:id/logo` требует только входа — как и `PATCH /assets/:id`
  в workshop (любой вошедший правит любой актив), поэтому отдельное право не добавлял; в
  реальных приложениях это решается их моделью прав.

## [0.1.53]
### 0.1.53 — полнотекстовый поиск (аудит B09)
- `createFtsIndex`: индекс, созданный над таблицей с данными, заполняется сразу (раньше
  искал пустоту до ручного `rebuild()`); триггер UPDATE срабатывает только при изменении
  индексируемых колонок (`AFTER UPDATE OF …`); опции `tokenize` (по умолчанию
  `unicode61 remove_diacritics 2`, значение проверяется на безопасность) и `prefixLengths`.
  Токенайзер фиксируется при создании индекса: смена = `DROP TABLE <table>_fts` и создать заново.
- `ftsEscape(text, {prefix})` / `index.escapeQuery(text, {prefix})`: поиск по началу слова
  (`"ноутбук"*` находит «ноутбуки», «ноутбуков») — у SQLite нет русского стеммера.
- `foldYo(text)` + `escapeQuery(text, {foldYo:true})`: ё/е взаимозаменяемы, если и индексируемый
  текст (теневая колонка), и запрос пропущены через `foldYo`. **Проверено на SQLite:** сам
  `remove_diacritics` ё не сводит («свекла» не находит «свёкла») — работает только с латиницей.
- Тесты: `test/fts-russian.test.js` (8, прогнаны на реальном `node:sqlite`) и правка
  `uploads-fts.test.js` под автозаполнение.
- Ошибка, найденная при прогоне: внутри `createFtsIndex` `db` — сырой `DatabaseSync`
  (нет `.get`), исправлено на `prepare().get()`.

## [0.1.52]
### 0.1.52 — вход и пароли (аудит A13, A15)
- `auth.checkPasswordPolicy(plain, {minLength, maxLength, username, currentPassword, forbidden})`
  → `{ok, problems[]}` (коды `TOO_SHORT`, `TOO_LONG`, `SAME_AS_USERNAME`, `SAME_AS_CURRENT`,
  `COMMON`, `NOT_A_STRING`). Длина в символах; правил состава («цифра+символ») нет сознательно.
  Конфиг `auth.passwordPolicy {minLength=8, maxLength=128}`.
- `hashPassword` бросает RangeError, `verifyPassword` возвращает `valid:false` для пароля длиннее
  1024 символов (`PASSWORD_ABSOLUTE_MAX`) — argon2 не получает мегабайтные строки.
- workshop: `/password/change` проверяет политику (400 `WEAK_PASSWORD` + `problems`); вход и
  смена пароля ограничены 1024 символами на уровне схемы; `/login` уничтожает сессию, пришедшую в
  cookie (A13); срок сессии берётся из `auth.sessionTtlMs` (раньше был зашит 8 ч).
  Тесты: `test/password-policy.test.js` (7) и 4 новых в `routes.test.js`.

## [0.1.51]
### 0.1.51 — сессии (аудит A05 «роль», A12)
- Idle-timeout: колонка `sessions.last_seen_at` (добавляется в существующие БД сама;
  у старых строк берётся `created_at`), `verifySession(db, id, {idleTimeoutMs, touchIntervalMs})`.
  Сессия без запросов дольше лимита удаляется, активная продлевается скользяще; запись в БД
  не чаще раза в минуту (и не реже половины окна). Абсолютный TTL по-прежнему действует.
- Конфиг `auth.sessionIdleTimeoutMs` (по умолчанию 1 час, `0` — выключено);
  `createAuthProvider({sessionIdleTimeoutMs})`; workshop передаёт значение из конфига.
  **Поведение по умолчанию изменилось**: неактивная сессия теперь живёт 1 час, а не 8.
- `auth.setUserRole(db, userId, role, {exceptSessionId})`: меняет роль и отзывает сессии
  пользователя (в сессии лежит снимок пользователя, понижение иначе не действовало бы до
  конца TTL). Тесты: `test/session-idle.test.js` (12).

## [0.1.50]
### 0.1.50 — cors
- Новый пакет `cors` ^2.8.6 (в ядре), `http.createCors({origins})`: точное сравнение
  origin (схема+хост+порт) со списком `security.cors.origins`; пустой список — заголовков
  нет вообще; `*`/маски и невалидные значения — ошибка конфигурации; `Origin: null` не
  разрешается никогда; чужой origin не получает CORS-заголовков; preflight → 204 с
  методами/заголовками/max-age; `Vary: Origin`. Подключён в workshop после
  `securityHeaders`, до CSRF. Тесты: `test/cors.test.js` (8).

## [0.1.49]
Исправления по вашим прогонам 0.1.48 (Windows: 5 падений, Docker: 3). Прогоны:
Windows core 486 passed / 5 failed / 3 skipped, workshop 89/89; Docker core 491
passed / 3 failed, workshop 89/89 — пакеты `pino`, `pino-http`, `yauzl`, `yazl`,
`express-rate-limit`, `otplib`, `helmet` впервые проверены реальным запуском;
бэкап-тесты, `http-hardening`, лимитер и workshop (89) прошли.

### 0.1.49 — исправления
- `logs`: поля, переданные в `log.info('msg', obj)`, копируются перед
  сериализацией — защита от циклических ссылок снова работает на уровне
  `obj.self` (как до pino).
- `accessLog`: статус ответа пишется полем `status` (из сырого ответа через
  `customProps`); ключ `res` убран — стандартный сериализатор pino отдавал
  в нём `statusCode: null`. **Формат строки:** `req {id, method, path, ip,
  userAgent}`, `status`, `responseTime`.
- Тест шифрованных записей архива допускает отказ `yauzl` раньше нашей
  проверки (флаг шифрования на stored-записи выглядит как несовпадение размеров).
- `vitest.config.js`: `testTimeout`/`hookTimeout` 30 с — на холодном Windows
  первый ленивый импорт `jsdom` (SVG-санитайзер) занимал ~8 с и валил 2 теста
  по таймауту 5 с.

## [0.1.48]
Замена собственного кода пакетами из целевого стека (`docs/dependencies-target.md`),
версии 0.1.41–0.1.48. Ваши прогоны: **0.1.40** (Windows) — core 462 passed /
3 skipped, workshop 88/88; **0.1.42** (Docker, Linux, `node:26-bookworm-slim`) —
core 469 passed / 8 failed (причины исправлены в 0.1.43), workshop 89/89.
Версии 0.1.43–0.1.48 вашим прогоном ещё не подтверждены; пакеты `adm-zip`-замены
(`yauzl`/`yazl`), `pino`, `pino-http`, `express-rate-limit` в среде разработки
не устанавливались — проверка на реальных пакетах только у вас.

### 0.1.48 — лимит запросов на `express-rate-limit`
- `http.createRateLimiter({windowMs, max, keyFn})` — обёртка над
  `express-rate-limit ^8.7.0`: ответ 429 `{error:'RATE_LIMITED', fields:[],
  retryAfterSec}` + `Retry-After`, заголовки `RateLimit`/`RateLimit-Policy`
  (draft-7), IPv6 группируется по /56, запрос без `ip` — общий ключ `unknown`.
  Лимитер асинхронный; `reset(key)` сохранён.
- Убраны опции `now`, `maxKeys` и метод `size()` (у MemoryStore пакета их нет).
- `createFailureTracker` (экспоненциальная блокировка после неудач) остаётся
  своим кодом. За прокси нужен корректный `trust proxy`.
### 0.1.47 — логи на `pino` / `pino-http`
- `logs.createLogger` построен на `pino ^10.4.0`; API прежний, redaction по имени
  ключа и сериализация ошибок остались сверху; у логгера появилось поле `pino`.
- `logs.accessLog` — на `pino-http ^11.0.0`. **Формат строки изменился:**
  `msg:'request'`, `req {id, method, path (без query), ip, userAgent}`,
  `status`, `responseTime` (с 0.1.49; в 0.1.47–0.1.48 был `res`); заголовки в лог не попадают. `req.log`
  — по-прежнему логгер модуля с привычным API.
### 0.1.46 — защита загружаемых архивов (B12)
- `files.verifyZipData(buffer, {maxEntries, maxUncompressedTotal})` (`yauzl`):
  потоковая распаковка, реальный бюджет размера, CRC-32, имена (zip-slip),
  шифрованные записи и методы кроме stored/deflate отвергаются.
- `acceptUpload` вызывает её для zip-типов (`verifyArchiveData: false` отключает
  для доверенных источников).
- `checkZipSafety` отвергает усечённый/несогласованный каталог, небезопасные
  имена и шифрование; `files.parseZipArchive` читает ZIP64.
### 0.1.45 — бэкап через `yazl` / `yauzl` (потоково)
- Запись и чтение `backup-<ts>.zip` — потоком (`yazl ^3.3.1`, `yauzl ^3.4.0`);
  `adm-zip` из ядра убран. CRC проверяется своим кодом (`yauzl` его не проверяет).
- **`verifyBackupFile` и `restoreBackup` теперь асинхронные** (возвращают Promise);
  `backup verify` и `backup restore` в CLI, `POST /system/backup/verify` и
  `bin/app.js` workshop переведены на `await`.
### 0.1.44 — бэкап одним zip-файлом (B17, остаток)
- `backup-<ts>.zip` = `database.db` + `uploads/…` + `manifest.json`
  `{format, createdAt, uploads}`; вместо `backup-<ts>.db` + `uploads-<ts>/`
  (формат 0.1.38 больше не читается — продакшена не было).
- Результат `createBackupJob`: `uploadsIncluded` вместо `uploadsPath`.
  `listBackups`/retention работают с `.zip`; `verifyBackupFile` проверяет
  структуру, CRC всех записей и `integrity_check` базы; restore извлекает
  записи с проверкой путей (не `extractAllTo`).
### 0.1.43 — исправление по вашему Docker-прогону 0.1.42
- Тестовые заглушки заголовков: `deleteProperty` возвращает `true`.
- `auth/totp.js`: `otplib` по умолчанию отвергает секреты короче 16 байт;
  минимум понижен до 10 байт (`createGuardrails({MIN_SECRET_BYTES: 10})`), чтобы
  уже выданные 16-символьные base32-секреты продолжили работать. Новые
  секреты по-прежнему 20 байт.
### 0.1.42 — TOTP на `otplib`
- `auth/totp.js` — тонкий адаптер над `otplib ^13.5.0` (HMAC, base32, сравнение —
  библиотечные); API прежний (`generateTotp`, `verifyTotp`, `matchTotpStep`,
  `buildTotpUri`, `generateTotpSecret`). `buildTotpUri` выдаёт более короткий URI.
  Проверено на векторах RFC 6238 (`test/totp-rfc6238.test.js`).
### 0.1.41 — заголовки безопасности на `helmet`
- `http.securityHeaders` построен на `helmet ^8.3.0`: CSP с nonce на запрос,
  Referrer-Policy, X-Frame-Options, COOP/CORP; HSTS отправляется только на
  `req.secure`; `Permissions-Policy` — свой. Набор заголовков проверен в
  `server.smoke.test.js` (прошёл в Docker).

## [0.1.40]
Сводная запись по волнам 2–4 аудита (`docs/audit-findings.md`), версии
0.1.26–0.1.40. Последний подтверждённый вашим `npm test`: **0.1.38 —
461 passed / 2 skipped / 1 failed** (падение `backup verify` — мой баг
0.1.34, исправлен в 0.1.39) + workshop 88/88. Версии 0.1.39 и 0.1.40
вашим прогоном ещё не подтверждены.

### 0.1.40 — права на файлы (B17, часть)
- `createSqliteAdapter({fileMode = 0o600})`: новая БД создаётся с этим
  режимом (SQLite даёт тот же `-wal`/`-shm`), существующая — `chmod`
  (best effort); `fileMode: null` отключает; на Windows не действует.
  Файлы бэкапа и подготовленный файл restore — 0600.
### 0.1.39 — исправление
- `cli/commands/backup.js`: `import { EXIT }` попал внутрь вводного
  комментария (`EXIT` не определён → `backup verify` без аргумента
  возвращал 1 вместо 2). Найдено вашим прогоном.
### 0.1.38 — бэкап `uploads/`, хелперы БД (B17, часть)
- `createBackupJob({uploadsDir})` копирует каталог рядом с каждой копией БД
  как `uploads-<timestamp>/` (tmp → атомарный rename); retention удаляет
  `uploads-*` без парной `backup-*.db`; в результате `uploadsPath`.
- `restoreBackup({uploadsDir})` подменяет каталог парной копией, старый
  остаётся как `<uploadsDir>.pre-restore-<ms>`.
- `database.upsert(db, table, row, conflictColumns, {updateColumns})`,
  `database.addColumnIfMissing(db, table, column, definition)`.
### 0.1.37 — аудит: даты, keyset, якорь (B14, остаток)
- `since`/`until` принимают Date/ISO/`YYYY-MM-DD`/SQLite-формат
  (`audit.normalizeTimestamp`); старые строки с пробелом сравниваются как ISO.
- `audit.page(db, filters)` → `{items, nextBeforeId}`; фильтры `beforeId`/`afterId`.
- `audit.anchor(db)` и `verifyChain(db, {anchor})` — внешний якорь головы
  цепочки (ловит усечение хвоста).
### 0.1.36 — планировщик (B15, остаток)
- `registerJob(name, expr, handler, {timezone, catchUp})`; `getNextRun(expr,
  from, {timezone})` (IANA-зона, DST: несуществующее локальное время
  пропускается).
- `createScheduler({lockDir, lastRunStore})`: lock-файл на задачу между
  процессами (`scheduler.acquireFileLock`), нагон одного пропущенного
  запуска при `start()` (`scheduler.createDbLastRunStore`, таблица
  `scheduler_state`).
### 0.1.35 — SSE (C06, остаток)
- `createSseHandler({authorize, maxClientsPerKey, clientKey, getReplay})`;
  кадры теперь `id: N\ndata: …` (поддержка `Last-Event-ID`).
### 0.1.34 — коды выхода CLI (C09, остаток)
- `cli.EXIT = {OK:0, FAILURE:1, USAGE:2, CHECK_FAILED:3}`; конвенция в
  `cli/exit-codes.js`. Неизвестная команда и отказ без `--yes`/`--force`
  остаются 1 (так закреплено тестами).
### 0.1.33 — временный пароль админа (A16)
- `auth.writeBootstrapCredentials(file, {username, tempPassword})` (0600,
  `wx`); workshop пишет `first-run-admin.txt` рядом с БД вместо stdout;
  `DAS_BOOTSTRAP_PRINT=true` возвращает вывод в консоль.
### 0.1.32 — TOTP-секреты шифруются (A10)
- `auth/secret-box.js`: AES-256-GCM, ключ HKDF-SHA256, формат
  `enc:v1:iv:tag:ct`; `auth.sealSecret/openSecret/isSealed/
  sealExistingTotpSecrets`; опция `encryptionKey` у `startTotpEnrollment`,
  `verifyTotpEnrollment`, `verifyTotpLogin`. Workshop берёт ключ из
  `auth.sessionSecret` (смена секрета = повторная настройка TOTP).
### 0.1.31 — упаковка и логотип (волна 4a: D03, D06 ч., D09, D10 ч., C10)
- Ленивая загрузка argon2/sharp/qrcode/selfsigned (динамический import) и
  jsdom/dompurify (`createRequire`): barrel больше не требует нативных пакетов.
- Subpath exports на 17 модулей; метаданные `package.json` (license
  `UNLICENSED` — заглушка, выбор за владельцем), `peerDependenciesMeta`.
- В корне: `.nvmrc`, `.editorconfig`, `.gitattributes`, `.gitignore`
  (`*.zip`), `.dockerignore`, `Dockerfile`, `docker-compose.yml`,
  `.github/workflows/ci.yml` (ubuntu + windows). **Docker и CI не запускались.**
- Логотип: `logo.*` — для СВЕТЛОЙ страницы (тёмный знак), `logo-dark.*` —
  для ТЁМНОЙ (светлый знак); PNG ядра были перепутаны; новая вёрстка
  страницы ошибки (`.app-logo-wrap` 112px, `.badge-logo` 32px).
### 0.1.30 — CLI и конфиг (волна 3b: C09 ч., C07 ч.)
- `parseArgs(argv, {booleanFlags})`, `--`, `-h`, одиночный `-`; предупреждение
  о неизвестном флаге у команд с `flags`; `cli.command(..., {booleanFlags})`.
- Конфиг: строгие булевы env (иначе ошибка), `<NAME>_FILE` для секретов,
  `DAS_HTTPS_MODE`, `DAS_LOG_LEVEL`, поле `logLevel`, `config/secrets.js`
  (`isPlaceholderSecret`); production отказывается стартовать с заглушкой секрета.
### 0.1.29 — эксплуатация (волна 3a: C01–C04, C06 ч., C08, A07)
- `core/logs`: `createLogger` (JSON-строки, уровни, редакция), `accessLog`.
- `errorPageHandler(vendor, {logger})` (headersSent, валидный статус, JSON/HTML,
  5xx логируются); `registerFatalHandlers`; `registerGracefulShutdown` →
  `{shutdown, isShuttingDown}`; `realtime.closeAllSseStreams`,
  `createSseHandler({maxClients, maxBufferedBytes})`;
  `healthHandler(db, {version, isShuttingDown, minimal})`.
- TOTP: защита от повторного использования шага (`matchTotpStep`,
  `totp_credentials.last_used_step`).
### 0.1.28 — аудит-лог и cron (волна 2c: B14 ч., B15 ч.)
- Хеш-цепочка `prev_hash/hash`, триггер запрета UPDATE, `audit.verifyChain`,
  `redactMeta`, `purgeOlderThan(db, iso, {record, actor})`, `audit.purge`.
- Cron: строгий разбор, шаг ≥ 1, 7 = воскресенье, таймер ≤ 24 ч,
  `scheduler.stop()` возвращает промис.
### 0.1.27 — загрузки и FTS (волна 2b: B08, B10, B11 ч., B12 ч., B13 ч.)
- `files.acceptUpload/removeUpload`, атомарная запись, `limitInputPixels`;
  `database.ftsEscape/normalizeLimit/assertSafeIdentifier`;
  `index.escapeQuery/rebuild`.
### 0.1.26 — данные (волна 2a: B01–B07)
- Бэкап через `VACUUM INTO` + `integrity_check` + rename; изоляция
  destination, `minKeep`; restore со staging и автооткатом; миграции с
  checksum и IMMEDIATE-транзакцией; `transaction()` с savepoint;
  `busy_timeout`/`synchronous`.

## [0.1.25]
### Fixed (аудит, волна 1 — безопасность и реальный HTTP)
Первая из четырёх волн `docs/audit-findings.md`. Закрыто или частично
закрыто: A01, A02, A03, A04, A05 (частично), A06, A08, A09, A14, A17,
A18, C02 (частично), C05, D01 (частично).
- **A01 CSP**: `script-src 'self' 'nonce-…'` с nonce на каждый запрос
  (`res.locals.cspNonce`); шаблоны ставят nonce только на свои
  `<script>`, HTML не переписывается. Inline-скрипты workshop снова
  работают. Плюс `object-src 'none'`, `base-uri`, `form-action`,
  `frame-ancestors`, Permissions-Policy, COOP/CORP, HSTS только по HTTPS (A18).
- **A02/A09 перебор**: per-IP лимит на логин, экспоненциальная блокировка
  по введённому логину (`security.lockout`), `429` + `Retry-After`;
  ключ — введённое имя в нижнем регистре, поэтому блокировка не выдаёт,
  существует ли пользователь. Время ответа выровнено для несуществующего
  логина. Ограничение: состояние в памяти процесса.
- **A03 CSRF**: `http.csrfProtection()` без токенов — Origin /
  Sec-Fetch-Site / Referer, для запросов без куки запасной вариант;
  включается `security.csrf`.
- **A04/C05 сервер**: `http/server.js` — `host`, `https.mode`
  (standalone / self-signed / reverse-proxy), `trustProxy` (1 hop),
  `requestTimeoutMs`, `bodyLimit` теперь реально применяются;
  `reverse-proxy` без `trustProxy` отказывается стартовать; cookie
  `Secure` по режиму. Workshop по умолчанию слушает HTTPS с
  самоподписанным сертификатом.
- **A05/A06/A08**: сессии отзываются при смене пароля/disable;
  `mustChangePassword` принуждается; TOTP-enrollment привязан к своему
  пользователю.
- **A14/A17**: экранирование имени пользователя; `X-Request-Id`
  принимается только в безопасной форме.
- **C02**: код выхода отражает ошибки `onShutdown`; хук `onDrainStart`.
- **D01**: `createApp(ctx)` вынесен из `server.js`; новый
  `examples/workshop/test/server.smoke.test.js` поднимает настоящий
  Express на эфемерном порту.
### Честно про проверку
- **Прогнано вживую в песочнице** (Node 22, без сети; реальный код
  проекта поверх заглушек): сокеты и TLS новых модулей, поведение
  SQLite, `routes.test.js` 71/71, ряд core-наборов, проверка мутациями,
  что тесты не пустые.
- **Не запускалось** (нужен ваш `npm test`): `server.smoke.test.js`
  целиком (нужны реальные Express 5, argon2, zod v4, vitest),
  генерация самоподписанного сертификата через `selfsigned` v5.
  Если smoke-тест упадёт — это находка, пришлите вывод.

## [0.1.24]
### Added (аудит ядра перед Stage F — `docs/audit-findings.md`)
По вашей просьбе портирование отложено, проведён многостадийный аудит
(A безопасность/auth, B данные/надёжность, C runtime/операции,
D контракты/тесты/репозиторий/готовность к портированию). Код ядра **не
менялся** — результат это новый файл `docs/audit-findings.md`: 58
находок (1 critical, 19 high, 27 medium, 10 low, 1 info), у каждой
файл:строка, влияние, предложение исправления и пометка, перепроверена
ли находка мной после отчёта аудитора (`✔`) или найдена только чтением
(`○`). Файл также содержит рекомендуемый порядок доработки в 4 волны и
список ещё не аудированных зон (стадии E–J).
Самые важные находки: бэкап копирует живую WAL-базу через
`copyFileSync` (B01, critical); CSRF/rate-limit/HTTPS/trust proxy/лимит
тела существуют только как поля конфига и не подключены (A02–A04, C05);
CSP ломает inline-скрипты всех страниц workshop (A01); единственные
HTTP-тесты работают на фейковом Express (D01).
**Честно про проверку**: ничего не запускалось; находки — результат
чтения кода, поведение Node/SQLite/браузера помечено как гипотеза.

## [0.1.23]
### Decided (Drizzle / мульти-БД абстракция — §17.1)
Пересмотр решения из §17 перед стартом Workshop Stage F. В песочнице
по-прежнему нет сети, так что фактический номер текущей stable-версии
`drizzle-orm` на npmjs.com здесь надёжно не проверить — веб-поиск этой
сессии дал противоречивые ответы (один источник: "стабильный 1.0 вышел
в середине 2025"; другой, со статической страницы релизов Drizzle:
только `1.0.0-beta.2`). Раздувать архитектурное решение по непроверенному
номеру версии — тот же риск, что уже раз подвёл с `vitest`/`node:sqlite`
(§13–§15).

**Решение**: `drizzle-orm` в зависимости `@das-forge/core` не
добавляется — ни сейчас, ни в рамках этого решения вообще, независимо
от того, вышел ли уже стабильный 1.0. Причина не в версии пакета, а в
том, что `DatabaseAdapter` (`packages/core/src/database/adapter.js`) —
duck-typing контракт на 8 методов, уже сегодня не завязанный на SQLite
API, и он без единого изменения допускает Drizzle-backed
Postgres-адаптер как отдельный опциональный пакет (по аналогии с
`@das-forge/email`, §4.5e), когда это реально понадобится одному из 4
приложений. Workshop Stage F стартует на чистом `node:sqlite`-адаптере.
Подробности — `docs/roadmap.md` §17.1.

## [0.1.22]
### Fixed (второй настоящий `npm test` — гонка в тестовом харнессе)
После 0.1.21 (`sessionMiddleware`-фикс) пользователь прогнал тесты
второй раз: `packages/core` — по-прежнему 277/279 зелёных,
`routes.test.js` — с 27 провалов до **2**. Оба разобраны — ни один не
в `routes.js`.

**Баг №1 — гонка в `dispatch()`, не в проде**: `generates a usable set,
and a step-up login can consume one` падал с `Cannot read properties of
undefined (reading 'codes')` — `res.body` целиком оставался
`undefined`, хотя `/recovery-codes/generate`'s handler точно
отрабатывал. Корень: реальные middleware ядра
(`session-middleware.js`'s `sessionMiddleware`/`requireAuth`,
`validation-middleware.js`'s `validateBody`) вызывают `next()`
обычным statement'ом, Express-стиль, никогда не `return next()`.
Прежняя версия `dispatch()` ждала завершения цепочки, **await**'я
возвращаемое значение КАЖДОГО handler'а — для синхронного middleware
это даёт `undefined` сразу же, как только он синхронно вызвал `next()`
и вернулся, НЕ дожидаясь того, что `next()` в это время успел
асинхронно запустить дальше по цепочке. Пока терминальный handler был
либо синхронным, либо async-но-без-реального-ожидания (как SHA-256
стенд-ин `verifyPassword` в этом же файле), гонка не проявлялась —
обе "цепочки" успевали завершиться в один и тот же микротаск-тик.
`auth.generateRecoveryCodes()` делает 8 РЕАЛЬНЫХ вызовов argon2-хэша —
настоящие обращения к пулу потоков libuv, не микротаски — и
"официальная" awaited-цепочка в `dispatch()` стабильно завершалась
(резолвясь в `undefined`) РАНЬШЕ, чем реальная работа успевала дойти
до `res.json()`.

Исправление: `dispatch()` больше не доверяет промис-цепочке `next()`
как сигналу завершения. Теперь `res.json()`/`res.send()` сами
резолвят отдельный промис `finished` (так же, как настоящий HTTP-ответ
сигнализирует "готово" — Express тоже не ждёт промисов из middleware,
он следит за объектом ответа), и `dispatch()` ждёт именно его. Ошибка,
брошенная где-то в цепочке, по-прежнему долетает — перехватывается на
ближайшем уровне `next()` и реджектит тот же `finished`, так что
сломанный handler роняет тест с понятной ошибкой, а не вешает его
навечно.

**Баг №2 — настоящий баг, но в самом тесте, не в `routes.js` или
ядре**: `a write on another resource (asset create) is recorded too`
падал на `expect(entry).toBeTruthy()`. Причина — `core/audit`'s
`entity_id` колонка в БД типа `TEXT` (`log.js` хранит её как
`String(entityId)`, намеренно — entity id может быть и UUID, не только
числом), так что `mapper.js`'s `rowToEntry()` всегда возвращает
`entityId` строкой. Тест сравнивал `e.entityId === created.res.body.id`
строгим `===` со ЧИСЛОМ (реальный `id` ассета из SQLite) — строка
никогда не равна числу по `===`. Поведение `core/audit` корректно и
намеренно; поправлен сам тест — сравнение теперь через
`String(created.res.body.id)`.

**Честно про проверку**: обе гонки/баги прогнаны и подтверждены здесь
напрямую вживую — отдельный скрипт воспроизвёл СТАРУЮ версию
`dispatch()` (синхронные middleware, вызывающие `next()` statement'ом,
перед медленным async-терминальным handler'ом с реальной
`setTimeout`-задержкой, эмулирующей обращение к пулу потоков) и
показал тот же `res.body === undefined`; та же сцена против НОВОЙ
версии `dispatch()` — `res.body` корректно заполнен, ошибка из
handler'а по-прежнему долетает до `dispatch()`'s `catch`. Отдельно
прогнаны (ещё раз, против новой механики `dispatch()`) все 4
сценария `sessionMiddleware`/`requireAuth`/`requirePermission` из
0.1.21 — все по-прежнему верны, включая медленный async-терминальный
handler за `requireAuth()`. Сам барреля-импорт `@das-forge/core`
по-прежнему блокирует прогон `routes.test.js` целиком здесь — третий
`npm test` пользователя остаётся единственным полным подтверждением
48/48.

## [0.1.21]
### Fixed (первый настоящий `npm test` по `examples/workshop/test/routes.test.js`)
Пользователь впервые реально прогнал `examples/workshop`'s тесты
(Windows, все зависимости установлены, включая argon2) — до этого
момента весь Stage B–E тестировался в песочнице только построчной
сверкой кода, этот файл целиком ни разу не выполнялся. Результат:
`packages/core` — 277/279 (зелено, 2 skip — ожидаемо), но
`routes.test.js` — **27 из 37 упали**, каждый раз `401` там, где
ожидался другой код.

**Корень один на все 27**: это баг тестового харнесса, не `routes.js`.
В реальном приложении `server.js` монтирует
`http.sessionMiddleware({authProvider})` **глобально**, перед любым
роутом — это единственное место, где вообще выставляется `req.user`
(см. собственный doc-comment `session-middleware.js`). Фейковый `app`
в `test/routes.test.js` (`createFakeApp()`) эмулировал только
middleware-цепочку КОНКРЕТНОГО роута (`app.get(path, requireAuth(),
handler)`), но никогда не прогонял то, что в реальности монтируется
один раз глобально — так что `req.user` оставался `undefined`
ВСЕГДА, и `requireAuth()` закономерно возвращал 401 независимо от
того, был ли в куках реально валидный сессионный cookie. Этим же
объясняются и косвенные провалы вида `TypeError: Cannot read
properties of undefined (reading 'toUpperCase')` в
`enrollTotpFor()`-хелпере — `/totp/enroll/start` тоже требует
`requireAuth()`, так что `start.res.body.secret` был `undefined` (тело
401-ответа), а не настоящим секретом.

**Исправление**:
- `createFakeApp()` получил настоящий `app.use()` — middlewares из
  него `dispatch()` теперь прогоняет ПЕРЕД цепочкой конкретного роута,
  в том же порядке монтирования, что и у Express/`server.js`
- `makeFakeAuthProvider()` получил реальный `verifySession: (id) =>
  auth.verifySession(db, id)` — чистая `node:sqlite`-логика, argon2 не
  нужен, стенд-ин не требуется
- Оба места, создающие харнесс (основной `beforeEach` и отдельный
  harness для "Demo Records (Stage C) — finance-gated cost"), теперь
  вызывают `harness.app.use(http.sessionMiddleware({authProvider}))`
  перед `registerRoutes()`

**Честно про проверку**: сам барреля-импорт `@das-forge/core`
по-прежнему блокирует прогон `routes.test.js` целиком в этой
песочнице — но механика фикса (цепочка `app.use()` + `sessionMiddleware`
+ `requireAuth`/`requirePermission`) прогнана здесь напрямую вживую:
реальный `session-middleware.js` (без стенд-инов, он ни от чего не
зависит) + zod-free стенд-ин `createSession`/`verifySession`,
подтверждающий, что тот же код `auth/sessions.js` делает, против
настоящего `node:sqlite` — валидная сессия даёт `200` с заполненным
`req.user`, отсутствие cookie — `401`, нехватка permission — `403`,
pending-сессия (без `user` в `data`) по-прежнему блокируется
`requireAuth()` — `401`. Следующий `npm test` пользователя —
единственное полное подтверждение, что оставшиеся 27 тестов теперь
зелёные.

## [0.1.20]
### Added (Workshop Stage E — System & Maintenance + Realtime Lab)
Закрывает последний пункт roadmap-а перед Stage F. Два независимых
куска функциональности в одной версии, оба — тонкая HTTP/UI-обвязка
над уже существующими core-модулями (ничего нового в самом ядре):

**System & Maintenance** — `core/scheduler`, `core/health`,
`core/cli`'s `migrationStatus()` уже умели всё нужное (CLI это
доказывает с 0.1.3/0.1.9); не было только HTTP/UI-поверхности:
- **`routes.js`**: `GET /system/status` (`requireAuth`+
  `requirePermission('admin:write')`, тот же порог, что у `/audit` и
  `/admin/users`) — одним ответом health + статус миграций + список
  бэкапов + retentionDays, чтобы страница делала один round-trip, а
  не три. `POST /system/backup/run` вызывает тот же `runBackupJob`,
  что и планировщик/CLI (`backup run`) — одна реализация, третий
  способ её вызвать. `POST /system/backup/verify` — **НЕ** принимает
  произвольный путь от клиента: сверяется со списком из
  `scheduler.listBackups()`, снятым в тот же момент, и 404 на всё,
  чего там нет — `verifyBackupFile()` открывает свой аргумент как
  sqlite-базу, открывать так что попало по запросу клиента нельзя (тот
  же принцип, что у `files.js`'s upload-путей, которые тоже никогда не
  берутся из клиентского ввода напрямую)
- **`backup restore` сознательно НЕ выведен в UI** — он перезаписывает
  живую БД; в CLI он и так требует явного `--yes`, в вебе это не
  должно быть одной кнопкой. Явное решение, не пропуск — отмечено и в
  коде, и на самой странице
- **`GET /ui/system`**: health/миграции/бэкапы read-only + кнопка "Run
  backup now" + кнопка "Verify" на каждой строке таблицы бэкапов,
  обе — `fetch()` к роутам выше
- Каждое действие (`backup_run`, `backup_verify`) идёт через
  `logAudit()` (Stage D, 0.1.19) — Stage E не исключение из общего
  правила

**Realtime Lab** — второй, отдельный от `assets` SSE-канал (`lab`) на
том же `core/realtime` event bus, чтобы попробовать pub/sub
интерактивно, не завязываясь на Demo Records:
- `POST /events/lab/broadcast` (`requireAuth`, БЕЗ admin-гейта — общая
  песочница, не чувствительная поверхность) — `message` (1–500
  символов, Zod), `from` всегда из `req.user.username` (никогда от
  клиента)
- `GET /events/lab` — та же `realtime.createSseHandler()`, что и
  `/events/assets`, просто другой канал
- `GET /ui/realtime` — форма отправки + `EventSource` на `/events/lab`,
  живой лог; открыть в двух вкладках — сообщение из одной появляется в
  обеих

**Тесты** (`test/routes.test.js`) — 13 новых, с акцентом на негативные
сценарии (явное требование этой задачи, не только "happy path"):
System & Maintenance — 401/403 на `/system/status` и
`/system/backup/run` (и подтверждение, что 403 реально НЕ вызывает
бэкап-job), успешный `backup/run` + его же запись в audit-трейле,
`backup/verify` с путём не из списка известных бэкапов → 404 (не
попытка открыть файл), `backup/verify` с пустым `file` → 400
VALIDATION_ERROR. Realtime Lab — 401 без сессии, 400 на пустое/>500-
символьное сообщение, успешная отправка ЛЮБЫМ аутентифицированным
пользователем (не только admin) с проверкой, что событие реально дошло
до event bus на канале `lab` с `from`, равным сессионному username, а
не тому, что клиент мог бы попытаться подставить.

**Честно про проверку**: `renderSystemBody()`/`renderRealtimeBody()`
(как весь `pages.js`) не зависят от `@das-forge/core` — прогнаны
здесь напрямую вживую: XSS-экранирование вредоносных имени миграции и
пути бэкапа, рендер неподдерживаемого типа destination, классы
`ok`/`warn`, единственное/множественное число у "day/days", пустые
состояния для миграций и бэкапов. Роуты и тесты сверены построчно с
реальными сигнатурами `core/scheduler`
(`listBackups`/`verifyBackupFile`), `core/health`'s `checkHealth()`,
`core/cli`'s `migrationStatus()`, `core/realtime`'s
`createSseHandler()`/event bus `publish()` — но не прогнаны через
реальный HTTP-слой или настоящий `node:sqlite`-харнесс здесь, барреля-
импорт `@das-forge/core` блокирует это в песочнице, как и весь
остальной Stage B–E. `npm test` пользователя — единственное полное
подтверждение.

Workshop Stage A–E теперь закрыты. Следующее — Stage F (IT Assets →
`apps/`).

## [0.1.19]
### Added (Workshop Stage D — Audit & Activity)
`core/audit` существовал с 0.1.1, но ни один роут `examples/workshop`
его не вызывал — страница активности не могла бы показать ничего,
потому что ничего не писалось. Это и было содержанием задачи, не
только страница:
- **`routes.js`**: новый `logAudit(req, {...})` — тонкая обёртка над
  `audit.log()`, достаёт `req.id`/`req.ip` автоматически, глотает
  собственные ошибки (запись аудита не должна валить запрос, который
  пыталась залогировать — тот же принцип, что в `core/audit`'s
  `log.js`). Вызывается на каждой значимой точке: `/login` (успех,
  неверный пароль, неизвестный пользователь, отключённый аккаунт,
  pending-MFA отдельным action'ом), `/login/totp`, `/login/recovery`
  (оба — успех/неудача), `/logout`, `/password/change` (успех/неудача),
  `/totp/enroll/verify`, `/totp/authenticators/:id/remove`,
  `/recovery-codes/generate`, все мутации `/assets*` (create/update/
  delete/cost/logo)
- **`GET /audit`** (`requireAuth` + `requirePermission('admin:write')`
  — тот же порог, что у `/admin/users`: журнал аудита сам по себе
  чувствительные данные, не казуальное чтение): фильтры
  actor/action/entity/entityId/result/since/until, все опциональны и
  идут напрямую в `audit.query()`/`audit.count()` — routes.js не
  содержит собственной фильтрующей логики
- **`GET /ui/audit`**: server-rendered таблица (`pages.js`'s новая
  `renderAuditBody()`) с формой-фильтром (plain `<form method="get">`
  — страница работает и без JS, в отличие от форм account-страницы,
  которым fetch() нужен по сути их мутирующих действий). Ссылка на неё
  в `/ui` показывается только администраторам (`permissions.includes
  ('admin:write')`) — тот же "скрыто в UI И заблокировано на роуте"
  принцип, что у finance-поля Stage C
- **`test/routes.test.js`**: 7 новых тестов — 401 без сессии, 403 не-
  admin, успешный логин реально виден админу через `GET /audit`,
  неудачный логин записан как `failure` с попыткой username в actor
  (включая логин несуществующего пользователя), запись на ДРУГОМ
  ресурсе (`asset.create`) тоже попадает в журнал (не только auth-
  события), фильтр по action не цепляет соседние action'ы
  (`auth.login` ≠ `auth.login.pending`)

**Проверено вживую**: `renderAuditBody()` (как и весь `pages.js`) не
зависит от `@das-forge/core` — прогнано здесь напрямую
(`node --input-type=module -e`): HTML-экранирование подтверждено на
вредоносном `actor` со вставленным `<script>`, классы `audit-ok`/
`audit-fail` на правильных строках, пустое состояние, fallback
"(system)" для `actor: null`. Остальное (роуты, `logAudit()`,
`audit.query()`'s реальная фильтрация) сверено построчно с кодом
`core/audit`, но не прогнано через реальный HTTP-слой — тот же
барреля-импорт блокирует это здесь, что и весь остальной Stage B/C/D.
`npm test` пользователя — единственное подтверждение целиком.

## [0.1.18]
### Added
По вопросу "а ты аналог man для cli в итоге сделал?" — нет, не делал;
это был открытый пункт в `docs/roadmap.md`'s backlog ("CLI help в духе
`man`"). Сделано сейчас, механизм целиком:
- **`packages/core/src/cli/cli.js`**: `command(path, opts)` принимает
  необязательные `usage`/`flags`/`examples` в дополнение к
  `description` (обратная совместимость — старые вызовы без этих
  полей продолжают работать как раньше). Новая `printCommandHelp(path)`
  — развёрнутая карточка по одной команде (описание, `Usage:`,
  `Flags:`, `Examples:`), с честной заглушкой, если поля не заполнены,
  вместо того чтобы либо падать, либо молча показывать общий список
- Два входа в help по одной команде: `app help <command...>` (новое) и
  `app <command> --help`/`-h` (раньше любой `--help` ВСЕГДА показывал
  общий список, даже после реального пути команды — это и была дыра:
  `if (positionals.length === 0 || flags.help || flags.h)` проверялся
  ДО попытки матчинга команды, так что `app migrate --help` не имел
  способа отличаться от просто `app --help`)
- Попутно поправлен код выхода: `app --help` без команды теперь
  возвращает `0` (это осознанный запрос помощи), а не `1`, как раньше
  — голый `app` без аргументов по-прежнему `1` (ошибка использования).
  Другого поведения это не затрагивает (`run([])` в существующих
  тестах `cli.test.js` по-прежнему `1`, проверено)
- Матчинг «самого длинного префикса» работает и для help: `app migrate
  --help` показывает справку именно по `migrate`, не по `migrate
  status`, даже когда обе команды зарегистрированы
- `usage`/`flags`/`examples` заполнены для `migrate`, `migrate status`
  и всех пяти `user *` команд (`create-admin`, `reset-password`,
  `authenticators`, `authenticators-remove`, `recovery-codes`) — как
  демонстрация механизма на реальных командах, не только в тесте.
  **Осознанно не доделано**: оставшиеся ~18 команд (см. Unreleased
  выше) — заполнение это чисто текстовая работа без архитектурных
  решений, корректно оставить на потом, не блокировать сам механизм
- `packages/core/test/cli.test.js`: 7 новых тестов на help-механизм —
  `help <command>` не запускает handler, `<command> --help` ведёт туда
  же, пустая справка честно помечена, матчинг длинного префикса для
  help, `help` без команды = общий список (код 0), неизвестная команда
  в `help` обрабатывается так же, как при обычном вызове, код выхода
  `--help` без команды (0) отличается от голого вызова (1)

**Проверено вживую** (не просто `node --check`): `cli.js` не тянет
zod/argon2/sharp ни напрямую, ни транзитивно (сам модуль работает на
чистом JS без зависимостей) — весь help-механизм реально прогнан
здесь, в этой песочнице, через `node --input-type=module -e`: все 7
сценариев из теста плюс отдельно `registerMigrateCommands()` и
`registerUserCommands()` с их реальным кодом (не стендом) — вывод
проверен построчно, не предположен. Это первый модуль в Stage B/C
работе этой сессии, который не попадает под обычное "барреля-импорт
блокирует живую проверку" ограничение.

## [0.1.17]
### Added (Workshop Stage C, доведено до конца)
- **`examples/workshop/src/context.js`**: `buildContext()` теперь
  возвращает `uploadsDir` (рядом с `certDir`, та же "вывести из
  `database.file`" логика) и `migrationsDir` (была локальной константой
  в `bin/app.js`, теперь одна точка истины для HTTP-сервера и CLI)
- **`server.js`**: migrate-on-boot — `cliModule.runMigrations(db,
  migrationsDir)` перед `registerRoutes()`, идемпотентно (уже
  применённые миграции пропускаются самим раннером), плюс
  `seedAssetsIfEmpty(db)`. Свежая БД теперь работоспособна сразу после
  `npm start`, без обязательного ручного `migrate` — он остаётся
  доступным отдельно для тех, кто хочет прогнать миграции отдельно от
  запуска сервера. `uploadsDir` прокинут в `registerRoutes()`
- **`bin/app.js`**: `MIGRATIONS_DIR`-константа убрана, везде заменена
  на `ctx.migrationsDir` — миграции больше не вычисляются в двух
  разных местах с риском разойтись
- **`test/routes.test.js`**: полный блок негативных сценариев для
  Stage C — 401 без сессии на каждом `/assets*` роуте, 404 на
  несуществующем id (get/update/delete/cost), 400 на невалидном
  create/cost, create игнорирует подсунутый `cost` в теле (схема его
  не принимает), delete только для admin (403 у operator, реально
  удаляет у admin), и отдельный харнесс с НАСТОЯЩИМ `moduleRegistry` +
  `reporting-module.js` (не `moduleRegistry: null`, как в остальном
  файле) — проверяет, что `cost` реально вырезается из ответа без
  `read:finance` и что запись `cost` без этого права получает 403, не
  молчаливый игнор. Апгрейд `createFakeApp()`: добавлены `patch`/
  `delete` (раньше были только `get`/`post`)
- Общий `beforeEach` файла тоже обновлён: `assets`-таблица (в отличие
  от `users`, которую `core/auth` создаёт лениво сама) без явного
  `up(002_assets.js)` не существует — без этого фикса уже
  существовавший тест "the existing field-permission scenario" упал бы
  на первом же `npm test` пользователя

### Docs
- `examples/workshop/README.md` — Stage B помечен полностью закрытым
  (включая UI и QR из 0.1.13/0.1.14), добавлен раздел Stage C, порядок
  команд в quickstart приведён в соответствие с migrate-on-boot

**Честно про проверку**: как и весь остальной HTTP-слой Stage B/C,
`test/routes.test.js` синтаксически корректен (`node --check` прошёл)
и логика сверена построчно с реальным кодом (`serialize()`'s field-
stripping, `requirePermission()`'s 403/`FORBIDDEN`, `validateBody()`'s
400/`VALIDATION_ERROR`, `CreateAssetSchema`/`SetCostSchema` — все
прочитаны заново из текущих файлов, не по памяти), но не прогнан —
барреля-импорт `@das-forge/core` тянет весь граф зависимостей разом.
`npm test` пользователя — единственное реальное подтверждение.

## [0.1.16] 
### Docs
По запросу "че там по переводу? вынеси в доку это тоже" — третий
справочник того же вида, что CLI-команды (0.1.11) и структура
репозитория (0.1.15):
- **README.md**: раздел "Переводы / i18n — полный справочник" — что
  реально готово (`core/modules`'s `translations`-схема в Module-
  контракте, `registry.getTranslations()` со слиянием и детекцией
  конфликтов ключей, `core/ui`'s `shell.js` inline `t()` и
  автономный `translate()`), и что в явном backlog и НЕ начато:
  билингвальные error-страницы (404/500 сейчас захардкожены на
  русском, i18n-реестр не используют вовсе), полный каталог
  error-страниц под остальные статус-коды, переключалка EN/RU в
  `docs/index.html`
- **docs/index.html**: новая секция `#i18n` в той же форме (таблица +
  `pill done`/`pill open`), добавлен якорь в навигацию
- Честно разграничено: "готово" — только те 4 пункта, которые
  реально используются кодом прямо сейчас; остальные 3 — не
  "частично", а не начаты вовсе, несмотря на то что инфраструктура
  (Module.translations) технически уже могла бы их обслуживать

Чисто документационный патч, кода не менял.

## [0.1.15] 
### Docs
По просьбе пользователя: "вот так как мы сделали с командами,
переработай раздел со структурой папок и тоже его будем вести" — то же
обращение, что получил справочник CLI-команд (0.1.11), теперь и у
структуры репозитория:
- **README.md**: новый раздел "Структура репозитория — полный
  справочник" — верхнеуровневое дерево + две построчные таблицы
  (`packages/core/src/*` — 15 модулей, `examples/workshop/src/*` — 6
  файлов) со статусом ✅/⚠️/∅ и примечанием, что именно не покрыто,
  где статус не полный (`realtime/` — только SSE, `health/` — CLI-
  обёртка частично)
- **docs/index.html**: `#packages` переписан в ту же форму (таблицы +
  `pill done`/`pill next`), заменяет полностью устаревший `<pre>` с
  деревом пятилетней давности (там были только 5 модулей вместо 15,
  отсутствовали `examples/workshop/src/*` целиком)
- **docs/roadmap.md §0.1**: сокращён до верхнеуровневой карты +
  указания, что README/index.html — источник истины для построчного
  состояния; не дублирует одну и ту же таблицу в третьем месте, чтобы
  три копии не расходились при каждом патче
- Правило на будущее: справочник обновляется, а не переписывается —
  тем же способом, что уже действует для CLI-таблицы и CHANGELOG

Чисто документационный патч, кода не менял — `node --check` не
применим, проверена структурная целостность HTML (`<section>`/`</section>`
совпадают по количеству) и markdown-таблиц.

## [0.1.14] 
### Added
Настоящий QR-кодек — явный разворот решения из 0.1.13 по прямому
запросу пользователя ("конечно же добавляем зависимости и делаем по
человечески — QR коды нужны IT Assets для инвентаризации, так что их
в любом случае придётся добавлять"):
- **Новая зависимость `packages/core`**: `qrcode@^1.5.4`
  (soldair/node-qrcode) — проверено по реальному README пакета и
  npm-registry (`registry.npmjs.org/qrcode/latest` → `1.5.4`) перед
  тем, как фиксировать версию, тем же способом, что поймал реальный
  баг с `selfsigned` в 0.1.10. Выбран, а не альтернативы, потому что
  серверный `QRCode.toString(text, {type:'svg'})` не тянет за собой
  canvas/sharp/jsdom — чистый SVG из строки.
- **`packages/core/src/qr/index.js`** (новый модуль, экспортирован в
  барреле как `qr`): `generateQrSvg(text, options)` — тонкая обёртка,
  возвращает Promise со строкой `<svg>...</svg>`. Namespace, не
  raster — SVG не зависит от разрешения (годится и для панели в
  браузере, и для печатной инвентарной этикетки), и не тянет лишних
  бинарных зависимостей. Нужен растр — `core/files` уже зависит от
  `sharp`, им можно самостоятельно рендернуть этот SVG в PNG.
- **`examples/workshop/src/routes.js`**: `POST /totp/enroll/qr.svg`
  (`requireAuth`, принимает `{otpauthUri}` в теле — POST, а не GET,
  потому что URI несёт секрет регистрации открытым текстом, и в query
  string он осел бы в логах доступа/Referer) и `GET
  /assets/:id/qr.svg` (`requireAuth`, отдаёт `image/svg+xml` напрямую
  — для `<img src>` или печати этикетки; кодирует путь `/assets/:id`,
  без секретов, поэтому GET уместен).
- **`examples/workshop/src/pages.js`**: TOTP enrollment panel теперь
  реально рендерит QR (inline `<svg>` через `innerHTML` после фетча
  `/totp/enroll/qr.svg`) — ручной ввод `otpauth://` URI и секрета
  остаётся как текст под картинкой, настоящий резерв для
  authenticator-приложения без камеры, а не "QR не загрузился".
- **`packages/core/test/qr.test.js`** (новый) — покрывает пустой/не-
  строковый вход, рендер для обычной строки, для `otpauth://` URI,
  кастомный `errorCorrectionLevel`.

**Честно про проверку**: пакет `qrcode` физически не установить в
этой песочнице (нет доступа к npm-registry — подтверждено отдельной
попыткой `npm install` в `/tmp`, не только barrel-импортом ядра), так
что ни `core/qr`, ни новые роуты QR не прогнаны вживую здесь. API
пакета (`toString(text, {type:'svg'}, cb)`, опции
`errorCorrectionLevel`/`margin`/`color`) сверен с его README и
npm-registry через веб-поиск/фетч, а не взят по памяти. Всё, что
написано, прошло `node --check`. Полная проверка — на `npm install &&
npm test`/`npm start` у пользователя.

## [0.1.13]
### Added (examples/workshop, не packages/core/src)
Stage B's interactive UI — закрывает единственный явно отложенный
пункт из 0.1.12 ("API-слой готов, UI отложен"):
- `examples/workshop/src/pages.js` — новый файл, server-rendered
  HTML-страницы без клиентского фреймворка и без сборки (то же
  "минимально реальное, не аспирационное" решение, что и
  `core/ui`'s `renderAppShell()`): `renderLoginPage()` (двухшаговая
  форма логина — пароль, затем TOTP/recovery-код, если сервер ответил
  `mfaRequired`) и `renderAccountBody()` (смена пароля, список/enroll/
  remove аутентификаторов, генерация recovery-кодов)
- Новые роуты в `routes.js`: `GET /login` (публичная страница, форма
  бьёт в уже существующие `/login`/`/login/totp`/`/login/recovery`
  JSON-эндпоинты) и `GET /ui/account` (`requireAuth()`, рендерит
  `renderAccountBody()` внутри `core/ui`'s `renderAppShell()`)
- **Сознательно НЕ рендерит QR-картинку** — для этого нужен QR-кодек,
  а ни `qrcode`, ни `jsqr` не входят в зависимости ни core, ни этого
  примера (оба в списке "известны, не используются", §0.2 roadmap).
  Вместо картинки показывается `otpauth://` URI и сырой секрет как
  выделяемый текст — "manual entry", которую принимает любое TOTP-
  приложение (Google/Microsoft Authenticator, Authy, ...), не
  deграded-замена, а полноценная альтернативная форма того же самого
  ввода. Добавление реального QR — осознанное решение о новой
  зависимости, не тихий побочный эффект UI-страницы
- Живо проверено (без сети, `pages.js` не тянет `@das-forge/core`
  вообще — чистые строковые функции): HTML-экранирование имени
  пользователя, условный рендер remove-кнопки только для `active`
  аутентификаторов, и подсказка про `mfaRequired` для роли

## [0.1.12]
### Docs
- Полный справочник всех 25 CLI-команд с галочками по покрытию тестом
  (README.md, docs/index.html#cli) — каждая команда сверена напрямую с
  `src/cli/commands/*.js` (не по памяти): путь, описание, флаги,
  статус. `health`/`doctor` помечены отдельно (⚠️ partial) — их движок
  (`checkHealth()`/`runDoctor()`) покрыт тестом, а сама
  зарегистрированная CLI-обёртка нет. Явно отмечено, что
  `backup destinations` не реализовано и почему

### Added (examples/workshop, не packages/core/src)
Stage B (Users & Access, §0.3 плана) — полный цикл логина с MFA-step-up
в `examples/workshop/src/routes.js`, поверх уже существующих
`core/auth` TOTP/recovery-code примитивов (ничего нового в core не
понадобилось - само Stage B и есть доказательство, что core уже
достаточен):
- `/login` → при наличии активного TOTP-фактора выдаёт короткоживущую
  (5 мин) "pending"-сессию вместо полной — `session.data` без ключа
  `user`, поэтому `req.user` не выставляется и `requireAuth()`
  блокирует её на любом обычном роуте автоматически, без отдельной
  проверки "это pending-сессия?" на каждом роуте
- `/login/totp`, `/login/recovery` — достраивают step-up верным
  TOTP- или recovery-кодом; неверный код НЕ сжигает pending-сессию
  (разрешён повтор в пределах TTL), успех всегда выдаёт
  НОВЫЙ id сессии (анти-fixation, не промоция pending)
- `/password/change` — требует текущий пароль, не только живую сессию
- `/totp/enroll/{start,verify}`, `/totp/authenticators`,
  `/totp/authenticators/:id/remove` — политика `mfaRequired`
  (app-уровня решение, как и предполагает `removeAuthenticator()`'s
  контракт в core): admin не может удалить последний фактор,
  operator — может
- `/recovery-codes/{generate,remaining}`
- `/admin/users` — ролевое ограничение проверено на реальном
  HTTP-уровне через `requirePermission('admin:write')`, не только
  спрятано в UI
- `examples/workshop/test/routes.test.js` — новый тестовый файл,
  полный цикл через `registerRoutes()` с фейковым Express-harness
  (мидлвар-цепочка: validateBody→requireAuth→requirePermission→handler,
  как в core's собственных http-тестах) и фейковым
  SHA-256-based authProvider (argon2 недоступен в песочнице)

**Честно про проверку**: `test/routes.test.js` существует и
синтаксически корректен, но НЕ был реально прогнан в этой сессии -
импорт `@das-forge/core`'s барреля тянет весь граф модулей разом
(zod/argon2/sharp/...), так что ни одна функция из `auth`/`http` не
загружается без всех зависимостей сразу. Вместо этого основная
state-machine логика (TOTP enroll→pending→active, pending-сессия без
`user`, single-use после step-up, политика `mfaRequired` по роли)
живо проверена отдельно против настоящего `node:sqlite` через
zod-free копии `sessions.js`/`authenticators.js`/`totp.js` — **18 из
18 проверок прошли**. Полное подтверждение HTTP-слоя (коды ответов,
express-роутинг, Zod-валидация тела запроса) ждёт `npm test`
пользователя - см. `examples/workshop/README.md`

**Не сделано в этой версии**: интерактивный UI (формы, рендер QR-кода
для TOTP-enroll) - реализован только API-слой; `/ui` по-прежнему
показывает только "Signed in as X". Сознательно отложено, не забыто -
Stage B's API-поверхность была приоритетом как более рискованная и
security-значимая часть.

## [0.1.11]
### Added
- Реальная beta-артворк в `assets/brand/`: `logo.png` (light) и
  `logo-dark.png` (dark) — шестиугольный "наковальня" знак, заменил
  placeholder-монограмму "DF" в `logo.svg`/`logo-dark.svg` (теперь
  удалены). SVG-версии того же знака ожидаются позже — резолвер уже
  предпочитает `.svg` над `.png` автоматически, код трогать не нужно.
  Живо проверено: `CORE_IDENTITY.logo.format === 'png'`,
  `CORE_IDENTITY.getLogo('dark').file === 'logo-dark.png'`
- `test/branding.test.js`'s `CORE_IDENTITY`-тесты обновлены под новое
  состояние (ждали `format: 'svg'`, теперь `'png'`)

### Investigated
- Два реальных HEIC-файла (iPhone-фото) прогнаны через
  `detectFileType()` (`core/files/magic-bytes.js`) по разовой просьбе —
  **живой результат: `null` на обоих** (подтверждено реальными байтами,
  `ftyp`/`heic` ISOBMFF-контейнер). Это означает: HEIC-загрузка сейчас
  безопасно отклоняется как "unsupported or undetectable file type" ДО
  того, как дойдёт до `sharp` — не падает и не проходит без проверки.
  Не баг, фиксирую как рабочее поведение, не как найденную проблему
  для фикса.
- **Важная находка для будущего**: даже если добавить HEIC-сигнатуру в
  `magic-bytes.js`, предустановленный `sharp` (prebuilt-бинарники,
  `^0.35.0` в зависимостях) **не декодирует HEIC/HEIF вообще** —
  официальная документация sharp перечисляет только JPEG/PNG/Ultra
  HDR/WebP/AVIF/TIFF/GIF/SVG как поддерживаемые форматы ВВОДА у
  prebuilt-сборки; HEIC/HEIF требует кастомной сборки `libvips` с
  `libheif`, которую npm install сам не поставит (патентные/лицензионные
  причины). Раз реальные приложения (особенно фото с iPhone) будут
  получать HEIC на входе регулярно — это нужно решить осознанно до
  Workshop Stage B/C: либо явная кастомная libvips-сборка на стороне
  деплоя, либо серверная конвертация через отдельный HEIC→JPEG шаг
  (например, `heic-convert`/аналоги) перед `reencodeImage()`, либо
  явный, понятный отказ с объяснением пользователю. Не реализовано в
  этой версии — решение сознательно отложено до того, как решится,
  какой путь нужен реальным приложениям

## [0.1.10]
### Fixed
Второй настоящий `npm test` на Windows (теперь с установленными argon2/
selfsigned/zod — реальными, не stand-in) — 266 тестов, 11 упавших в
3 файлах. Все три — реальные баги кода, не особенности окружения, кроме
одного:

- **`src/auth/schema.js`'s `migrateLegacyTotpSecrets()`** — безусловно
  делала `SELECT id, totp_secret, totp_enabled FROM users WHERE
  totp_secret IS NOT NULL`, предполагая, что `CREATE TABLE IF NOT
  EXISTS users (...)` выше всегда даёт таблицу с этими колонками. Но
  `IF NOT EXISTS` — no-op, если `users` уже существует (например, тест
  сам создаёт `CREATE TABLE users (id, username)` до первого вызова
  `ensureAuthTables()`, как и делает `test/auth.test.js`'s `sessions`
  fixture) — колонок там нет, запрос падает `"no such column:
  totp_secret"`. Все 5 тестов `sessions` валились именно на этом, через
  `createSession()`/`verifySession()` → `ensureAuthTables()`. Исправлено
  добавлением проверки `PRAGMA table_info(users)` перед миграцией —
  если колонки `totp_secret` нет, миграции просто нечего делать, выход
  без ошибки. Живо проверено против настоящего `node:sqlite`
- **Реальный, security-значимый баг в `src/auth/recovery-codes.js`'s
  `verifyAndConsumeRecoveryCode()`**: `if (await verifyPassword(...))`
  — `verifyPassword()` всегда резолвится в объект `{ valid, scheme,
  needsRehash }` (см. `password.js`), а не в `boolean`, так что
  условие было истинным для ЛЮБОГО объекта независимо от `.valid` —
  первая же непогашенная строка кода "совпадала", и функция возвращала
  `true` на заведомо неверный код, а заодно гасила чужую валидную
  запись. Исправлено на `result.valid`. Живо проверено логикой цикла
  против настоящего `node:sqlite` (без argon2 — зависимость от
  `verifyPassword()` изолирована как stand-in, сама `password.js`
  логика в этом баге не участвовала и её собственные тесты и так были
  зелёными)
- **Реальный баг в `src/certs/generate.js`'s `generateSelfSignedCert()`**:
  вызывала `selfsigned.generate(attrs, { days, ... })`, но `selfsigned`
  v5 не читает опцию `days` вообще (проверено по актуальному исходнику
  пакета на GitHub, а не по памяти/старым версиям) — она читает
  `notBeforeDate`/`notAfterDate` (объекты `Date`), а без них молча
  уходит в дефолт 365 дней. Из-за этого `daysRemaining` всегда выходил
  ~365 независимо от запрошенных `days`, что валило и прямой тест
  `readCertInfo`, и `certChecks`'s warn/ok тест (окно в 20 дней не
  попадало в `warnDays: 30`). Исправлено: `days` теперь конвертируется
  в `notAfterDate = notBeforeDate + days` перед вызовом
- **НЕ баг кода, баг теста**: `test/certs.test.js`'s два теста на
  `statSync(...).mode & 0o777 === 0o600` падали `438 (0o666) !== 384
  (0o600)` — на Windows/NTFS нет POSIX permission bits, `chmod()` там
  лишь переключает read-only атрибут, а `fs.Stats.mode` синтезирует
  `0o666`/`0o444`, а не настоящий запрошенный режим. `writeCertFiles()`
  как писала, так и пишет `0o600` — это единственно верное поведение на
  POSIX, и исправлять тут нечего. Точная проверка режима вынесена в
  отдельные `it`-тесты, пропускаемые на `process.platform === 'win32'`
  (`it.skip`); базовый тест "файлы существуют и пути верны" остаётся
  кросс-платформенным

Как и в 0.1.9, это были баги, которые sandbox без сети в принципе не
мог поймать — локальные zod/argon2/selfsigned-free stand-in'ы для
живых прогонов не воспроизводят точное поведение настоящих библиотек
(особенно `selfsigned`'s `days`→`notAfterDate` breaking change между
мажорными версиями). Полный `npm test` на машине пользователя остаётся
единственным источником истины для таких ошибок; все три
кодовых-фикса в этой версии дополнительно живо провалидированы вручную
против настоящего `node:sqlite` (логика миграции, логика
верификации recovery-кода) там, где это было возможно без сети.

## [0.1.9]
### Fixed
Первый настоящий `npm test` (Windows, реальные zod/argon2/selfsigned/
vitest) — 246 тестов, 17 упавших в 6 файлах. Разобрано по одному:

- **Реальный баг в коде**: `core/modules/schema.js`'s `translations` —
  было `z.record(z.enum(['ru','en']), ...)`. В Zod 4 `z.record()` с
  enum-ключом строит ТОЧНЫЙ тип, требующий ВСЕ значения enum как ключи
  — регистрация модуля с одним `translations: { ru: {...} }` (без `en`)
  падала с `"translations.en: expected record, received undefined"`.
  Исправлено на `z.object({ ru: ...optional(), en: ...optional() })` —
  правильная форма для "ru и/или en, любое из двух". Мой собственный
  zod-free stand-in для живых прогонов эту ошибку пропустил — он не
  воспроизводит строгость настоящей Zod-валидации; отмечено как
  методологический пробел на будущее
- **Устаревшие тесты** (`test/branding.test.js`): `CORE_IDENTITY`-тесты
  всё ещё ждали черновой PNG без тёмного варианта — забыл обновить их,
  когда добавлял плейсхолдер `logo.svg`/`logo-dark.svg` в 0.1.7.
  Поправлено под актуальное поведение (подтверждённое живым прогоном
  тогда же)
- **Баг в счёте теста** (`test/health.test.js`): `runDoctor`-тест ждал
  `{ok: 1, ...}`, но `runtimeChecks()` всегда возвращает ДВЕ проверки
  (версия Node + платформа), не одну — тест ни разу не выполнялся
  по-настоящему раньше (только синтакс-чек в контейнере без сети),
  поэтому ошибка в подсчёте не всплывала. Поправлено на `{ok: 2, ...}`
- **Порядок операций** (`test/audit.test.js`, 2 теста): сырой
  `db.run("INSERT INTO audit_log ...")` стоял ПЕРЕД первым вызовом
  `log()`, который и создаёт таблицу (`ensureAuditTable()`) — на чистой
  `:memory:` БД это `"no such table: audit_log"`. Переставлено:
  `log()` теперь выполняется первым в обоих тестах
- **Тестовая fixture зависела от `openssl`** (`test/certs.test.js`, все
  10 падений) — на Windows-машине тестировщика `openssl` не в PATH.
  Переписано на уже реальную `generateSelfSignedCert()` (пакет
  `selfsigned` — теперь установлен у пользователя) вместо внешнего
  `openssl` CLI: работает на любой ОС без системных зависимостей, и
  заодно `generateSelfSignedCert()` впервые получает живую проверку —
  единственный путь, который было невозможно прогнать в песочнице без
  сети, теперь проверяется там, где `npm install` реально прошёл

## [0.1.8]
### Added
- `core/auth`: многофакторная модель — таблица `authenticators` (+
  `totp_credentials`) вместо плоских `users.totp_secret`/`totp_enabled`.
  Принято по итогам обсуждения общего security-документа (TOTP+WebAuthn,
  RBAC+scope, step-up) — забрали то, что явно полезно и дёшево сейчас
  (эта модель + recovery codes), явно отложили WebAuthn/полный RBAC/
  resource scopes/отдельную таблицу security_events (дублирует уже
  готовый `core/audit`) до реальной необходимости в одном из 4
  приложений — не стали строить недоказанное
- `type` в `authenticators` ограничен `CHECK (type IN ('totp'))` — не
  оставлен открытым под будущий `'webauthn'`, в отличие от
  `dataSubject` в `core/modules` (там это было честное хранение данных
  под будущего потребителя). Authenticator без функции проверки за ним
  — не безобидные данные, а дыра: пользователь может решить, что у него
  рабочий второй фактор, который на самом деле никто не умеет проверить
- `startTotpEnrollment()`/`verifyTotpEnrollment()` — PENDING →
  (верный код) → ACTIVE, с TTL на enrollment-окно и
  `purgeExpiredPendingAuthenticators()` для забытых; `verifyTotpLogin()`
  — проверяет код против ВСЕХ активных TOTP-аутентификаторов
  пользователя (поддержка нескольких факторов); `removeAuthenticator()`
  — защита "нельзя удалить последний обязательный фактор" (документ,
  §18), включается через `mfaRequired` (политику — required или нет —
  по-прежнему решает приложение, не core)
- Одноразовая миграция: существующий `users.totp_secret` (если есть)
  переносится в новые таблицы при `ensureAuthTables()` — идемпотентно,
  старые колонки не удаляются (аддитивная миграция, не cutover)
- `core/auth/recovery-codes.js` (§22): `generateRecoveryCodes()`
  (всегда полный сброс — старый набор инвалидируется, план хранит
  только argon2-хеш через уже существующий `hashPassword()`, не новый
  примитив), `verifyAndConsumeRecoveryCode()` (одноразовое
  использование), `countRemainingRecoveryCodes()`
- **Найден и исправлен реальный баг** в процессе прогона:
  `purgeExpiredPendingAuthenticators()` сравнивал ISO-строку
  (`new Date().toISOString()`) с SQL-вым `datetime('now')` — разные
  форматы (`T`/`Z`/миллисекунды против пробела), лексикографическое
  сравнение ненадёжно и могло не находить реально истёкшие записи.
  Исправлено на сравнение ISO со значением, переданным из JS. Других
  похожих мест в кодовой базе не найдено (проверено отдельно)
- `cli user {authenticators, authenticators-remove, recovery-codes}` —
  админский recovery-путь (пользователь потерял телефон/лист кодов) без
  self-service UI, которого пока нет (Workshop Stage B не начат).
  `authenticators-remove` защищён по умолчанию (`mfaRequired: true`),
  `--force` — осознанный override
- Прогнано вживую целиком (zod-free stand-in для `schema.js`, как и
  раньше): полный цикл enrollment (неверный/верный код, TTL, purge),
  два одновременных TOTP-аутентификатора у одного пользователя, все три
  исхода §18 (запрет/разрешение по count/not_found), миграция legacy
  secret (включая проверку, что смигрированный секрет реально проходит
  verifyTotpLogin, и идемпотентность повторного `ensureAuthTables()`),
  полный цикл recovery codes (генерация/формат/одноразовость/
  regenerate инвалидирует старые), и все новые CLI-команды через
  реальный `createCli()`

## [0.1.7]
### Added
- `core/certs` — §4.5f. `readCertInfo()` — чистый `node:crypto`
  (`X509Certificate`, доступен с Node 15.6+), без зависимостей: subject,
  subjectAltName, self-signed (через `checkIssued(self)` — корректная
  проверка, не эвристика "issuer строкой равен subject"), дней до
  истечения. `generateSelfSignedCert()` — через `selfsigned` (npm,
  `^5.5.0` — проверено на npmjs.com по стоячему правилу свежести
  зависимостей, не по памяти обучения; v5 — async-only, полностью
  переписан на нативный WebCrypto). `writeCertFiles()` — `data/certs/
  {cert.pem,key.pem}`, приватный ключ — `0600`, права переустанавливаются
  и при перезаписи (`--force`), не только при первом создании.
  `certChecks()` — doctor-категория, закрывающая пробел, явно оставленный
  открытым в `core/health` §11b ("ждут core/certs")
- `cli cert {info,generate,renew,trust}`. Командный файл НЕ импортирует
  `core/certs` напрямую (как и все остальные `commands/*.js`) — получает
  функции через параметры, поэтому `cert info`/`cert trust` работают
  даже в сборке без установленного `selfsigned` (нужен только для
  `generate`/`renew`). `cert renew` — честно извлекает те же SAN из
  текущего сертификата перед перевыпуском
- **Важная методологическая деталь**: `readCertInfo`/`writeCertFiles`/
  `certChecks`/вся read-часть CLI прогнаны **вживую** на реальном
  X.509-сертификате (сгенерирован `openssl` — только как тестовая
  фикстура, не часть реализации); `generateSelfSignedCert()` —
  единственная часть, требующая `selfsigned` из npm, не прогнана
  вживую (нет сети в контейнере) — честно так и помечено, по той же
  методологии, что и argon2/sharp/dompurify
- `examples/workshop`: `cert {info,generate,renew,trust}` и doctor-
  категория `Certificate` подключены в `bin/app.js`, путь к сертификату
  берётся из `app.config.js`'s `server.https.certPath`/`keyPath` с
  дефолтом `data/certs/`
- `core/ui` — минимальная, но настоящая реализация §5.4 (NOT
  аспирационный фреймворк целиком — ровно то, что честно можно
  построить над тем, что уже хранится в `core/modules`). Это и есть тот
  самый потребитель, которого ждала TODO-метка из §11c ("navigation/
  routes/translations/search хранятся, потребителя нет — подключить,
  когда появится `@das-forge/ui`"):
  - `renderAppShell()` — серверный рендер: навигация из
    `registry.getNavigation()`, отфильтрованная по правам (та же
    fail-closed логика, что у `http.serialize()` — пункт без
    `permission` виден всем, пункт С `permission` скрыт, если его нет у
    зрителя), переводы из `registry.getTranslations()` (честный fallback
    на сырой ключ, не на пустую строку), экранирование HTML
  - `translate()` — автономный i18n-лукап для обработчиков роутов
  - `searchModules()` — агрегирует `search.provider()` каждого
    зарегистрированного модуля; падение одного провайдера не прячет
    результаты остальных
  - **Честно НЕ реализовано**: `routes[].component` ничем не монтируется
    — в core нет клиентского фреймворка/бандлера; это серверный shell с
    `<nav>`, не SPA-хост
  - `examples/workshop`: `reporting-module.js` дополнен реальными
    `navigation`/`translations`/`search` (не выдуманными — поиск
    реально фильтрует настоящие audit-записи по подстроке); `GET /ui` и
    `GET /ui/search` в `routes.js`
  - Прогнано вживую целиком на реальном `reporting-module.js`: фильтрация
    навигации по правам, честный i18n-fallback, экранирование от XSS
    (инъекция в label и path), реальный поиск по audit-записям (3
    настоящих записи, 2 матчат по "asset", 1 — по "backup"), агрегация
    при падении одного провайдера
- Плейсхолдер-эмблемы (`logo.svg`/`logo-dark.svg`) добавлены для ядра
  (`packages/core/assets/brand/`, впервые — раньше был только черновой
  PNG) и обновлены для workshop (устаревшая монограмма "AE" от старого
  имени `app-example` → актуальная "WS"); живым прогоном подтверждено,
  что `resolveVendorLogo()`/`readVendorLogo()` реально подхватывают
  новые SVG поверх старого PNG без изменений в коде. Это плейсхолдеры
  ("пока с художеством проблемы"), не финальная отрисовка — явно
  помечено в `assets/brand/README.md`
- Логотипы 4 реальных приложений (procure-it/atlas-ao/net-monitor/
  it-assets) по-прежнему не присланы — для них даже нет папок в `apps/`
  в этом репозитории, placeholder для них добавить было физически
  некуда

## [0.1.6]
### Added
- `core/privacy` — §4.5k (152-ФЗ/GDPR техническая база; окончательное
  юридическое соответствие — вопрос комплаенса, не архитектуры).
  `exportUserData()` — собирает запись пользователя (`core/auth`) +
  `dataSubject.export(userId)` каждого модуля, зарегистрированного через
  `core/modules`, в один JSON; один упавший модуль не прячет данные
  остальных (`modules.<id>.error`). `eraseUserData()` — по умолчанию
  `mode: 'anonymize'` (не `'delete'` — потому что `audit_log`
  append-only и обязан сохранять целостность истории; анонимизация НЕ
  переписывает прошлые audit-записи задним числом, только саму запись
  пользователя), `'delete'` — только явным флагом. Каждый модуль
  вызывается через `dataSubject.erase(userId, {mode})` ДО изменения
  записи пользователя (модуль может успеть прочитать ещё не тронутую
  запись). Каждое действие — `audit.log('privacy.export'/'privacy.
  erase')` — "сам факт запроса на приватность тоже часть аудита"
- `core/auth`: `anonymizeUser(db, id)` — заменяет username на
  `deleted-user-<id>`, обнуляет email/password_hash/totp, `disabled:
  true`, СТРОКА ОСТАЁТСЯ (id сохраняется для ссылочной целостности);
  `deleteUser(db, id)` — настоящий hard delete, явный выбор вызывающего
- `cli privacy {export,erase}` — `export --user <username> [--out
  <file>]`, `erase --user <username> [--mode anonymize|delete] --yes`.
  `--user <username>`, не `<email>` как в примере документа — email
  nullable в `UserSchema`, username — гарантированный уникальный
  идентификатор (та же причина, что у `user reset-password`)
- Cookie-уведомление из §4.5k — часть `@das-forge/ui` (`ui/cookie-
  notice`), которого нет; НЕ реализовано, не фасад
- `examples/workshop`: `src/modules/reporting-module.js` стал фабрикой
  (`createReportingModule`) — его `dataSubject.export()` честно
  возвращает число реальных audit-записей пользователя (не
  выдуманные данные), `erase()` — честный no-op (модулю нечего удалять
  в этом демо). `context.js` собирает `exportUserData`/`eraseUserData`,
  `bin/app.js` подключает `cli privacy {export,erase}`
- Прогнано вживую дважды: изолированно (zod-free stand-in для
  auth/audit/modules — полный цикл export/erase/delete + все отказные
  пути CLI) и **end-to-end на реальном, неподменённом коде
  `reporting-module.js`**: реальный пользователь с 3 реальными
  audit-записями → `privacy export` через настоящий CLI → модуль
  реально насчитал 3 → `privacy erase` → пользователь не резолвится по
  старому username, под новым — анонимизирован → **прежние audit-записи
  с оригинальным username не тронуты** (append-only подтверждён на деле)

## [0.1.5]
### Changed
- `ModuleRegistrationSchema` восстановлена до полной §7.5-формы —
  `navigation`/`routes`/`translations`/`search`/`dataSubject` возвращены
  по явному запросу пользователя (ранее были убраны как преждевременные).
  Правильное различие: core/modules **принимает и честно хранит** эти
  поля (`registry.getNavigation()`/`getRoutes()`/`getTranslations()`/
  `getSearchProviders()`/`getDataSubjectHandlers()`, с реальными
  функциями внутри, не заглушками) — но ничего в core пока не читает их
  обратно и не действует на их основе, потому что `@das-forge/ui`
  (потребитель navigation/routes/translations/search) и `core/privacy`
  (потребитель dataSubject) ещё не существуют. Это не "фасад без
  начинки" — это честное хранение данных, которые не теряются, готовые
  к подключению в момент появления этих модулей (см. `roadmap.md`,
  явная заметка-напоминание добавлена в §11c)
- Конфликт одного translation-ключа между двумя модулями — explicit
  throw при регистрации, та же логика, что у конфликта fieldPermissions
- Прогнано вживую (zod-free stand-in для реестра, как и раньше):
  navigation/routes сохраняются и возвращаются с `moduleId`, переводы
  от двух модулей сливаются, конфликт одного ключа — throw,
  `search.provider` и `dataSubject.export`/`erase` — реальные
  сохранённые функции, вызываются напрямую из возвращённых объектов

## [0.1.4]
### Added
- `core/modules` — третий из трёх контрактов §1 ("core не знает про
  Atlas/procure-it — оперирует только контрактами `ApplicationConfig`,
  `Module`, `DatabaseAdapter`"). `ApplicationConfig` — это `core/config`,
  `DatabaseAdapter` — `core/database/adapter.js`, этого контракта не
  хватало. `ModuleRegistrationSchema` (Zod) — урезанная версия полной
  §7.5-схемы: оставлены `id`/`permissions`/`fieldPermissions`/
  `cliCommands` (то, на что core реально может повлиять сегодня),
  убраны `navigation`/`routes`/`translations`/`search` (поверхность
  регистрации ещё не существующего `@das-forge/ui`, §5.4) и
  `dataSubject` (поверхность ещё не существующего `core/privacy`,
  §4.5k) — не валидировать и тихо игнорировать, а не принимать вовсе,
  пока модуля действительно нет
- `z.function()` для `handler` НЕ используется — в Zod 4 это полностью
  другой API (standalone function-factory, уже не field-схема внутри
  `z.object()`); заменено на `z.custom(v => typeof v === 'function')`
  — не слабее, чем было (сам документ называет `z.function()`
  сознательно поверхностной проверкой)
- `createModuleRegistry()` — собирает регистрации, отдаёт
  `getFieldPermissions()` (единая карта для `http.serialize()`),
  `getPermissions()`, `applyCliCommands(cli)` (вешает команды модулей
  на тот же `createCli()`, что и встроенные команды core). Конфликт
  `fieldPermissions` между двумя независимыми модулями на одном имени
  поля — explicit throw при регистрации (как `assertDatabaseAdapter` —
  падать на старте, а не тихо резолвить last-wins, меняя доступ в
  зависимости от порядка регистрации)
- `examples/workshop`: `src/modules/reporting-module.js` — демо-модуль,
  **реально заменивший** прежний захардкоженный `ASSET_FIELD_PERMISSIONS
  = { cost: 'read:finance' }` в `routes.js` — теперь `routes.js` берёт
  карту из `moduleRegistry.getFieldPermissions()` и не имеет своего
  мнения о том, что такое "cost"/"finance"; плюс CLI-команда `report
  summary`, подключаемая через `moduleRegistry.applyCliCommands(cli)` в
  `bin/app.js`
- Прогнано вживую (реестр — через zod-free stand-in схему, как и для
  audit/auth ранее; дальше — реальный код без обхода): регистрация
  с дефолтами, отказ без `id`, отказ на non-function handler, отказ на
  дублирующемся id, слияние непересекающихся `fieldPermissions` от
  двух модулей, явный throw на конфликте одного поля между модулями,
  `applyCliCommands()` на настоящем `createCli()` — команда реально
  выполняется. Отдельно — **полный сквозной прогон на реальном,
  неподменённом коде**: настоящий `reporting-module.js` →
  `createModuleRegistry()` → настоящий `core/http/serialize.js`
  (оператор без `read:finance` реально не видит `cost`, финансист —
  видит) → настоящий `createCli()` (`report summary` реально печатает
  отчёт)

## [0.1.3]
### Added
- CLI-обвязка расширена до покрытия §4.1 там, где за командой есть
  реальная реализация (список ниже), вместо фасада без начинки:
  - `core/scheduler/backup-ops.js` — `listBackups()`, `verifyBackupFile()`
    (readonly-открытие + `PRAGMA integrity_check`, без касания живой БД),
    `restoreBackup()` — оркестрированный пайплайн §4.3 (verify → safety
    copy → restore → integrity → migration check → audit entry → health
    check), останавливается на первом неудачном шаге, перед перезаписью
    держит файловую копию текущей БД (`<file>.pre-restore-<ts>`)
  - `cli backup {list,verify,restore}` (плюс уже существовавший `run`) —
    `restore` требует `--yes`, иначе явно отказывает
  - `cli db {status,integrity}` — отдельно от уже существующих
    `migrate`/`migrate status` (не переименовывал — сломало бы уже
    написанную интеграцию в `examples/workshop`); `integrity --repair`
    честно делает только `VACUUM` (`node:sqlite` не умеет чинить
    структурную порчу, только `PRAGMA integrity_check`), в выводе
    прямо сказано, что для реального ремонта нужен `backup restore`
  - `cli audit {tail,export}` — обёртка над уже готовым `core/audit`;
    `export` пишет JSON или CSV (`--format csv`)
  - `cli user reset-password <username>` — recovery для существующего
    пользователя (в отличие от `create-admin`, никогда не создаёт юзера)
  - `cli version [--json]`
- `examples/workshop/bin/app.js`: все новые команды подключены;
  `backup restore` закрывает текущее соединение и переоткрывает новое
  (`activeDb`/`getDb()`), чтобы `doctor`/другие команды в том же
  процессе не держались за уже закрытый handle
### NOT added (осознанно, не фасад)
- `cli user unlock` — в `core/auth` нет механизма блокировок/учёта
  неудачных попыток входа вообще, нечего "разблокировать"
- `backup destinations {list,add,remove,set-primary}` — потребовало бы
  записи в `app.config.js` из работающего процесса; `core/config`
  сейчас только читает конфиг, механизма безопасной записи нет —
  реальный дизайн-вопрос, не однострочный пробел
- `cert`, `secrets`, `security bans`, `security incident`,
  `maintenance`, `privacy {export,erase,...}`, `integrations
  {keys,webhooks}`, `logs {tail,export,config}`, `cron
  {list,history,run}` (как отдельная CLI-команда — `core/scheduler`
  есть, но история прогонов не персистится), `deps`, `test:perf`,
  `dev/start/stop/restart/status`, `service install/...` — ни для
  одной нет core-модуля с реальной функциональностью за ней
- `app version sync` (сверка с версией живого сервера) — тривиально
  добавить поверх `GET /health`, но без реального сценария использования
  сейчас это было бы гаданием на дизайне
- Прогнано вживую: `restoreBackup()` целиком (реальная БД, реальная
  мутация после бэкапа, восстановление возвращает именно
  добэкапное состояние, pending-миграция в отчёте не применяется
  автоматически), весь CLI end-to-end через `createCli()` с реальными
  командами (`migrate` → `db status/integrity` → `user create-admin` →
  `user reset-password` (включая отказ на несуществующем юзере и без
  аргумента) → `version` → `backup run/list/verify/restore` (отказ без
  `--yes`, все шаги §4.3 в выводе) → `audit tail/export` (json+csv) →
  `doctor` → `health`)

## [0.1.2]
### Added
- `core/health` — `health` vs `doctor`, два разных инструмента под
  разную аудиторию (§4.5): `checkHealth()`/`healthHandler()` —
  быстрый liveness-чек (`SELECT 1`, без integrity check), `GET /health`
  отдаёт 503 (не 500) при деградации; `runDoctor(categoryProviders,
  {fix})` — оркестратор категорийной диагностики, категории подаёт
  приложение (core не хардкодит, что именно проверять — только
  механизм); готовые категории: `runtimeChecks()` (версия Node/платформа),
  `databaseChecks()` (connection + `PRAGMA integrity_check` +
  pending-миграции через существующий `migrationStatus()`),
  `storageChecks()` (директории существуют/доступны на запись, с
  `fix()` = `mkdir -p` для отсутствующих), `securityChecks()`
  (session secret не дефолтный/не короче 16 символов, HTTPS mode),
  `applicationChecks()` (порт свободен — `warn`, не `fail`, т.к. часто
  doctor запускают при уже работающем сервере); `formatDoctorText()`/
  `formatDoctorJson()`. Exit codes по §4.2: `health` — 0/1,
  `doctor` — 0/3 (критичные проблемы). Integrations/Security-сертификаты
  из полной §4.5-матрицы НЕ реализованы — для них нет core/ldap,
  core/email, core/certs; добавятся вместе с теми модулями, без
  изменения doctor-фреймворка (ровно как описано в самом документе)
- `cli health [--json]`, `cli doctor [--json] [--fix]` — тонкие обёртки
  над `core/health`
- `examples/workshop`: `GET /health` (без аутентификации — пробник сам
  по себе сессии не имеет), `app health`/`app doctor` подключены в
  `bin/app.js` со своим набором категорий (Runtime/Database/Storage/
  Security/Application), собранным из `app.config.js`

## [0.1.1]
### Added
- `core/audit` — лог событий (кто/когда/что/результат), отдельный
  модуль (не часть `core/auth`): `log()` — единственная точка записи в
  append-only `audit_log`; `tail()`/`query()`/`count()` — чтение с
  фильтрами по actor/action/entity/entityId/result и диапазоном дат
  (`since`/`until`); `purgeOlderThan()` — retention-удаление, обычная
  функция, не привязанная к `core/scheduler`; `contextFromRequest()` —
  `{actor, requestId, ip}` из Express-запроса (`core/http`'s
  `requestId()` + `sessionMiddleware()`); `AuditEntrySchema` (Zod) +
  `ensureAuditTable()`

## [0.1.0]
### Added
- `core/config` — Zod-схемы (`ApplicationConfigSchema`), `loadConfig()`,
  env-override, единый формат ошибок валидации
- `core/database` — `createSqliteAdapter()` на `node:sqlite`, WAL,
  FTS5, `queryByExample()`, `assertDatabaseAdapter()`
- `core/branding` — vendor identity (неизменяемая, файловая,
  light/dark) + company branding (DB-backed, admin-editable)
- `core/auth` — argon2id, multi-scheme legacy verify, сессии (с
  защитой от fixation), TOTP (RFC 6238), `firstRunBootstrap()`
- `core/http` — `serialize()`/fieldPermissions (zero-trust),
  `validateBody()`/`validateQuery()`, session middleware, брендированные
  404/500, `requestId()`, `securityHeaders()`,
  `registerGracefulShutdown()`
- `core/realtime` — `createEventBus()`, `createSseHandler()`,
  `transports/websocket.js` как точка расширения (не реализован)
- `core/files` — magic-bytes, свой ZIP-ридер + zip-bomb guard,
  path-traversal-proof storage, `sanitizeSvg()` (DOMPurify+jsdom),
  `validateUpload()`, `reencodeImage()` (sharp)
- `core/scheduler` — свой cron-парсер, overlap-safe планировщик,
  `createBackupJob()`
- `core/cli` — `createCli()`, мигратор, команды config check/user
  create-admin/migrate/backup run
- `examples/workshop` — Stage A, эталонное приложение на всех 9 модулях

### Fixed
- `core/auth`: `updatePasswordHash()`'s `clearMustChange` была
  инвертирована (true выставляло флаг в 1 вместо 0)
- `core/files`: тестовая ZIP-фикстура переполняла uint32
  (`writeUInt32LE`), не баг в самой логике
- `core/database`: `node:sqlite` не резолвился под Vitest — причина
  оказалась в баге `vite-node` (внутренний модуль Vitest), не в нашем
  коде; исправлено апгрейдом `vitest` до `^5.0.0` (фикс апстрима
  попал только в 3.x+, наш диапазон `^2.1.0` не мог его получить)
- `core/config`: Zod 3→4 breaking changes — `.default({})` на вложенных
  object-схемах больше не пересчитывает дефолты (фикс — `.prefault({})`
  везде, где нужно); `z.record(valueSchema)` теперь требует явную схему
  ключа (`z.record(keySchema, valueSchema)`)

### Dependencies
Версии сверены пользователем вручную на npmjs.com (все предыдущие были
устаревшими на 1–2 года): zod ^4.6.0, argon2 ^0.45.0, sharp ^0.35.0,
dompurify ^3.4.0, jsdom ^30.0.0, express ^5.2.1 (peer), cookie-parser
^1.4.7 (peer), vitest ^5.0.0 (dev)
