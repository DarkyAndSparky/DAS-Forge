import { describe, it, expect, afterAll } from 'vitest';
import { openTestDb, pgConfigured } from './support/pg-test-db.js';
import * as auth from '@das-forge/core/auth';
import * as audit from '@das-forge/core/audit';
import * as security from '@das-forge/core/security';
import * as email from '@das-forge/core/email';
import * as scheduler from '@das-forge/core/scheduler';
import { ensureRegistrationsTableAsync } from '@das-forge/core/accounts';

/** The background jobs (what only the leader runs) on PostgreSQL: every standard job runs through `runNow` without failing. */
describe.skipIf(!pgConfigured)('standard scheduler jobs on PostgreSQL', () => {
  let db;
  afterAll(async () => { await Promise.race([db?.close?.(), new Promise((r) => setTimeout(r, 3000))]); });

  it('runs every standard job; the last run is kept in the database', async () => {
    db = await openTestDb();
    await auth.ensureAuthTablesAsync(db);
    await audit.ensureAuditTableAsync(db);
    await ensureRegistrationsTableAsync(db);
    await email.ensureEmailQueueTableAsync(db);
    await scheduler.ensureSchedulerStateTableAsync(db);
    await audit.logAsync(db, { actor: 'x', action: 'a.b' });

    const bans = security.createBansAsync(db);
    const queue = email.createEmailQueue({ db, send: async () => ({ ok: true }) });
    const lastRunStore = scheduler.createDbLastRunStore(db);
    const sched = scheduler.createScheduler({ lastRunStore });
    const names = scheduler.registerStandardJobs(sched, {
      db,
      sessionStore: auth.createSessionStoreAsync({ db, ttlMs: 60_000 }),
      bans,
      ipBan: security.createIpBanPolicyAsync({ db, bans }),
      passwordResets: true,
      emailQueue: queue,
      auditRetentionDays: 30,
      auditPersonalDataDays: 30,
    });
    expect(names.length).toBeGreaterThanOrEqual(6);
    for (const name of names) await sched.runNow(name); // a failing job rejects here
    expect(await lastRunStore.getAsync(names[0])).toBeTruthy();
  });
});
