import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import nodeHttp from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { database, auth, config, branding, modules } from '@das-forge/core';
import { createApp } from '../src/server.js';
import { seedAssetsIfEmpty } from '../src/records.js';
import { up as upAssetsTable } from '../migrations/002_assets.js';

// The device sign-in over the real middleware stack: a browser session approves, a desktop webview (foreign Origin, no cookie) gets a token.
// Run by the author in the sandbox (real Express, argon2, sessions); the run on Windows is the second check.
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function req(port, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const h = { host: `127.0.0.1:${port}`, ...headers };
    if (payload !== undefined) { h['content-length'] = Buffer.byteLength(payload); h['content-type'] = 'application/json'; }
    const r = nodeHttp.request({ host: '127.0.0.1', port, method, path: url, headers: h }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    r.on('error', reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

describe('device sign-in over the real stack', () => {
  let db, server, port, origin;
  beforeAll(async () => {
    const appConfig = config.validateConfig({ appName: 'dev', env: 'test', server: { host: '127.0.0.1', port: 3000, trustProxy: true, https: { mode: 'reverse-proxy' } }, security: { rateLimit: { windowMs: 60_000, max: 10_000 }, loginRateLimit: { windowMs: 60_000, max: 10_000 } }, auth: { sessionSecret: 'device-test-session-secret-0123456789' } });
    db = database.createSqliteAdapter({ file: ':memory:' });
    await upAssetsTable(db);
    await seedAssetsIfEmpty(db);
    const authProvider = auth.createAuthProvider({ db, argon2Options: appConfig.auth.argon2 });
    auth.createUser(db, { username: 'alice', passwordHash: await authProvider.hashPassword('op-password-1'), role: 'operator' });
    const vendorIdentity = branding.defineVendorIdentity({ name: 'dev', assetsDir: path.resolve(__dirname, '../assets/brand') });
    const { app } = createApp({ appConfig, db, vendorIdentity, authProvider, runBackupJob: async () => [], moduleRegistry: modules.createModuleRegistry(), uploadsDir: mkdtempSync(path.join(os.tmpdir(), 'workshop-dev-')), migrationsDir: null });
    server = nodeHttp.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
    origin = `http://127.0.0.1:${port}`;
  });
  afterAll(async () => { server?.closeAllConnections?.(); await new Promise((r) => server.close(r)); db.close(); });

  it('a webview with a foreign Origin starts, a signed-in browser approves, the webview then works with its token', async () => {
    const foreign = { origin: 'http://tauri.localhost' };
    const start = await req(port, { method: 'POST', url: '/device/start', headers: foreign, body: { name: 'Laptop', platform: 'windows' } });
    expect(start.status).toBe(201);
    // the approver: a normal browser sign-in
    const login = await req(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'alice', password: 'op-password-1' } });
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session='))?.split(';')[0];
    expect(cookie, 'the sign-in gives a session cookie').toBeTruthy();
    const approve = await req(port, { method: 'POST', url: '/device/approve', headers: { origin, cookie }, body: { code: start.json.userCode } });
    expect(approve.status, approve.text).toBe(200);
    const got = await req(port, { method: 'POST', url: '/device/poll', headers: foreign, body: { requestId: start.json.requestId, deviceSecret: start.json.deviceSecret } });
    expect(got.json.status).toBe('approved');
    const auth1 = { authorization: `Bearer ${got.json.token}`, ...foreign };
    const me = await req(port, { method: 'GET', url: '/device/me', headers: auth1 });
    expect(me.json).toMatchObject({ user: { username: 'alice' }, device: { name: 'Laptop' } });
    expect((await req(port, { method: 'POST', url: '/device/logout', headers: auth1 })).status).toBe(204);
    expect((await req(port, { method: 'GET', url: '/device/me', headers: auth1 })).status).toBe(401);
  });
  it('a device client reads the legal documents, accepts the licence once, and sees its own device', async () => {
    const foreign = { origin: 'http://tauri.localhost' };
    const start = await req(port, { method: 'POST', url: '/device/start', headers: foreign, body: { name: 'Tablet', platform: 'android' } });
    const login = await req(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'alice', password: 'op-password-1' } });
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session='))?.split(';')[0];
    await req(port, { method: 'POST', url: '/device/approve', headers: { origin, cookie }, body: { code: start.json.userCode } });
    const got = await req(port, { method: 'POST', url: '/device/poll', headers: foreign, body: { requestId: start.json.requestId, deviceSecret: start.json.deviceSecret } });
    const h = { authorization: `Bearer ${got.json.token}`, 'x-client-name': 'das-client', 'x-client-version': '0.1.0', ...foreign };
    const legal = await req(port, { method: 'GET', url: '/api/legal' });
    const lic = legal.json.documents.find((d) => d.kind === 'license');
    expect((await req(port, { method: 'GET', url: '/api/me/legal', headers: h })).json.pending).toHaveLength(1);
    expect((await req(port, { method: 'POST', url: '/api/me/legal/accept', headers: h, body: { kind: 'license', version: lic.version } })).json).toEqual({ accepted: true, already: false });
    expect((await req(port, { method: 'GET', url: '/api/me/legal', headers: h })).json.upToDate).toBe(true);
    expect((await req(port, { method: 'GET', url: '/api/about' })).json.app).toMatchObject({ name: 'Workshop' });
    expect((await req(port, { method: 'GET', url: '/api/about/components' })).json.components.length).toBeGreaterThan(0);
    const devices = (await req(port, { method: 'GET', url: '/api/me/devices', headers: h })).json.devices;
    expect(devices.find((d) => d.current)).toMatchObject({ name: 'Tablet', platform: 'android' });
    expect((await req(port, { method: 'GET', url: '/api/me/account', headers: h })).json).toMatchObject({ username: 'alice', signedInWith: 'device' });
    expect((await req(port, { method: 'DELETE', url: `/api/me/devices/${devices.find((d) => d.current).id}`, headers: h })).status).toBe(204);
    expect((await req(port, { method: 'GET', url: '/api/me/account', headers: h })).status).toBe(401);
  });
  it('a foreign Origin without a token is still refused for ordinary routes', async () => {
    const r = await req(port, { method: 'POST', url: '/device/approve', headers: { origin: 'http://evil.example' }, body: { code: 'ABCD-EFGH' } });
    expect(r.status).toBe(403);
  });
  it('tells the API version, serves the OpenAPI document only to the signed-in', async () => {
    const meta = await req(port, { method: 'GET', url: '/api/meta' });
    expect(meta.json).toMatchObject({ apiVersion: '1.0.0' });
    expect(meta.headers['x-api-version']).toBe('1.0.0');
    expect((await req(port, { method: 'GET', url: '/openapi.json' })).status).toBe(401);
    const login = await req(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'alice', password: 'op-password-1' } });
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session='))?.split(';')[0];
    const doc = await req(port, { method: 'GET', url: '/openapi.json', headers: { cookie } });
    expect(doc.json.openapi).toBe('3.1.0');
    expect(Object.keys(doc.json.paths)).toContain('/device/approve');
  });
  // last: it changes alice's password
  it('changing the password from a device signs the other devices out, keeps this one, and needs no cookie', async () => {
    const foreign = { origin: 'http://tauri.localhost' };
    const login = await req(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'alice', password: 'op-password-1' } });
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session='))?.split(';')[0];
    const pair = async (name) => {
      const st = await req(port, { method: 'POST', url: '/device/start', headers: foreign, body: { name } });
      await req(port, { method: 'POST', url: '/device/approve', headers: { origin, cookie }, body: { code: st.json.userCode } });
      return (await req(port, { method: 'POST', url: '/device/poll', headers: foreign, body: { requestId: st.json.requestId, deviceSecret: st.json.deviceSecret } })).json.token;
    };
    const [keep, other] = [await pair('Keeper'), await pair('Other')];
    const h = (t) => ({ authorization: `Bearer ${t}`, ...foreign });
    const r = await req(port, { method: 'POST', url: '/password/change', headers: h(keep), body: { currentPassword: 'op-password-1', newPassword: 'Another-long-pass-2026!' } });
    expect(r.status, r.text).toBe(200);
    expect([].concat(r.headers['set-cookie'] ?? []).some((c) => c.startsWith('das_session='))).toBe(false);
    expect((await req(port, { method: 'GET', url: '/device/me', headers: h(keep) })).status).toBe(200);
    expect((await req(port, { method: 'GET', url: '/device/me', headers: h(other) })).status).toBe(401);
  });
});
