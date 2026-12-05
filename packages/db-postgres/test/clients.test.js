import { describe, it, expect, afterAll } from 'vitest';
import { openTestDb, pgConfigured } from './support/pg-test-db.js';
import express from 'express';
import { deviceTokens, sync, clientApi } from '@das-forge/core';
import { createPolicy, ensurePolicyTableAsync } from '@das-forge/core/policy';
import { requireAuth, csrfProtection } from '@das-forge/core/http';
import { ensureAuthTablesAsync, createUserAsync } from '@das-forge/core/auth';
import { ensureAuditTableAsync } from '@das-forge/core/audit';

// Server side of the client platform (0.1.428-0.1.436) over PostgreSQL: tokens of devices, the change feed, legal acceptances.
describe.skipIf(!pgConfigured)('clients on PostgreSQL', () => {
  let db;
  const ready = async () => { db ??= await openTestDb(); return db; };
  afterAll(async () => { await db?.close(); });

  it('device tokens: issue, verify, list, revoke', async () => {
    const d = await ready();
    await ensureAuditTableAsync(d);
    await ensureAuthTablesAsync(d);
    const u = await createUserAsync(d, { username: 'ann', passwordHash: 'h', role: 'admin' });
    await deviceTokens.ensureDeviceTokenTablesAsync(d);
    const dt = deviceTokens.createDeviceTokens({ db: d });
    const { token, id } = await dt.issueToken({ userId: u.id, name: 'Phone', platform: 'android' });
    expect(await dt.verifyToken(token)).toMatchObject({ id, userId: u.id, name: 'Phone' });
    expect((await dt.listTokens(u.id)).length).toBe(1);
    expect(await dt.revoke({ id, userId: u.id })).toBe(1);
    expect(await dt.verifyToken(token)).toBeNull();
  });

  it('device pairing code is redeemed once', async () => {
    const d = await ready();
    const dt = deviceTokens.createDeviceTokens({ db: d });
    const row = await d.get('SELECT id FROM users WHERE username = ?', ['ann']);
    const p = await dt.createPairing({ userId: Number(row.id), createdBy: 1 });
    const first = await dt.redeemPairing(p.code, { name: 'Tablet' });
    expect(first.token).toMatch(/^dft_/);
    await expect(dt.redeemPairing(p.code, { name: 'Again' })).rejects.toThrow();
  });

  it('sync: the feed gives the end state per record and survives a purge', async () => {
    const d = await ready();
    const s = sync.createSync({ db: d });
    const rows = new Map();
    s.register('item', { get: (_u, id) => rows.get(id) ?? null, page: () => ({ items: [...rows.values()], next: null }) });
    rows.set('a', { id: 'a', version: 1 }); await s.record('item', 'a', 'upsert');
    rows.set('a', { id: 'a', version: 2 }); await s.record('item', 'a', 'upsert');
    rows.set('b', { id: 'b', version: 1 }); await s.record('item', 'b', 'upsert');
    const r = await s.changes({ user: { id: 1 }, since: 0 });
    expect(r.changes.map((c) => c.id)).toEqual(['a', 'b']);
    expect(r.changes[0].record.version).toBe(2);
    expect(await s.head()).toBeGreaterThan(0);
    await s.purge();
  });

  it('client API: the legal text is accepted once per version, over HTTP with a device token', async () => {
    const d = await ready();
    await ensurePolicyTableAsync(d);
    const dt = deviceTokens.createDeviceTokens({ db: d });
    const policy = createPolicy({ db: d, appName: 'Test' });
    const client = clientApi.createClientApi({ db: d, policy, deviceTokens: dt, appName: 'Test', appVersion: '1.0.0' });
    const app = express();
    app.use(express.json());
    app.use(dt.bearerAuth({ loadUser: (id) => d.get('SELECT id, username, role FROM users WHERE id = ?', [id]) }));
    app.use(csrfProtection());
    client.mount({ app, requireAuth });
    const srv = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    try {
      const u = await d.get('SELECT id FROM users WHERE username = ?', ['ann']);
      const { token } = await dt.issueToken({ userId: Number(u.id), name: 'Phone' });
      const base = `http://127.0.0.1:${srv.address().port}`;
      const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
      const st = (await call('GET', '/api/me/legal')).body;
      expect(st.upToDate).toBe(false);
      const v = st.pending[0].version;
      expect((await call('POST', '/api/me/legal/accept', { kind: 'license', version: v })).body).toEqual({ accepted: true, already: false });
      expect((await call('POST', '/api/me/legal/accept', { kind: 'license', version: v })).body).toEqual({ accepted: true, already: true });
      expect((await call('GET', '/api/me/legal')).body.upToDate).toBe(true);
      expect((await call('GET', '/api/me/devices')).body.devices?.length ?? (await call('GET', '/api/me/devices')).body.length).toBeGreaterThan(0);
    } finally { await new Promise((r) => srv.close(r)); }
  });
});
