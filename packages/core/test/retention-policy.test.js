import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { parseRetentionPolicy, selectExpiredByPolicy, RetentionPolicyError } from '../src/scheduler/retention-policy.js';
import { ApplicationConfigSchema } from '../src/config/schema.js';
import { createBackupJob } from '../src/scheduler/backup-job.js';
import { createSqliteAdapter } from '../src/database/index.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 12);
const at = (daysAgo) => ({ time: NOW - daysAgo * DAY, name: `d${daysAgo}` });
const names = (list) => list.map((f) => f.name).sort();

describe('parseRetentionPolicy', () => {
  it('reads Duplicati-style rules, shortest span first, U meaning for ever', () => {
    const p = parseRetentionPolicy('12M:1M, 1W:1D,4W:1W');
    expect(p.map((r) => r.text)).toEqual(['1W:1D', '4W:1W', '12M:1M']);
    expect(p[0]).toMatchObject({ withinMs: 7 * DAY, everyMs: DAY });
    expect(parseRetentionPolicy('1M:1D,U:1M')[1].withinMs).toBe(Infinity);
  });

  it('refuses nonsense with a message that says what is wrong', () => {
    for (const bad of ['', 'abc', '1W', '1W:0D', '1D:1W', '1W:1D,1W:2D', '1W:1W,4W:1D', 'U:1D,U:1W', '1X:1D']) expect(() => parseRetentionPolicy(bad), bad).toThrow(RetentionPolicyError);
  });
});

describe('selectExpiredByPolicy', () => {
  const policy = parseRetentionPolicy('7D:1D,28D:7D,365D:30D');

  it('keeps a copy for each of the last days and removes what is older than every window', () => {
    const files = [0, 1, 2, 3, 6, 8, 9, 10, 15, 16, 22, 40, 41, 100, 400].map(at);
    const gone = names(selectExpiredByPolicy(files, policy, { minKeep: 1, now: NOW }));
    expect(gone).toContain('d400'); // beyond a year
    for (const kept of ['d0', 'd1', 'd2', 'd3', 'd6']) expect(gone).not.toContain(kept); // a different day each
    expect(gone.length).toBeGreaterThan(3); // the weeks 8-28 and months 29-365 are thinned
  });

  it('never removes the newest minKeep copies, even older than every window', () => {
    const files = [500, 600, 700].map(at);
    expect(selectExpiredByPolicy(files, policy, { minKeep: 3, now: NOW })).toEqual([]);
    expect(names(selectExpiredByPolicy(files, policy, { minKeep: 1, now: NOW }))).toEqual(['d600', 'd700']);
  });

  it('is stable: the copy that was kept is the one kept next time too (the oldest of a slot)', () => {
    const base = [20, 21, 22, 23].map(at); // one week slot at 20-23 days
    const first = selectExpiredByPolicy(base, policy, { minKeep: 0, now: NOW });
    const left = base.filter((f) => !first.includes(f));
    expect(left.length).toBe(1);
    expect(selectExpiredByPolicy(left, policy, { minKeep: 0, now: NOW })).toEqual([]);
    const later = selectExpiredByPolicy([...left, at(19.5)], policy, { minKeep: 0, now: NOW });
    expect(later.every((f) => f.name !== left[0].name)).toBe(true);
  });

  it('U keeps a density for ever', () => {
    const forever = parseRetentionPolicy('7D:1D,U:30D');
    const files = [3000, 3001, 3002].map(at);
    expect(selectExpiredByPolicy(files, forever, { minKeep: 0, now: NOW }).length).toBe(2); // one per 30-day slot, none dropped by age
  });
});

describe('the config and the job', () => {
  it('the configuration accepts a good policy and rejects a bad one with the reason', () => {
    const ok = ApplicationConfigSchema.safeParse({ appName: 'T', auth: { sessionSecret: 'x'.repeat(40) }, backup: { retention: '1W:1D,4W:1W' } });
    expect(ok.success).toBe(true);
    const bad = ApplicationConfigSchema.safeParse({ appName: 'T', auth: { sessionSecret: 'x'.repeat(40) }, backup: { retention: '1W' } });
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error.issues)).toContain('span:interval');
  });

  let dir;
  beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'das-ret-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it('a bad text fails when the job is built, not at the first night', () => {
    expect(() => createBackupJob({ db: {}, destinations: [], retentionDays: 30, retention: 'nonsense' })).toThrow(RetentionPolicyError);
  });

  it('prunes a local folder by the policy (backup-<ts>.zip names carry the time)', async () => {
    const stamp = (daysAgo) => `backup-${new Date(Date.now() - daysAgo * DAY).toISOString().replace(/[:.]/g, '-')}.zip`;
    for (const d of [2, 3, 40, 41, 800]) writeFileSync(path.join(dir, stamp(d)), 'x');
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE t (x INTEGER)');
    const job = createBackupJob({ db, destinations: [{ type: 'local', path: dir }], retentionDays: 30, minKeep: 1, retention: '7D:1D,90D:30D' });
    await job();
    const left = readdirSync(dir).filter((f) => f.startsWith('backup-'));
    const year = (d) => new Date(Date.now() - d * DAY).toISOString().slice(0, 10);
    expect(left.some((f) => f.includes(year(800)))).toBe(false); // older than every window: gone
    expect(left.some((f) => f.includes(year(2)))).toBe(true);
    expect(left.some((f) => f.includes(year(3)))).toBe(true); // a different day, inside the week
    expect(left.filter((f) => f.includes(year(40)) || f.includes(year(41))).length).toBe(1); // one per 30-day slot
    db.close?.();
  });
});
