import { archiveAndPurge, archiveAndPurgeAsync } from '../audit/retention.js';
import { purgeOlderThanAsync, purgePersonalDataAsync } from '../audit/async.js';
import { purgePasswordResetTokensAsync } from '../auth/async-factors.js';
import { asyncDb, isAsyncOnly } from '../database/async.js';
import { createRegistrationStore } from '../accounts/registration.js';

const registered = new WeakMap(); // scheduler -> names registered by registerStandardJobs

/**
 * The housekeeping every app needs and forgets: expired sessions, old audit rows, lifted/expired bans, old metrics, spent
 * password-reset tokens and unconfirmed registrations, finished mail rows. Each job is registered only when its source is given.
 * Call it once, before `scheduler.start()`.
 * @param {Record<string, any>} scheduler - `createScheduler()` result
 * @param {object} o
 * @param {Record<string, any>} o.db
 * @param {Record<string, any>} [o.logger]
 * @param {{purgeExpired: () => number | Promise<number>}} [o.sessionStore]
 * @param {{purge: () => unknown}} [o.bans]
 * @param {{purge: () => unknown}} [o.ipBan] - `security.createIpBanPolicyAsync()`: drops old failure counters
 * @param {{purge: () => unknown, purgeAsync?: () => Promise<unknown>}} [o.metrics] - `admin.createMetrics(db)`
 * @param {{purgeFinished: (o: {olderThanDays: number}) => number, purgeFinishedAsync?: (o: {olderThanDays: number}) => Promise<number>}} [o.emailQueue]
 * @param {{purgeFinished: () => Promise<number>}} [o.outbox] - `outbox.createOutbox()`: drops delivered messages after a week and dead ones after a month
 * @param {{purge: () => Promise<unknown>}} [o.deviceTokens] - `deviceTokens.createDeviceTokens()`: drops expired tokens and finished sign-in requests
 * @param {{purge: () => Promise<number>}} [o.syncFeed] - `sync.createSync()`: drops change-feed entries older than its retention
 * @param {{purgeExpired: () => Promise<number>}} [o.rateStore] - `http.createDbRateStore()`: drops expired request-limit windows
 * @param {number} [o.auditRetentionDays=0] - 0 = keep audit rows forever (no job)
 * @param {number} [o.auditPersonalDataDays=0] - erase the real logins/IPs behind audit pseudonyms unseen for this many days (rows stay, chain stays valid); 0 = off
 * @param {number} [o.auditPurgeBatchSize]
 * @param {string} [o.auditArchiveDir] - when set, rows are archived (gzip NDJSON + checksum) before audit-gc deletes them
 * @param {{run: Function, coveredUpTo: Function}} [o.auditOffsite] - `audit.createAuditOffsite()`: sends the audit trail to other hosts
 * @param {string} [o.auditOffsiteSchedule='10 * * * *'] - cron of the `audit-offsite` job
 * @param {boolean} [o.auditOffsiteRequired=false] - `audit-gc` deletes nothing that has not reached every off-site target
 * @param {number} [o.mailKeepFinishedDays=30]
 * @param {boolean} [o.passwordResets=true]
 * @returns {string[]} names of the jobs registered
 */
export function registerStandardJobs(scheduler, { db, logger = null, sessionStore = null, bans = null, ipBan = null, metrics = null, emailQueue = null, outbox = null, deviceTokens = null, syncFeed = null, rateStore = null, auditRetentionDays = 0, auditPersonalDataDays = 0, auditPurgeBatchSize, auditArchiveDir = '', auditOffsite = null, auditOffsiteSchedule = '10 * * * *', auditOffsiteRequired = false, mailKeepFinishedDays = 30, passwordResets = true } = {}) {
  if (!scheduler?.registerJob) throw new TypeError('registerStandardJobs: scheduler is required');
  if (!db) throw new TypeError('registerStandardJobs: db is required');
  const names = [];
  const adb = asyncDb(db); // every cleanup below runs the same on SQLite and on PostgreSQL (asynchronous only)
  const add = (name, cron, fn) => { scheduler.registerJob(name, cron, fn); names.push(name); };
  const info = (msg, meta) => logger?.info?.(msg, meta);
  if (sessionStore) {
    add('sessions-gc', '15 * * * *', async () => { const removed = await sessionStore.purgeExpired(); if (removed > 0) info('sessions-gc removed expired sessions', { removed }); });
  }
  if (auditOffsite) {
    add('audit-offsite', auditOffsiteSchedule, async () => {
      const results = await auditOffsite.run();
      for (const r of results) if (!r.ok) logger?.warn?.('audit-offsite: a target is failing', { target: r.id, error: r.error });
    });
  }
  if (auditRetentionDays > 0) {
    add('audit-gc', '50 3 * * *', async () => {
      const cutoff = new Date(Date.now() - auditRetentionDays * 86_400_000).toISOString();
      if (auditOffsite && auditOffsiteRequired) {
        await auditOffsite.run(); // one more try right before the deletion
        const cover = await auditOffsite.coveredUpTo(cutoff);
        if (!cover.ok) { logger?.warn?.('audit-gc skipped: rows not yet copied off the host would be lost', { behind: cover.behind, upToId: cover.needed }); return; }
      }
      if (auditArchiveDir) {
        const { removed, archive } = await (isAsyncOnly(db) ? archiveAndPurgeAsync : archiveAndPurge)(db, cutoff, { archiveDir: auditArchiveDir, record: true, actor: 'system', batchSize: auditPurgeBatchSize });
        if (removed > 0) info('audit-gc archived and removed old audit rows', { removed, retentionDays: auditRetentionDays, archive: archive?.file });
        return;
      }
      const removed = await purgeOlderThanAsync(adb, cutoff, { record: true, actor: 'system', batchSize: auditPurgeBatchSize });
      if (removed > 0) info('audit-gc removed old audit rows', { removed, retentionDays: auditRetentionDays });
    });
  }
  if (auditPersonalDataDays > 0) {
    add('audit-personal-gc', '55 3 * * *', async () => {
      const removed = await purgePersonalDataAsync(adb, auditPersonalDataDays, { record: true, actor: 'system' });
      if (removed > 0) info('audit-personal-gc erased personal details of audit pseudonyms', { removed, days: auditPersonalDataDays });
    });
  }
  if (bans) add('bans-gc', '15 4 * * *', async () => { await bans.purge(); await ipBan?.purge(); });
  if (metrics) add('metrics-gc', '10 4 * * *', async () => { await (metrics.purgeAsync ?? metrics.purge)(); });
  if (passwordResets) {
    add('password-resets-gc', '20 4 * * *', async () => {
      const removed = await purgePasswordResetTokensAsync(adb);
      const pending = await createRegistrationStore(db).purgeAsync();
      if (removed + pending > 0) info('password-resets-gc removed expired tokens', { removed, registrations: pending });
    });
  }
  if (outbox) {
    add('outbox-gc', '50 4 * * *', async () => { const removed = await outbox.purgeFinished(); if (removed > 0) info('outbox-gc removed finished messages', { removed }); });
  }
  if (rateStore) add('rate-limits-gc', '*/10 * * * *', async () => { await rateStore.purgeExpired(); });
  if (deviceTokens) add('device-tokens-gc', '30 4 * * *', async () => { await deviceTokens.purge(); });
  if (syncFeed) add('sync-gc', '35 4 * * *', async () => { const removed = await syncFeed.purge(); if (removed > 0) info('sync-gc removed old change-feed entries', { removed }); });
  if (emailQueue) {
    add('email-queue-gc', '40 4 * * *', async () => { const removed = await (emailQueue.purgeFinishedAsync ?? emailQueue.purgeFinished)({ olderThanDays: mailKeepFinishedDays }); if (removed > 0) info('email-queue-gc removed finished rows', { removed }); });
  }
  registered.set(scheduler, names);
  return names;
}

/** Doctor check: did the application register the standard cleanup jobs on this scheduler? */
export function standardJobsChecks(scheduler) {
  const names = scheduler ? registered.get(scheduler) : undefined;
  if (!names) return [{ name: 'Cleanup jobs', status: 'warn', message: 'standard cleanup jobs are not registered: sessions, audit, mail and tokens grow without limit (scheduler.registerStandardJobs)' }];
  return [{ name: 'Cleanup jobs', status: 'ok', message: `${names.length} registered (${names.join(', ')})` }];
}
