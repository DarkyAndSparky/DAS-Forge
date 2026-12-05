import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { asyncDb } from '../database/async.js';
import { logAsync } from '../audit/async.js';
export { mountDeviceRoutes } from './routes.js';

/**
 * Tokens for programs and devices (a desktop or phone application) instead of a browser cookie, and the three ways to get the first one:
 *
 *  1. `approval`: the NEW device asks (`startApproval`) and shows a short code (and a QR of it); on a device that is ALREADY signed in
 *     the person enters or scans the code and presses "Yes" (`describeRequest`, `approve`); the new device, which polls
 *     (`pollApproval`), receives its token once. Like signing in to a TV (RFC 8628) or Telegram.
 *  2. `pairing`: an administrator creates a one-time code for a person (`createPairing`, shown as a QR, `pairingUri`); the device
 *     redeems it (`redeemPairing`) and receives a token.
 *  3. a token issued by the application after an ordinary sign-in (`issueToken`).
 *
 * What is stored: only the SHA-256 of a token and of the secrets (a leaked database holds nothing that can be presented). A token is
 * 256 random bits (`dft_...`), so a plain hash is enough. Tokens expire (`tokenTtlMs`, 90 days), can be revoked one by one or all
 * of a person's, and `bearerAuth` sets `req.user` from a valid one. Requests carrying a token bypass the CSRF check (a token is not an
 * ambient credential, and a desktop webview sends a foreign Origin); put `bearerAuth` BEFORE `csrfProtection`.
 *
 * Writes `device.*` entries to the audit trail unless `audit: false`.
 *
 * @param {{ db: object, tokenTtlMs?: number, requestTtlMs?: number, pairingTtlMs?: number, maxPendingPerIp?: number,
 *   maxCodeTries?: number, canApprove?: (a:{approver:object, request:object})=>boolean|Promise<boolean>, audit?: boolean,
 *   now?: ()=>number }} options
 */
export function createDeviceTokens({ db, tokenTtlMs = 90 * 86400_000, requestTtlMs = 5 * 60_000, pairingTtlMs = 10 * 60_000, maxPendingPerIp = 5, maxCodeTries = 10, canApprove = null, audit = true, now = Date.now } = {}) {
  if (!db) throw new TypeError('createDeviceTokens: db is required');
  const a = asyncDb(db);
  let ready = null;
  const init = () => (ready ??= ensureDeviceTokenTablesAsync(a));
  const tries = new Map(); // approver id / ip -> { n, until }: the guesses of a code are limited

  const note = async (action, { actor = null, result = 'success', entityId = null, meta = {}, ip = null } = {}) => {
    if (!audit) return;
    try { await logAsync(db, { actor, action, entity: 'device', entityId, result, meta, ip }); } catch { /* a failed note must not fail the action */ }
  };
  const limited = (key) => {
    const t = now();
    const e = tries.get(key);
    if (!e || e.until <= t) { tries.set(key, { n: 1, until: t + 60_000 }); if (tries.size > 5000) tries.delete(tries.keys().next().value); return false; }
    e.n += 1;
    return e.n > maxCodeTries;
  };
  const fail = (code, message) => Object.assign(new Error(message), { code });
  const clean = (v, n = 80) => (v == null ? null : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) || null);

  /** Issues a token to a person. The raw token is returned ONCE; only its hash is kept. */
  async function issueToken({ userId, name = null, platform = null, ip = null, userAgent = null, method = 'password', ttlMs = tokenTtlMs } = {}) {
    await init();
    if (!Number.isInteger(userId)) throw new TypeError('issueToken: userId is a whole number');
    const raw = `dft_${randomBytes(32).toString('base64url')}`;
    const t = now();
    const r = await a.run('INSERT INTO device_tokens (user_id, token_hash, name, platform, method, first_ip, user_agent, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
      [userId, sha(raw), clean(name), clean(platform, 30), method, clean(ip, 64), clean(userAgent, 300), t, t + ttlMs]);
    const id = Number(r.lastInsertRowid);
    await note('device.token.issue', { actor: await actorOf(userId), entityId: id, ip, meta: { method, name: clean(name), platform: clean(platform, 30) } });
    return { token: raw, id, expiresAt: t + ttlMs };
  }
  const actorOf = async (userId) => (await a.get('SELECT username FROM users WHERE id = ?', [userId]))?.username ?? String(userId);

  /** The live token behind a raw token (and counts it as used), or null: unknown, expired or revoked. */
  async function verifyToken(raw) {
    if (typeof raw !== 'string' || !/^dft_[A-Za-z0-9_-]{43}$/.test(raw)) return null;
    await init();
    const row = await a.get('SELECT * FROM device_tokens WHERE token_hash = ?', [sha(raw)]);
    const t = now();
    if (!row || row.revoked_at != null || Number(row.expires_at) <= t) return null;
    if (row.last_used_at == null || t - Number(row.last_used_at) > 60_000) await a.run('UPDATE device_tokens SET last_used_at = ? WHERE id = ?', [t, row.id]);
    return { id: Number(row.id), userId: Number(row.user_id), name: row.name, platform: row.platform, expiresAt: Number(row.expires_at) };
  }

  /** The devices of a person, newest first (never the tokens). */
  async function listTokens(userId) {
    await init();
    return (await a.all('SELECT id, name, platform, method, first_ip, created_at, last_used_at, expires_at, revoked_at FROM device_tokens WHERE user_id = ? ORDER BY id DESC', [userId]))
      .map((r) => ({ id: Number(r.id), name: r.name, platform: r.platform, method: r.method, ip: r.first_ip, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at), expiresAt: Number(r.expires_at), revoked: r.revoked_at != null }));
  }
  /** Revokes one device (`{ id }`, optionally only if it belongs to `userId`) or all of a person's (`{ userId }`, optionally keeping `exceptId`). @returns {Promise<number>} how many */
  async function revoke({ id = null, userId = null, exceptId = null, actor = null, ip = null } = {}) {
    await init();
    if (id == null && userId == null) throw new TypeError('revoke: give id or userId');
    const t = now();
    const r = id != null
      ? await a.run('UPDATE device_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL' + (userId != null ? ' AND user_id = ?' : ''), userId != null ? [t, id, userId] : [t, id])
      : await a.run('UPDATE device_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?' + (exceptId != null ? ' AND id <> ?' : ''), exceptId != null ? [t, userId, t, exceptId] : [t, userId, t]);
    const n = Number(r.changes);
    if (n > 0) await note('device.token.revoke', { actor, entityId: id ?? userId, ip, meta: { count: n, scope: id != null ? 'device' : 'all' } });
    return n;
  }

  // ---- approval on another device ----
  async function startApproval({ name = null, platform = null, ip = null, userAgent = null } = {}) {
    await init();
    const t = now();
    if (ip) {
      const n = Number((await a.get("SELECT COUNT(*) AS n FROM device_grants WHERE kind = 'approval' AND status = 'pending' AND expires_at > ? AND ip = ?", [t, clean(ip, 64)])).n);
      if (n >= maxPendingPerIp) throw fail('TOO_MANY_REQUESTS', 'too many open requests from this address');
    }
    const secret = randomBytes(32).toString('base64url');
    let code;
    for (let i = 0; i < 5; i++) {
      code = newUserCode();
      try {
        const r = await a.run("INSERT INTO device_grants (kind, public_id, code_hash, secret_hash, status, name, platform, ip, user_agent, created_at, expires_at) VALUES ('approval', ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)",
          [randomBytes(12).toString('base64url'), sha(code), sha(secret), clean(name), clean(platform, 30), clean(ip, 64), clean(userAgent, 300), t, t + requestTtlMs]);
        const row = await a.get('SELECT public_id FROM device_grants WHERE id = ?', [r.lastInsertRowid]);
        return { requestId: row.public_id, userCode: code, deviceSecret: secret, expiresAt: t + requestTtlMs, pollIntervalMs: 3000 };
      } catch (e) { if (i === 4) throw e; } // a collision of the short code: draw another
    }
    return null;
  }
  async function findPending(code) {
    const t = now();
    return a.get("SELECT * FROM device_grants WHERE kind = 'approval' AND status = 'pending' AND code_hash = ? AND expires_at > ?", [sha(normalizeCode(code)), t]);
  }
  /** What the person sees before pressing "Yes": which device asks, from where, when. Guesses are limited per `approverKey`. */
  async function describeRequest(code, { approverKey = 'anon' } = {}) {
    await init();
    if (limited(`code:${approverKey}`)) throw fail('TOO_MANY_TRIES', 'too many attempts, wait a minute');
    const row = await findPending(code);
    if (!row) return null;
    return { name: row.name, platform: row.platform, ip: row.ip, askedAt: Number(row.created_at), expiresAt: Number(row.expires_at) };
  }
  /** The signed-in person approves (or denies) the request with this code. `approver` is `{ id, username, role }`. */
  async function approve(code, { approver, approve: yes = true, ip = null } = {}) {
    await init();
    if (!approver || !Number.isInteger(approver.id)) throw new TypeError('approve: approver is the signed-in user');
    if (limited(`code:${approver.id}`)) throw fail('TOO_MANY_TRIES', 'too many attempts, wait a minute');
    const row = await findPending(code);
    if (!row) throw fail('NOT_FOUND', 'no open request with this code');
    if (canApprove && !(await canApprove({ approver, request: { name: row.name, platform: row.platform, ip: row.ip } }))) {
      await note('device.request.approve', { actor: approver.username, result: 'denied', entityId: row.id, ip, meta: { reason: 'not allowed' } });
      throw fail('NOT_ALLOWED', 'this account may not approve devices (a second factor may be required)');
    }
    const r = await a.run("UPDATE device_grants SET status = ?, user_id = ?, decided_at = ? WHERE id = ? AND status = 'pending'", [yes ? 'approved' : 'denied', approver.id, now(), row.id]);
    if (Number(r.changes) !== 1) throw fail('NOT_FOUND', 'the request was already answered');
    await note(yes ? 'device.request.approve' : 'device.request.deny', { actor: approver.username, entityId: row.id, ip, meta: { device: row.name, platform: row.platform, requestIp: row.ip } });
    return { approved: yes };
  }
  /** The new device asks "was I let in?". `{status:'pending'|'denied'|'expired'}` or `{status:'approved', token, ...}` exactly once. */
  async function pollApproval(requestId, deviceSecret, { ip = null } = {}) {
    await init();
    const row = await a.get("SELECT * FROM device_grants WHERE kind = 'approval' AND public_id = ?", [String(requestId ?? '')]);
    if (!row || !safeEqual(row.secret_hash, sha(String(deviceSecret ?? '')))) return { status: 'unknown' };
    if (row.status === 'pending') return Number(row.expires_at) <= now() ? { status: 'expired' } : { status: 'pending' };
    if (row.status === 'denied') return { status: 'denied' };
    if (row.status !== 'approved') return { status: 'expired' };
    const c = await a.run("UPDATE device_grants SET status = 'used' WHERE id = ? AND status = 'approved'", [row.id]);
    if (Number(c.changes) !== 1) return { status: 'expired' }; // taken a moment ago by another poll
    if (now() - Number(row.decided_at) > requestTtlMs) return { status: 'expired' };
    const issued = await issueToken({ userId: Number(row.user_id), name: row.name, platform: row.platform, ip: row.ip ?? ip, userAgent: row.user_agent, method: 'approval' });
    return { status: 'approved', ...issued };
  }

  // ---- pairing by an administrator ----
  async function createPairing({ userId, createdBy = null, ttlMs = pairingTtlMs, name = null } = {}) {
    await init();
    if (!Number.isInteger(userId)) throw new TypeError('createPairing: userId is a whole number');
    const code = randomBytes(15).toString('base64url'); // 120 bits: not guessable, so the QR needs no further secret
    const t = now();
    await a.run("INSERT INTO device_grants (kind, public_id, code_hash, secret_hash, status, name, user_id, created_at, expires_at) VALUES ('pairing', ?, ?, '', 'approved', ?, ?, ?, ?)",
      [randomBytes(12).toString('base64url'), sha(code), clean(name), userId, t, t + ttlMs]);
    await note('device.pair.create', { actor: createdBy, entityId: userId, meta: { forUserId: userId, ttlMs } });
    return { code, expiresAt: t + ttlMs };
  }
  /** The device redeems the code (once). @returns the token, or throws `NOT_FOUND` (unknown, used or expired). */
  async function redeemPairing(code, { name = null, platform = null, ip = null, userAgent = null } = {}) {
    await init();
    if (limited(`ip:${ip ?? 'x'}`)) throw fail('TOO_MANY_TRIES', 'too many attempts, wait a minute');
    const row = await a.get("SELECT * FROM device_grants WHERE kind = 'pairing' AND status = 'approved' AND code_hash = ? AND expires_at > ?", [sha(String(code ?? '')), now()]);
    if (!row) throw fail('NOT_FOUND', 'the pairing code is unknown, used or expired');
    const c = await a.run("UPDATE device_grants SET status = 'used', decided_at = ? WHERE id = ? AND status = 'approved'", [now(), row.id]);
    if (Number(c.changes) !== 1) throw fail('NOT_FOUND', 'the pairing code is unknown, used or expired');
    return issueToken({ userId: Number(row.user_id), name: name ?? row.name, platform, ip, userAgent, method: 'pairing' });
  }

  /** All devices of all people for the administrator, newest first, one page. */
  async function listAll({ limit = 25, offset = 0 } = {}) {
    await init();
    const rows = await a.all('SELECT t.id, t.user_id, u.username, t.name, t.platform, t.method, t.first_ip, t.created_at, t.last_used_at, t.expires_at, t.revoked_at FROM device_tokens t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT ? OFFSET ?', [limit, offset]);
    const total = Number((await a.get('SELECT COUNT(*) AS n FROM device_tokens')).n);
    const t = now();
    return { total, rows: rows.map((r) => ({ id: Number(r.id), userId: Number(r.user_id), username: r.username ?? null, name: r.name, platform: r.platform, method: r.method, ip: r.first_ip, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at), expiresAt: Number(r.expires_at), status: r.revoked_at != null ? 'revoked' : Number(r.expires_at) <= t ? 'expired' : 'active' })) };
  }

  /** Housekeeping (scheduler): finished requests older than a day and tokens expired or revoked for more than 30 days. */
  async function purge() {
    await init();
    const t = now();
    const g = await a.run('DELETE FROM device_grants WHERE expires_at < ?', [t - 86400_000]);
    const k = await a.run('DELETE FROM device_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', [t - 30 * 86400_000, t - 30 * 86400_000]);
    return Number(g.changes) + Number(k.changes);
  }

  /**
   * Express middleware: `Authorization: Bearer dft_...` sets `req.user` (from `loadUser(userId)`, which should return null for a disabled
   * person), `req.deviceToken` and `req.authMethod = 'bearer'`. A bad token answers 401 at once. No header: passes on (the cookie session works).
   */
  function bearerAuth({ loadUser }) {
    if (typeof loadUser !== 'function') throw new TypeError('bearerAuth: loadUser(userId) is required');
    return async (req, res, next) => {
      const h = req.headers?.authorization;
      const m = typeof h === 'string' ? /^Bearer\s+(\S+)$/i.exec(h) : null;
      if (!m) return next();
      try {
        const tok = await verifyToken(m[1]);
        const user = tok ? await loadUser(tok.userId) : null;
        if (!tok || !user) { res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"'); return res.status(401).json({ error: 'INVALID_TOKEN' }); }
        req.user = user; req.deviceToken = tok; req.authMethod = 'bearer';
        return next();
      } catch (err) { return next(err); }
    };
  }

  return { ready: init, issueToken, verifyToken, listTokens, listAll, revoke, startApproval, describeRequest, approve, pollApproval, createPairing, redeemPairing, purge, bearerAuth };
}

const sha = (v) => createHash('sha256').update(String(v)).digest('hex');
const safeEqual = (x, y) => { const b = Buffer.from(String(x)); const c = Buffer.from(String(y)); return b.length === c.length && timingSafeEqual(b, c); };
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L: read aloud and typed without mistakes
const newUserCode = () => { let s = ''; for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)]; return `${s.slice(0, 4)}-${s.slice(4)}`; };
/** Accepts the code as typed: any case, with or without the dash or spaces. */
export const normalizeCode = (v) => { const s = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : s; };

/** The text for a QR code that a device scans to pair: `dasforge://pair?s=<server>&c=<code>`. */
export function pairingUri(serverUrl, code) {
  const u = new URL(serverUrl);
  return `dasforge://pair?s=${encodeURIComponent(u.origin)}&c=${encodeURIComponent(code)}`;
}
/** Reads such a text back: `{ server, code }`, or null when it is not a pairing link. */
export function parsePairingUri(text) {
  try {
    const u = new URL(String(text));
    if (u.protocol !== 'dasforge:' || u.hostname !== 'pair') return null;
    const server = u.searchParams.get('s'); const code = u.searchParams.get('c');
    return server && code ? { server, code } : null;
  } catch { return null; }
}

export async function ensureDeviceTokenTablesAsync(db) {
  const a = asyncDb(db);
  await a.exec(`CREATE TABLE IF NOT EXISTS device_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT, platform TEXT, method TEXT NOT NULL, first_ip TEXT, user_agent TEXT,
    created_at INTEGER NOT NULL, last_used_at INTEGER, expires_at INTEGER NOT NULL, revoked_at INTEGER
  )`);
  await a.exec('CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens (user_id)');
  await a.exec(`CREATE TABLE IF NOT EXISTS device_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL, public_id TEXT NOT NULL UNIQUE, code_hash TEXT NOT NULL, secret_hash TEXT NOT NULL,
    status TEXT NOT NULL, user_id INTEGER, name TEXT, platform TEXT, ip TEXT, user_agent TEXT,
    created_at INTEGER NOT NULL, decided_at INTEGER, expires_at INTEGER NOT NULL
  )`);
  await a.exec('CREATE INDEX IF NOT EXISTS idx_device_grants_code ON device_grants (code_hash)');
}
