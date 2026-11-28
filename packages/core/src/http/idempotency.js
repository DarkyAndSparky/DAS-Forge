import { createHash } from 'node:crypto';
import { asyncDb } from '../database/async.js';
import { sendError } from './respond.js';

/**
 * `Idempotency-Key` for routes that must not run twice (payments, orders, "send"): the client puts a unique key in the header; a
 * repeat of the same request (a lost answer, a double click, a retry after a timeout) gets THE SAME answer back and the handler
 * does not run again. The approach follows the IETF draft "The Idempotency-Key HTTP Header Field".
 *
 * ```js
 * const idem = http.createIdempotency({ db });
 * await idem.ready();                                   // creates the table
 * app.post('/orders', http.requireAuth(), idem, handler);   // after the sign-in guard and the body parser
 * ```
 * Rules:
 * - the key is 1-255 visible ASCII characters; it is kept per user (a key of one user never answers another) for `ttlMs` (a day);
 * - the same key with a different method, address or body is refused (422 IDEMPOTENCY_KEY_REUSED): it is a client bug, not a retry;
 * - while the first request is still running, a repeat gets 409 IDEMPOTENCY_IN_PROGRESS with Retry-After; if the first one died, the
 *   key is free again after `lockMs`;
 * - a stored answer is replayed with its status, Content-Type and Location, and the header `Idempotent-Replayed: true`;
 * - 5xx answers are not kept (the retry should run again); neither are streamed or oversized answers (`maxBodyBytes`), the key is released;
 * - without a key the request goes on as usual, or is refused (400 IDEMPOTENCY_KEY_REQUIRED) with `required: true`.
 * Limits: one database for all server processes means the guarantee holds across processes; a client that changes the key gets a new run.
 *
 * @param {{ db: object, ttlMs?: number, lockMs?: number, methods?: string[], required?: boolean, maxBodyBytes?: number,
 *   scope?: (req:any)=>string|number|null|undefined, now?: ()=>number }} options
 */
export function createIdempotency({ db, ttlMs = 24 * 3600_000, lockMs = 60_000, methods = ['POST', 'PATCH'], required = false, maxBodyBytes = 256 * 1024, scope, now = Date.now } = {}) {
  if (!db) throw new TypeError('createIdempotency: db is required');
  if (!Number.isFinite(ttlMs) || ttlMs < 1000) throw new RangeError('createIdempotency: ttlMs is at least 1000');
  if (!Number.isFinite(lockMs) || lockMs < 100) throw new RangeError('createIdempotency: lockMs is at least 100');
  const verbs = new Set(methods.map((m) => String(m).toUpperCase()));
  const a = asyncDb(db);
  let table = null;
  const ready = () => (table ??= ensureIdempotencyTableAsync(a));
  let calls = 0;

  const middleware = async function idempotency(req, res, next) {
    try {
      if (!verbs.has(req.method)) return next();
      const raw = req.get('Idempotency-Key');
      if (raw === undefined) return required ? sendError(req, res, 400, { error: 'IDEMPOTENCY_KEY_REQUIRED', fields: [] }) : next();
      if (!KEY_OK.test(raw)) return sendError(req, res, 400, { error: 'IDEMPOTENCY_KEY_INVALID', fields: [] });
      const who = scope ? scope(req) : (req.user?.id ?? req.user?.username);
      if (who === null || who === undefined || who === '') return sendError(req, res, 401, { error: 'UNAUTHENTICATED', fields: [] });
      await ready();
      const owner = String(who);
      const fingerprint = createHash('sha256').update(`${req.method}\n${req.originalUrl}\n${bodyText(req.body)}`).digest('hex');
      const t = now();
      if (++calls % 200 === 0) a.run(`DELETE FROM ${TABLE} WHERE expires_at <= ?`, [t]).catch(() => {});

      let mine = await tryInsert(a, owner, raw, fingerprint, t, ttlMs);
      if (!mine) {
        let row = await a.get(`SELECT fingerprint, state, status, headers, body, created_at, expires_at FROM ${TABLE} WHERE scope = ? AND key = ?`, [owner, raw]);
        if (row && Number(row.expires_at) <= t) { // a forgotten key: free it and start again
          await a.run(`DELETE FROM ${TABLE} WHERE scope = ? AND key = ? AND expires_at <= ?`, [owner, raw, t]);
          mine = await tryInsert(a, owner, raw, fingerprint, t, ttlMs);
          row = mine ? null : await a.get(`SELECT fingerprint, state, status, headers, body, created_at, expires_at FROM ${TABLE} WHERE scope = ? AND key = ?`, [owner, raw]);
        }
        if (!mine) {
          if (!row) return next(); // deleted between the two reads: the next retry will find it free
          if (row.fingerprint !== fingerprint) return sendError(req, res, 422, { error: 'IDEMPOTENCY_KEY_REUSED', fields: [] });
          if (row.state === 'done') return replay(res, row);
          if (Number(row.created_at) <= t - lockMs) { // the first run never finished: take the key over
            const r = await a.run(`UPDATE ${TABLE} SET created_at = ? WHERE scope = ? AND key = ? AND state = 'pending' AND created_at = ?`, [t, owner, raw, row.created_at]);
            mine = r.changes === 1;
          }
          if (!mine) {
            res.set('Retry-After', '1');
            return sendError(req, res, 409, { error: 'IDEMPOTENCY_IN_PROGRESS', fields: [] });
          }
        }
      }
      capture(res, a, owner, raw, maxBodyBytes);
      return next();
    } catch (err) {
      return next(err);
    }
  };
  middleware.ready = ready;
  /** Forgets every key that has expired; returns how many. Called on its own now and then, and by hand if you like. */
  middleware.purgeExpired = async () => { await ready(); return (await a.run(`DELETE FROM ${TABLE} WHERE expires_at <= ?`, [now()])).changes; };
  return middleware;
}

const TABLE = 'idempotency_keys';
const KEY_OK = /^[\x21-\x7e]{1,255}$/;

const bodyText = (b) => {
  if (b === undefined || b === null) return '';
  if (Buffer.isBuffer(b)) return b.toString('base64');
  try { return JSON.stringify(b); } catch { return String(b); }
};

/** The table; safe to call again. For PostgreSQL the application calls this once at start-up. */
export async function ensureIdempotencyTableAsync(db) {
  const a = asyncDb(db);
  await a.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    scope TEXT NOT NULL,
    key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    state TEXT NOT NULL,
    status INTEGER,
    headers TEXT,
    body TEXT,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    PRIMARY KEY (scope, key)
  )`);
  await a.exec(`CREATE INDEX IF NOT EXISTS idx_${TABLE}_expires ON ${TABLE} (expires_at)`);
}

async function tryInsert(a, scope, key, fingerprint, t, ttlMs) {
  const r = await a.run(`INSERT INTO ${TABLE} (scope, key, fingerprint, state, created_at, expires_at) VALUES (?, ?, ?, 'pending', ?, ?) ON CONFLICT (scope, key) DO NOTHING`, [scope, key, fingerprint, t, t + ttlMs]);
  return r.changes === 1;
}

function replay(res, row) {
  let headers = {};
  try { headers = JSON.parse(row.headers ?? '{}'); } catch { /* an unreadable record replays without headers */ }
  res.status(Number(row.status));
  for (const [k, v] of Object.entries(headers)) res.set(k, v);
  res.set('Idempotent-Replayed', 'true');
  res.end(row.body ?? '');
}

/** Watches the answer of the handler; when it is complete and small, keeps it under the key, otherwise releases the key. */
function capture(res, a, scope, key, maxBodyBytes) {
  const chunks = []; let size = 0; let streamed = false;
  const write = res.write.bind(res); const end = res.end.bind(res);
  res.write = (chunk, ...rest) => { streamed = true; return write(chunk, ...rest); };
  res.end = (chunk, ...rest) => {
    if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) { size += Buffer.byteLength(chunk); if (size <= maxBodyBytes) chunks.push(Buffer.from(chunk)); }
    return end(chunk, ...rest);
  };
  res.once('finish', () => {
    const status = res.statusCode;
    const keep = !streamed && size <= maxBodyBytes && status < 500;
    const headers = {};
    for (const h of ['content-type', 'location']) { const v = res.getHeader(h); if (v !== undefined) headers[h] = String(v); }
    const done = keep
      ? a.run(`UPDATE ${TABLE} SET state = 'done', status = ?, headers = ?, body = ? WHERE scope = ? AND key = ?`, [status, JSON.stringify(headers), Buffer.concat(chunks).toString('utf8'), scope, key])
      : a.run(`DELETE FROM ${TABLE} WHERE scope = ? AND key = ?`, [scope, key]);
    done.catch(() => { /* the answer is already sent; the key stays pending until lockMs passes */ });
  });
}
