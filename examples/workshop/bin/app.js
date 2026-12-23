#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

import { CORE_VERSION, cli as cliModule, health as healthModule, privacy, config, auth, scheduler, audit, database, certs, logs, deviceTokens as deviceTokensModule, integrations as integrationsModule } from '@das-forge/core';
import { buildContext } from '../src/context.js';
import { buildDoctorCategories } from '../src/doctor-categories.js';
import { registerAlertsCommands } from '../src/alerts-commands.js';
import { ROLES, ADMIN_ROLE } from '../src/roles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Read directly rather than `import ... with { type: 'json' }` - keeps
// this bin script's syntax requirements minimal, and the version only
// needs to be a plain string for `app health`/`app version`'s output.
const PACKAGE_VERSION = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')).version;

async function main() {
  const ctx = await buildContext();
  const cli = cliModule.createCli({ name: 'workshop' });

  // `backup restore` closes the current connection and opens a fresh
  // one over the just-restored file - every command registered below
  // that touches the database goes through this getter/setter pair
  // instead of closing over `ctx.db` directly, so a restore mid-process
  // (there is only ever one command per CLI invocation, but several
  // commands are REGISTERED against the same mutable slot) never ends
  // up operating on an already-closed connection.
  let activeDb = ctx.db;
  const getDb = () => activeDb;

  const dbFilePath = path.resolve(ctx.repoRoot, ctx.appConfig.database.file);

  cliModule.registerConfigCheckCommand(cli, {
    loadConfigFn: config.loadConfig,
    cwd: ctx.repoRoot,
  });

  cliModule.registerUserCommands(cli, {
    db: ctx.db,
    hashPassword: ctx.authProvider.hashPassword,
    createUser: auth.createUser,
    findUserByUsername: auth.findUserByUsername,
    updatePasswordHash: auth.updatePasswordHash,
    countUsers: auth.countUsers,
    listAuthenticators: auth.listAuthenticators,
    removeAuthenticator: auth.removeAuthenticator,
    generateRecoveryCodes: auth.generateRecoveryCodes,
    userAdmin: auth,
    roles: ROLES,
    adminRole: ADMIN_ROLE,
    auditLog: (entry) => audit.logAsync(database.asyncDb(ctx.db), entry),
  });

  cliModule.registerMigrateCommands(cli, { db: ctx.db, migrationsDir: ctx.migrationsDir, backupDir: ctx.preMigrateDir });

  cliModule.registerDbCommands(cli, { db: ctx.db, migrationsDir: ctx.migrationsDir, dbFilePath });

  cliModule.registerBackupCommands(cli, {
    runBackupFn: ctx.runBackupJob,
    listBackupsFn: async () => [
      ...scheduler.listBackups(ctx.appConfig.backup.destinations),
      ...(await scheduler.listRemoteBackups(ctx.appConfig.backup.destinations)),
    ],
    verifyBackupFn: (file) => scheduler.verifyBackupFile(database.createSqliteAdapter, file, { encryptionKey: ctx.appConfig.backup.encryptionKey ?? null }),
    restoreBackupFn: async (file, { allowBrokenAuditChain = false } = {}) => {
      activeDb.close();
      const result = await scheduler.restoreBackup({
        dbFilePath,
        backupFilePath: file,
        migrationsDir: ctx.migrationsDir,
        createAdapterFn: database.createSqliteAdapter,
        auditLogFn: (d, e) => audit.logAsync(database.asyncDb(d), e),
        actor: cliModule.cliActor(),
        uploadsDir: ctx.uploadsDir,
        serverLockFile: ctx.serverLockFile,
        encryptionKey: ctx.appConfig.backup.encryptionKey ?? null,
        allowBrokenAuditChain,
      });
      if (result.db) activeDb = result.db;
      return result;
    },
  });

  registerAlertsCommands(cli, { ctx, getDb });

  cliModule.registerBanCommands(cli, { bans: ctx.bans });
  // Scheduled tasks from the console: the same housekeeping jobs as the server, registered but never started, so
  // `app tasks list` shows them and `app tasks run <name>` runs one now (same lock as the server's own run).
  // Jobs that need the running server (metrics, the backup, alerts) are not here: `app backup` covers the backup.
  const taskScheduler = scheduler.createScheduler({
    lockDir: path.join(path.dirname(dbFilePath), '.locks'),
    lastRunStore: scheduler.createDbLastRunStore(ctx.db),
  });
  scheduler.registerStandardJobs(taskScheduler, {
    db: ctx.db, sessionStore: ctx.sessionStore, bans: ctx.bans, emailQueue: ctx.emailQueue,
    auditRetentionDays: ctx.appConfig.audit.retentionDays, auditPersonalDataDays: ctx.appConfig.audit.personalDataDays,
    auditPurgeBatchSize: ctx.appConfig.audit.purgeBatchSize, auditArchiveDir: ctx.appConfig.audit.archiveDir,
    mailKeepFinishedDays: ctx.appConfig.email.queue.keepFinishedDays,
  });
  cliModule.registerTasksCommands(cli, { scheduler: taskScheduler, auditLog: (e) => audit.logAsync(database.asyncDb(ctx.db), e) });
  cliModule.registerOpsCommands(cli, { db: ctx.db });
  cliModule.registerAuditCommands(cli, { db: ctx.db, tailFn: audit.tail, queryFn: audit.query, verifyFn: audit.verifyChain, anchorFn: audit.anchor, offsite: ctx.auditOffsite });
  cliModule.registerStorageCommands(cli, { storage: ctx.storageAdmin });
  cliModule.registerIntegrationsCommands(cli, { integrations: integrationsModule.buildIntegrations(ctx.appConfig, { allowed: ctx.allowlist.allowed, db: ctx.db }) });
  cliModule.registerServiceCommands(cli, { defaultName: 'workshop', defaultEntry: 'bin/app.js supervise' });
  cliModule.registerSupervisorCommands(cli, { appConfig: ctx.appConfig });
  cliModule.registerMigrateHostCommands(cli, { appConfig: ctx.appConfig, rootDir: ctx.repoRoot, uploadsDir: ctx.uploadsDir, certDir: ctx.certDir });
  cliModule.registerIntegrityCommands(cli, { appConfig: ctx.appConfig, rootDir: ctx.repoRoot, auditLog: (e) => audit.logAsync(database.asyncDb(ctx.db), e) });
  cliModule.registerAllowlistCommands(cli, { appConfig: ctx.appConfig, rootDir: ctx.repoRoot, auditLog: (e) => audit.logAsync(database.asyncDb(ctx.db), e) });
  cliModule.registerDeviceCommands(cli, { devices: deviceTokensModule.createDeviceTokens({ db: ctx.db }) });
  cliModule.registerPasswordPolicyCommands(cli, {
    passwordPolicy: auth.createPasswordPolicy({ db: ctx.db, config: ctx.appConfig.auth.passwordPolicy, blocklistFile: ctx.appConfig.auth.passwordBlocklistFile, appName: 'Workshop' }),
    auditLog: (e) => audit.logAsync(database.asyncDb(ctx.db), e),
  });
  cliModule.registerLogsCommands(cli, {
    logDestination: () => (ctx.appConfig.logging.sinks.length > 0 ? logs.createLogDestination({ sinks: ctx.appConfig.logging.sinks, buffer: ctx.appConfig.logging.buffer, localFallback: ctx.appConfig.logging.localFallback, appName: 'workshop', limits: logs.createLogLimitsStore({ db: ctx.db }) }) : null),
    auditLog: (e) => audit.logAsync(database.asyncDb(ctx.db), e),
  });

  cliModule.registerPrivacyCommands(cli, {
    findUserByUsernameFn: (username) => auth.findUserByUsername(ctx.db, username),
    exportUserDataFn: ctx.exportUserData,
    eraseUserDataFn: ctx.eraseUserData,
    erasureOperations: ctx.erasureOperations,
    reapplyErasuresFn: ctx.reapplyErasures,
    incidents: privacy.createIncidentRegister(ctx.db),
    registryFn: () => privacy.buildProcessingRegistry({ moduleRegistry: ctx.moduleRegistry, config: ctx.appConfig }),
    formatRegistryFn: privacy.formatProcessingRegistry,
  });

  cliModule.registerCertCommands(cli, {
    certPath: ctx.certPath,
    certDir: ctx.certDir,
    readCertInfoFn: certs.readCertInfo,
    generateCertFn: certs.generateSelfSignedCert,
    writeCertFilesFn: certs.writeCertFiles,
    defaultCommonName: ctx.appConfig.server.host,
  });

  // §1's Module contract made concrete: this wires every registered
  // module's cliCommands (just `report summary` for now, see
  // src/modules/reporting-module.js) onto the SAME `cli` instance as
  // core's own built-in commands - core/cli itself never heard of
  // "reporting", it only ever saw the registry's generic interface.
  ctx.moduleRegistry.applyCliCommands(cli);

  cliModule.registerVersionCommand(cli, { version: PACKAGE_VERSION });
  // Is there a newer core release, and the commands to move to it (nothing is installed by itself).
  cliModule.registerUpdateCommands(cli, { version: CORE_VERSION, cli: 'node bin/app.js' });
  cliModule.registerDepsCommands(cli, { lockFile: path.resolve(ctx.repoRoot, 'package-lock.json'), packageJsonPath: path.resolve(__dirname, '../package.json'), ignore: ctx.appConfig.security.dependencyAudit.ignore });

  cliModule.registerHealthCommand(cli, { db: ctx.db, version: PACKAGE_VERSION });
  cliModule.registerDoctorCommand(cli, {
    categoryProviders: buildDoctorCategories(ctx, getDb),
    title: `${ctx.appConfig.appName} Doctor`,
  });
  // One archive for a bug report: environment, diagnostics, migration list (no data, no secrets; see the guide).
  cliModule.registerSupportBundleCommand(cli, {
    version: PACKAGE_VERSION,
    collect: async () => ({
      'doctor.json': await healthModule.runDoctor(buildDoctorCategories(ctx, getDb)),
      'migrations.json': await cliModule.migrationStatusAsync(getDb(), ctx.migrationsDir),
    }),
  });

  const code = await cli.run(process.argv.slice(2));
  try {
    activeDb.close();
  } catch {
    // already closed (e.g. a failed `backup restore` that closed the
    // original connection but didn't successfully reopen a new one)
  }
  process.exit(code);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[workshop] fatal CLI error:', err);
  process.exit(1);
});
