import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSqliteAdapter } from '../src/database/index.js';
import { createBackupJob, createBackupVerifyJob } from '../src/scheduler/index.js';
import { pickSamples } from '../src/scheduler/backup-verify-job.js';
import { registerBackupVerifyJob } from '../src/scheduler/index.js';
import { ensureAuditTable, query } from '../src/audit/index.js';
import { BackupConfigSchema } from '../src/config/schema.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bkvr-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failure = async (p) => { try { await p; } catch (e) { return e; } return null; };
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('das-verify-remote-'));

/** Three real backups in a folder, served through a stand-in remote target (list + fetch). */
async function setup() {
  const root = tmp(); const dir = path.join(root, 'bk');
  const db = createSqliteAdapter({ file: path.join(root, 'app.db') });
  db.exec('CREATE TABLE t (x)'); db.run('INSERT INTO t (x) VALUES (1)');
  const run = createBackupJob({ db, destinations: [{ id: 'l', type: 'local', path: dir }], retentionDays: 30 });
  for (let i = 0; i < 3; i += 1) { await run(); await wait(15); }
  const calls = { closed: 0, fetched: [] };
  const target = {
    async list() { return fs.readdirSync(dir).map((name) => ({ name, size: fs.statSync(path.join(dir, name)).size })); },
    async fetch(name, local) { calls.fetched.push(name); fs.copyFileSync(path.join(dir, name), local); },
    async close() { calls.closed += 1; },
  };
  const verify = (extra = {}) => createBackupVerifyJob({ destinations: [{ id: 'cloud', type: 's3' }], createAdapterFn: createSqliteAdapter, createTargetFn: () => target, ...extra });
  return { dir, calls, target, verify };
}

describe('remote verification', () => {
  it('downloads the newest copy and one older one, verifies both and cleans up', async () => {
    const s = await setup(); const seen = [];
    const res = await s.verify({ onResult: (r) => seen.push(r) })();
    expect(res).toHaveLength(2);
    expect(res.map((r) => r.sample)).toEqual(['newest', 'older']);
    expect(res.every((r) => r.ok)).toBe(true);
    const names = fs.readdirSync(s.dir).sort();
    expect(s.calls.fetched[0]).toBe(names[names.length - 1]); // the newest one first
    expect(seen).toHaveLength(2);
    expect(s.calls.closed).toBe(1);
    expect(leftovers()).toHaveLength(0);
  });

  it('keeps to the download budget: an older copy is skipped, a newest one that does not fit is a failure', async () => {
    const s = await setup();
    const size = fs.statSync(path.join(s.dir, fs.readdirSync(s.dir)[0])).size;
    const res = await s.verify({ maxFetchBytes: size + 10 })();
    expect(res[1]).toMatchObject({ ok: true, skipped: true });
    expect(s.calls.fetched).toHaveLength(1);
    const err = await failure(s.verify({ maxFetchBytes: 10 })());
    expect(err.message).toMatch(/larger than the download budget/);
    expect(err.results[0].ok).toBe(false);
  });

  it('raises an alarm for a damaged remote copy, an empty target and an unreachable target', async () => {
    const s = await setup();
    const newest = fs.readdirSync(s.dir).sort().pop();
    fs.writeFileSync(path.join(s.dir, newest), 'not a backup');
    const bad = await failure(s.verify({ extraSamples: 0 })());
    expect(bad.results[0]).toMatchObject({ ok: false, file: newest });
    expect(leftovers()).toHaveLength(0);
    const empty = await failure(s.verify({ createTargetFn: () => ({ list: async () => [], close: async () => {} }) })());
    expect(empty.results[0].message).toMatch(/no backup found/);
    const down = await failure(s.verify({ createTargetFn: () => { throw new Error('connection refused'); } })());
    expect(down.results[0].message).toMatch(/not reachable: connection refused/);
  });
});

describe('pickSamples', () => {
  const files = ['e', 'd', 'c', 'b', 'a'].map((name) => ({ name, size: 1 }));
  it('always takes the newest and rotates the older one with the day, without repeating', () => {
    const DAY = 86_400_000;
    const older = [0, 1, 2, 3, 4, 5].map((d) => pickSamples(files, { extra: 1, now: d * DAY })[1].name);
    expect(new Set(older).size).toBeGreaterThan(1);
    expect(pickSamples(files, { extra: 1 })[0]).toMatchObject({ name: 'e', sample: 'newest' });
    expect(new Set(pickSamples(files, { extra: 3, now: 5 * DAY }).map((f) => f.name)).size).toBe(4);
    expect(pickSamples([], {})).toEqual([]);
    expect(pickSamples(files.slice(0, 1), { extra: 2 })).toHaveLength(1);
  });
});

describe('registerBackupVerifyJob', () => {
  const fakeScheduler = () => { const jobs = {}; return { jobs, registerJob: (name, cron, fn) => { jobs[name] = { cron, fn }; } }; };
  it('registers the job with the configured schedule, audits every check and stays off when switched off', async () => {
    const root = tmp(); const dir = path.join(root, 'bk');
    const db = createSqliteAdapter({ file: path.join(root, 'app.db') });
    ensureAuditTable(db);
    db.exec('CREATE TABLE t (x)');
    const destinations = [{ id: 'l', type: 'local', path: dir }];
    await createBackupJob({ db, destinations, retentionDays: 30 })();
    const sch = fakeScheduler();
    const backup = { enabled: true, destinations, verifySchedule: '30 5 * * *' };
    const job = registerBackupVerifyJob(sch, { db, backup, createAdapterFn: createSqliteAdapter });
    expect(sch.jobs['backup-verify'].cron).toBe('30 5 * * *');
    await job();
    await wait(50);
    const rows = query(db, { action: 'system.backup_verify' });
    expect(rows).toHaveLength(1);
    expect(rows[0].result).toBe('success');
    expect(registerBackupVerifyJob(fakeScheduler(), { db, backup: { ...backup, verifySchedule: '' }, createAdapterFn: createSqliteAdapter })).toBeNull();
    expect(registerBackupVerifyJob(fakeScheduler(), { db, backup: { ...backup, enabled: false }, createAdapterFn: createSqliteAdapter })).toBeNull();
  });
  it('has safe defaults in the configuration', () => {
    const c = BackupConfigSchema.parse({});
    expect(c).toMatchObject({ verifySchedule: '30 5 * * *', verifyExtraSamples: 1, verifyMaxFetchMb: 512 });
    expect(BackupConfigSchema.safeParse({ verifyMaxFetchMb: 0 }).success).toBe(false);
  });
});
