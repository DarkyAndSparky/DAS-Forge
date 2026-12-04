import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createDeviceTokens } from '../src/device-tokens/index.js';
import { requireAuth } from '../src/http/session-middleware.js';
import { csrfProtection } from '../src/http/csrf.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

async function setup() {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  db.run("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'alice', 'x', 'operator')");
  const dt = createDeviceTokens({ db });
  const app = express();
  app.use(express.json());
  app.use(dt.bearerAuth({ loadUser: (id) => db.get('SELECT id, username, role FROM users WHERE id = ? AND disabled = 0', [id]) }));
  app.use(csrfProtection({ exemptPaths: ['/device/start', '/device/poll', '/device/redeem'] }));
  const { mountDeviceRoutes } = await import('../src/device-tokens/routes.js');
  mountDeviceRoutes({ app, deviceTokens: dt, requireAuth });
  app.use((err, _req, res, _next) => res.status(500).json({ error: String(err.message) }));
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  servers.push(s);
  const base = `http://127.0.0.1:${s.address().port}`;
  const call = async (method, path, body, token, extra = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', origin: 'http://tauri.localhost', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  call.base = base;
  return { db, dt, call };
}

describe('device routes', () => {
  it('a new device is let in by an already connected one (the whole round trip over HTTP)', async () => {
    const { dt, call } = await setup();
    const first = await dt.issueToken({ userId: 1, name: 'Phone' });
    const start = await call('POST', '/device/start', { name: 'Laptop', platform: 'windows' });
    expect(start.status).toBe(201);
    expect((await call('POST', '/device/poll', { requestId: start.body.requestId, deviceSecret: start.body.deviceSecret })).body.status).toBe('pending');
    const info = await call('GET', `/device/request?code=${start.body.userCode}`, null, first.token);
    expect(info.body).toMatchObject({ name: 'Laptop', platform: 'windows' });
    expect((await call('POST', '/device/approve', { code: start.body.userCode }, first.token)).body).toEqual({ approved: true });
    const got = await call('POST', '/device/poll', { requestId: start.body.requestId, deviceSecret: start.body.deviceSecret });
    expect(got.body.status).toBe('approved');
    const who = await call('GET', '/device/me', null, got.body.token);
    expect(who.body).toMatchObject({ user: { username: 'alice' }, device: { name: 'Laptop' } });
    expect((await call('POST', '/device/logout', null, got.body.token)).status).toBe(204);
    expect((await call('GET', '/device/me', null, got.body.token)).status).toBe(401);
  });
  it('approving needs a signed-in caller, and a wrong code is a clean 404', async () => {
    const { dt, call } = await setup();
    const start = await call('POST', '/device/start', {});
    expect((await call('POST', '/device/approve', { code: start.body.userCode }, null, { origin: call.base })).status).toBe(401);
    const t = await dt.issueToken({ userId: 1 });
    expect((await call('POST', '/device/approve', { code: 'ZZZZ-ZZZZ' }, t.token)).status).toBe(404);
  });
  it('the pairing code of an administrator is redeemed once; bad input is a 400', async () => {
    const { dt, call } = await setup();
    const { code } = await dt.createPairing({ userId: 1, createdBy: 'admin' });
    const ok = await call('POST', '/device/redeem', { code, name: 'Tablet' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toMatch(/^dft_/);
    expect((await call('POST', '/device/redeem', { code })).status).toBe(404);
    expect((await call('POST', '/device/redeem', { code: 'x' })).status).toBe(400);
    expect((await call('POST', '/device/start', { name: 'x', extra: 1 })).status).toBe(400); // unknown fields are refused
  });
  it('logout from a browser session (no device token) is refused, not silently ignored', async () => {
    const { call } = await setup();
    expect((await call('POST', '/device/logout', null, null, { origin: call.base })).status).toBe(401);
    expect((await call('POST', '/device/logout', null, null)).status).toBe(403); // a foreign origin without a token is stopped by CSRF first
  });
});
