import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createSqliteAdapter } from '../src/database/index.js';
import { createBackupJob, verifyBackupFile, restoreBackup } from '../src/scheduler/index.js';

// A driver stand-in: no sync snapshotTo, dialect 'postgres', its own dump + own integrity result.
function fakePg(integrity = true) {
  const calls = [];
  return {
    calls,
    dialect: 'postgres',
    async snapshotToAsync(dest, opts) {
      calls.push(opts);
      writeFileSync(dest, 'PGDMP-fake');
      return { file: dest, integrityOk: integrity };
    },
  };
}

describe('backup for PostgreSQL/MariaDB drivers', () => {
  it('creates a backup through snapshotToAsync({check:true}) without a SQLite check, verifies the archive, refuses automatic restore', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'das-foreign-'));
    try {
      const db = fakePg();
      const job = createBackupJob({ db, destinations: [{ id: 'l', type: 'local', path: dir }], retentionDays: 30 });
      const res = await job();
      const first = Array.isArray(res) ? res[0] : res.results[0];
      expect(first.backupPath).toMatch(/backup-.*\.zip$/);
      expect(db.calls[0]).toEqual({ check: true });

      const v = await verifyBackupFile(createSqliteAdapter, first.backupPath);
      expect(v.ok).toBe(true);
      expect(v.message).toMatch(/PostgreSQL\/MariaDB dump/);

      const r = await restoreBackup({ dbFilePath: path.join(dir, 'live.db'), backupFilePath: first.backupPath, createAdapterFn: createSqliteAdapter });
      expect(r.ok).toBe(false);
      expect(r.steps.at(-1).message).toMatch(/SQLite only/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fails the backup when the driver reports a broken dump', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'das-foreign-'));
    try {
      const job = createBackupJob({ db: fakePg(false), destinations: [{ id: 'l', type: 'local', path: dir }], retentionDays: 30 });
      await expect(job()).rejects.toThrow(/integrity_check failed/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('alerts.watch on an async-only database', () => {
  it('registers the async checks', async () => {
    const { createAlerts } = await import('../src/alerts/index.js');
    const db = createSqliteAdapter({ file: ':memory:' });
    const al = createAlerts({ db });
    const jobs = [];
    al.watch({ registerJob: (n, s, fn) => jobs.push([n, fn]) }, { async: true, auditSchedule: '* * * * *', escalateAfterMs: 1000 });
    expect(jobs.map((j) => j[0])).toEqual(['alerts-audit-chain', 'alerts-purge', 'alerts-escalate']);
    await expect(jobs[1][1]()).resolves.toBeUndefined();
    db.close();
  });
});
