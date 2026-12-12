import { describe, it, expect, afterEach } from 'vitest';
import { createSqliteAdapter, asyncDb } from '../src/database/index.js';
import { logAsync, withAudit, queryAsync, ensureAuditTableAsync } from '../src/audit/async.js';
import { categoryOf, setAuditPolicy, setAuditFailureHandler, pendingAuditCount } from '../src/audit/policy.js';
import { eraseUserData } from '../src/privacy/erase.js';

afterEach(() => { setAuditPolicy(); setAuditFailureHandler(null); });

const broken = (db) => db.exec("CREATE TRIGGER audit_down BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'audit down'); END");
const mk = async () => { const db = createSqliteAdapter({ file: ':memory:' }); await ensureAuditTableAsync(db); db.exec('CREATE TABLE roles (u TEXT, r TEXT)'); return db; };

describe('audit categories (B2)', () => {
  it('the default lists', () => {
    expect(categoryOf('admin.user.delete')).toBe('critical');
    expect(categoryOf('privacy.erase')).toBe('critical');
    expect(categoryOf('backup.restore')).toBe('critical');
    expect(categoryOf('auth.login')).toBe('low');
    expect(categoryOf('asset.update')).toBe('normal');
    setAuditPolicy({ critical: ['asset.*'] });
    expect(categoryOf('asset.update')).toBe('critical');
  });

  it('critical: audit unavailable -> the operation is not done', async () => {
    const db = await mk(); const a = asyncDb(db);
    const seen = [];
    setAuditFailureHandler((i) => seen.push(i.category));
    broken(db);
    await expect(withAudit(db, () => a.run("INSERT INTO roles VALUES ('ivan', 'admin')"), { action: 'admin.user.update', entity: 'user', entityId: 1 })).rejects.toThrow(/audit down/);
    expect((await a.get('SELECT COUNT(*) AS n FROM roles')).n).toBe(0);
    expect(seen).toEqual(['critical']);
  });

  it('critical, audit works: both are kept', async () => {
    const db = await mk(); const a = asyncDb(db);
    await withAudit(db, () => a.run("INSERT INTO roles VALUES ('ivan', 'admin')"), { action: 'admin.user.update', entity: 'user', entityId: 1 });
    expect((await a.get('SELECT COUNT(*) AS n FROM roles')).n).toBe(1);
    expect((await queryAsync(db, {})).length).toBe(1);
  });

  it('low: a failure is counted, nothing is thrown, nothing is queued', async () => {
    const db = await mk(); const seen = [];
    setAuditFailureHandler((i) => seen.push(i.category));
    broken(db);
    expect(await logAsync(db, { action: 'auth.login' })).toBeNull();
    expect(seen).toEqual(['low']);
    expect(pendingAuditCount()).toBe(0);
  });

  it('normal: a failure is counted and the entry is written once the audit works again', async () => {
    const db = await mk(); const seen = [];
    setAuditFailureHandler((i) => seen.push(i.category));
    broken(db);
    expect(await logAsync(db, { action: 'asset.update', entity: 'asset', entityId: 5 })).toBeNull();
    expect(seen).toEqual(['normal']);
    expect(pendingAuditCount()).toBe(1);
    db.exec('DROP TRIGGER audit_down');
    await logAsync(db, { action: 'asset.create' });
    expect(pendingAuditCount()).toBe(0);
    expect((await queryAsync(db, {})).map((e) => e.action).sort()).toEqual(['asset.create', 'asset.update']);
  });

  it('a malformed entry is still a TypeError for the caller', async () => {
    const db = await mk();
    await expect(logAsync(db, {})).rejects.toThrow(TypeError);
  });

  it('erase: a failing audit makes the erase partial, not completed', async () => {
    const r = await eraseUserData({
      db: {}, userId: 1,
      findUserByIdFn: () => ({ id: 1, username: 'u' }), anonymizeUserFn: () => true, deleteUserFn: () => true,
      moduleRegistry: { getDataSubjectHandlers: () => [] },
      auditLogFn: async () => { throw new Error('audit down'); },
    });
    expect(r.state).toBe('partial');
    expect(r.missing).toEqual(['audit']);
  });
});

describe('retry queue is per database', () => {
  it('an entry that failed on one database is not written to another', async () => {
    const one = await mk(); const two = await mk();
    broken(one);
    await logAsync(one, { action: 'asset.update' });
    expect(pendingAuditCount()).toBe(1);
    await logAsync(two, { action: 'asset.create' });
    expect((await queryAsync(two, {})).map((e) => e.action)).toEqual(['asset.create']);
  });
});
