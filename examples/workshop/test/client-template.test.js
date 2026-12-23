import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import nodeHttp from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { database, auth, config, branding, modules } from '@das-forge/core';
import { createApp } from '../src/server.js';
import { seedAssetsIfEmpty } from '../src/records.js';
import { createClient, parsePairingUri } from '../../../templates/client/ui/api.js';
import { deviceTokens } from '@das-forge/core';
import { up as upAssetsTable } from '../migrations/002_assets.js';

// The client template's ui/api.js against the real workshop: both ways of signing in, the licence, devices, password change, sign-out.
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

describe('client template (templates/client/ui/api.js) against the workshop', () => {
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


  const memory = () => { let v = null; return { get: () => v, set: (x) => { v = x; }, clear: () => { v = null; } }; };
  const newClient = () => {
    const storage = memory();
    // what the Tauri http plugin does: the request comes from the app, with the webview's Origin
    const fetchLikeTauri = (url, init) => fetch(url, { ...init, headers: { ...init.headers, origin: 'http://tauri.localhost' } });
    const c = createClient({ fetch: fetchLikeTauri, storage, clientVersion: '0.1.0', platform: 'windows' });
    c.setServer(`http://127.0.0.1:${port}`);
    return { c, storage };
  };
  const approver = async (code) => {
    const login = await req(port, { method: 'POST', url: '/login', headers: { origin }, body: { username: 'alice', password: 'op-password-1' } });
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((s) => s.startsWith('das_session='))?.split(';')[0];
    return req(port, { method: 'POST', url: '/device/approve', headers: { origin, cookie }, body: { code } });
  };

  it('signs in by approval, accepts the licence, shows account, devices and about', async () => {
    const { c, storage } = newClient();
    expect(c.signedIn).toBe(false);
    expect((await c.meta()).apiVersion).toBeTruthy();
    let approved;
    await c.signInByApproval({ name: 'Win laptop', onCode: (code) => { approved = approver(code); }, sleep: async () => { await approved; } });
    expect(c.signedIn).toBe(true);
    expect(storage.get().token).toMatch(/^dft_/);
    expect((await c.me()).user.username).toBe('alice');

    const st = await c.legalStatus('ru');
    expect(st.upToDate).toBe(false);
    const doc = await c.legalDocument(st.pending[0].kind, 'ru');
    expect(doc.version).toBe(st.pending[0].version);
    await c.acceptLegal(doc.kind, doc.version);
    expect((await c.legalStatus()).upToDate).toBe(true);

    expect(await c.account()).toMatchObject({ username: 'alice', signedInWith: 'device' });
    expect((await c.devices()).find((d) => d.current)).toMatchObject({ name: 'Win laptop' });
    expect((await c.about()).core.name).toBe('DAS-Forge');
    expect((await c.legalDocuments('en')).documents).toHaveLength(4);

    await c.signOut();
    expect(c.signedIn).toBe(false);
    expect(storage.get()).toEqual({ server: `http://127.0.0.1:${port}` });
  });

  it('signs in with an administrator\'s code from a QR link and forgets a token the server no longer accepts', async () => {
    const { c, storage } = newClient();
    const userId = auth.findUserByUsername(db, 'alice').id;
    const { code } = await deviceTokens.createDeviceTokens({ db }).createPairing({ userId });
    const uri = deviceTokens.pairingUri(origin, code);
    expect(parsePairingUri(uri)).toEqual({ server: origin, code });
    await c.signInWithPairing(uri, { name: 'Phone' });
    expect((await c.account()).username).toBe('alice');
    // the person signs this device out elsewhere: the next call fails and the client forgets the token
    const id = (await c.devices()).find((d) => d.current).id;
    const other = newClient();
    await other.c.signInWithPairing(deviceTokens.pairingUri(origin, (await deviceTokens.createDeviceTokens({ db }).createPairing({ userId })).code), { name: 'Second' });
    await other.c.revokeDevice(id);
    await expect(c.account()).rejects.toMatchObject({ status: 401 });
    expect(c.signedIn).toBe(false);
    expect(storage.get()).toEqual({ server: origin });
    await expect(c.signInWithPairing('AAAA-2222')).rejects.toMatchObject({ status: 404 });
  });

  it('works offline: snapshot, then the change feed, ETag and If-Match, as seen by two devices', async () => {
    const userId = auth.findUserByUsername(db, 'alice').id;
    const adminId = auth.createUser(db, { username: 'root', passwordHash: 'x', role: 'admin' }).id ?? auth.findUserByUsername(db, 'root').id;
    const dt = deviceTokens.createDeviceTokens({ db });
    const sign = async (c, uid) => c.signInWithPairing(deviceTokens.pairingUri(origin, (await dt.createPairing({ userId: uid })).code), { name: 'D' });
    const a = newClient(); const b = newClient(); const admin = newClient();
    await sign(a.c, userId); await sign(b.c, userId); await sign(admin.c, adminId);

    const snap = await b.c.syncSnapshot('assets', { limit: 1 }); // the whole table, a page at a time
    expect(snap.items.length).toBeGreaterThan(1);
    expect(snap.items[0].etag).toMatch(/^"/);
    // page by page without collecting: every page reaches the callback, nothing is kept in the result
    const pages = [];
    const streamed = await b.c.syncSnapshot('assets', { limit: 1, onPage: (items) => { pages.push(items.length); } });
    expect(streamed.items).toEqual([]);
    expect(streamed.count).toBe(snap.items.length);
    expect(pages.length).toBe(snap.items.length);

    const created = await a.c.request('POST', '/assets', { name: 'Offline kit', org: 'Warehouse' });
    const feed = await b.c.syncChanges(snap.head, { entity: 'assets' });
    const seen = feed.changes.find((c) => c.id === String(created.id));
    expect(seen).toMatchObject({ op: 'upsert', record: { name: 'Offline kit' } });
    expect((await b.c.syncChanges(feed.next)).changes).toEqual([]);

    const one = await b.c.getRecord(`/assets/${created.id}`);
    expect((await b.c.getRecord(`/assets/${created.id}`, seen.etag)).notModified).toBe(true);

    // b is offline, a edits, then b sends its own edit with the tag it knew: refused; with the new tag: accepted
    await a.c.request('PATCH', `/assets/${created.id}`, { name: 'Kit (renamed)', org: 'Warehouse' });
    await expect(b.c.updateRecord(`/assets/${created.id}`, { name: 'Kit (b)', org: 'Warehouse' }, seen.etag)).rejects.toMatchObject({ status: 412, code: 'PRECONDITION_FAILED' });
    const fresh = (await b.c.syncChanges(feed.next)).changes.find((c) => c.id === String(created.id));
    expect(fresh.record.name).toBe('Kit (renamed)');
    expect((await b.c.updateRecord(`/assets/${created.id}`, { name: 'Kit (b)', org: 'Warehouse' }, fresh.etag)).name).toBe('Kit (b)');
    expect(one.name).toBe('Offline kit');

    await admin.c.request('DELETE', `/assets/${created.id}`);
    const after = await b.c.syncChanges(fresh.seq, { entity: 'assets' });
    expect(after.changes.at(-1)).toMatchObject({ id: String(created.id), op: 'delete' });
  });

  it('the second factor from a device: needs the password again, and a stolen token cannot swap it', async () => {
    const userId = auth.findUserByUsername(db, 'alice').id;
    const dt = deviceTokens.createDeviceTokens({ db });
    const mk = newClient();
    await mk.c.signInWithPairing(deviceTokens.pairingUri(origin, (await dt.createPairing({ userId })).code), { name: 'D' });
    const c = mk.c;
    const PW = 'op-password-1';
    // no password / a wrong password: refused, nothing is created
    await expect(c.totpEnrollStart(undefined)).rejects.toMatchObject({ status: 403, code: 'PASSWORD_REQUIRED' });
    await expect(c.totpEnrollStart('wrong')).rejects.toMatchObject({ status: 401, code: 'WRONG_CURRENT_PASSWORD' });
    expect(await c.totpList()).toEqual([]);
    // enrol and confirm with a real code
    const start = await c.totpEnrollStart(PW, 'Phone app');
    expect(start.secret).toBeTruthy();
    await expect(c.totpEnrollVerify(start.authenticatorId, '000000', PW)).rejects.toMatchObject({ status: 400, code: 'INVALID_CODE' });
    await expect(c.totpEnrollVerify(start.authenticatorId, auth.generateTotp(start.secret), undefined)).rejects.toMatchObject({ status: 403 });
    await c.totpEnrollVerify(start.authenticatorId, auth.generateTotp(start.secret), PW);
    expect((await c.totpList())[0]).toMatchObject({ name: 'Phone app', status: 'active' });
    // recovery codes and removal also need the password
    await expect(c.recoveryCodes(undefined)).rejects.toMatchObject({ status: 403 });
    expect(await c.recoveryCodes(PW, 3)).toHaveLength(3);
    await expect(c.totpRemove(start.authenticatorId, undefined)).rejects.toMatchObject({ status: 403 });
    await c.totpRemove(start.authenticatorId, PW);
    expect(await c.totpList()).toEqual([]);
  });

  // last: it changes alice's password
  it('changing the password from the client signs the other devices out and keeps this one', async () => {
    const userId = auth.findUserByUsername(db, 'alice').id;
    const a = newClient(); const b = newClient();
    for (const x of [a, b]) await x.c.signInWithPairing(deviceTokens.pairingUri(origin, (await deviceTokens.createDeviceTokens({ db }).createPairing({ userId })).code), { name: 'D' });
    await a.c.changePassword('op-password-1', 'Another-long-pass-2026!');
    expect((await a.c.account()).username).toBe('alice');
    await expect(b.c.account()).rejects.toMatchObject({ status: 401 });
    await expect(a.c.changePassword('wrong', 'Yet-another-pass-2026!')).rejects.toMatchObject({ code: 'WRONG_CURRENT_PASSWORD' });
  });

  it('takes the look of the server (name, accent with readable text) and keeps it after a sign-out', async () => {
    branding.ensureSettingsTable(db);
    await branding.setCompanyBrandingAsync(database.asyncDb(db), { name: 'ACME Works', accent: '#0b5cad', accentDark: '#ffd166', supportEmail: 'it@acme.example' }, { actor: 'admin' });
    const { c, storage } = newClient();
    expect(c.cachedBranding).toBeNull();
    const b = await c.branding();
    expect(b).toMatchObject({ name: 'ACME Works', accent: { light: { color: '#0b5cad', text: '#ffffff' }, dark: { color: '#ffd166', text: '#0b1220' } } });
    expect(c.cachedBranding.name).toBe('ACME Works');
    expect(storage.get().branding.supportEmail).toBe('it@acme.example');
    expect(await c.logoBlob('/branding/logo/light')).toBeNull(); // no logo uploaded: the route answers 404, which is "no logo", not an error
  });
});
