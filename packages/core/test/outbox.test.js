import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { createSqliteAdapter } from '../src/database/index.js';
import { asyncDb } from '../src/database/async.js';
import { createOutbox, webhookHandler, signWebhook, generateWebhookSecret } from '../src/outbox/index.js';
import * as core from '../src/index.js';

function setup(handlers = {}, options = {}) {
  const db = createSqliteAdapter({ file: ':memory:' });
  db.exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, item TEXT)');
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const box = createOutbox({ db, handlers, now: clock.now, random: () => 0.5, baseDelayMs: 1000, ...options });
  return { db, clock, box, a: asyncDb(db) };
}

describe('outbox: the message is written with the change, or not at all', () => {
  it('a committed transaction leaves the order and the message; a rolled back one leaves neither', async () => {
    const { box, a, db } = setup({ 'order.created': async () => {} });
    await box.ready();
    await a.transaction(async (tx) => { await tx.run('INSERT INTO orders (item) VALUES (?)', ['стол']); await box.enqueue('order.created', { item: 'стол' }, { tx }); });
    await expect(a.transaction(async (tx) => { await tx.run('INSERT INTO orders (item) VALUES (?)', ['стул']); await box.enqueue('order.created', { item: 'стул' }, { tx }); throw new Error('rollback'); })).rejects.toThrow('rollback');
    expect(db.all('SELECT item FROM orders').map((r) => r.item)).toEqual(['стол']);
    expect(await box.stats()).toMatchObject({ pending: 1 });
  });

  it('a dedupeKey makes the second enqueue of the same thing a no-op', async () => {
    const { box } = setup();
    const first = await box.enqueue('t', { a: 1 }, { dedupeKey: 'order:1' });
    const second = await box.enqueue('t', { a: 1 }, { dedupeKey: 'order:1' });
    expect(first.duplicate).toBe(false);
    expect(second).toEqual({ id: first.id, duplicate: true });
    expect((await box.stats()).pending).toBe(1);
    const none = await box.enqueue('t', 1); const none2 = await box.enqueue('t', 1);
    expect(none.id).not.toBe(none2.id); // no key: nothing to deduplicate by
  });

  it('refuses a bad topic, a bad key and a payload that is not JSON or too big', async () => {
    const { box } = setup();
    await expect(box.enqueue('bad topic!', {})).rejects.toThrow(TypeError);
    await expect(box.enqueue('t', {}, { dedupeKey: '' })).rejects.toThrow(TypeError);
    await expect(box.enqueue('t', { big: 'x'.repeat(300_000) })).rejects.toThrow(RangeError);
    await expect(box.enqueue('t', undefined)).resolves.toBeDefined(); // undefined is stored as null
  });
});

describe('outbox: delivery', () => {
  it('delivers once, hands over the payload and a stable id, and wipes the payload after success', async () => {
    const seen = [];
    const { box, a } = setup({ ping: async (p, ctx) => { seen.push([p, ctx.id, ctx.topic, ctx.attempt]); } });
    const { id } = await box.enqueue('ping', { n: 1 });
    expect(await box.processDue()).toEqual({ sent: 1, retried: 0, dead: 0 });
    expect(await box.processDue()).toEqual({ sent: 0, retried: 0, dead: 0 });
    expect(seen).toEqual([[{ n: 1 }, id, 'ping', 1]]);
    expect((await a.get('SELECT payload, status FROM outbox WHERE id = ?', [id]))).toEqual({ payload: '{}', status: 'sent' });
  });

  it('a failing handler is retried with growing pauses, then the message goes dead and can be put back', async () => {
    let calls = 0;
    const { box, clock } = setup({ flaky: async () => { calls += 1; throw Object.assign(new Error('down'), { code: 'DOWN' }); } }, { maxAttempts: 3 });
    const { id } = await box.enqueue('flaky', { k: 1 });
    expect(await box.processDue()).toMatchObject({ retried: 1 });
    expect(await box.processDue()).toEqual({ sent: 0, retried: 0, dead: 0 }); // not due yet
    clock.advance(1500);
    expect(await box.processDue()).toMatchObject({ retried: 1 });
    clock.advance(10_000);
    expect(await box.processDue()).toMatchObject({ dead: 1 });
    expect(calls).toBe(3);
    const dead = await box.deadLetters();
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({ id, topic: 'flaky', attempts: 3, payload: { k: 1 } });
    expect(dead[0].lastError).toContain('DOWN');
    expect(await box.retry(id)).toBe(true);
    expect(await box.retry(id)).toBe(false);
    expect((await box.stats()).pending).toBe(1);
  });

  it('a permanent failure and a missing handler go dead at once', async () => {
    const { box } = setup({ nope: async () => { throw Object.assign(new Error('rejected'), { permanent: true }); } });
    await box.enqueue('nope', {}); await box.enqueue('unknown', {});
    expect(await box.processDue()).toMatchObject({ dead: 2 });
    expect((await box.deadLetters()).map((d) => d.lastError.split(':')[0]).sort()).toEqual(['HANDLER_FAILED', 'NO_HANDLER']);
  });

  it('a handler that hangs is stopped at the time limit; a row claimed by a process that died is taken again after lockMs', async () => {
    const { box, a, clock } = setup({ slow: () => new Promise(() => {}) }, { handlerTimeoutMs: 30, lockMs: 5000 });
    await box.enqueue('slow', {});
    expect(await box.processDue()).toMatchObject({ retried: 1 });
    expect((await box.stats()).pending).toBe(1);
    await a.run(`UPDATE outbox SET status = 'sending', locked_at = ?`, [clock.now()]);
    expect(await box.processDue()).toEqual({ sent: 0, retried: 0, dead: 0 }); // still in progress
    clock.advance(6000);
    expect(await box.processDue()).toMatchObject({ retried: 1 }); // picked up again (and hangs again)
  });

  it('a delay holds the message back; purgeFinished removes old finished messages', async () => {
    const { box, clock } = setup({ ok: async () => {} });
    await box.enqueue('ok', {}, { delayMs: 5000 });
    expect(await box.processDue()).toEqual({ sent: 0, retried: 0, dead: 0 });
    clock.advance(5000);
    expect(await box.processDue()).toMatchObject({ sent: 1 });
    expect(await box.purgeFinished()).toBe(0);
    clock.advance(8 * 86_400_000);
    expect(await box.purgeFinished()).toBe(1);
  });

  it('two passes at once do not deliver a message twice; the barrel exports the module', async () => {
    let calls = 0;
    const { box } = setup({ once: async () => { calls += 1; await new Promise((r) => setTimeout(r, 20)); } });
    await box.enqueue('once', {});
    await Promise.all([box.processDue(), box.processDue()]);
    expect(calls).toBe(1);
    expect(typeof core.outbox.createOutbox).toBe('function');
  });

  it('start() delivers in the background and stop() ends it', async () => {
    const seen = [];
    const db = createSqliteAdapter({ file: ':memory:' });
    const box = createOutbox({ db, handlers: { bg: async (p) => { seen.push(p); } } });
    await box.enqueue('bg', 7);
    box.start({ everyMs: 10 });
    await new Promise((r) => setTimeout(r, 120));
    box.stop();
    expect(seen).toEqual([7]);
  });
});

describe('webhookHandler', () => {
  const secret = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

  it('signs "id.timestamp.body" the Standard Webhooks way, with a message id that does not change between attempts', () => {
    const h = signWebhook({ id: 'msg_5', body: '{"a":1}', secret, timestamp: 1700000000 });
    const expected = createHmac('sha256', Buffer.from('0123456789abcdef0123456789abcdef')).update('msg_5.1700000000.{"a":1}').digest('base64');
    expect(h).toEqual({ 'webhook-id': 'msg_5', 'webhook-timestamp': '1700000000', 'webhook-signature': `v1,${expected}` });
    expect(generateWebhookSecret()).toMatch(/^whsec_[A-Za-z0-9+/=]{40,}$/);
  });

  it('posts JSON with the signature; 2xx is done, 5xx and 429 are retried, other 4xx are final', async () => {
    const sent = [];
    let status = 200;
    const fetchImpl = async (url, init) => { sent.push({ url: String(url), init }); return { ok: status < 300, status }; };
    const { box } = setup({ 'order.created': webhookHandler({ url: 'https://hooks.example.org/in', secret, fetchImpl }) });
    await box.enqueue('order.created', { id: 9 });
    expect(await box.processDue()).toMatchObject({ sent: 1 });
    expect(sent[0].url).toBe('https://hooks.example.org/in');
    expect(JSON.parse(sent[0].init.body)).toEqual({ type: 'order.created', data: { id: 9 } });
    expect(sent[0].init.headers['webhook-id']).toMatch(/^msg_\d+$/);
    expect(sent[0].init.redirect).toBe('error');
    status = 503; await box.enqueue('order.created', { id: 10 });
    expect(await box.processDue()).toMatchObject({ retried: 1 });
    const other = setup({ x: webhookHandler({ url: 'https://hooks.example.org/in', secret, fetchImpl }) });
    status = 429; await other.box.enqueue('x', {});
    expect(await other.box.processDue()).toMatchObject({ retried: 1 });
    status = 400; const third = setup({ x: webhookHandler({ url: 'https://hooks.example.org/in', secret, fetchImpl }) });
    await third.box.enqueue('x', {});
    expect(await third.box.processDue()).toMatchObject({ dead: 1 });
  });

  it('refuses an address the outbound policy forbids (cloud metadata), a plain http address and a short secret', () => {
    expect(() => webhookHandler({ url: 'http://hooks.example.org/in', secret })).toThrow();
    expect(() => webhookHandler({ url: 'https://169.254.169.254/latest', secret })).toThrow();
    expect(() => webhookHandler({ url: 'https://hooks.example.org/in', secret: 'short' })).toThrow(TypeError);
  });
});
