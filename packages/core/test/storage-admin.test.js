import { describe, it, expect, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createAdmin } from '../src/admin/index.js';
import { query } from '../src/audit/index.js';
import { buildStorageRegistry } from '../src/storage/registry.js';
import { testStorageTarget, createStorageAdmin } from '../src/storage/check.js';

const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), 'stor-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

const mount = (id, dir) => ({ id, type: 'mount', path: dir, config: { allowSameDevice: true } });

describe('connection check of a storage place', () => {
  it('connects, writes, lists, reads back and deletes, reporting every step', async () => {
    const dir = tmp();
    const r = await testStorageTarget(mount('m', dir));
    expect(r.ok).toBe(true);
    expect(r.steps.map((s) => s.name)).toEqual(['connect', 'write', 'list', 'read', 'delete']);
    expect(readdirSync(path.join(dir, 'check'))).toEqual([]); // the test file is gone, nothing is left behind
  });
  it('says where it stopped when the share is not there', async () => {
    const r = await testStorageTarget(mount('m', path.join(tmp(), 'missing')));
    expect(r.ok).toBe(false);
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]).toMatchObject({ name: 'connect', ok: false });
    expect(r.steps[0].error).toMatch(/does not exist/);
  });
  it('an unknown id is an answer, not an exception', async () => {
    const reg = buildStorageRegistry({ storage: { targets: [] }, backup: { targets: [] } });
    const r = await createStorageAdmin({ registry: reg }).test('ghost');
    expect(r).toMatchObject({ ok: false });
    expect(r.steps[0].error).toMatch(/no place "ghost"/);
  });
});

// ---- the admin page
const admin = { id: 1, username: 'root', permissions: ['admin.access'] };
function build(storage) {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
  createAdmin({ db, storage }).mount(app, { requireAuth: () => (req, res, next) => (req.user ? next() : res.status(401).end()), requirePermission: () => (req, res, next) => next() });
  return { db, routes };
}
function call(chain, req) {
  return new Promise((resolve) => {
    req.on ??= function (ev, cb) { if (ev === 'end') cb(); return this; };
    const res = { code: 200, body: '', locals: {}, set() { return this; }, type() { return this; }, status(c) { this.code = c; return this; } };
    res.end = () => { resolve(res); return res; };
    res.send = (b) => { res.body = b; resolve(res); return res; };
    res.redirect = (c, loc) => { res.code = c; res.location = loc; resolve(res); return res; };
    let i = 0;
    const next = () => { const h = chain[i++]; if (h) Promise.resolve(h(req, res, next)).catch((e) => { res.body = String(e); resolve(res); }); };
    next();
  });
}

describe('admin "Storage" page', () => {
  const cfg = (dir) => ({
    storage: { targets: [mount('nas', dir), { id: 'usb', type: 'local', path: '/mnt/usb' }] },
    backup: { enabled: true, targets: ['nas', 'usb', 'ghost'] },
    audit: { offsite: { enabled: false, targets: [] }, archiveDir: '' },
    logging: { sinks: [{ type: 'syslog', host: 'log.lan' }] },
  });

  it('shows the flows, the places, who is another host, and configuration problems (text, not colour only)', async () => {
    const dir = tmp();
    const { routes } = build(createStorageAdmin({ registry: () => buildStorageRegistry(cfg(dir)) }));
    const page = await call(routes['GET /admin/storage'], { user: admin, query: { lang: 'en' } });
    expect(page.code).toBe(200);
    expect(page.body).toContain('Where everything goes');
    expect(page.body).toContain('Copy off this host');
    expect(page.body).toContain('another host');
    expect(page.body).toContain(dir);
    expect(page.body).toContain('Configuration problems');
    expect(page.body).toContain('/admin/storage/test');
    expect(page.body).toContain('Copying the audit trail to other hosts is off');
  });

  it('tells which outside programs a place needs and where to get them (rclone, ssh2)', async () => {
    const c = { storage: { targets: [{ id: 'g', type: 'rclone', config: { remote: 'gdrive:x' } }, { id: 'u', type: 'local', path: '/u' }] }, backup: { enabled: true, targets: ['g'] }, audit: {}, logging: { sinks: [] } };
    const { routes } = build(createStorageAdmin({ registry: () => buildStorageRegistry(c) }));
    for (const [lang, word] of [['en', 'installed separately'], ['ru', 'отдельно']]) {
      const page = await call(routes['GET /admin/storage'], { user: admin, query: { lang } });
      expect(page.body).toContain(word);
      expect(page.body).toContain('https://rclone.org/install/');
      expect(page.body).toContain('https://github.com/rclone/rclone');
    }
    const plain = build(createStorageAdmin({ registry: () => buildStorageRegistry({ ...c, storage: { targets: [{ id: 'u', type: 'local', path: '/u' }] }, backup: { enabled: true, targets: ['u'] } }) }));
    expect((await call(plain.routes['GET /admin/storage'], { user: admin, query: { lang: 'en' } })).body).not.toContain('rclone.org');
  });

  it('says plainly when a backup never leaves this host', async () => {
    const only = { storage: { targets: [{ id: 'usb', type: 'local', path: '/mnt/usb' }] }, backup: { enabled: true, targets: ['usb'] }, audit: {}, logging: { sinks: [] } };
    const { routes } = build(createStorageAdmin({ registry: () => buildStorageRegistry(only) }));
    const page = await call(routes['GET /admin/storage'], { user: admin, query: { lang: 'en' } });
    expect(page.body).toContain('no: this host only');
  });

  it('the check button runs the check, shows each step and writes an audit entry', async () => {
    const dir = tmp();
    const { db, routes } = build(createStorageAdmin({ registry: () => buildStorageRegistry(cfg(dir)) }));
    const r = await call(routes['POST /admin/storage/test'], { user: admin, query: { lang: 'en' }, body: { id: 'nas' } });
    expect(r.body).toContain('Check result: nas');
    expect(r.body).toContain('Read back and compare');
    expect(query(db, { action: 'admin.storage.test' })[0]).toBeTruthy();
    const bad = await call(routes['POST /admin/storage/test'], { user: admin, query: { lang: 'en' }, body: { id: 'ghost' } });
    expect(bad.body).toContain('failed');
  });

  it('does not exist without the option', () => {
    const { routes } = build(null);
    expect(routes['GET /admin/storage']).toBeUndefined();
  });
});
