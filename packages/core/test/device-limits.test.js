import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createUser } from '../src/auth/users.js';
import { createAdmin } from '../src/admin/index.js';
import { createCli } from '../src/cli/cli.js';
import { registerDeviceCommands } from '../src/cli/commands/devices.js';
import { createDeviceTokens, ensureDeviceTokenTablesAsync } from '../src/device-tokens/index.js';
import { query } from '../src/audit/index.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

function setup() {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  createUser(db, { username: 'root', passwordHash: 'h', role: 'admin' });
  createUser(db, { username: 'ann', passwordHash: 'h', role: 'operator' });
  let t = 50_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const dt = createDeviceTokens({ db, now: clock.now });
  return { db, dt, clock };
}

describe('device limits (F6)', () => {
  it('a frozen device is refused, keeps its record, and works again after unfreeze', async () => {
    const { db, dt } = setup();
    const { token, id } = await dt.issueToken({ userId: 2, name: 'Phone' });
    expect(await dt.freeze(id, { actor: 'root' })).toBe(true);
    expect(await dt.freeze(id)).toBe(false); // already frozen
    expect(await dt.verifyToken(token)).toBeNull();
    expect((await dt.checkToken(token)).state).toBe('frozen');
    expect((await dt.listTokens(2))[0]).toMatchObject({ id, frozen: true, revoked: false });
    expect((await dt.listAll()).rows[0].status).toBe('frozen');
    expect(await dt.unfreeze(id, { actor: 'root' })).toBe(true);
    expect(await dt.unfreeze(id)).toBe(false);
    expect(await dt.verifyToken(token)).not.toBeNull();
    expect(query(db, { action: 'device.token.freeze' })).toHaveLength(1);
    expect(query(db, { action: 'device.token.unfreeze' })).toHaveLength(1);
  });

  it('a revoked device cannot be frozen, and a revoked one looks like an unknown one', async () => {
    const { dt } = setup();
    const { token, id } = await dt.issueToken({ userId: 2 });
    await dt.revoke({ id });
    expect(await dt.freeze(id)).toBe(false);
    expect((await dt.checkToken(token)).state).toBe('invalid');
  });

  it('a quota stops the device once it is used up; raising or resetting it lets it work again', async () => {
    const { db, dt } = setup();
    const { token, id } = await dt.issueToken({ userId: 2, quotaBytes: 1000 });
    await dt.recordUsage(id, 600);
    expect(await dt.verifyToken(token)).not.toBeNull();
    await dt.recordUsage(id, 400);
    expect((await dt.checkToken(token)).state).toBe('quota');
    expect((await dt.listAll()).rows[0]).toMatchObject({ status: 'over_quota', usedBytes: 1000, quotaBytes: 1000 });
    expect(await dt.setLimits(id, { quotaBytes: 5000, actor: 'root' })).toBe(true);
    expect(await dt.verifyToken(token)).not.toBeNull();
    await dt.recordUsage(id, 4000);
    expect(await dt.verifyToken(token)).toBeNull();
    await dt.setLimits(id, { resetUsage: true });
    expect(await dt.verifyToken(token)).not.toBeNull();
    await dt.recordUsage(id, 9999);
    await dt.setLimits(id, { quotaBytes: null }); // no quota any more
    expect(await dt.verifyToken(token)).not.toBeNull();
    expect(query(db, { action: 'device.token.limits' }).length).toBeGreaterThanOrEqual(3);
  });

  it('refuses a nonsense quota and ignores nonsense usage', async () => {
    const { dt } = setup();
    await expect(dt.issueToken({ userId: 2, quotaBytes: 0 })).rejects.toThrow(TypeError);
    await expect(dt.issueToken({ userId: 2, quotaBytes: -5 })).rejects.toThrow(TypeError);
    const { id } = await dt.issueToken({ userId: 2 });
    await dt.recordUsage(id, -10); await dt.recordUsage(id, NaN); await dt.recordUsage(id, 0);
    expect((await dt.listAll()).rows[0].usedBytes).toBe(0);
    await expect(dt.setLimits(id, { quotaBytes: 'abc' })).rejects.toThrow(TypeError);
    await expect(dt.setLimits(id, { extendMs: 'abc' })).rejects.toThrow(TypeError);
  });

  it('extends the lifetime from the current end (or from now when it has ended soonest), and answers false for an unknown or revoked device', async () => {
    const { dt, clock } = setup();
    const { token, id } = await dt.issueToken({ userId: 2, ttlMs: 10_000 });
    const before = (await dt.listAll()).rows[0].expiresAt;
    await dt.setLimits(id, { extendMs: 5000 });
    expect((await dt.listAll()).rows[0].expiresAt).toBe(before + 5000);
    clock.advance(15_001); // 15_000 ms after issue: the end (+15_000) has just passed
    expect(await dt.verifyToken(token)).toBeNull();
    await dt.setLimits(id, { extendMs: 1000 });
    expect((await dt.listAll()).rows[0].expiresAt).toBe(clock.now() + 1000); // from now, not from the old end
    expect(await dt.setLimits(9999, { extendMs: 1 })).toBe(false);
    await dt.revoke({ id });
    expect(await dt.setLimits(id, { extendMs: 1 })).toBe(false);
  });

  it('adds the new columns to a table made by an older version without losing its rows', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    ensureAuthTables(db);
    db.exec('DROP TABLE IF EXISTS device_tokens');
    db.exec(`CREATE TABLE device_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, name TEXT, platform TEXT, method TEXT NOT NULL, first_ip TEXT, user_agent TEXT, created_at INTEGER NOT NULL, last_used_at INTEGER, expires_at INTEGER NOT NULL, revoked_at INTEGER)`);
    db.run("INSERT INTO device_tokens (user_id, token_hash, method, created_at, expires_at) VALUES (1, 'h', 'password', 1, 99999999999999)");
    await ensureDeviceTokenTablesAsync(db);
    await ensureDeviceTokenTablesAsync(db); // twice: safe
    expect(db.get('SELECT used_bytes, quota_bytes, frozen_at FROM device_tokens')).toEqual({ used_bytes: 0, quota_bytes: null, frozen_at: null });
  });
});

describe('bearerAuth with limits', () => {
  async function app(dt, db) {
    const a = express();
    a.use(dt.bearerAuth({ loadUser: (id) => db.get('SELECT id, username FROM users WHERE id = ?', [id]) ?? null }));
    a.get('/data', (req, res) => { res.set('content-length', '500'); res.end('x'.repeat(500)); });
    const s = await new Promise((r) => { const x = a.listen(0, '127.0.0.1', () => r(x)); });
    servers.push(s);
    return `http://127.0.0.1:${s.address().port}/data`;
  }
  const waitFor = async (fn) => { for (let i = 0; i < 50; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };

  it('answers 403 DEVICE_FROZEN and QUOTA_EXCEEDED, counts the traffic, and still says 401 for a wrong token', async () => {
    const { db, dt } = setup();
    const url = await app(dt, db);
    const { token, id } = await dt.issueToken({ userId: 2, quotaBytes: 900 });
    const h = { authorization: `Bearer ${token}` };
    expect((await fetch(url, { headers: h })).status).toBe(200);
    expect(await waitFor(async () => (await dt.listAll()).rows[0].usedBytes === 500)).toBe(true);
    expect((await fetch(url, { headers: h })).status).toBe(200); // 500 < 900: still allowed, now 1000
    expect(await waitFor(async () => (await dt.listAll()).rows[0].usedBytes === 1000)).toBe(true);
    const over = await fetch(url, { headers: h });
    expect(over.status).toBe(403);
    expect(await over.json()).toEqual({ error: 'QUOTA_EXCEEDED' });
    await dt.setLimits(id, { quotaBytes: null });
    await dt.freeze(id);
    const frozen = await fetch(url, { headers: h });
    expect(frozen.status).toBe(403);
    expect(await frozen.json()).toEqual({ error: 'DEVICE_FROZEN' });
    expect((await fetch(url, { headers: { authorization: 'Bearer dft_' + 'c'.repeat(43) } })).status).toBe(401);
  });
});

describe('admin and console parity', () => {
  const admin = { id: 1, username: 'root', permissions: ['admin.access'] };
  function call(chain, req) {
    return new Promise((resolve) => {
      req.on ??= function () { return this; };
      req.get ??= (h) => (h.toLowerCase() === 'host' ? 'srv.example:9002' : undefined);
      req.protocol ??= 'https'; req.query ??= {};
      const res = { code: 200, body: '', headers: {}, locals: {}, set(k, v) { this.headers[k] = v; return this; }, type() { return this; }, status(c) { this.code = c; return this; } };
      res.send = (b) => { res.body = b; resolve(res); return res; };
      res.end = () => resolve(res);
      res.redirect = (c, loc) => { res.location = loc; resolve(res); return res; };
      let i = 0;
      const next = () => { const h = chain[i++]; if (h) Promise.resolve(h(req, res, next)).catch((e) => { res.body = String(e?.stack ?? e); resolve(res); }); };
      next();
    });
  }
  function build() {
    const { db, dt } = setup();
    const routes = {};
    const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
    createAdmin({ db, devices: dt }).mount(app, { requireAuth: () => (r, s, n) => n(), requirePermission: () => (r, s, n) => n() });
    return { db, dt, routes };
  }

  it('the admin page shows traffic and state, and freezes, unfreezes and changes limits', async () => {
    const { dt, routes } = build();
    const { token, id } = await dt.issueToken({ userId: 2, name: 'Ann phone', quotaBytes: 2 * 1073741824 });
    await dt.recordUsage(id, 1048576);
    let list = await call(routes['GET /admin/devices'], { user: admin });
    expect(list.body).toContain('1.0 МБ / 2.0 ГБ');
    expect(list.body).toContain(`/admin/devices/${id}/freeze`);
    expect((await call(routes['POST /admin/devices/:id/freeze'], { user: admin, params: { id: String(id) } })).location).toBe('/admin/devices?msg=ok');
    expect(await dt.verifyToken(token)).toBeNull();
    list = await call(routes['GET /admin/devices'], { user: admin });
    expect(list.body).toContain(`/admin/devices/${id}/unfreeze`);
    expect((await call(routes['POST /admin/devices/:id/unfreeze'], { user: admin, params: { id: String(id) } })).location).toBe('/admin/devices?msg=ok');
    const lim = await call(routes['POST /admin/devices/:id/limits'], { user: admin, params: { id: String(id) }, body: { days: '30', quotaGb: '', reset: '1' } });
    expect(lim.location).toBe('/admin/devices?msg=ok');
    const row = (await dt.listAll()).rows[0];
    expect(row).toMatchObject({ quotaBytes: null, usedBytes: 0 });
    for (const body of [{ days: '0' }, { days: 'x' }, { quotaGb: '-1' }, { quotaGb: 'abc' }]) {
      expect((await call(routes['POST /admin/devices/:id/limits'], { user: admin, params: { id: String(id) }, body })).location).toBe('/admin/devices?msg=bad');
    }
    expect((await call(routes['POST /admin/devices/:id/freeze'], { user: admin, params: { id: '999' } })).location).toBe('/admin/devices?msg=bad&e=NOT_FOUND');
  });

  it('the console has the same three commands', async () => {
    const { dt } = setup();
    const { id, token } = await dt.issueToken({ userId: 2 });
    const cli = createCli({ name: 'app' }); registerDeviceCommands(cli, { devices: dt });
    const run = async (argv) => { const l = console.log; const e = console.error; const o = []; console.log = (...a) => o.push(a.join(' ')); console.error = (...a) => o.push(a.join(' ')); try { return { code: await cli.run(argv), out: o.join('\n') }; } finally { console.log = l; console.error = e; } };
    expect((await run(['devices', 'freeze', String(id)])).code).toBe(0);
    expect(await dt.verifyToken(token)).toBeNull();
    expect((await run(['devices', 'freeze', String(id)])).code).not.toBe(0);
    expect((await run(['devices', 'unfreeze', String(id)])).code).toBe(0);
    expect((await run(['devices', 'limits', String(id), '--extend-days', '30', '--quota-gb', '1.5'])).code).toBe(0);
    expect((await dt.listAll()).rows[0].quotaBytes).toBe(Math.round(1.5 * 1073741824));
    expect((await run(['devices', 'limits', String(id), '--quota-gb', 'none', '--reset-usage'])).code).toBe(0);
    expect((await dt.listAll()).rows[0].quotaBytes).toBeNull();
    expect((await run(['devices', 'limits', String(id), '--quota-gb', 'abc'])).code).not.toBe(0);
    expect((await run(['devices', 'freeze', 'x'])).code).not.toBe(0);
    expect((await run(['devices', 'list'])).out).toContain('MB');
  });
});
