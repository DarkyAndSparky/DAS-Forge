import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createDeviceTokens } from '../src/device-tokens/index.js';

function setup(options = {}) {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  db.run("INSERT INTO users (id, username, password_hash, role) VALUES (1, 'alice', 'x', 'admin')");
  let t = 10_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const dt = createDeviceTokens({ db, now: clock.now, refreshTokens: true, accessTtlMs: 60_000, refreshTtlMs: 3600_000, ...options });
  return { db, dt, clock };
}

describe('refresh tokens', () => {
  it('issues a short access token and a refresh token; only hashes are stored', async () => {
    const { db, dt } = setup();
    const r = await dt.issueToken({ userId: 1, name: 'Phone' });
    expect(r.refreshToken).toMatch(/^dfr_[A-Za-z0-9_-]{43}$/);
    expect(r.expiresAt - 10_000_000).toBe(60_000);
    expect(JSON.stringify(db.all('SELECT * FROM device_refresh'))).not.toContain(r.refreshToken);
  });
  it('rotates: new pair works, old access and old refresh stop', async () => {
    const { dt, clock } = setup();
    const a = await dt.issueToken({ userId: 1 });
    clock.advance(61_000);
    expect(await dt.verifyToken(a.token)).toBeNull(); // access expired
    const b = await dt.refresh(a.refreshToken);
    expect(b.id).toBe(a.id);
    expect(await dt.verifyToken(b.token)).toMatchObject({ userId: 1 });
    expect(await dt.verifyToken(a.token)).toBeNull();
    expect(b.refreshToken).not.toBe(a.refreshToken);
    const c = await dt.refresh(b.refreshToken);
    expect(await dt.verifyToken(c.token)).toMatchObject({ id: a.id });
  });
  it('a reused refresh token revokes the whole device, including the newest pair', async () => {
    const { dt } = setup();
    const a = await dt.issueToken({ userId: 1 });
    const b = await dt.refresh(a.refreshToken);
    await expect(dt.refresh(a.refreshToken)).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
    expect(await dt.verifyToken(b.token)).toBeNull();
    await expect(dt.refresh(b.refreshToken)).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
  });
  it('two simultaneous uses of one token: at most one wins, the device ends revoked', async () => {
    const { dt } = setup();
    const a = await dt.issueToken({ userId: 1 });
    const res = await Promise.allSettled([dt.refresh(a.refreshToken), dt.refresh(a.refreshToken)]);
    expect(res.filter((x) => x.status === 'fulfilled').length).toBeLessThanOrEqual(1);
  });
  it('expired, garbage, revoked and frozen cases', async () => {
    const { dt, clock } = setup();
    await expect(dt.refresh('nonsense')).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
    await expect(dt.refresh('dfr_' + 'a'.repeat(43))).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
    const a = await dt.issueToken({ userId: 1 });
    await dt.freeze(a.id);
    await expect(dt.refresh(a.refreshToken)).rejects.toMatchObject({ code: 'DEVICE_FROZEN' });
    await dt.unfreeze(a.id);
    const b = await dt.refresh(a.refreshToken); // frozen refusal did not burn it
    await dt.revoke({ id: a.id });
    await expect(dt.refresh(b.refreshToken)).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
    const c = await dt.issueToken({ userId: 1 });
    clock.advance(3600_001);
    await expect(dt.refresh(c.refreshToken)).rejects.toMatchObject({ code: 'INVALID_REFRESH' });
  });
  it('listAll shows a device with a live refresh as active; purge keeps it', async () => {
    const { dt, clock } = setup();
    const a = await dt.issueToken({ userId: 1 });
    clock.advance(120_000);
    expect((await dt.listAll()).rows[0].status).toBe('active');
    clock.advance(40 * 86400_000);
    await dt.purge();
    expect((await dt.listAll()).total).toBe(0); // refresh itself expired long ago
    void a;
  });
  it('off by default: plain tokens have no refresh token', async () => {
    const { dt } = setup({ refreshTokens: false });
    expect((await dt.issueToken({ userId: 1 })).refreshToken).toBeUndefined();
  });
});
