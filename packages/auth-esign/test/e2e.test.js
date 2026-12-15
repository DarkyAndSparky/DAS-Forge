import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '@das-forge/core/database';
import { createSessionStoreAsync, createUser } from '@das-forge/core/auth';
import { createSessionMiddleware, establishSession } from '@das-forge/core/http';
import { createEsignAuth, createEsignHandlers } from '../src/index.js';

// A real Express application with the core's session middleware and a real session store (SQLite), over real HTTP.
const cert = { subjectId: 'PNOBY-786545091A4PB5', name: 'IVAN', issuer: 'TEST CA', validFrom: 0, validUntil: Date.now() + 1e10, extKeyUsages: [] };
const verifier = { scheme: 'by', verify: async ({ signature }) => { if (signature !== 'good') throw new Error('bad signature'); return cert; } };

function jar() { let c = ''; return { get: () => c, set(res) { const sc = res.headers.getSetCookie?.() ?? []; if (sc.length) c = sc.map((x) => x.split(';')[0]).join('; '); } }; }
async function call(base, j, method, path, body) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: j.get(), origin: base }, body: body ? JSON.stringify(body) : undefined });
  j.set(res); return { status: res.status, body: await res.json().catch(() => null) };
}

describe('sign in by certificate over real HTTP', () => {
  let server; let base; let db; let esignOpts = {}; let userId;
  const secondFactor = { on: false };
  beforeAll(async () => {
    db = createSqliteAdapter({ file: ':memory:' });
    userId = createUser(db, { username: 'ivan', passwordHash: 'x' }).id;
    const store = createSessionStoreAsync({ db, ttlMs: 3_600_000 });
    const esign = createEsignAuth({ db, verifier, origin: 'http://localhost' });
    const h = createEsignHandlers({ esign, getUser: (id) => db.get('SELECT id, username FROM users WHERE id = ?', [id]) ?? null, requireSecondFactor: true, hasSecondFactor: () => secondFactor.on, ...esignOpts });
    const app = express(); app.use(express.json());
    app.use(createSessionMiddleware({ store, secret: 's'.repeat(32), ttlMs: 3_600_000 }));
    app.post('/test/password-login', async (req, res) => { await establishSession(req, { userId, user: { id: userId } }); res.json({ ok: true }); });
    app.post('/auth/esign/begin', h.begin); app.post('/auth/esign/login', h.login);
    app.post('/account/esign', h.bind); app.get('/account/esign', h.list);
    app.get('/me', (req, res) => res.json({ userId: req.session?.userId ?? null, pending: req.session?.pendingUserId ?? null }));
    await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => { server.close(); db.close(); });

  it('link while signed in, then sign in with the certificate in a clean browser', async () => {
    const a = jar(); await call(base, a, 'POST', '/test/password-login');
    const c = await call(base, a, 'POST', '/auth/esign/begin'); expect(c.status).toBe(200);
    expect(c.body.nonce.startsWith('das-forge-esign:v1:http://localhost:')).toBe(true); // our own challenge names the site
    const bind = await call(base, a, 'POST', '/account/esign', { challengeId: c.body.challengeId, signature: 'good' });
    expect(bind.status).toBe(200); expect((await call(base, a, 'GET', '/account/esign')).body.items).toHaveLength(1);

    const b = jar(); expect((await call(base, b, 'GET', '/me')).body.userId).toBeNull();
    const c2 = await call(base, b, 'POST', '/auth/esign/begin');
    const login = await call(base, b, 'POST', '/auth/esign/login', { challengeId: c2.body.challengeId, signature: 'good' });
    expect(login.body).toEqual({ ok: true });
    expect((await call(base, b, 'GET', '/me')).body.userId).toBe(userId);
  });
  it('a challenge taken in one browser is useless in another; a bad signature gives the same refusal as an unknown certificate', async () => {
    const a = jar(); const c = await call(base, a, 'POST', '/auth/esign/begin');
    const other = jar(); await call(base, other, 'POST', '/auth/esign/begin');
    expect((await call(base, other, 'POST', '/auth/esign/login', { challengeId: c.body.challengeId, signature: 'good' })).status).toBe(401);
    const c2 = await call(base, a, 'POST', '/auth/esign/begin');
    const bad = await call(base, a, 'POST', '/auth/esign/login', { challengeId: c2.body.challengeId, signature: 'nope' });
    expect(bad.status).toBe(401); expect(bad.body.error).toBe('LOGIN_FAILED');
  });
  it('with the second step on: a user with a factor gets only a pending session', async () => {
    secondFactor.on = true;
    const b = jar(); const c = await call(base, b, 'POST', '/auth/esign/begin');
    const login = await call(base, b, 'POST', '/auth/esign/login', { challengeId: c.body.challengeId, signature: 'good' });
    expect(login.body).toEqual({ ok: true, mfaRequired: true });
    expect((await call(base, b, 'GET', '/me')).body).toEqual({ userId: null, pending: userId });
    secondFactor.on = false;
  });
});
