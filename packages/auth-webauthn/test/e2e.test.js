import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '@das-forge/core/database';
import { createSessionStoreAsync, createUser } from '@das-forge/core/auth';
import { createSessionMiddleware, establishSession } from '@das-forge/core/http';
import { createWebAuthn, createWebauthnHandlers } from '../src/index.js';
import { RP, ORIGIN, softKey } from './helpers/soft-key.js';

// A real Express application, the core's session middleware and store, real HTTP; the "browser" is a software key.
function jar() { let c = ''; return { get: () => c, set(res) { const sc = res.headers.getSetCookie?.() ?? []; if (sc.length) c = sc.map((x) => x.split(';')[0]).join('; '); } }; }
async function call(base, j, method, path, body) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: j.get() }, body: body ? JSON.stringify(body) : undefined });
  j.set(res); return { status: res.status, body: await res.json().catch(() => null) };
}

describe('sign in with a security key over real HTTP', () => {
  let server; let base; let db; let userId; const second = { on: false };
  beforeAll(async () => {
    db = createSqliteAdapter({ file: ':memory:' });
    userId = createUser(db, { username: 'ann', passwordHash: 'x' }).id;
    const store = createSessionStoreAsync({ db, ttlMs: 3_600_000 });
    const webauthn = createWebAuthn({ db, rpId: RP, origins: [ORIGIN] });
    const h = createWebauthnHandlers({ webauthn, findUserByName: (n) => db.get('SELECT id, username FROM users WHERE username = ?', [n]) ?? null, getUser: (id) => db.get('SELECT id, username FROM users WHERE id = ?', [id]) ?? null, requireSecondFactor: true, hasSecondFactor: () => second.on });
    const app = express(); app.use(express.json());
    app.use(createSessionMiddleware({ store, secret: 's'.repeat(32), ttlMs: 3_600_000 }));
    app.post('/test/password-login', async (req, res) => { await establishSession(req, { userId, user: { id: userId } }); res.json({ ok: true }); });
    app.post('/auth/webauthn/begin', h.loginBegin); app.post('/auth/webauthn/finish', h.loginFinish);
    app.post('/account/webauthn/begin', h.registerBegin); app.post('/account/webauthn/finish', h.registerFinish);
    app.get('/account/webauthn', h.list); app.delete('/account/webauthn/:id', h.remove);
    app.get('/me', (req, res) => res.json({ userId: req.session?.userId ?? null, pending: req.session?.pendingUserId ?? null }));
    await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => { server.close(); db.close(); });
  const key = softKey('ES256');

  it('register a key while signed in, then sign in with it in a clean browser', async () => {
    const a = jar(); await call(base, a, 'POST', '/test/password-login');
    const r = await call(base, a, 'POST', '/account/webauthn/begin'); expect(r.status).toBe(200);
    expect(r.body.options.user.name).toBe('ann');
    const fin = await call(base, a, 'POST', '/account/webauthn/finish', { challengeId: r.body.challengeId, response: key.create(r.body.options.challenge), name: 'my key' });
    expect(fin.status).toBe(200); expect((await call(base, a, 'GET', '/account/webauthn')).body.items).toHaveLength(1);

    const b = jar(); expect((await call(base, b, 'GET', '/me')).body.userId).toBeNull();
    const o = await call(base, b, 'POST', '/auth/webauthn/begin', { username: 'ann' }); expect(o.status).toBe(200);
    const done = await call(base, b, 'POST', '/auth/webauthn/finish', { username: 'ann', challengeId: o.body.challengeId, response: key.get(o.body.options.challenge) });
    expect(done.body).toEqual({ ok: true });
    expect((await call(base, b, 'GET', '/me')).body.userId).toBe(userId);
  });
  it('an unknown login, a wrong key and a replayed answer all get the same refusal', async () => {
    const b = jar();
    const unknown = await call(base, b, 'POST', '/auth/webauthn/begin', { username: 'nobody' }); expect(unknown.status).toBe(401); expect(unknown.body.error).toBe('LOGIN_FAILED');
    const o = await call(base, b, 'POST', '/auth/webauthn/begin', { username: 'ann' });
    const other = softKey('ES256');
    expect((await call(base, b, 'POST', '/auth/webauthn/finish', { username: 'ann', challengeId: o.body.challengeId, response: other.get(o.body.options.challenge) })).body.error).toBe('LOGIN_FAILED');
    const o2 = await call(base, b, 'POST', '/auth/webauthn/begin', { username: 'ann' });
    const answer = key.get(o2.body.options.challenge);
    expect((await call(base, b, 'POST', '/auth/webauthn/finish', { username: 'ann', challengeId: o2.body.challengeId, response: answer })).status).toBe(200);
    expect((await call(base, b, 'POST', '/auth/webauthn/finish', { username: 'ann', challengeId: o2.body.challengeId, response: answer })).status).toBe(401);
  });
  it('the second step: a user with a factor gets only a pending session', async () => {
    second.on = true; const b = jar();
    const o = await call(base, b, 'POST', '/auth/webauthn/begin', { username: 'ann' });
    const done = await call(base, b, 'POST', '/auth/webauthn/finish', { username: 'ann', challengeId: o.body.challengeId, response: key.get(o.body.options.challenge) });
    expect(done.body).toEqual({ ok: true, mfaRequired: true });
    expect((await call(base, b, 'GET', '/me')).body).toEqual({ userId: null, pending: userId });
    second.on = false;
  });
  it('a key can be removed by its owner', async () => {
    const a = jar(); await call(base, a, 'POST', '/test/password-login');
    const [k] = (await call(base, a, 'GET', '/account/webauthn')).body.items;
    expect((await call(base, a, 'DELETE', `/account/webauthn/${encodeURIComponent(k.id)}`)).body).toEqual({ removed: true });
    expect((await call(base, a, 'GET', '/account/webauthn')).body.items).toHaveLength(0);
  });
  it('passkey: sign in with no login name, over real HTTP', async () => {
    const a = jar(); await call(base, a, 'POST', '/test/password-login');
    const pk = softKey('ES256');
    const r = await call(base, a, 'POST', '/account/webauthn/begin', { passkey: true });
    expect(r.body.options.authenticatorSelection.residentKey).toBe('required');
    await call(base, a, 'POST', '/account/webauthn/finish', { challengeId: r.body.challengeId, response: pk.create(r.body.options.challenge), name: 'passkey' });
    const b = jar();
    const o = await call(base, b, 'POST', '/auth/webauthn/begin', {});
    expect(o.body.options.allowCredentials).toBeUndefined();
    const done = await call(base, b, 'POST', '/auth/webauthn/finish', { challengeId: o.body.challengeId, response: pk.get(o.body.options.challenge, { userHandle: userId }) });
    expect(done.body).toEqual({ ok: true });
    expect((await call(base, b, 'GET', '/me')).body.userId).toBe(userId);
    const c = jar(); const o2 = await call(base, c, 'POST', '/auth/webauthn/begin', {});
    const bad = await call(base, c, 'POST', '/auth/webauthn/finish', { challengeId: o2.body.challengeId, response: pk.get(o2.body.options.challenge) });
    expect(bad.status).toBe(401);
  });
});
