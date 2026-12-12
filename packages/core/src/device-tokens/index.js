import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { asyncDb } from '../database/async.js';
import { logAsync } from '../audit/async.js';
import { addColumnIfMissingAsync } from '../database/helpers-async.js';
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
 * Limits per device (F6): a lifetime (`ttlMs` at issue, `setLimits` later), an optional traffic quota in bytes (`quotaBytes`; `bearerAuth` adds the
 * sizes announced in Content-Length of the request and the answer, so it is approximate) and a "freeze" (`freeze`/`unfreeze`): a frozen or
 * over-quota device is refused with 403 (`DEVICE_FROZEN`, `QUOTA_EXCEEDED`) but its record and history stay, unlike a revoked one.
 *
 * Writes `device.*` entries to the audit trail unless `audit: false`.
 *
 * Refresh tokens (F7, `refreshTokens: true`): the device gets a SHORT access token (`accessTtlMs`, 15 minutes) and a long refresh token (`dfr_...`,
 * `refreshTtlMs`, 90 days). `refresh(raw)` exchanges the refresh token for a NEW pair and the old refresh token stops working (rotation).
 * If an already used refresh token is presented again (it was copied), the whole device is revoked at once (`device.refresh.reuse` in the
 * audit trail): the thief and the owner cannot both keep a working chain. Only hashes are stored, as for access tokens.
 *
 * @param {{ db: object, refreshTokens?: boolean, accessTtlMs?: number, refreshTtlMs?: number, tokenTtlMs?: number, requestTtlMs?: number, pairingTtlMs?: number, maxPendingPerIp?: number,
 *   maxCodeTries?: number, canApprove?: (a:{approver:object, request:object})=>boolean|Promise<boolean>, audit?: boolean,
 *   now?: ()=>number }} options
 */
export function createDeviceTokens({ db, tokenTtlMs = 90 * 86400_000, requestTtlMs = 5 * 60_000, pairingTtlMs = 10 * 60_000, maxPendingPerIp = 5, maxCodeTries = 10, refreshTokens = false, accessTtlMs = 15 * 60_000, refreshTtlMs = 90 * 86400_000, canApprove = null, audit = true, now = Date.now } = {}) {
  if (!db) throw new TypeError('createDeviceTokens: db is required');
  const a = asyncDb(db);
  let ready = null;
  const init = () => (ready ??= ensureDeviceTokenTablesAsync(a));
  const tries = new Map(); // approver id / ip -> { n, until }: the guesses of a code are limited

  const note = async (action, { actor = null, result = 'success', entityId = null, meta = {}, ip = null } = {}) => {
    if (!audit) return;
    // `logAsync` follows the audit category: for critical actions (revoke, freeze) a failure is thrown and the caller's transaction undoes the change; for the others it is reported and the action goes on.
    await logAsync(db, { actor, action, entity: 'device', entityId, result, meta, ip });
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
  async function issueToken({ userId, name = null, platform = null, ip = null, userAgent = null, method = 'password', ttlMs = tokenTtlMs, quotaBytes = null, refresh = refreshTokens } = {}) {
    await init();
    if (!Number.isInteger(userId)) throw new TypeError('issueToken: userId is a whole number');
    const quota = limitOf(quotaBytes);
    const raw = `dft_${randomBytes(32).toString('base64url')}`;
    const t = now();
    const life = refresh ? accessTtlMs : ttlMs;
    const r = await a.run('INSERT INTO device_tokens (user_id, token_hash, name, platform, method, first_ip, user_agent, created_at, last_used_at, expires_at, quota_bytes, used_bytes, refresh_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, ?)',
      [userId, sha(raw), clean(name), clean(platform, 30), method, clean(ip, 64), clean(userAgent, 300), t, t + life, quota, refresh ? t + refreshTtlMs : null]);
    const id = Number(r.lastInsertRowid);
    await note('device.token.issue', { actor: await actorOf(userId), entityId: id, ip, meta: { method, name: clean(name), platform: clean(platform, 30), refresh } });
    const out = { token: raw, id, expiresAt: t + life };
    if (refresh) Object.assign(out, await newRefresh(id, t));
    return out;
  }
  /** Writes a fresh refresh token of a device; the raw value is returned once. */
  async function newRefresh(deviceId, t) {
    const raw = `dfr_${randomBytes(32).toString('base64url')}`;
    await a.run('INSERT INTO device_refresh (device_id, token_hash, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)', [deviceId, sha(raw), t, t + refreshTtlMs]);
    await a.run('UPDATE device_tokens SET refresh_expires_at = ? WHERE id = ?', [t + refreshTtlMs, deviceId]);
    return { refreshToken: raw, refreshExpiresAt: t + refreshTtlMs };
  }
  /**
   * Exchanges a refresh token for a new access token and a new refresh token (the old pair stops working).
   * Throws `INVALID_REFRESH` for an unknown, expired or already used token; a USED one also revokes the whole device (theft suspected).
   * A frozen or over-quota device is refused with `DEVICE_FROZEN` / `QUOTA_EXCEEDED` and keeps its refresh token.
   * @returns {Promise<{token: string, expiresAt: number, refreshToken: string, refreshExpiresAt: number, id: number}>}
   */
  async function refresh(raw, { ip = null } = {}) {
    await init();
    if (typeof raw !== 'string' || !/^dfr_[A-Za-z0-9_-]{43}$/.test(raw)) throw fail('INVALID_REFRESH', 'invalid refresh token');
    if (limited(`refresh:${ip ?? 'x'}`)) throw fail('TOO_MANY_TRIES', 'too many attempts, wait a minute');
    const row = await a.get('SELECT * FROM device_refresh WHERE token_hash = ?', [sha(raw)]);
    if (!row) throw fail('INVALID_REFRESH', 'invalid refresh token');
    const dev = await a.get('SELECT * FROM device_tokens WHERE id = ?', [row.device_id]);
    if (!dev || dev.revoked_at != null) throw fail('INVALID_REFRESH', 'invalid refresh token');
    const t = now();
    if (row.used_at != null) {
      await a.run('UPDATE device_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [t, dev.id]);
      await note('device.refresh.reuse', { actor: await actorOf(Number(dev.user_id)), result: 'denied', entityId: Number(dev.id), ip, meta: { device: dev.name, usedAt: Number(row.used_at) } });
      throw fail('INVALID_REFRESH', 'invalid refresh token');
    }
    if (Number(row.expires_at) <= t) throw fail('INVALID_REFRESH', 'invalid refresh token');
    if (dev.frozen_at != null) throw fail('DEVICE_FROZEN', 'the device is frozen');
    if (dev.quota_bytes != null && Number(dev.used_bytes ?? 0) >= Number(dev.quota_bytes)) throw fail('QUOTA_EXCEEDED', 'the device is over its quota');
    const c = await a.run('UPDATE device_refresh SET used_at = ? WHERE id = ? AND used_at IS NULL', [t, row.id]);
    if (Number(c.changes) !== 1) { // two requests with the same token at once: the second is a reuse
      await a.run('UPDATE device_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [t, dev.id]);
      await note('device.refresh.reuse', { actor: await actorOf(Number(dev.user_id)), result: 'denied', entityId: Number(dev.id), ip, meta: { device: dev.name, race: true } });
      throw fail('INVALID_REFRESH', 'invalid refresh token');
    }
    const access = `dft_${randomBytes(32).toString('base64url')}`;
    await a.run('UPDATE device_tokens SET token_hash = ?, expires_at = ? WHERE id = ?', [sha(access), t + accessTtlMs, dev.id]);
    const next = await newRefresh(Number(dev.id), t);
    await note('device.refresh', { actor: await actorOf(Number(dev.user_id)), entityId: Number(dev.id), ip });
    return { token: access, expiresAt: t + accessTtlMs, id: Number(dev.id), ...next };
  }
  const actorOf = async (userId) => (await a.get('SELECT username FROM users WHERE id = ?', [userId]))?.username ?? String(userId);

  /** The live token behind a raw token (and counts it as used), or null: unknown, expired or revoked. */
  /**
   * The state of a presented token: `{ state: 'ok', token }`, or `{ state }` with `invalid`, `frozen` or `quota`. The state of an unknown,
   * revoked or expired token is always `invalid`, so a caller cannot tell them apart.
   */
  async function checkToken(raw) {
    if (typeof raw !== 'string' || !/^dft_[A-Za-z0-9_-]{43}$/.test(raw)) return { state: 'invalid' };
    await init();
    const row = await a.get('SELECT * FROM device_tokens WHERE token_hash = ?', [sha(raw)]);
    const t = now();
    if (!row || row.revoked_at != null || Number(row.expires_at) <= t) return { state: 'invalid' };
    if (row.frozen_at != null) return { state: 'frozen' };
    if (row.quota_bytes != null && Number(row.used_bytes ?? 0) >= Number(row.quota_bytes)) return { state: 'quota' };
    if (row.last_used_at == null || t - Number(row.last_used_at) > 60_000) await a.run('UPDATE device_tokens SET last_used_at = ? WHERE id = ?', [t, row.id]);
    return { state: 'ok', token: { id: Number(row.id), userId: Number(row.user_id), name: row.name, platform: row.platform, expiresAt: Number(row.expires_at) } };
  }
  /** The token's record when it may be used right now, otherwise null (unknown, revoked, expired, frozen or over quota). */
  async function verifyToken(raw) {
    const c = await checkToken(raw);
    return c.state === 'ok' ? c.token : null;
  }

  /** Adds traffic to a device's counter (`bearerAuth` does it itself; an application may add what it knows better). */
  async function recordUsage(id, bytes) {
    await init();
    const n = Math.trunc(Number(bytes));
    if (!Number.isFinite(n) || n <= 0) return;
    await a.run('UPDATE device_tokens SET used_bytes = COALESCE(used_bytes, 0) + ? WHERE id = ?', [n, id]);
  }

  /**
   * Changes the limits of one device: `expiresAt` (a moment) or `extendMs` (from now, or from the current end if that is later),
   * `quotaBytes` (a number, or null to remove the quota), `resetUsage: true` to start the counter from zero.
   * @returns {Promise<boolean>} false when there is no such live device
   */
  /** @param {number} id @param {{expiresAt?: number, extendMs?: number, quotaBytes?: number|null, resetUsage?: boolean, actor?: string|null, ip?: string|null}} [limits] */
  async function setLimits(id, { expiresAt, extendMs, quotaBytes, resetUsage = false, actor = null, ip = null } = {}) {
    await init();
    const row = await a.get('SELECT expires_at FROM device_tokens WHERE id = ? AND revoked_at IS NULL', [id]);
    if (!row) return false;
    const sets = []; const args = []; const meta = {};
    if (expiresAt !== undefined || extendMs !== undefined) {
      const end = expiresAt !== undefined ? Number(expiresAt) : Math.max(now(), Number(row.expires_at)) + Number(extendMs);
      if (!Number.isFinite(end)) throw new TypeError('setLimits: expiresAt/extendMs must be numbers');
      sets.push('expires_at = ?'); args.push(Math.trunc(end)); meta.expiresAt = Math.trunc(end);
    }
    if (quotaBytes !== undefined) { const q = limitOf(quotaBytes); sets.push('quota_bytes = ?'); args.push(q); meta.quotaBytes = q; }
    if (resetUsage) { sets.push('used_bytes = 0'); meta.resetUsage = true; }
    if (sets.length === 0) return true;
    await a.run(`UPDATE device_tokens SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
    await note('device.token.limits', { actor, entityId: id, ip, meta });
    return true;
  }

  /** Freezes a device (it is refused, but the record and its history stay). @returns {Promise<boolean>} false when nothing changed */
  async function freeze(id, { actor = null, ip = null } = {}) {
    await init();
    return a.transaction(async () => {
      const r = await a.run('UPDATE device_tokens SET frozen_at = ? WHERE id = ? AND revoked_at IS NULL AND frozen_at IS NULL', [now(), id]);
      const ok = Number(r.changes) === 1;
      if (ok) await note('device.token.freeze', { actor, entityId: id, ip });
      return ok;
    });
  }
  /** Lifts the freeze. @returns {Promise<boolean>} false when it was not frozen */
  async function unfreeze(id, { actor = null, ip = null } = {}) {
    await init();
    const r = await a.run('UPDATE device_tokens SET frozen_at = NULL WHERE id = ? AND revoked_at IS NULL AND frozen_at IS NOT NULL', [id]);
    const ok = Number(r.changes) === 1;
    if (ok) await note('device.token.unfreeze', { actor, entityId: id, ip });
    return ok;
  }

  /** The devices of a person, newest first (never the tokens). */
  async function listTokens(userId) {
    await init();
    return (await a.all('SELECT id, name, platform, method, first_ip, created_at, last_used_at, expires_at, revoked_at, frozen_at, quota_bytes, used_bytes FROM device_tokens WHERE user_id = ? ORDER BY id DESC', [userId]))
      .map((r) => ({ id: Number(r.id), name: r.name, platform: r.platform, method: r.method, ip: r.first_ip, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at), expiresAt: Number(r.expires_at), revoked: r.revoked_at != null, frozen: r.frozen_at != null, quotaBytes: r.quota_bytes == null ? null : Number(r.quota_bytes), usedBytes: Number(r.used_bytes ?? 0) }));
  }
  /** Revokes one device (`{ id }`, optionally only if it belongs to `userId`) or all of a person's (`{ userId }`, optionally keeping `exceptId`). @returns {Promise<number>} how many */
  async function revoke({ id = null, userId = null, exceptId = null, actor = null, ip = null } = {}) {
    await init();
    if (id == null && userId == null) throw new TypeError('revoke: give id or userId');
    return a.transaction(async () => {
      const t = now();
      const r = id != null
        ? await a.run('UPDATE device_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL' + (userId != null ? ' AND user_id = ?' : ''), userId != null ? [t, id, userId] : [t, id])
        : await a.run('UPDATE device_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?' + (exceptId != null ? ' AND id <> ?' : ''), exceptId != null ? [t, userId, t, exceptId] : [t, userId, t]);
      const n = Number(r.changes);
      if (n > 0) await note('device.token.revoke', { actor, entityId: id ?? userId, ip, meta: { count: n, scope: id != null ? 'device' : 'all' } });
      return n;
    });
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
    const rows = await a.all('SELECT t.id, t.user_id, u.username, t.name, t.platform, t.method, t.first_ip, t.created_at, t.last_used_at, t.expires_at, t.revoked_at, t.frozen_at, t.quota_bytes, t.used_bytes, t.refresh_expires_at FROM device_tokens t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT ? OFFSET ?', [limit, offset]);
    const total = Number((await a.get('SELECT COUNT(*) AS n FROM device_tokens')).n);
    const t = now();
    return { total, rows: rows.map((r) => ({ id: Number(r.id), userId: Number(r.user_id), username: r.username ?? null, name: r.name, platform: r.platform, method: r.method, ip: r.first_ip, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at), expiresAt: Number(r.expires_at), status: r.revoked_at != null ? 'revoked' : Number(r.expires_at) <= t && !(r.refresh_expires_at != null && Number(r.refresh_expires_at) > t) ? 'expired' : r.frozen_at != null ? 'frozen' : r.quota_bytes != null && Number(r.used_bytes ?? 0) >= Number(r.quota_bytes) ? 'over_quota' : 'active', frozen: r.frozen_at != null, quotaBytes: r.quota_bytes == null ? null : Number(r.quota_bytes), usedBytes: Number(r.used_bytes ?? 0) })) };
  }

  /** Housekeeping (scheduler): finished requests older than a day and tokens expired or revoked for more than 30 days. */
  async function purge() {
    await init();
    const t = now();
    const g = await a.run('DELETE FROM device_grants WHERE expires_at < ?', [t - 86400_000]);
    const old = t - 30 * 86400_000;
    await a.run('DELETE FROM device_refresh WHERE expires_at < ? OR device_id IN (SELECT id FROM device_tokens WHERE revoked_at IS NOT NULL AND revoked_at < ?)', [old, old]);
    const k = await a.run('DELETE FROM device_tokens WHERE (expires_at < ? AND (refresh_expires_at IS NULL OR refresh_expires_at < ?)) OR (revoked_at IS NOT NULL AND revoked_at < ?)', [old, old, old]);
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
        const c = await checkToken(m[1]);
        const user = c.state === 'ok' ? await loadUser(c.token.userId) : null;
        if (c.state === 'frozen') return res.status(403).json({ error: 'DEVICE_FROZEN' });
        if (c.state === 'quota') return res.status(403).json({ error: 'QUOTA_EXCEEDED' });
        if (c.state !== 'ok' || !user) { res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"'); return res.status(401).json({ error: 'INVALID_TOKEN' }); }
        req.user = user; req.deviceToken = c.token; req.authMethod = 'bearer';
        res.on('finish', () => {
          const bytes = Number(req.headers['content-length'] ?? 0) + Number(res.getHeader('content-length') ?? 0);
          recordUsage(c.token.id, bytes).catch(() => {}); // a counter that fails must not fail the answer
        });
        return next();
      } catch (err) { return next(err); }
    };
  }

  return { ready: init, issueToken, refresh, verifyToken, checkToken, recordUsage, setLimits, freeze, unfreeze, listTokens, listAll, revoke, startApproval, describeRequest, approve, pollApproval, createPairing, redeemPairing, purge, bearerAuth };
}

/** A quota is a positive whole number of bytes, or null for none. */
const limitOf = (v) => {
  if (v == null) return null;
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n <= 0) throw new TypeError('quotaBytes must be a positive number of bytes or null');
  return n;
};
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
  await addColumnIfMissingAsync(a, 'device_tokens', 'frozen_at', 'INTEGER');
  await addColumnIfMissingAsync(a, 'device_tokens', 'quota_bytes', 'INTEGER');
  await addColumnIfMissingAsync(a, 'device_tokens', 'used_bytes', 'INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissingAsync(a, 'device_tokens', 'refresh_expires_at', 'INTEGER');
  await a.exec(`CREATE TABLE IF NOT EXISTS device_refresh (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id INTEGER NOT NULL REFERENCES device_tokens(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
  )`);
  await a.exec('CREATE INDEX IF NOT EXISTS idx_device_refresh_device ON device_refresh (device_id)');
  await a.exec(`CREATE TABLE IF NOT EXISTS device_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL, public_id TEXT NOT NULL UNIQUE, code_hash TEXT NOT NULL, secret_hash TEXT NOT NULL,
    status TEXT NOT NULL, user_id INTEGER, name TEXT, platform TEXT, ip TEXT, user_agent TEXT,
    created_at INTEGER NOT NULL, decided_at INTEGER, expires_at INTEGER NOT NULL
  )`);
  await a.exec('CREATE INDEX IF NOT EXISTS idx_device_grants_code ON device_grants (code_hash)');
}
