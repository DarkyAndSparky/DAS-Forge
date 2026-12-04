import { describe, it, expect, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, unlinkSync, copyFileSync, statSync, renameSync, createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSqliteAdapter } from '../src/database/index.js';
import { log } from '../src/audit/log.js';
import { createAuditOffsite, isSegmentName } from '../src/audit/offsite.js';
import { createRemoteTarget } from '../src/scheduler/backup-remote.js';
import { registerStandardJobs } from '../src/scheduler/standard-jobs.js';

const KEY = 'a-long-passphrase-for-the-test';
const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'das-off-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

const mount = (id, dir) => ({ id, type: 'mount', path: dir, config: { allowSameDevice: true } });
const rows = (db, n, from = 0) => { for (let i = 0; i < n; i += 1) log(db, { actor: 'ann', action: `test.event.${from + i}` }); };
const make = (over = {}) => {
  const db = createSqliteAdapter({ file: ':memory:' });
  const a = tmp(); const b = tmp();
  const o = createAuditOffsite({ db, destinations: [mount('a', a), mount('b', b)], targetIds: ['a', 'b'], createTarget: createRemoteTarget, encryptionKey: KEY, ...over });
  return { db, a, b, o };
};
const files = (dir) => readdirSync(path.join(dir, 'audit')).sort();

describe('audit trail off the host', () => {
  it('copies new rows as encrypted, checksummed segments and verifies them', async () => {
    const { db, a, b, o } = make();
    rows(db, 5);
    const res = await o.run();
    expect(res.map((r) => [r.id, r.ok, r.rows])).toEqual([['a', true, 5], ['b', true, 5]]);
    const names = files(a);
    expect(names.filter(isSegmentName).length).toBe(2);
    expect(names.some((n) => n.endsWith('.ndjson.gz.enc'))).toBe(true);
    expect(readFileSync(path.join(a, 'audit', names[0])).includes('test.event')).toBe(false); // sealed, not readable
    expect((await o.verify()).ok).toBe(true);
    expect((await o.status()).targets.map((t) => t.behind)).toEqual([0, 0]);
    expect(files(b).length).toBe(2);
  });

  it('sends only what is new on the next run, and the segments continue each other', async () => {
    const { db, a, o } = make();
    rows(db, 3);
    await o.run();
    expect((await o.run()).every((r) => r.rows === 0)).toBe(true);
    rows(db, 4, 3);
    const res = await o.run();
    expect(res[0].rows).toBe(4);
    expect(files(a).filter((n) => !n.endsWith('.sha256')).length).toBe(2);
    const v = await o.verify();
    expect(v.ok).toBe(true);
    expect(v.targets[0]).toMatchObject({ segments: 2, rows: 7 });
  });

  it('splits a long backlog into segments of at most maxRowsPerSegment', async () => {
    const { db, a, o } = make({ maxRowsPerSegment: 100 });
    rows(db, 250);
    await o.run();
    expect(files(a).filter((n) => !n.endsWith('.sha256')).length).toBe(3);
    expect((await o.verify()).targets[0].rows).toBe(250);
  });

  it('notices a segment that was removed from a target', async () => {
    const { db, a, o } = make({ maxRowsPerSegment: 100 });
    rows(db, 250);
    await o.run();
    const middle = files(a).filter((n) => !n.endsWith('.sha256'))[1];
    unlinkSync(path.join(a, 'audit', middle)); unlinkSync(path.join(a, 'audit', `${middle}.sha256`));
    const v = await o.verify({ only: 'a' });
    expect(v.ok).toBe(false);
    expect(v.targets[0].problems.join(' ')).toMatch(/does not continue|ids jump/);
  });

  it('notices a changed file', async () => {
    const { db, a, o } = make();
    rows(db, 3);
    await o.run();
    const f = path.join(a, 'audit', files(a).find((n) => n.endsWith('.enc')));
    const raw = readFileSync(f); raw[raw.length - 20] ^= 0xff; writeFileSync(f, raw);
    const v = await o.verify({ only: 'a' });
    expect(v.ok).toBe(false);
    expect(v.targets[0].problems.join(' ')).toMatch(/checksum does not match/);
  });

  it('will not send the audit trail unencrypted unless told to', async () => {
    const { db, a, o } = make({ encryptionKey: null });
    rows(db, 2);
    const res = await o.run();
    expect(res.every((r) => !r.ok && /unencrypted/.test(r.error))).toBe(true);
    expect(() => readdirSync(path.join(a, 'audit'))).toThrow();
    const plain = make({ encryptionKey: null, allowUnencrypted: true });
    rows(plain.db, 2);
    expect((await plain.o.run()).every((r) => r.ok)).toBe(true);
    expect((await plain.o.verify()).ok).toBe(true);
  });

  it('a target that is down does not stop the others, and catches up later', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    const good = tmp(); const later = path.join(tmp(), 'not-mounted-yet');
    const o = createAuditOffsite({ db, destinations: [mount('good', good), mount('later', later)], targetIds: ['good', 'later'], createTarget: createRemoteTarget, encryptionKey: KEY });
    rows(db, 3);
    const first = await o.run();
    expect(first.find((r) => r.id === 'good').ok).toBe(true);
    const bad = first.find((r) => r.id === 'later');
    expect(bad.ok).toBe(false);
    expect((await o.status()).targets.find((t) => t.id === 'later')).toMatchObject({ behind: 3 });
    expect((await o.status()).targets.find((t) => t.id === 'later').lastError).toMatch(/does not exist/);
    mkdirSync(later);
    expect((await o.run()).find((r) => r.id === 'later')).toMatchObject({ ok: true, rows: 3 });
    expect((await o.status()).targets.every((t) => t.behind === 0 && !t.lastError)).toBe(true);
  });

  it('coveredUpTo says whether every target has the rows that are about to be deleted', async () => {
    const { db, o } = make();
    rows(db, 3);
    const future = new Date(Date.now() + 60_000).toISOString();
    expect((await o.coveredUpTo(future)).ok).toBe(false);
    await o.run();
    expect((await o.coveredUpTo(future)).ok).toBe(true);
    rows(db, 1, 3);
    expect((await o.coveredUpTo(future)).behind).toEqual(['a', 'b']);
  });

  it('an unknown target id is reported, never ignored', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    const o = createAuditOffsite({ db, destinations: [], targetIds: ['ghost'], createTarget: createRemoteTarget, encryptionKey: KEY });
    rows(db, 1);
    expect((await o.run())[0]).toMatchObject({ id: 'ghost', ok: false });
    expect((await o.coveredUpTo(new Date(Date.now() + 1000).toISOString())).ok).toBe(false);
  });
});

describe('audit-gc and the mandatory off-site copy', () => {
  it('deletes nothing that has not left the host', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    const jobs = new Map();
    const scheduler = { registerJob: (name, cron, fn) => jobs.set(name, { cron, fn }) };
    db.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT)');
    rows(db, 2);
    const real = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(real + 40 * 86_400_000); // the rows are now 40 days old
    const calls = [];
    const fake = { run: async () => { calls.push('run'); return []; }, coveredUpTo: async () => ({ ok: false, needed: 2, behind: ['a'] }) };
    const warnings = [];
    const names = registerStandardJobs(scheduler, { db, logger: { warn: (m) => warnings.push(m), info() {} }, auditRetentionDays: 30, auditOffsite: fake, auditOffsiteRequired: true, passwordResets: false });
    expect(names).toContain('audit-offsite');
    await jobs.get('audit-gc').fn();
    expect(db.get('SELECT COUNT(*) AS n FROM audit_log').n).toBeGreaterThanOrEqual(2);
    expect(warnings.join(' ')).toMatch(/skipped/);
    // once covered, the rows go
    fake.coveredUpTo = async () => ({ ok: true, needed: 2, behind: [] });
    await jobs.get('audit-gc').fn();
    expect(db.get(`SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'test.event.%'`).n).toBe(0);
    vi.restoreAllMocks();
  });
});

// ---------------------------------------------------------------- the same over SFTP (a stand-in for the ssh2 module)
const FP = `SHA256:${Buffer.alloc(32, 7).toString('base64')}`;
function fakeSsh2(root) {
  const real = (p) => path.join(root, p.replace(/^\/+/, ''));
  class Client extends EventEmitter {
    connect(o) { setImmediate(() => (o.hostVerifier(Buffer.alloc(32, 7).toString('hex')) ? this.emit('ready') : this.emit('error', new Error('host key')))); }
    sftp(cb) {
      const w = (fn) => (...a) => { const c = a.pop(); try { fn(...a, c); } catch (e) { c(e); } };
      cb(null, {
        stat: w((p, c) => { const st = statSync(real(p)); c(null, { size: st.size, isDirectory: () => st.isDirectory() }); }),
        mkdir: w((p, _o, c) => { mkdirSync(real(p)); c(null); }),
        fastPut: w((l, r, _o, c) => { copyFileSync(l, real(r)); c(null); }),
        fastGet: w((r, l, _o, c) => { copyFileSync(real(r), l); c(null); }),
        rename: w((x, y, c) => { renameSync(real(x), real(y)); c(null); }),
        unlink: w((p, c) => { unlinkSync(real(p)); c(null); }),
        readdir: w((p, c) => c(null, readdirSync(real(p)).map((n) => ({ filename: n, attrs: { size: statSync(path.join(real(p), n)).size, mtime: 0 } })))),
        createReadStream: (p) => createReadStream(real(p)),
      });
    }
    end() {}
  }
  return { Client };
}

describe('audit trail over SFTP', () => {
  it('creates its own folder next to the backups, copies, and reads back for verification', async () => {
    const root = tmp(); mkdirSync(path.join(root, 'backups'));
    const dest = { id: 'sftp1', type: 'sftp', config: { host: 'h.example', username: 'u', hostKeySha256: FP, remotePath: '/backups', password: 'env:P' } };
    const db = createSqliteAdapter({ file: ':memory:' });
    const o = createAuditOffsite({ db, destinations: [dest], targetIds: ['sftp1'], encryptionKey: KEY, createTarget: (d, opts) => createRemoteTarget(d, { ...opts, ssh2: fakeSsh2(root), env: { P: 'x' } }) });
    rows(db, 6);
    expect((await o.run())[0]).toMatchObject({ ok: true, rows: 6 });
    expect(readdirSync(path.join(root, 'backups', 'audit')).filter((n) => n.endsWith('.enc')).length).toBe(1);
    expect(readdirSync(path.join(root, 'backups')).filter((n) => n.startsWith('backup-'))).toEqual([]); // backups are not touched
    expect((await o.verify()).ok).toBe(true);
  });
});
