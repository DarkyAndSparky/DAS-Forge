import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createDeviceTokens, pairingUri, parsePairingUri, normalizeCode } from '../src/device-tokens/index.js';
import { csrfProtection } from '../src/http/csrf.js';
import { ensureAuditTableAsync } from '../src/audit/async.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

function setup(options = {}) {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  db.run("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'alice', 'x', 'admin'), (2, 'bob', 'x', 'operator')");
  let t = 10_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const dt = createDeviceTokens({ db, now: clock.now, ...options });
  return { db, dt, clock };
}
const alice = { id: 1, username: 'alice', role: 'admin' };

describe('device tokens', () => {
  it('issues a token once, stores only its hash, and verifies it', async () => {
    const { db, dt } = setup();
    const { token, id } = await dt.issueToken({ userId: 1, name: 'Phone', platform: 'android' });
    expect(token).toMatch(/^dft_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(db.all('SELECT * FROM device_tokens'))).not.toContain(token);
    expect(await dt.verifyToken(token)).toMatchObject({ id, userId: 1, name: 'Phone' });
    expect(await dt.verifyToken('dft_' + 'a'.repeat(43))).toBeNull();
    expect(await dt.verifyToken('garbage')).toBeNull();
  });
  it('expires, and can be revoked one by one or all of a person', async () => {
    const { dt, clock } = setup({ tokenTtlMs: 1000 });
    const a = await dt.issueToken({ userId: 1 });
    clock.advance(1001);
    expect(await dt.verifyToken(a.token)).toBeNull();
    const b = await dt.issueToken({ userId: 1, ttlMs: 60_000 });
    const c = await dt.issueToken({ userId: 1, ttlMs: 60_000 });
    const d = await dt.issueToken({ userId: 2, ttlMs: 60_000 });
    expect(await dt.revoke({ id: b.id, userId: 2 })).toBe(0); // not his
    expect(await dt.revoke({ id: b.id, userId: 1 })).toBe(1);
    expect(await dt.verifyToken(b.token)).toBeNull();
    expect(await dt.revoke({ userId: 1 })).toBe(1);
    expect(await dt.verifyToken(c.token)).toBeNull();
    expect(await dt.verifyToken(d.token)).not.toBeNull();
    expect((await dt.listTokens(1)).every((x) => x.revoked || x.expiresAt < 10_100_000)).toBe(true);
  });
});

describe('approval on another device', () => {
  it('the new device gets its token once after the signed-in person approves', async () => {
    const { dt } = setup();
    const req = await dt.startApproval({ name: 'My laptop', platform: 'windows', ip: '10.0.0.5' });
    expect(req.userCode).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect((await dt.pollApproval(req.requestId, req.deviceSecret)).status).toBe('pending');
    expect(await dt.describeRequest(req.userCode.toLowerCase().replace('-', ''), { approverKey: 1 })).toMatchObject({ name: 'My laptop', ip: '10.0.0.5' });
    await dt.approve(req.userCode, { approver: alice });
    const got = await dt.pollApproval(req.requestId, req.deviceSecret);
    expect(got.status).toBe('approved');
    expect(await dt.verifyToken(got.token)).toMatchObject({ userId: 1 });
    expect((await dt.pollApproval(req.requestId, req.deviceSecret)).status).toBe('expired'); // the token is handed out once
  });
  it('a wrong secret learns nothing; a denial and a timeout end the request', async () => {
    const { dt, clock } = setup({ requestTtlMs: 1000 });
    const r1 = await dt.startApproval({});
    expect((await dt.pollApproval(r1.requestId, 'wrong')).status).toBe('unknown');
    await dt.approve(r1.userCode, { approver: alice, approve: false });
    expect((await dt.pollApproval(r1.requestId, r1.deviceSecret)).status).toBe('denied');
    const r2 = await dt.startApproval({});
    clock.advance(1001);
    expect((await dt.pollApproval(r2.requestId, r2.deviceSecret)).status).toBe('expired');
    await expect(dt.approve(r2.userCode, { approver: alice })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('limits open requests per address, and guesses of the code', async () => {
    const { dt } = setup({ maxPendingPerIp: 2, maxCodeTries: 3 });
    await dt.startApproval({ ip: '1.1.1.1' }); await dt.startApproval({ ip: '1.1.1.1' });
    await expect(dt.startApproval({ ip: '1.1.1.1' })).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    await dt.startApproval({ ip: '2.2.2.2' });
    for (let i = 0; i < 3; i++) await dt.describeRequest('AAAA-AAAA', { approverKey: 9 });
    await expect(dt.describeRequest('AAAA-AAAA', { approverKey: 9 })).rejects.toMatchObject({ code: 'TOO_MANY_TRIES' });
  });
  it('canApprove can demand more (a second factor) for some accounts', async () => {
    const { dt } = setup({ canApprove: ({ approver }) => approver.role !== 'admin' });
    const r = await dt.startApproval({});
    await expect(dt.approve(r.userCode, { approver: alice })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await dt.approve(r.userCode, { approver: { id: 2, username: 'bob', role: 'operator' } });
    expect((await dt.pollApproval(r.requestId, r.deviceSecret)).status).toBe('approved');
  });
});

describe('pairing by an administrator', () => {
  it('a code works once, only in time, and the QR text round-trips', async () => {
    const { dt, clock } = setup({ pairingTtlMs: 5000 });
    const { code } = await dt.createPairing({ userId: 2, createdBy: 'alice' });
    const uri = pairingUri('https://srv.example:9002/some/path', code);
    expect(parsePairingUri(uri)).toEqual({ server: 'https://srv.example:9002', code });
    expect(parsePairingUri('https://x')).toBeNull();
    const got = await dt.redeemPairing(code, { name: 'Tablet', platform: 'android' });
    expect(await dt.verifyToken(got.token)).toMatchObject({ userId: 2, name: 'Tablet' });
    await expect(dt.redeemPairing(code)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const late = await dt.createPairing({ userId: 2 });
    clock.advance(5001);
    await expect(dt.redeemPairing(late.code)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('normalizeCode accepts what a person types', () => {
    expect(normalizeCode('ab3d 7kmn')).toBe('AB3D-7KMN');
    expect(normalizeCode('AB3D-7KMN')).toBe('AB3D-7KMN');
  });
});

describe('bearerAuth and CSRF', () => {
  async function app(dt, db) {
    const a = express();
    a.use(express.json());
    a.use(dt.bearerAuth({ loadUser: (id) => { const u = db.get('SELECT id, username, disabled FROM users WHERE id = ?', [id]); return u && !u.disabled ? u : null; } }));
    a.use(csrfProtection());
    a.post('/act', (req, res) => res.json({ user: req.user?.username ?? null, how: req.authMethod ?? 'none' }));
    const s = await new Promise((r) => { const x = a.listen(0, '127.0.0.1', () => r(x)); });
    servers.push(s);
    return `http://127.0.0.1:${s.address().port}/act`;
  }
  it('a token sets req.user and passes CSRF even with a foreign Origin; bad and disabled are 401; no header is left alone', async () => {
    const { db, dt } = setup();
    const url = await app(dt, db);
    const { token } = await dt.issueToken({ userId: 1 });
    const ok = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'http://tauri.localhost', 'content-type': 'application/json' }, body: '{}' });
    expect(await ok.json()).toEqual({ user: 'alice', how: 'bearer' });
    const bad = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer dft_' + 'b'.repeat(43) }, body: '{}' });
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toContain('invalid_token');
    db.run('UPDATE users SET disabled = 1 WHERE id = 1');
    expect((await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' })).status).toBe(401);
    const noHeader = await fetch(url, { method: 'POST', headers: { origin: 'http://evil.example', 'content-type': 'application/json' }, body: '{}' });
    expect(noHeader.status).toBe(403); // an ordinary cross-origin request is still refused
  });
});

describe('audit', () => {
  it('writes device.* entries', async () => {
    const { db, dt } = setup();
    const r = await dt.startApproval({ name: 'x' });
    await dt.approve(r.userCode, { approver: alice });
    await dt.pollApproval(r.requestId, r.deviceSecret);
    const actions = db.all('SELECT action FROM audit_log').map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['device.request.approve', 'device.token.issue']));
  });
});

describe('revoking all but one device', () => {
  it('keeps the named device and signs out the rest', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    ensureAuthTables(db);
    db.run("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'a', 'x', 'operator')");
    const dt = createDeviceTokens({ db });
    const keep = await dt.issueToken({ userId: 1, name: 'keep' });
    const gone = await dt.issueToken({ userId: 1, name: 'gone' });
    const keepId = (await dt.verifyToken(keep.token)).id;
    expect(await dt.revoke({ userId: 1, exceptId: keepId })).toBe(1);
    expect(await dt.verifyToken(keep.token)).not.toBeNull();
    expect(await dt.verifyToken(gone.token)).toBeNull();
  });
});

describe('device tokens: critical audit (B2)', () => {
  it('revoke and freeze are undone when the audit entry cannot be written', async () => {
    const { db, dt } = setup();
    const { id } = await dt.issueToken({ userId: 1, name: 'Phone', platform: 'android' });
    await ensureAuditTableAsync(db);
    db.exec("CREATE TRIGGER audit_down BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'audit down'); END");
    await expect(dt.revoke({ id })).rejects.toThrow(/audit down/);
    await expect(dt.freeze(id)).rejects.toThrow(/audit down/);
    expect(db.get('SELECT revoked_at, frozen_at FROM device_tokens WHERE id = ?', [id])).toEqual({ revoked_at: null, frozen_at: null });
    db.exec('DROP TRIGGER audit_down');
    expect(await dt.revoke({ id })).toBe(1);
  });
});
