import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createUser } from '../src/auth/users.js';
import { createAdmin } from '../src/admin/index.js';
import { createDeviceTokens } from '../src/device-tokens/index.js';
import { query } from '../src/audit/index.js';

const admin = { id: 1, username: 'root', permissions: ['admin.access'] };
function call(chain, req) {
  return new Promise((resolve) => {
    req.on ??= function () { return this; };
    req.get ??= (h) => (h.toLowerCase() === 'host' ? 'srv.example:9002' : undefined);
    req.protocol ??= 'https';
    req.query ??= {};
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
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  createUser(db, { username: 'root', passwordHash: 'h', role: 'admin' });
  createUser(db, { username: 'ann', passwordHash: 'h', role: 'operator' });
  createUser(db, { username: 'gone', passwordHash: 'h', role: 'operator' });
  db.run("UPDATE users SET disabled = 1 WHERE username = 'gone'");
  const devices = createDeviceTokens({ db });
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
  createAdmin({ db, devices, devicesPublicUrl: 'https://forge.example:9002' }).mount(app, { requireAuth: () => (r, s, n) => n(), requirePermission: () => (r, s, n) => n() });
  return { db, devices, routes };
}

describe('devices section', () => {
  it('lists devices with their owner and state, and revokes one with an audit entry', async () => {
    const { db, devices, routes } = build();
    const t = await devices.issueToken({ userId: 2, name: 'Ann phone', platform: 'android', method: 'pairing' });
    const list = await call(routes['GET /admin/devices'], { user: admin });
    expect(list.body).toContain('Ann phone');
    expect(list.body).toContain('ann');
    expect(list.body).toContain('data-paged="devices"');
    const r = await call(routes[`POST /admin/devices/:id/revoke`], { user: admin, params: { id: String(t.id) } });
    expect(r.location).toBe('/admin/devices?msg=ok');
    expect(await devices.verifyToken(t.token)).toBeNull();
    expect(query(db, { action: 'device.token.revoke' })).toHaveLength(1);
    const again = await call(routes['POST /admin/devices/:id/revoke'], { user: admin, params: { id: String(t.id) } });
    expect(again.location).toBe('/admin/devices?msg=bad&e=NOT_FOUND');
  });
  it('creates a pairing code for an active user: shown once in the response, never in a URL, QR carries the public address', async () => {
    const { db, devices, routes } = build();
    const r = await call(routes['POST /admin/devices/pair'], { user: admin, body: { username: 'ann' } });
    expect(r.location).toBeUndefined();
    expect(r.headers['Cache-Control']).toBe('no-store');
    const code = /<code>([A-Za-z0-9_-]{20})<\/code>/.exec(r.body)?.[1];
    expect(code).toBeTruthy();
    expect(r.body).toContain('<svg');
    expect(r.body).toContain('dasforge://pair?s=https%3A%2F%2Fforge.example%3A9002');
    const got = await devices.redeemPairing(code, { name: 'Tablet' });
    expect((await devices.verifyToken(got.token)).userId).toBe(2);
    expect(JSON.stringify(query(db, { action: 'device.pair.create' }))).not.toContain(code);
  });
  it('refuses an unknown or disabled user', async () => {
    const { routes } = build();
    for (const username of ['nobody', 'gone', '']) {
      const r = await call(routes['POST /admin/devices/pair'], { user: admin, body: { username } });
      expect(r.location).toBe('/admin/devices?msg=bad&e=USER_NOT_FOUND');
    }
  });
});
