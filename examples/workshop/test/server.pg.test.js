import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import nodeHttp from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { database, auth, config, branding, modules, cli, notifications } from '@das-forge/core';
import { createApp } from '../src/server.js';
import { createReportingModule } from '../src/modules/reporting-module.js';
import { seedAssetsIfEmpty } from '../src/records.js';
import { openTestDb, pgConfigured } from '../../../packages/db-postgres/test/support/pg-test-db.js';

/**
 * The SAME workshop on PostgreSQL (`database.driver: postgres`): real migrations (the dialect layer
 * translates them), seed, login, CRUD over HTTP, audit, system status. Skipped unless a test database
 * is configured (DAS_TEST_POSTGRES_URL, or DAS_TEST_PG_SOCKET_DIR + DAS_TEST_PG_PORT, see pg-test-db.js).
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function call(port, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const h = { host: `127.0.0.1:${port}`, ...headers };
    if (payload !== undefined) { h['content-length'] = Buffer.byteLength(payload); h['content-type'] = 'application/json'; }
    const req = nodeHttp.request({ host: '127.0.0.1', port, method, path: url, headers: h }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

describe.skipIf(!pgConfigured)('workshop on PostgreSQL', () => {
  let db, server, port, origin, cookie;

  beforeAll(async () => {
    const appConfig = config.validateConfig({
      appName: 'smoke-pg',
      env: 'test',
      server: { host: '127.0.0.1', port: 3000, trustProxy: true, https: { mode: 'reverse-proxy' } },
      security: { rateLimit: { windowMs: 60_000, max: 10_000 }, loginRateLimit: { windowMs: 60_000, max: 10_000 } },
      auth: { sessionSecret: 'smoke-test-session-secret-0123456789' },
    });
    db = await openTestDb();
    const migrationsDir = path.resolve(__dirname, '../migrations');
    await cli.runMigrationsAsync(db, migrationsDir, { skipBackup: true });
    await seedAssetsIfEmpty(db);
    const a = database.asyncDb(db);
    await auth.ensureAuthTablesAsync(a);
    await notifications.ensureNotificationsTableAsync(a);
    const authProvider = auth.createAuthProvider({ db, argon2Options: appConfig.auth.argon2 });
    await auth.createUserAsync(a, { username: 'root', passwordHash: await authProvider.hashPassword('admin-password-1'), role: 'admin' });
    const moduleRegistry = modules.createModuleRegistry();
    moduleRegistry.registerModule(createReportingModule({ db, findUserByIdFn: (d, id) => auth.findUserByIdAsync(database.asyncDb(d), id), auditQueryFn: async () => [] }));
    const vendorIdentity = branding.defineVendorIdentity({ name: 'smoke', assetsDir: path.resolve(__dirname, '../assets/brand') });
    const { app } = createApp({ appConfig, db, vendorIdentity, authProvider, runBackupJob: async () => [], moduleRegistry, sessionStore: auth.createSessionStoreAsync({ db, ttlMs: appConfig.auth.sessionTtlMs }), uploadsDir: mkdtempSync(path.join(os.tmpdir(), 'workshop-pg-')), migrationsDir });
    server = nodeHttp.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    origin = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    server?.closeAllConnections?.();
    await new Promise((resolve) => server?.close(resolve));
    await Promise.race([db?.close?.(), new Promise((r) => setTimeout(r, 3000))]);
  });

  it('health answers ok', async () => {
    const res = await call(port, { url: '/health' });
    expect(res.status).toBe(200);
  });

  it('login, list the seeded assets, create and read one', async () => {
    const res = await call(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'root', password: 'admin-password-1' } });
    expect(res.status).toBe(200);
    cookie = [].concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session=')).split(';')[0];
    const h = { cookie, origin };
    const list = await call(port, { url: '/assets', headers: h });
    expect(list.status).toBe(200);
    expect(list.json.length ?? list.json.items?.length).toBeGreaterThan(0);
    const created = await call(port, { method: 'POST', url: '/assets', headers: h, body: { name: 'PG asset', org: 'Workshop' } });
    expect([200, 201]).toContain(created.status);
    const got = await call(port, { url: `/assets/${created.json.id}`, headers: h });
    expect(got.status).toBe(200);
    expect(got.json.name).toBe('PG asset');
  });

  it('update, delete, audit trail, system status and the home page', async () => {
    const h = { cookie, origin };
    const created = await call(port, { method: 'POST', url: '/assets', headers: h, body: { name: 'To change', org: 'Workshop' } });
    const id = created.json.id;
    const upd = await call(port, { method: 'PATCH', url: `/assets/${id}`, headers: h, body: { name: 'Changed', org: 'Workshop' } });
    expect(upd.status, 'PATCH ' + upd.text.slice(0, 200)).toBe(200);
    expect(upd.json.name).toBe('Changed');
    const del = await call(port, { method: 'DELETE', url: `/assets/${id}`, headers: h });
    expect([200, 204]).toContain(del.status);
    expect((await call(port, { url: `/assets/${id}`, headers: h })).status).toBe(404);
    const aud = await call(port, { url: '/audit', headers: h });
    expect(aud.status, 'AUDIT ' + aud.text.slice(0, 200)).toBe(200);
    expect(JSON.stringify(aud.json)).toContain('asset.update');
    const st = await call(port, { url: '/system/status', headers: h });
    expect(st.status, 'STATUS ' + st.text.slice(0, 200)).toBe(200);
    const home = await call(port, { url: '/ui', headers: { ...h, accept: 'text/html' } });
    expect(home.status).toBe(200);
  });
});
