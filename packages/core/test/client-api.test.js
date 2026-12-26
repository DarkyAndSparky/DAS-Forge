import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createDeviceTokens } from '../src/device-tokens/index.js';
import { createPolicy } from '../src/policy/index.js';
import { createClientApi } from '../src/client-api/index.js';
import { asyncDb } from '../src/database/async.js';
import { ensureSettingsTable, setCompanyBrandingAsync } from '../src/branding/index.js';
import { createApiDescription } from '../src/http/api-description.js';
import { requireAuth } from '../src/http/session-middleware.js';
import { csrfProtection } from '../src/http/csrf.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

async function setup(opts = {}) {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  db.run("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'alice', 'x', 'operator'), (2, 'bob', 'x', 'operator')");
  const dt = createDeviceTokens({ db });
  const policy = createPolicy({ db, appName: 'Test' });
  const api = createApiDescription({ title: 'T', version: '1.0.0' });
  const client = createClientApi({ db, policy, deviceTokens: dt, appName: 'Test', appVersion: '9.9.9', api, ...opts });
  const app = express();
  app.use(express.json());
  app.use(dt.bearerAuth({ loadUser: (id) => db.get('SELECT id, username, role FROM users WHERE id = ? AND disabled = 0', [id]) }));
  app.use(csrfProtection());
  client.mount({ app, requireAuth });
  app.get('/api/work', client.requireAcceptance(), requireAuth(), (req, res) => res.json({ ok: true }));
  app.use((err, _req, res, _next) => res.status(500).json({ error: String(err.message) }));
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  servers.push(s);
  const base = `http://127.0.0.1:${s.address().port}`;
  const call = async (method, path, body, token, extra = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  const alice = (await dt.issueToken({ userId: 1, name: 'Phone' })).token;
  const bob = (await dt.issueToken({ userId: 2, name: 'Laptop' })).token;
  return { db, dt, policy, client, api, app, call, base, alice, bob };
}

describe('client API: legal documents', () => {
  it('lists the documents with versions and gives one document with its text', async () => {
    const { call } = await setup();
    const list = await call('GET', '/api/legal');
    expect(list.body.documents.map((d) => d.kind)).toEqual(['usage', 'cookies', 'license', 'accessibility']);
    const lic = list.body.documents.find((d) => d.kind === 'license');
    expect(lic).toMatchObject({ required: true, custom: false, url: '/policy/license' });
    expect(lic.version).toMatch(/^[0-9a-f]{12}$/);
    const one = await call('GET', '/api/legal/license?lang=en');
    expect(one.body.title).toBe('Licence agreement');
    expect(one.body.body.length).toBeGreaterThan(20);
    expect(one.body.platformBody).toContain('MIT');
    expect((await call('GET', '/api/legal/nope')).status).toBe(404);
  });

  it('accepting records who, which version and from which client; a repeat changes nothing', async () => {
    const { call, alice, db } = await setup();
    const v = (await call('GET', '/api/legal/license')).body.version;
    expect((await call('GET', '/api/me/legal', null, alice)).body).toMatchObject({ upToDate: false, pending: [{ kind: 'license', version: v }] });
    const hdr = { 'x-client-name': 'das-client', 'x-client-version': '0.3.0' };
    expect((await call('POST', '/api/me/legal/accept', { kind: 'license', version: v }, alice, hdr)).body).toEqual({ accepted: true, already: false });
    expect((await call('POST', '/api/me/legal/accept', { kind: 'license', version: v }, alice, hdr)).body).toEqual({ accepted: true, already: true });
    expect((await call('GET', '/api/me/legal', null, alice)).body.upToDate).toBe(true);
    const rows = db.all('SELECT user_id, kind, version, client_name, client_version FROM legal_acceptances');
    expect(rows).toEqual([{ user_id: 1, kind: 'license', version: v, client_name: 'das-client', client_version: '0.3.0' }]);
    expect(db.all("SELECT action, entity_id FROM audit_log WHERE action = 'legal.accept'")).toEqual([{ action: 'legal.accept', entity_id: `license@${v}` }]);
  });

  it('a person does not see the acceptance of another, and a stale or unknown version is refused', async () => {
    const { call, alice, bob } = await setup();
    const v = (await call('GET', '/api/legal/license')).body.version;
    await call('POST', '/api/me/legal/accept', { kind: 'license', version: v }, alice);
    expect((await call('GET', '/api/me/legal', null, bob)).body.upToDate).toBe(false);
    const stale = await call('POST', '/api/me/legal/accept', { kind: 'license', version: 'old' }, bob);
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ error: 'VERSION_CHANGED', current: v });
    expect((await call('POST', '/api/me/legal/accept', { kind: 'nope', version: v }, bob)).status).toBe(404);
    expect((await call('POST', '/api/me/legal/accept', { kind: 'license', version: v, extra: 1 }, bob)).status).toBe(400);
  });

  it('editing the licence text changes the version and asks everyone again', async () => {
    const { call, alice, policy } = await setup();
    const v1 = (await call('GET', '/api/legal/license')).body.version;
    await call('POST', '/api/me/legal/accept', { kind: 'license', version: v1 }, alice);
    await policy.setTextAsync('ru', 'license', 'Новый текст соглашения', 'admin');
    const after = (await call('GET', '/api/legal/license')).body;
    expect(after.version).not.toBe(v1);
    expect(after.custom).toBe(true);
    const me = (await call('GET', '/api/me/legal', null, alice)).body;
    expect(me.upToDate).toBe(false);
    expect(me.accepted).toHaveLength(1); // the old acceptance stays on record
  });

  it('requireAcceptance answers 428 until accepted; signed-out requests are left to requireAuth', async () => {
    const { call, alice } = await setup();
    const blocked = await call('GET', '/api/work', null, alice);
    expect(blocked.status).toBe(428);
    expect(blocked.body.error).toBe('LEGAL_ACCEPTANCE_REQUIRED');
    const v = (await call('GET', '/api/legal/license')).body.version;
    await call('POST', '/api/me/legal/accept', { kind: 'license', version: v }, alice);
    expect((await call('GET', '/api/work', null, alice)).status).toBe(200);
    expect((await call('GET', '/api/work', null, null, { origin: 'http://x' })).status).toBe(401);
  });

  it('nothing is required when `required` is empty; an unknown kind in `required` is refused', async () => {
    const { call, alice } = await setup({ required: [] });
    expect((await call('GET', '/api/work', null, alice)).status).toBe(200);
    await expect(setup({ required: ['nope'] })).rejects.toThrow(/unknown document/);
  });
});

describe('client API: about, account, devices', () => {
  it('about is public and names the application and the core', async () => {
    const { call } = await setup({ dependencySources: [] });
    const r = await call('GET', '/api/about');
    expect(r.body.app).toEqual({ name: 'Test', version: '9.9.9' });
    expect(r.body.core).toMatchObject({ name: 'DAS-Forge', license: 'MIT' });
    expect(r.body.componentsUrl).toBeNull();
    expect((await call('GET', '/api/about/components')).body).toEqual({ components: [] });
  });

  it('account tells who signed in and how; devices lists only the own ones and revokes only the own', async () => {
    const { call, alice, bob } = await setup();
    expect((await call('GET', '/api/me/account', null, alice)).body).toMatchObject({ username: 'alice', role: 'operator', totpEnabled: false, signedInWith: 'device' });
    const mine = (await call('GET', '/api/me/devices', null, alice)).body.devices;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: 'Phone', current: true });
    expect(mine[0].token).toBeUndefined();
    const bobsId = (await call('GET', '/api/me/devices', null, bob)).body.devices[0].id;
    expect((await call('DELETE', `/api/me/devices/${bobsId}`, null, alice)).status).toBe(404); // not hers
    expect((await call('GET', '/api/me/devices', null, bob)).body.devices).toHaveLength(1);
    expect((await call('DELETE', `/api/me/devices/${mine[0].id}`, null, alice)).status).toBe(204);
    expect((await call('GET', '/api/me/account', null, alice)).status).toBe(401);
    expect((await call('DELETE', '/api/me/devices/abc', null, bob)).status).toBe(404);
  });

  it('every route is described in the API document, none is missing', async () => {
    const { api, app } = await setup();
    expect(api.drift(app, { ignore: ['GET /api/work'] })).toEqual({ undocumented: [], stale: [] });
    expect(Object.keys(api.document().paths)).toContain('/api/legal/{kind}');
  });
});

describe('client API: branding', () => {
  it('gives the server\'s look: name, accents with a readable text colour, logos; 304 when nothing changed', async () => {
    const { db, call, api, base } = await setup();
    const plain = await call('GET', '/api/branding');
    expect(plain.status).toBe(200);
    expect(plain.body).toMatchObject({ name: 'Test', supportEmail: null, accent: { light: null, dark: null }, logo: { light: null, dark: null } });
    ensureSettingsTable(db);
    await setCompanyBrandingAsync(asyncDb(db), { name: 'ACME', accent: '#0b5cad', accentDark: '#ffd166', supportEmail: 'it@acme.example', logoFile: 'light.png' }, { actor: 'admin' });
    const b = await call('GET', '/api/branding');
    expect(b.body).toMatchObject({ name: 'ACME', supportEmail: 'it@acme.example', accent: { light: { color: '#0b5cad', text: '#ffffff' }, dark: { color: '#ffd166', text: '#0b1220' } } });
    expect(b.body.logo).toEqual({ light: '/branding/logo/light', dark: '/branding/logo/dark' }); // one logo serves both themes
    const first = await fetch(`${base}/api/branding`);
    const again = await fetch(`${base}/api/branding`, { headers: { 'if-none-match': first.headers.get('etag') } });
    expect(again.status).toBe(304);
    expect(Object.keys(api.document().paths)).toContain('/api/branding');
  });
});
