import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { createIdempotency } from '../src/http/index.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

async function setup(options = {}, handler) {
  const db = createSqliteAdapter({ file: ':memory:' });
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const idem = createIdempotency({ db, now: clock.now, ...options });
  await idem.ready();
  const runs = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { const u = req.get('x-user'); if (u) req.user = { id: u }; next(); });
  app.post('/orders', idem, handler ?? ((req, res) => { runs.push(req.body); res.status(201).set('Location', `/orders/${runs.length}`).json({ id: runs.length, item: req.body.item }); }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  servers.push(server);
  const url = `http://127.0.0.1:${server.address().port}/orders`;
  const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-user': 'alice', ...headers }, body: JSON.stringify(body) });
  return { db, clock, idem, runs, post };
}

describe('Idempotency-Key', () => {
  it('a repeat with the same key gets the same answer and the handler runs once', async () => {
    const { post, runs } = await setup();
    const first = await post({ item: 'стол' }, { 'Idempotency-Key': 'k-1' });
    const second = await post({ item: 'стол' }, { 'Idempotency-Key': 'k-1' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(second.headers.get('location')).toBe('/orders/1');
    expect(second.headers.get('idempotent-replayed')).toBe('true');
    expect(first.headers.get('idempotent-replayed')).toBeNull();
    expect(runs).toHaveLength(1);
  });

  it('without a key the request runs every time; with required: true it is refused', async () => {
    const { post, runs } = await setup();
    await post({ item: 'a' }); await post({ item: 'a' });
    expect(runs).toHaveLength(2);
    const strict = await setup({ required: true });
    const r = await strict.post({ item: 'a' });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(strict.runs).toHaveLength(0);
  });

  it('refuses a key of the wrong shape, and a signed-out caller', async () => {
    const { post } = await setup();
    for (const key of ['with space', 'é'.repeat(3), 'x'.repeat(256)]) {
      const r = await post({ item: 'a' }, { 'Idempotency-Key': key }).catch(() => null);
      if (r) expect(r.status).toBe(400);
    }
    const anon = await post({ item: 'a' }, { 'Idempotency-Key': 'k', 'x-user': '' });
    expect(anon.status).toBe(401);
  });

  it('the same key with another body is refused (422); the same key from another user is a separate key', async () => {
    const { post, runs } = await setup();
    await post({ item: 'стол' }, { 'Idempotency-Key': 'k-2' });
    const other = await post({ item: 'стул' }, { 'Idempotency-Key': 'k-2' });
    expect(other.status).toBe(422);
    expect((await other.json()).error).toBe('IDEMPOTENCY_KEY_REUSED');
    const bob = await post({ item: 'стул' }, { 'Idempotency-Key': 'k-2', 'x-user': 'bob' });
    expect(bob.status).toBe(201);
    expect(runs).toHaveLength(2);
  });

  it('while the first request runs a repeat gets 409 with Retry-After; afterwards the answer is replayed', async () => {
    let release; const gate = new Promise((r) => { release = r; });
    let n = 0;
    const { post } = await setup({}, async (req, res) => { n += 1; await gate; res.status(201).json({ n }); });
    const first = post({ item: 'a' }, { 'Idempotency-Key': 'slow' });
    await new Promise((r) => setTimeout(r, 50));
    const during = await post({ item: 'a' }, { 'Idempotency-Key': 'slow' });
    expect(during.status).toBe(409);
    expect(during.headers.get('retry-after')).toBe('1');
    expect((await during.json()).error).toBe('IDEMPOTENCY_IN_PROGRESS');
    release();
    expect((await first).status).toBe(201);
    await new Promise((r) => setTimeout(r, 50)); // the answer is stored after it is sent
    const after = await post({ item: 'a' }, { 'Idempotency-Key': 'slow' });
    expect(await after.json()).toEqual({ n: 1 });
    expect(n).toBe(1);
  });

  it('a 5xx answer is not kept: the retry runs again', async () => {
    let n = 0;
    const { post } = await setup({}, (req, res) => { n += 1; if (n === 1) return res.status(500).json({ error: 'BOOM' }); return res.status(201).json({ n }); });
    expect((await post({ item: 'a' }, { 'Idempotency-Key': 'k-5' })).status).toBe(500);
    await new Promise((r) => setTimeout(r, 50));
    const retry = await post({ item: 'a' }, { 'Idempotency-Key': 'k-5' });
    expect(retry.status).toBe(201);
    expect(n).toBe(2);
  });

  it('a key that was never finished is taken over after lockMs; an expired key runs again', async () => {
    const { post, db, clock, runs } = await setup({ lockMs: 5000, ttlMs: 60_000 });
    db.run(`INSERT INTO idempotency_keys (scope, key, fingerprint, state, created_at, expires_at) VALUES ('alice', 'stuck', 'other', 'pending', ?, ?)`, [clock.now(), clock.now() + 60_000]);
    // same fingerprint is needed for a takeover: run once to learn it, then rewrite the stored one
    const probe = await post({ item: 'a' }, { 'Idempotency-Key': 'probe' });
    const fp = db.get(`SELECT fingerprint FROM idempotency_keys WHERE key = 'probe'`).fingerprint;
    expect(probe.status).toBe(201);
    db.run(`UPDATE idempotency_keys SET fingerprint = ? WHERE key = 'stuck'`, [fp]);
    expect((await post({ item: 'a' }, { 'Idempotency-Key': 'stuck' })).status).toBe(409);
    clock.advance(6000);
    expect((await post({ item: 'a' }, { 'Idempotency-Key': 'stuck' })).status).toBe(201);
    expect(runs).toHaveLength(2);
    clock.advance(120_000);
    expect((await post({ item: 'a' }, { 'Idempotency-Key': 'probe' })).status).toBe(201);
    expect(runs).toHaveLength(3);
  });

  it('a streamed or oversized answer is not kept, and purgeExpired forgets old keys', async () => {
    const { post, db, clock, idem } = await setup({ maxBodyBytes: 20 }, (req, res) => res.status(201).json({ text: 'a long answer, longer than twenty bytes' }));
    await post({ item: 'a' }, { 'Idempotency-Key': 'big' });
    await new Promise((r) => setTimeout(r, 50));
    expect(db.get(`SELECT COUNT(*) AS n FROM idempotency_keys WHERE key = 'big'`).n).toBe(0);
    const s = await setup({}, (req, res) => { res.write('{"a":'); res.end('1}'); });
    await s.post({ item: 'a' }, { 'Idempotency-Key': 's' });
    await new Promise((r) => setTimeout(r, 50));
    expect(s.db.get(`SELECT COUNT(*) AS n FROM idempotency_keys`).n).toBe(0);
    const k = await setup();
    await k.post({ item: 'a' }, { 'Idempotency-Key': 'old' });
    k.clock.advance(48 * 3600_000);
    expect(await k.idem.purgeExpired()).toBe(1);
    expect(clock).toBeDefined();
    expect(idem).toBeDefined();
    expect(db).toBeDefined();
  });
});
