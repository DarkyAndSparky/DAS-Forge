import { randomBytes } from 'node:crypto';
import { asyncDb } from '@das-forge/core/database';
import { EsignError } from './errors.js';

/**
 * Sign-in by a digital signature certificate (ЭЦП / EDS). The signature itself is checked by an EXTERNAL verifier (a connector):
 * SIGEX for Kazakhstan, any HTTP service you run (CryptoPro, bee2cmd, e-imzo backend ...). Here: the one-time challenge, the checks on
 * what the verifier returned (validity, key usage, kind), the binding "certificate owner -> account", the audit.
 * Not independently reviewed; keep it off in production until it is.
 *
 * A verifier is `{ scheme: string, begin?(): Promise<string>, verify({nonce, signature, meta}): Promise<Identity> }` where
 * Identity = { subjectId, orgId?, kind?: 'person'|'org', name?, email?, issuer?, validFrom?, validUntil? (ms), extKeyUsages?: string[] }.
 * `begin` is only for services that issue the challenge themselves (SIGEX); otherwise 32 random bytes are used.
 */
const fail = (code, msg) => { throw new EsignError(code, msg); };

/**
 * @param {{ db: any, verifier: { scheme: string, begin?: () => Promise<string>, verify: (a: {nonce: string, signature: string, meta?: {host?: string, ip?: string}}) => Promise<any> },
 *   challengeTtlMs?: number, origin?: string, maxLiveChallenges?: number, allowIssuers?: string[], requireRevocationChecked?: boolean, maxBindingsPerUser?: number, allowKinds?: string[], requireKeyUsage?: string[], audit?: (event: string, info: Record<string, any>) => void, now?: () => number }} o
 */
export function createEsignAuth(o) {
  if (!o?.db || !o?.verifier || typeof o.verifier.verify !== 'function' || !o.verifier.scheme) throw new TypeError('createEsignAuth: db and a verifier (scheme, verify) are required');
  const adb = asyncDb(o.db);
  const ttl = o.challengeTtlMs ?? 120_000;
  const maxBind = o.maxBindingsPerUser ?? 5;
  const now = o.now ?? Date.now;
  const maxLive = o.maxLiveChallenges ?? 2000;
  const kinds = o.allowKinds ?? ['person', 'org'];
  const audit = (e, i) => { try { o.audit?.(e, i); } catch { /* the hook must not break the flow */ } };
  let ready = null;
  const ensure = () => (ready ??= (async () => {
    await adb.exec('CREATE TABLE IF NOT EXISTS esign_challenges (id TEXT PRIMARY KEY, nonce TEXT NOT NULL, context TEXT, expires_at BIGINT NOT NULL)');
    await adb.exec('CREATE TABLE IF NOT EXISTS esign_bindings (binding_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, scheme TEXT NOT NULL, subject_id TEXT NOT NULL, org_id TEXT, name TEXT, issuer TEXT, blocked INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, last_used_at BIGINT)');
    await adb.exec('CREATE INDEX IF NOT EXISTS idx_esign_bindings_user ON esign_bindings (user_id)');
  })());
  const bindingId = (id) => `${o.verifier.scheme}:${id.orgId ? `${id.orgId}:` : ''}${id.subjectId}`;
  const pub = (r) => ({ id: r.binding_id, scheme: r.scheme, subjectId: r.subject_id, orgId: r.org_id, name: r.name, issuer: r.issuer, blocked: !!r.blocked, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at) });

  /** The identity checks that do not depend on the verifier's internals. */
  function checkIdentity(id) {
    if (!id || typeof id.subjectId !== 'string' || !id.subjectId) fail('NO_SUBJECT', 'the verifier did not return who owns the certificate');
    if (id.subjectId.length > 64 || id.orgId != null && String(id.orgId).length > 64 || /[\u0000-\u001f:]/.test(id.subjectId) || (id.orgId != null && /[\u0000-\u001f:]/.test(String(id.orgId)))) fail('BAD_SUBJECT', 'the certificate owner identifier has an unexpected form');
    if (o.allowIssuers?.length && !o.allowIssuers.includes(id.issuer)) fail('ISSUER_NOT_ALLOWED', 'the certificate was issued by a centre that is not accepted here');
    if (o.requireRevocationChecked && id.revocationChecked !== true) fail('REVOCATION_UNKNOWN', 'the verifier did not confirm that the certificate is not revoked');
    const kind = id.kind ?? (id.orgId ? 'org' : 'person');
    if (!kinds.includes(kind)) fail('KIND_NOT_ALLOWED', `a certificate of kind "${kind}" is not accepted here`);
    const t = now();
    if (typeof id.validFrom === 'number' && t < id.validFrom) fail('NOT_YET_VALID', 'the certificate is not valid yet');
    if (typeof id.validUntil === 'number' && t > id.validUntil) fail('EXPIRED', 'the certificate has expired');
    if (o.requireKeyUsage?.length && !o.requireKeyUsage.some((u) => id.extKeyUsages?.includes(u))) fail('KEY_USAGE', 'the certificate is not meant for this use (extended key usage)');
    return { ...id, kind };
  }

  return {
    /** Start: returns what the client must sign. */
    /** @param {{ context?: string }} [opt] `context` ties the challenge to one client (e.g. the session id); the same value is needed in `verify`. */
    async begin({ context } = {}) {
      await ensure();
      await adb.run('DELETE FROM esign_challenges WHERE expires_at < ?', [now()]);
      if (Number((await adb.get('SELECT COUNT(*) AS n FROM esign_challenges')).n) >= maxLive) { audit('esign.flood', {}); fail('BUSY', 'too many sign-in attempts at the moment; try again later'); }
      // our own challenge names the site, so a signature given for another site is useless here; a verifier that issues its own (SIGEX) cannot do this
      const nonce = o.verifier.begin ? await o.verifier.begin() : `das-forge-esign:v1:${o.origin ?? ''}:${now()}:${randomBytes(24).toString('base64url')}`;
      if (typeof nonce !== 'string' || !nonce) fail('NO_NONCE', 'the verifier did not issue a challenge');
      const id = randomBytes(16).toString('base64url');
      await adb.run('INSERT INTO esign_challenges (id, nonce, context, expires_at) VALUES (?, ?, ?, ?)', [id, nonce, context == null ? null : String(context), now() + ttl]);
      return { challengeId: id, nonce, expiresAt: now() + ttl };
    },
    /** The signature is checked by the verifier; the challenge is used up whatever the outcome. @param {string} challengeId @param {string} signature @param {{ context?: string, meta?: { host?: string, ip?: string } }} [opt] `meta` (the site's host name and the user's address) goes to verifiers that ask for it (E-IMZO) @returns {Promise<any>} the identity from the certificate */
    async verify(challengeId, signature, { context, meta } = {}) {
      await ensure();
      if (typeof signature !== 'string' || !signature || signature.length > 200_000) fail('BAD_SIGNATURE', 'the signature is missing or too large');
      const row = await adb.get('SELECT * FROM esign_challenges WHERE id = ?', [String(challengeId)]);
      if (row) await adb.run('DELETE FROM esign_challenges WHERE id = ?', [String(challengeId)]);
      if (!row || Number(row.expires_at) < now()) fail('CHALLENGE_EXPIRED', 'the challenge is unknown or expired; start again');
      if ((row.context ?? null) !== (context == null ? null : String(context))) { audit('esign.failed', { code: 'CONTEXT' }); fail('CHALLENGE_EXPIRED', 'the challenge was issued to another client; start again'); }
      let identity;
      try { identity = await o.verifier.verify({ nonce: row.nonce, signature, meta }); } catch (err) {
        audit('esign.failed', { code: err?.code ?? 'VERIFY' });
        throw err instanceof EsignError ? err : new EsignError('VERIFY_FAILED', `the verifier refused: ${String(err?.message ?? err).slice(0, 200)}`);
      }
      try { return checkIdentity(identity); } catch (err) { audit('esign.failed', { code: err.code }); throw err; }
    },
    /** Link a verified identity to an account (the user is already signed in). */
    async bind(userId, identity, { name = null } = {}) {
      await ensure();
      const id = checkIdentity(identity); const bid = bindingId(id);
      if ((await adb.get('SELECT 1 AS x FROM esign_bindings WHERE binding_id = ?', [bid]))) fail('ALREADY_BOUND', 'this certificate owner is already linked to an account');
      const n = Number((await adb.get('SELECT COUNT(*) AS n FROM esign_bindings WHERE user_id = ?', [String(userId)])).n);
      if (n >= maxBind) fail('TOO_MANY', `at most ${maxBind} certificates per account`);
      try { await adb.run('INSERT INTO esign_bindings (binding_id, user_id, scheme, subject_id, org_id, name, issuer, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [bid, String(userId), o.verifier.scheme, id.subjectId, id.orgId ?? null, (name ?? id.name ?? null)?.toString().slice(0, 120) ?? null, id.issuer ? String(id.issuer).slice(0, 120) : null, now()]); } catch (e) { if (/unique|duplicate|constraint/i.test(String(e?.message))) fail('ALREADY_BOUND', 'this certificate owner is already linked to an account'); throw e; }
      audit('esign.bound', { userId, bindingId: bid });
      return bid;
    },
    /** Sign in: the identity must be linked to an account and not blocked. @returns {Promise<{userId: string, bindingId: string, identity: any}>} */
    async login(identity) {
      await ensure();
      const id = checkIdentity(identity); const bid = bindingId(id);
      const row = await adb.get('SELECT * FROM esign_bindings WHERE binding_id = ?', [bid]);
      if (!row) { audit('esign.unknown', { bindingId: bid }); fail('NOT_LINKED', 'this certificate is not linked to any account'); }
      if (row.blocked) fail('BLOCKED', 'this certificate is blocked for this account');
      await adb.run('UPDATE esign_bindings SET last_used_at = ? WHERE binding_id = ?', [now(), bid]);
      audit('esign.used', { userId: row.user_id, bindingId: bid });
      return { userId: row.user_id, bindingId: bid, identity: id };
    },
    /** For the administrator: every binding, newest first, with the user's login when the `users` table exists. */
    async listAll({ limit = 200, offset = 0 } = {}) {
      await ensure();
      const lim = Math.min(Math.max(1, Number(limit) | 0), 1000); const off = Math.max(0, Number(offset) | 0);
      let rows;
      try { rows = await adb.all('SELECT b.*, u.username AS username FROM esign_bindings b LEFT JOIN users u ON CAST(u.id AS TEXT) = b.user_id ORDER BY b.created_at DESC LIMIT ? OFFSET ?', [lim, off]); } catch { rows = await adb.all('SELECT * FROM esign_bindings ORDER BY created_at DESC LIMIT ? OFFSET ?', [lim, off]); }
      const total = Number((await adb.get('SELECT COUNT(*) AS n FROM esign_bindings')).n);
      return { rows: rows.map((r) => ({ ...pub(r), userId: r.user_id, username: r.username ?? null })), total };
    },
    /** Administrator actions by the binding id (no owner check); `actor` goes to the audit. */
    async adminBlock(id, blocked, { actor = null } = {}) { await ensure(); const r = await adb.run('UPDATE esign_bindings SET blocked = ? WHERE binding_id = ?', [blocked ? 1 : 0, String(id)]); if (r.changes) audit(blocked ? 'esign.admin.block' : 'esign.admin.unblock', { bindingId: id, actor }); return !!r.changes; },
    async adminRemove(id, { actor = null } = {}) { await ensure(); const r = await adb.run('DELETE FROM esign_bindings WHERE binding_id = ?', [String(id)]); if (r.changes) audit('esign.admin.remove', { bindingId: id, actor }); return !!r.changes; },
    async list(userId) { await ensure(); return (await adb.all('SELECT * FROM esign_bindings WHERE user_id = ? ORDER BY created_at', [String(userId)])).map(pub); },
    async unbind(userId, id) { await ensure(); const r = await adb.run('DELETE FROM esign_bindings WHERE binding_id = ? AND user_id = ?', [id, String(userId)]); if (r.changes) audit('esign.unbound', { userId, bindingId: id }); return !!r.changes; },
    async block(userId, id, blocked = true) { await ensure(); const r = await adb.run('UPDATE esign_bindings SET blocked = ? WHERE binding_id = ? AND user_id = ?', [blocked ? 1 : 0, id, String(userId)]); return !!r.changes; },
  };
}

export { EsignError };
export { createEsignHandlers } from './handlers.js';
export { esignAdminExtension } from './admin.js';
export { registerEsignCommands } from './cli.js';
export { createSigexVerifier, createHttpVerifier, createEimzoVerifier } from './connectors.js';
export { createOpensslCmsVerifier, parseBelarusCertificate, extensionText } from './openssl-cms.js';
