import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createAdmin } from '../src/admin/index.js';
import { query } from '../src/audit/index.js';
import { createProtectionAdmin } from '../src/security/protection.js';
import { createSupervisor } from '../src/ops/supervisor.js';
import { generateKeys, signManifest } from '../src/security/allowlist.js';
import { signIntegrity, collectFiles } from '../src/security/integrity.js';

function build(protection) {
  const db = createSqliteAdapter({ file: ':memory:' }); ensureAuthTables(db);
  const routes = {}; const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
  createAdmin({ db, protection }).mount(app, { requireAuth: () => (req, res, next) => (req.user ? next() : res.status(401).end()), requirePermission: () => (req, res, next) => next() });
  return { db, routes };
}
function call(chain, req) {
  return new Promise((resolve) => {
    req.on ??= function (ev, cb) { if (ev === 'end') cb(); return this; };
    const res = { code: 200, body: '', locals: {}, set() { return this; }, type() { return this; }, status(c) { this.code = c; return this; } };
    res.end = () => { resolve(res); return res; }; res.send = (b) => { res.body = b; resolve(res); return res; };
    res.redirect = (c, loc) => { res.code = c; res.location = loc; resolve(res); return res; };
    let i = 0; const next = () => { const h = chain[i++]; if (h) Promise.resolve(h(req, res, next)).catch((e) => { res.body = String(e); resolve(res); }); };
    next();
  });
}
const admin = { id: 1, username: 'root', permissions: ['admin.access'] };
const okCheck = { configuredMode: 'enforce', mode: 'enforce', ok: true, problems: [], signedAt: '2026-11-30T10:00:00.000Z', keyId: 'abc123', total: 3 };

describe('Installation protection page', () => {
  it('shows allow-list and integrity, escapes problems, explains the supervisor is off', async () => {
    const { routes } = build({ allowlist: () => ({ ...okCheck, ok: false, problems: ['module "<b>x</b>" is enabled'] }), integrity: () => okCheck, supervisor: null });
    const r = await call(routes['GET /admin/protection'], { user: admin, query: { lang: 'en' } });
    expect(r.body).toContain('Installation protection'); expect(r.body).toContain('module &quot;&lt;b&gt;x&lt;/b&gt;&quot; is enabled'); expect(r.body).not.toContain('<b>x</b>');
    expect(r.body).toContain('The files match the signed list.'); expect(r.body).toContain('not run under the supervisor');
    expect(r.body).not.toContain('action="/admin/protection/restart"');
  });
  it('restart goes to the supervisor and is audited; stop needs the confirmation box', async () => {
    const sent = []; const sup = { status: async () => ({ webStop: true, state: 'running', pid: 42, uptimeMs: 5000, restarts: 1, health: { ok: true, at: 'x', failures: 0 }, lastExit: null }), command: async (c) => { sent.push(c); } };
    const { db, routes } = build({ allowlist: () => okCheck, integrity: () => okCheck, supervisor: sup });
    const page = await call(routes['GET /admin/protection'], { user: admin, query: { lang: 'en' } });
    expect(page.body).toContain('action="/admin/protection/restart"'); expect(page.body).toContain('running');
    let r = await call(routes['POST /admin/protection/restart'], { user: admin, query: { lang: 'en' }, body: {} });
    expect(sent).toEqual(['restart']); expect(r.body).toContain('restarting'); expect(query(db, { action: 'admin.supervisor.restart' })).toHaveLength(1);
    r = await call(routes['POST /admin/protection/stop'], { user: admin, query: { lang: 'en' }, body: {} });
    expect(sent).toEqual(['restart']); expect(r.body).toContain('Tick the confirmation box'); expect(query(db, { action: 'admin.supervisor.stop' })).toHaveLength(0);
    await call(routes['POST /admin/protection/stop'], { user: admin, query: { lang: 'en' }, body: { confirm: 'yes' } });
    expect(sent).toEqual(['restart', 'stop']); expect(query(db, { action: 'admin.supervisor.stop' })).toHaveLength(1);
  });
  it('with web stop switched off the page offers restart only', async () => {
    const sup = { status: async () => ({ webStop: false, state: 'running', pid: 1, uptimeMs: 1, restarts: 0, health: {}, lastExit: null }), command: async () => {} };
    const { routes } = build({ allowlist: () => okCheck, integrity: () => okCheck, supervisor: sup });
    const r = await call(routes['GET /admin/protection'], { user: admin, query: { lang: 'en' } });
    expect(r.body).toContain('action="/admin/protection/restart"'); expect(r.body).not.toContain('action="/admin/protection/stop"'); expect(r.body).toContain('supervisor stop');
  });
  it('a dead supervisor is reported, a failed command is shown, not thrown', async () => {
    const sup = { status: async () => { throw new Error('no'); }, command: async () => { throw new Error('refused'); } };
    const { routes } = build({ allowlist: () => okCheck, integrity: () => okCheck, supervisor: sup });
    expect((await call(routes['GET /admin/protection'], { user: admin, query: { lang: 'en' } })).body).toContain('does not answer');
    expect((await call(routes['POST /admin/protection/restart'], { user: admin, query: { lang: 'en' }, body: {} })).body).toContain('could not be sent');
  });
  it('Russian texts', async () => {
    const { routes } = build({ allowlist: () => okCheck, integrity: () => okCheck, supervisor: null });
    expect((await call(routes['GET /admin/protection'], { user: admin, query: { lang: 'ru' } })).body).toContain('Защита установки');
  });
  it('does not exist without the option', () => { expect(build(null).routes['GET /admin/protection']).toBeUndefined(); });
});

describe('createProtectionAdmin', () => {
  it('real checks and a real supervisor; only restart and stop are allowed', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'pa-')); mkdirSync(path.join(root, 'src'));
    writeFileSync(path.join(root, 'src', 'a.js'), 'x'); const k = generateKeys(); writeFileSync(path.join(root, 'pub.pem'), k.publicPem);
    writeFileSync(path.join(root, 'al.json'), JSON.stringify(signManifest({ modules: [], integrations: [], ldap: [], ldapUnreadable: false }, k.privatePem)));
    writeFileSync(path.join(root, 'ig.json'), JSON.stringify(signIntegrity(collectFiles(root, ['src']), k.privatePem)));
    const appConfig = { modules: [], integrations: { targets: [] }, security: { allowlist: { mode: 'enforce', file: 'al.json', publicKey: 'pub.pem' }, integrity: { mode: 'off', file: 'ig.json', include: ['src'] } } };
    const script = path.join(root, 'app.js'); writeFileSync(script, 'setInterval(()=>{},1000);');
    const sup = createSupervisor({ command: [process.execPath, script], dir: path.join(root, 'sv'), stopTimeoutMs: 500 });
    await sup.run();
    try {
      const pa = createProtectionAdmin({ appConfig, rootDir: root, supervisorDir: path.join(root, 'sv') });
      expect(pa.allowlist()).toMatchObject({ ok: true, configuredMode: 'enforce' });
      expect(pa.integrity()).toMatchObject({ ok: true, configuredMode: 'off' }); // off: a one-off comparison still runs
      expect((await pa.supervisor.status()).pid).toBeGreaterThan(0);
      expect(() => pa.supervisor.command('start')).toThrow(/only restart and stop/);
      expect(createProtectionAdmin({ appConfig, rootDir: root, env: {} }).supervisor).toBe(null);
    } finally { await sup.shutdown(); }
  });
});
