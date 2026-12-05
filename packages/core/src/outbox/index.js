import { createHmac, randomBytes } from 'node:crypto';
import { asyncDb } from '../database/async.js';
import { backoffDelay } from '../util/backoff.js';
import { assertOutboundUrl } from '../http/outbound.js';
import { safeFetch } from '../http/safe-fetch.js';

/**
 * Transactional outbox: an event or an outgoing call is written to the database IN THE SAME TRANSACTION as the change that caused it,
 * and a background pass delivers it afterwards. Either both the change and the message exist, or neither does: no "order saved, the
 * notification lost" when the process dies between the two, and no "notification sent, the order rolled back".
 *
 * ```js
 * import { outbox } from '@das-forge/core';
 * const box = outbox.createOutbox({ db, handlers: { 'order.created': outbox.webhookHandler({ url, secret }) } });
 * await box.ready();
 * await asyncDb(db).transaction(async (tx) => {
 *   await tx.run('INSERT INTO orders ...', [...]);
 *   await box.enqueue('order.created', { orderId }, { tx, dedupeKey: `order:${orderId}` });   // commits or rolls back with the order
 * });
 * box.start();                                              // delivers in the background, retries with growing pauses
 * ```
 * Delivery is AT LEAST ONCE: a handler may run twice for one message (it succeeded, the process died before it was written down), so a handler
 * must be safe to repeat; `ctx.id` is stable across the attempts and is the number to deduplicate by on the other side. Messages of one topic
 * are not delivered in a guaranteed order. A message that keeps failing becomes `dead` (see `deadLetters`, `retry`) instead of blocking others.
 * The mail queue (`email.createEmailQueue`) is the same idea for e-mail.
 *
 * @param {{ db: object, handlers: Record<string, (payload:any, ctx:{id:number, topic:string, attempt:number, signal:AbortSignal})=>Promise<void>>,
 *   maxAttempts?: number, baseDelayMs?: number, maxDelayMs?: number, lockMs?: number, batchSize?: number, handlerTimeoutMs?: number,
 *   logger?: any, now?: ()=>number, random?: ()=>number }} options
 */
export function createOutbox({ db, handlers = {}, maxAttempts = 8, baseDelayMs = 30_000, maxDelayMs = 6 * 3600_000, lockMs = 300_000, batchSize = 20, handlerTimeoutMs = 30_000, logger = null, now = Date.now, random = Math.random } = {}) {
  if (!db) throw new TypeError('createOutbox: db is required');
  for (const [topic, fn] of Object.entries(handlers)) if (typeof fn !== 'function') throw new TypeError(`createOutbox: the handler of "${topic}" is not a function`);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new RangeError('createOutbox: maxAttempts is a whole number of at least 1');
  const a = asyncDb(db);
  let table = null;
  const ready = () => (table ??= ensureOutboxTableAsync(a));
  let running = false; let timer = null;

  /** Writes the message. Pass `tx` (the transaction of the change that caused it) so both commit or roll back together. `dedupeKey` makes a second enqueue of the same thing a no-op. */
  async function enqueue(topic, payload, { tx, dedupeKey = null, delayMs = 0 } = {}) {
    if (typeof topic !== 'string' || !TOPIC_OK.test(topic)) throw new TypeError('outbox: topic is 1-100 letters, digits and . _ : -');
    if (dedupeKey !== null && (typeof dedupeKey !== 'string' || dedupeKey === '' || dedupeKey.length > 200)) throw new TypeError('outbox: dedupeKey is a text of 1-200 characters');
    const text = JSON.stringify(payload ?? null);
    if (text === undefined || Buffer.byteLength(text) > MAX_PAYLOAD) throw new RangeError(`outbox: the payload must be JSON of at most ${MAX_PAYLOAD} bytes`);
    await ready();
    const d = tx ? asyncDb(tx) : a;
    const t = now();
    const r = await d.run(`INSERT INTO ${TABLE} (topic, payload, status, attempts, next_attempt_at, dedupe_key, created_at) VALUES (?, ?, 'pending', 0, ?, ?, ?) ON CONFLICT (dedupe_key) DO NOTHING`, [topic, text, t + Math.max(0, Number(delayMs) || 0), dedupeKey, t]);
    if (Number(r.changes) === 1) return { id: Number(r.lastInsertRowid), duplicate: false };
    const existing = await d.get(`SELECT id FROM ${TABLE} WHERE dedupe_key = ?`, [dedupeKey]);
    return { id: existing ? Number(existing.id) : 0, duplicate: true };
  }

  async function deliver(row) {
    const attempt = Number(row.attempts) + 1;
    const handler = handlers[row.topic];
    const t = now();
    try {
      if (!handler) throw Object.assign(new Error(`no handler for "${row.topic}"`), { code: 'NO_HANDLER', permanent: true });
      let payload;
      try { payload = JSON.parse(row.payload); } catch { throw Object.assign(new Error('unreadable payload'), { code: 'BAD_PAYLOAD', permanent: true }); }
      const signal = AbortSignal.timeout(handlerTimeoutMs);
      await Promise.race([
        handler(payload, { id: Number(row.id), topic: row.topic, attempt, signal }),
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('handler timed out'), { code: 'HANDLER_TIMEOUT' })), { once: true })),
      ]);
      await a.run(`UPDATE ${TABLE} SET status = 'sent', payload = '{}', attempts = ?, locked_at = NULL, last_error = NULL, finished_at = ? WHERE id = ?`, [attempt, now(), row.id]);
      return 'sent';
    } catch (err) {
      const code = String(err?.code ?? 'HANDLER_FAILED').slice(0, 60);
      const message = `${code}: ${String(err?.message ?? err).slice(0, 240)}`;
      if (err?.permanent === true || attempt >= maxAttempts) {
        await a.run(`UPDATE ${TABLE} SET status = 'dead', attempts = ?, locked_at = NULL, last_error = ?, finished_at = ? WHERE id = ?`, [attempt, message, now(), row.id]);
        logger?.error?.('outbox message failed for good', { topic: row.topic, id: Number(row.id), attempts: attempt, code });
        return 'dead';
      }
      const delay = backoffDelay(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs, random });
      await a.run(`UPDATE ${TABLE} SET status = 'pending', attempts = ?, locked_at = NULL, last_error = ?, next_attempt_at = ? WHERE id = ?`, [attempt, message, t + delay, row.id]);
      logger?.warn?.('outbox message will be retried', { topic: row.topic, id: Number(row.id), attempts: attempt, code, retryInMs: delay });
      return 'retry';
    }
  }

  /** Delivers what is due (oldest first, at most `batchSize`). Never throws. @returns {Promise<{sent:number, retried:number, dead:number}>} */
  async function processDue() {
    const out = { sent: 0, retried: 0, dead: 0 };
    if (running) return out; // one pass at a time in a process
    running = true;
    try {
      await ready();
      const t = now();
      const due = await a.all(`SELECT id, topic, payload, status, attempts, locked_at FROM ${TABLE} WHERE (status = 'pending' AND next_attempt_at <= ?) OR (status = 'sending' AND locked_at <= ?) ORDER BY id LIMIT ?`, [t, t - lockMs, batchSize]);
      for (const row of due) {
        // claim: another process may run the same outbox; only one UPDATE finds the row still in the state we read
        const claimed = await a.run(`UPDATE ${TABLE} SET status = 'sending', locked_at = ? WHERE id = ? AND status = ? AND (locked_at IS NULL OR locked_at = ?)`, [now(), row.id, row.status, row.locked_at ?? -1]);
        if (Number(claimed.changes) !== 1) continue;
        const res = await deliver(row);
        if (res === 'sent') out.sent++; else if (res === 'retry') out.retried++; else out.dead++;
      }
    } catch (err) {
      logger?.error?.('outbox pass failed', { message: err?.message });
    } finally {
      running = false;
    }
    return out;
  }

  return {
    ready, enqueue, processDue,
    /** Starts the background pass (every `everyMs`, 5 s by default). The timer does not keep the process alive. */
    start({ everyMs = 5000 } = {}) {
      if (timer) return;
      const schedule = () => { timer = setTimeout(tick, everyMs); timer.unref?.(); };
      const tick = async () => { await processDue(); if (timer) schedule(); };
      schedule();
    },
    stop() { if (timer) { clearTimeout(timer); timer = null; } },
    /** How many messages wait, are being sent, are done or are dead. */
    async stats() {
      await ready();
      const rows = await a.all(`SELECT status, COUNT(*) AS n FROM ${TABLE} GROUP BY status`);
      const out = { pending: 0, sending: 0, sent: 0, dead: 0 };
      for (const r of rows) out[r.status] = Number(r.n);
      return out;
    },
    /** The messages that gave up, newest first (payload included, so an operator can see what was lost). */
    async deadLetters({ limit = 50 } = {}) {
      await ready();
      const rows = await a.all(`SELECT id, topic, payload, attempts, last_error AS lastError, created_at AS createdAt FROM ${TABLE} WHERE status = 'dead' ORDER BY id DESC LIMIT ?`, [Math.min(500, Math.max(1, Math.trunc(Number(limit)) || 50))]);
      return rows.map((r) => ({ ...r, id: Number(r.id), attempts: Number(r.attempts), createdAt: Number(r.createdAt), payload: safeJson(r.payload) }));
    },
    /** Puts a dead message back in the line (attempts start again). @returns {Promise<boolean>} false when there is no such dead message */
    async retry(id) {
      await ready();
      return Number((await a.run(`UPDATE ${TABLE} SET status = 'pending', attempts = 0, next_attempt_at = ?, last_error = NULL, finished_at = NULL WHERE id = ? AND status = 'dead'`, [now(), id])).changes) === 1;
    },
    /** Deletes finished (`sent`) messages older than `olderThanMs` (a week by default) and dead ones older than a month; returns how many. */
    async purgeFinished({ olderThanMs = 7 * 86_400_000, deadOlderThanMs = 30 * 86_400_000 } = {}) {
      await ready();
      const t = now();
      const s = await a.run(`DELETE FROM ${TABLE} WHERE status = 'sent' AND finished_at <= ?`, [t - olderThanMs]);
      const d = await a.run(`DELETE FROM ${TABLE} WHERE status = 'dead' AND finished_at <= ?`, [t - deadOlderThanMs]);
      return Number(s.changes) + Number(d.changes);
    },
  };
}

const TABLE = 'outbox';
const TOPIC_OK = /^[A-Za-z0-9._:-]{1,100}$/;
const MAX_PAYLOAD = 256 * 1024;
const safeJson = (t) => { try { return JSON.parse(t); } catch { return null; } };

/** The table; safe to call again. For PostgreSQL the application calls this once at start-up. */
export async function ensureOutboxTableAsync(db) {
  const a = asyncDb(db);
  await a.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL,
    locked_at INTEGER,
    last_error TEXT,
    dedupe_key TEXT UNIQUE,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  )`);
  await a.exec(`CREATE INDEX IF NOT EXISTS idx_${TABLE}_due ON ${TABLE} (status, next_attempt_at)`);
}

/** The key of a Standard Webhooks secret: "whsec_" + base64, or any other text as it is. */
const keyOf = (secret) => (secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret, 'utf8'));

/**
 * The signature headers of the Standard Webhooks scheme (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64 HMAC-SHA256 of "id.timestamp.body">`).
 * The receiver checks the signature with the same secret and rejects an old timestamp (replay).
 */
export function signWebhook({ id, body, secret, timestamp = Math.floor(Date.now() / 1000) }) {
  const sig = createHmac('sha256', keyOf(secret)).update(`${id}.${timestamp}.${body}`).digest('base64');
  return { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${sig}` };
}

/**
 * A handler that POSTs the payload as JSON to `url` (https only, outbound address policy applies) with a signature.
 * 2xx is success; 408, 425, 429 and 5xx are retried; other 4xx are final (the receiver says the message is wrong), the message goes `dead`.
 * The `webhook-id` is `msg_<outbox id>` and does not change between attempts: the receiver deduplicates by it.
 */
export function webhookHandler({ url, secret, timeoutMs = 10_000, headers = {}, fetchImpl = safeFetch } = {}) {
  const u = assertOutboundUrl(url, { label: 'webhookHandler', protocols: ['https:'] });
  if (typeof secret !== 'string' || secret.length < 16) throw new TypeError('webhookHandler: secret is a text of at least 16 characters (whsec_ + base64 is the usual form)');
  return async (payload, ctx) => {
    const body = JSON.stringify({ type: ctx.topic, data: payload });
    const res = await fetchImpl(u, { method: 'POST', redirect: 'error', signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)]), headers: { 'content-type': 'application/json', ...headers, ...signWebhook({ id: `msg_${ctx.id}`, body, secret }) }, body });
    if (res.ok) return;
    const retryable = res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
    throw Object.assign(new Error(`HTTP ${res.status}`), { code: `HTTP_${res.status}`, permanent: !retryable });
  };
}

/** A new random secret in the usual form: `whsec_` + 32 random bytes in base64. */
export const generateWebhookSecret = () => `whsec_${randomBytes(32).toString('base64')}`;
