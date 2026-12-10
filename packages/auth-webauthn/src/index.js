import { createHash, createPublicKey, verify as cryptoVerify, randomBytes, timingSafeEqual } from 'node:crypto';
import { asyncDb } from '@das-forge/core/database';

/**
 * Physical key / passkey (WebAuthn, FIDO2) as a second factor. Own minimal implementation on `node:crypto`, no dependency.
 * NOT independently reviewed: keep it switched off in production until it is (docs/internal/webauthn-audit.md (package @das-forge/auth-webauthn)).
 *
 * Supported: attestation "none" only (we ask the browser for none and refuse other formats), keys ES256, EdDSA, RS256.
 * Every check follows the list in docs/internal/webauthn-audit.md (package @das-forge/auth-webauthn) (section 3).
 */

export class WebAuthnError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.name = 'WebAuthnError'; this.code = code; }
}
const fail = (code, msg) => { throw new WebAuthnError(code, msg); };

export const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s, what) => {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) fail('BAD_ENCODING', `${what}: not base64url`);
  return Buffer.from(s, 'base64url');
};
const sha256 = (b) => createHash('sha256').update(b).digest();
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

// ---- minimal CBOR (RFC 8949): ints, bytes, text, arrays, maps, true/false/null; bounded depth and size --------------------------
/** @returns {{value: any, end: number}} */
export function cborDecode(buf, start = 0, depth = 0) {
  if (depth > 8) fail('BAD_CBOR', 'cbor: too deep');
  if (start >= buf.length) fail('BAD_CBOR', 'cbor: truncated');
  const ib = buf[start]; const major = ib >> 5; const info = ib & 31; let p = start + 1; let len;
  const need = (n) => { if (p + n > buf.length) fail('BAD_CBOR', 'cbor: truncated'); };
  if (major === 7) {
    if (info === 20) return { value: false, end: p };
    if (info === 21) return { value: true, end: p };
    if (info === 22) return { value: null, end: p };
    return fail('BAD_CBOR', 'cbor: unsupported simple value');
  }
  if (info < 24) len = info;
  else if (info === 24) { need(1); len = buf[p]; p += 1; }
  else if (info === 25) { need(2); len = buf.readUInt16BE(p); p += 2; }
  else if (info === 26) { need(4); len = buf.readUInt32BE(p); p += 4; }
  else return fail('BAD_CBOR', 'cbor: unsupported length');
  switch (major) {
    case 0: return { value: len, end: p };
    case 1: return { value: -1 - len, end: p };
    case 2: need(len); return { value: Buffer.from(buf.subarray(p, p + len)), end: p + len };
    case 3: need(len); return { value: buf.subarray(p, p + len).toString('utf8'), end: p + len };
    case 4: {
      if (len > 256) fail('BAD_CBOR', 'cbor: array too long');
      const out = []; for (let i = 0; i < len; i++) { const r = cborDecode(buf, p, depth + 1); out.push(r.value); p = r.end; }
      return { value: out, end: p };
    }
    case 5: {
      if (len > 256) fail('BAD_CBOR', 'cbor: map too long');
      const m = new Map();
      for (let i = 0; i < len; i++) {
        const k = cborDecode(buf, p, depth + 1); const v = cborDecode(buf, k.end, depth + 1); p = v.end;
        if (m.has(k.value)) fail('BAD_CBOR', 'cbor: duplicate map key');
        m.set(k.value, v.value);
      }
      return { value: m, end: p };
    }
    default: return fail('BAD_CBOR', 'cbor: unsupported type');
  }
}

// ---- COSE key -> node KeyObject --------------------------------------------------------------------------------------------------
export const ALG = { ES256: -7, EdDSA: -8, RS256: -257 };

/** @param {Buffer} cose @returns {{ key: import('node:crypto').KeyObject, alg: number }} */
export function coseToKey(cose) {
  const { value: m, end } = cborDecode(cose);
  if (end !== cose.length) fail('BAD_KEY', 'key: trailing bytes after the public key');
  if (!(m instanceof Map)) return fail('BAD_KEY', 'key: not a COSE map');
  const kty = m.get(1); const alg = m.get(3);
  try {
    if (kty === 2 && alg === ALG.ES256) {
      const x = m.get(-2); const y = m.get(-3);
      if (m.get(-1) !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) fail('BAD_KEY', 'key: bad ES256 key');
      return { alg, key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) }, format: 'jwk' }) };
    }
    if (kty === 1 && alg === ALG.EdDSA) {
      const x = m.get(-2);
      if (m.get(-1) !== 6 || !Buffer.isBuffer(x) || x.length !== 32) fail('BAD_KEY', 'key: bad EdDSA key (Ed25519, 32 bytes)');
      return { alg, key: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64u(x) }, format: 'jwk' }) };
    }
    if (kty === 3 && alg === ALG.RS256) {
      const n = m.get(-1); const e = m.get(-2);
      if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256) fail('BAD_KEY', 'key: bad RS256 key (at least 2048 bits)');
      return { alg, key: createPublicKey({ key: { kty: 'RSA', n: b64u(n), e: b64u(e) }, format: 'jwk' }) };
    }
  } catch (err) {
    if (err instanceof WebAuthnError) throw err;
    fail('BAD_KEY', `key: ${err.message}`);
  }
  return fail('BAD_ALG', `key: algorithm ${alg} (kty ${kty}) is not supported; supported: ES256 (-7), EdDSA (-8), RS256 (-257)`);
}

// ---- authenticator data ----------------------------------------------------------------------------------------------------------
export const FLAG = { UP: 0x01, UV: 0x04, BE: 0x08, BS: 0x10, AT: 0x40, ED: 0x80 };

/** @param {Buffer} buf */
export function parseAuthData(buf) {
  if (buf.length < 37) fail('BAD_AUTH_DATA', 'authenticator data is shorter than 37 bytes');
  const flags = buf[32];
  const out = { rpIdHash: buf.subarray(0, 32), flags, up: !!(flags & FLAG.UP), uv: !!(flags & FLAG.UV), be: !!(flags & FLAG.BE), bs: !!(flags & FLAG.BS), counter: buf.readUInt32BE(33), credentialId: null, publicKey: null, aaguid: null };
  let p = 37;
  if (flags & FLAG.AT) {
    if (buf.length < p + 18) fail('BAD_AUTH_DATA', 'attested credential data is truncated');
    out.aaguid = buf.subarray(p, p + 16); p += 16;
    const idLen = buf.readUInt16BE(p); p += 2;
    if (idLen < 1 || idLen > 1023) fail('BAD_CREDENTIAL_ID', 'credential id must be 1..1023 bytes');
    if (buf.length < p + idLen) fail('BAD_AUTH_DATA', 'credential id is truncated');
    out.credentialId = buf.subarray(p, p + idLen); p += idLen;
    const k = cborDecode(buf, p);
    out.publicKey = buf.subarray(p, k.end); p = k.end;
  }
  if (flags & FLAG.ED) p = cborDecode(buf, p).end;
  if (p !== buf.length) fail('BAD_AUTH_DATA', 'authenticator data has extra bytes');
  return out;
}

// ---- common checks ---------------------------------------------------------------------------------------------------------------
function checkClientData(clientDataJSON, { type, challenge, origins }) {
  let cd;
  try { cd = JSON.parse(clientDataJSON.toString('utf8')); } catch { return fail('BAD_CLIENT_DATA', 'clientDataJSON is not JSON'); }
  if (!cd || typeof cd !== 'object') fail('BAD_CLIENT_DATA', 'clientDataJSON is not an object');
  if (cd.type !== type) fail('BAD_TYPE', `clientData.type must be ${type}`);
  if (typeof cd.challenge !== 'string' || !same(Buffer.from(cd.challenge), Buffer.from(b64u(challenge)))) fail('BAD_CHALLENGE', 'the challenge does not match');
  if (typeof cd.origin !== 'string' || !origins.includes(cd.origin)) fail('BAD_ORIGIN', `the origin ${String(cd.origin).slice(0, 100)} is not allowed`);
  if (cd.crossOrigin === true) fail('CROSS_ORIGIN', 'a request from another origin (iframe) is refused');
  return cd;
}
function checkFlags(a, { rpId, requireUserVerification }) {
  if (!same(a.rpIdHash, sha256(Buffer.from(rpId)))) fail('BAD_RP_ID', 'the RP ID hash does not match');
  if (!a.up) fail('NO_PRESENCE', 'the user presence flag is not set');
  if (requireUserVerification && !a.uv) fail('NO_VERIFICATION', 'the key did not verify the user (PIN or fingerprint) and it is required');
  if (!a.be && a.bs) fail('BAD_FLAGS', 'flags: backup state without backup eligibility');
}

/**
 * Registration: checks the browser's answer to `navigator.credentials.create`.
 * @param {{ response: any, challenge: Buffer, rpId: string, origins: string[], requireUserVerification?: boolean }} o
 */
export function verifyRegistration({ response, challenge, rpId, origins, requireUserVerification = false }) {
  if (!response || response.type !== 'public-key' || typeof response.id !== 'string' || !response.response) fail('BAD_RESPONSE', 'the response is not a public-key credential');
  checkClientData(fromB64u(response.response.clientDataJSON, 'clientDataJSON'), { type: 'webauthn.create', challenge, origins });
  const { value: att } = cborDecode(fromB64u(response.response.attestationObject, 'attestationObject'));
  if (!(att instanceof Map) || !Buffer.isBuffer(att.get('authData'))) return fail('BAD_ATTESTATION', 'the attestation object is malformed');
  if (att.get('fmt') !== 'none') fail('ATTESTATION_FORMAT', `attestation format "${att.get('fmt')}" is not supported; the key must answer with "none"`);
  const st = att.get('attStmt'); if (!(st instanceof Map) || st.size) fail('BAD_ATTESTATION', 'attestation "none" must have an empty statement');
  const a = parseAuthData(att.get('authData'));
  checkFlags(a, { rpId, requireUserVerification });
  if (!a.credentialId || !a.publicKey) fail('NO_CREDENTIAL', 'the response carries no credential');
  if (b64u(a.credentialId) !== response.id) fail('ID_MISMATCH', 'the id does not match the credential id inside');
  const { alg } = coseToKey(a.publicKey);
  return { credentialId: b64u(a.credentialId), publicKey: b64u(a.publicKey), alg, counter: a.counter, uv: a.uv, backupEligible: a.be, backedUp: a.bs, aaguid: a.aaguid.toString('hex'), transports: Array.isArray(response.response.transports) ? response.response.transports.filter((t) => typeof t === 'string').slice(0, 8) : [] };
}

/**
 * Sign-in: checks the answer to `navigator.credentials.get` against the stored credential.
 * `credential` = { publicKey (base64url COSE), counter, uv, backupEligible }.
 * @param {{ response: any, challenge: Buffer, rpId: string, origins: string[], requireUserVerification?: boolean, credential: {publicKey: string, counter: number, uv?: boolean, backupEligible?: boolean} }} o
 */
export function verifyAssertion({ response, challenge, rpId, origins, requireUserVerification = false, credential }) {
  if (!response || response.type !== 'public-key' || typeof response.id !== 'string' || !response.response) fail('BAD_RESPONSE', 'the response is not a public-key credential');
  const cdRaw = fromB64u(response.response.clientDataJSON, 'clientDataJSON');
  checkClientData(cdRaw, { type: 'webauthn.get', challenge, origins });
  const authData = fromB64u(response.response.authenticatorData, 'authenticatorData');
  const a = parseAuthData(authData);
  checkFlags(a, { rpId, requireUserVerification });
  if (a.credentialId) fail('BAD_AUTH_DATA', 'a sign-in answer must not carry credential data');
  if (credential.backupEligible !== undefined && credential.backupEligible !== a.be) fail('BE_CHANGED', 'the backup-eligible flag changed since registration');
  if (credential.uv && !a.uv) fail('NO_VERIFICATION', 'the key was registered with user verification and now did not verify the user');
  const { key, alg } = coseToKey(fromB64u(credential.publicKey, 'stored key'));
  const sig = fromB64u(response.response.signature, 'signature');
  const data = Buffer.concat([authData, sha256(cdRaw)]);
  let ok;
  try {
    ok = alg === ALG.EdDSA ? cryptoVerify(null, data, key, sig)
      : alg === ALG.ES256 ? cryptoVerify('sha256', data, { key, dsaEncoding: 'der' }, sig)
        : cryptoVerify('sha256', data, key, sig);
  } catch { ok = false; }
  if (!ok) fail('BAD_SIGNATURE', 'the signature is not valid');
  // counter: when both are 0 the key has no counter; otherwise it must grow, or the key may have been cloned
  if ((a.counter > 0 || credential.counter > 0) && a.counter <= credential.counter) fail('COUNTER_ROLLBACK', 'the signature counter did not grow: the key may have been cloned');
  return { counter: a.counter, uv: a.uv, backedUp: a.bs };
}

// ---- storage and the flow --------------------------------------------------------------------------------------------------------
/**
 * @param {{ db: any, rpId: string, rpName?: string, origins: string[], requireUserVerification?: boolean, maxKeysPerUser?: number, challengeTtlMs?: number, audit?: (event: string, info: Record<string, any>) => void, now?: () => number }} o
 */
export function createWebAuthn(o) {
  if (!o?.rpId || !Array.isArray(o.origins) || !o.origins.length) throw new TypeError('createWebAuthn: rpId and origins are required');
  // from the browser conformance tests (WPT): an RP ID is a bare domain (no space, no leading or trailing hyphen or dot)
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i.test(o.rpId)) throw new TypeError(`createWebAuthn: rpId "${o.rpId}" is not a valid domain`);
  for (const x of o.origins) if (!/^https?:\/\/[\x21-\x7e]+$/.test(x) || x.endsWith('/')) throw new TypeError(`createWebAuthn: origin "${x}" must be ASCII, with no slash at the end`);
  const adb = asyncDb(o.db);
  const ttl = o.challengeTtlMs ?? 120_000;
  const maxKeys = o.maxKeysPerUser ?? 10;
  const now = o.now ?? Date.now;
  const audit = (e, i) => { try { o.audit?.(e, i); } catch { /* the hook must not break the flow */ } };
  let ready = null;
  const ensure = () => (ready ??= (async () => {
    await adb.exec('CREATE TABLE IF NOT EXISTS webauthn_credentials (credential_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, public_key TEXT NOT NULL, counter BIGINT NOT NULL, uv INTEGER NOT NULL, backup_eligible INTEGER NOT NULL, backed_up INTEGER NOT NULL, transports TEXT, name TEXT, blocked INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, last_used_at BIGINT)');
    await adb.exec('CREATE INDEX IF NOT EXISTS idx_webauthn_user ON webauthn_credentials (user_id)');
    await adb.exec('CREATE TABLE IF NOT EXISTS webauthn_challenges (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, challenge TEXT NOT NULL, expires_at BIGINT NOT NULL)');
  })());
  const pub = (r) => ({ id: r.credential_id, name: r.name, transports: r.transports ? JSON.parse(r.transports) : [], backedUp: !!r.backed_up, uv: !!r.uv, blocked: !!r.blocked, createdAt: Number(r.created_at), lastUsedAt: r.last_used_at == null ? null : Number(r.last_used_at) });

  /** A challenge lives once: it is deleted when it is read, used or not. */
  async function takeChallenge(userId, kind, id) {
    const row = await adb.get('SELECT * FROM webauthn_challenges WHERE id = ? AND user_id = ? AND kind = ?', [String(id), String(userId), kind]);
    if (row) await adb.run('DELETE FROM webauthn_challenges WHERE id = ?', [String(id)]);
    if (!row || Number(row.expires_at) < now()) fail('CHALLENGE_EXPIRED', 'the challenge is unknown or expired; start again');
    return Buffer.from(row.challenge, 'base64url');
  }
  async function newChallenge(userId, kind) {
    await ensure();
    await adb.run('DELETE FROM webauthn_challenges WHERE expires_at < ?', [now()]);
    const id = b64u(randomBytes(16)); const challenge = randomBytes(32);
    await adb.run('INSERT INTO webauthn_challenges (id, user_id, kind, challenge, expires_at) VALUES (?, ?, ?, ?, ?)', [id, String(userId), kind, b64u(challenge), now() + ttl]);
    return { id, challenge: b64u(challenge) };
  }

  /** The common end of both sign-ins: the key is not blocked, the signature and counter are right; records the use. */
  async function finish(row, challenge, response, userId, uvForced) {
    if (row.blocked) fail('KEY_BLOCKED', 'this key is blocked (see the audit log)');
    let r;
    try {
      r = verifyAssertion({ response, challenge, rpId: o.rpId, origins: o.origins, requireUserVerification: uvForced || o.requireUserVerification, credential: { publicKey: row.public_key, counter: Number(row.counter), uv: !!row.uv, backupEligible: !!row.backup_eligible } });
    } catch (err) {
      if (err.code === 'COUNTER_ROLLBACK') { await adb.run('UPDATE webauthn_credentials SET blocked = 1 WHERE credential_id = ?', [row.credential_id]); audit('webauthn.cloned', { userId: userId, credentialId: row.credential_id }); }
      else audit('webauthn.failed', { userId: userId, credentialId: row.credential_id, code: err.code });
      throw err;
    }
    await adb.run('UPDATE webauthn_credentials SET counter = ?, backed_up = ?, last_used_at = ? WHERE credential_id = ?', [r.counter, r.backedUp ? 1 : 0, now(), row.credential_id]);
    audit('webauthn.used', { userId: userId, credentialId: row.credential_id });
    return { credentialId: row.credential_id, counter: r.counter };
  }

  return {
    async list(userId) { await ensure(); return (await adb.all('SELECT * FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at', [String(userId)])).map(pub); },
    /** For the administrator: every key with the owner's login (when the `users` table exists). */
    async listAll({ limit = 200, offset = 0 } = {}) {
      await ensure();
      const lim = Math.min(Math.max(1, Number(limit) | 0), 1000); const off = Math.max(0, Number(offset) | 0);
      let rows;
      try { rows = await adb.all('SELECT k.*, u.username AS username FROM webauthn_credentials k LEFT JOIN users u ON CAST(u.id AS TEXT) = k.user_id ORDER BY k.created_at DESC LIMIT ? OFFSET ?', [lim, off]); } catch { rows = await adb.all('SELECT * FROM webauthn_credentials ORDER BY created_at DESC LIMIT ? OFFSET ?', [lim, off]); }
      const total = Number((await adb.get('SELECT COUNT(*) AS n FROM webauthn_credentials')).n);
      return { rows: rows.map((r) => ({ ...pub(r), userId: r.user_id, username: r.username ?? null })), total };
    },
    /** Administrator removal by key id (no owner check). A key blocked as a clone is only ever removed, never unblocked. */
    async adminRemove(credentialId, { actor = null } = {}) { await ensure(); const r = await adb.run('DELETE FROM webauthn_credentials WHERE credential_id = ?', [String(credentialId)]); if (r.changes) audit('webauthn.admin.remove', { credentialId, actor }); return !!r.changes; },
    async count(userId) { await ensure(); return Number((await adb.get('SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ? AND blocked = 0', [String(userId)])).n); },

    /** Options for `navigator.credentials.create`; send `options` to the browser and keep `challengeId` for `finishRegistration`. */
    async registrationOptions(user /* {id, name, displayName?} */, { discoverable = false } = {}) {
      await ensure();
      const existing = await this.list(user.id);
      if (existing.length >= maxKeys) fail('TOO_MANY_KEYS', `at most ${maxKeys} keys per user`);
      // the browser refuses a user handle that is empty or longer than 64 bytes (WPT createcredential-badargs-user)
      const handle = Buffer.from(String(user.id));
      if (handle.length < 1 || handle.length > 64) fail('BAD_USER_ID', 'the user id must be 1..64 bytes');
      const c = await newChallenge(user.id, 'create');
      return {
        challengeId: c.id,
        options: {
          rp: { id: o.rpId, name: o.rpName ?? o.rpId },
          user: { id: b64u(Buffer.from(String(user.id))), name: user.name, displayName: user.displayName ?? user.name },
          challenge: c.challenge,
          pubKeyCredParams: [{ type: 'public-key', alg: ALG.ES256 }, { type: 'public-key', alg: ALG.EdDSA }, { type: 'public-key', alg: ALG.RS256 }],
          timeout: ttl, attestation: 'none',
          authenticatorSelection: discoverable ? { residentKey: 'required', requireResidentKey: true, userVerification: 'required' } : { residentKey: 'discouraged', userVerification: o.requireUserVerification ? 'required' : 'preferred' },
          excludeCredentials: existing.map((k) => ({ type: 'public-key', id: k.id, transports: k.transports })),
        },
      };
    },
    async finishRegistration(user, challengeId, response, { name = null } = {}) {
      await ensure();
      const challenge = await takeChallenge(user.id, 'create', challengeId);
      const r = verifyRegistration({ response, challenge, rpId: o.rpId, origins: o.origins, requireUserVerification: o.requireUserVerification });
      if ((await this.list(user.id)).length >= maxKeys) fail('TOO_MANY_KEYS', `at most ${maxKeys} keys per user`);
      if (await adb.get('SELECT 1 AS x FROM webauthn_credentials WHERE credential_id = ?', [r.credentialId])) fail('ALREADY_REGISTERED', 'this key is already registered');
      await adb.run('INSERT INTO webauthn_credentials (credential_id, user_id, public_key, counter, uv, backup_eligible, backed_up, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [r.credentialId, String(user.id), r.publicKey, r.counter, r.uv ? 1 : 0, r.backupEligible ? 1 : 0, r.backedUp ? 1 : 0, JSON.stringify(r.transports), name ? String(name).slice(0, 80) : null, now()]);
      audit('webauthn.registered', { userId: user.id, credentialId: r.credentialId });
      return { id: r.credentialId, name, backedUp: r.backedUp };
    },

    /**
     * Passkey sign-in without a login name: options for `navigator.credentials.get` with NO `allowCredentials` (the browser shows the keys it holds for
     * this site). The key must have been registered with `registrationOptions(user, { discoverable: true })`. User verification (PIN/biometrics) is always required.
     */
    async discoverableOptions() {
      await ensure();
      const c = await newChallenge('*', 'get');
      return { challengeId: c.id, options: { challenge: c.challenge, rpId: o.rpId, timeout: ttl, userVerification: 'required' } };
    },
    /** Finishes passkey sign-in: the key (and so the person) is found by the credential id and the `userHandle` the key returns. @returns {Promise<{userId: string, credentialId: string, counter: number}>} */
    async finishDiscoverable(challengeId, response) {
      await ensure();
      const challenge = await takeChallenge('*', 'get', challengeId);
      const row = await adb.get('SELECT * FROM webauthn_credentials WHERE credential_id = ?', [String(response?.id)]);
      if (!row) fail('UNKNOWN_KEY', 'this key is not registered');
      const handle = response?.response?.userHandle;
      if (typeof handle !== 'string' || !handle || !Buffer.from(handle, 'base64url').equals(Buffer.from(String(row.user_id)))) fail('BAD_USER_HANDLE', 'the key does not name its owner');
      const r = await finish(row, challenge, response, row.user_id, true);
      return { userId: row.user_id, ...r };
    },

    /** Options for `navigator.credentials.get`: only this user's keys are offered. */
    async authenticationOptions(user) {
      await ensure();
      const keys = (await this.list(user.id)).filter((k) => !k.blocked);
      if (!keys.length) fail('NO_KEYS', 'the user has no keys');
      const c = await newChallenge(user.id, 'get');
      return { challengeId: c.id, options: { challenge: c.challenge, rpId: o.rpId, timeout: ttl, userVerification: o.requireUserVerification ? 'required' : 'preferred', allowCredentials: keys.map((k) => ({ type: 'public-key', id: k.id, transports: k.transports })) } };
    },
    async finishAuthentication(user, challengeId, response) {
      await ensure();
      const challenge = await takeChallenge(user.id, 'get', challengeId);
      // the key is looked up by user AND id: someone else's key is "not found", whatever the browser says
      const row = await adb.get('SELECT * FROM webauthn_credentials WHERE credential_id = ? AND user_id = ?', [String(response?.id), String(user.id)]);
      if (!row) fail('UNKNOWN_KEY', 'this key is not registered for this user');
      return finish(row, challenge, response, user.id, false);
    },

    async rename(userId, credentialId, name) { await ensure(); const r = await adb.run('UPDATE webauthn_credentials SET name = ? WHERE credential_id = ? AND user_id = ?', [String(name).slice(0, 80), credentialId, String(userId)]); return !!r.changes; },
    async remove(userId, credentialId) { await ensure(); const r = await adb.run('DELETE FROM webauthn_credentials WHERE credential_id = ? AND user_id = ?', [credentialId, String(userId)]); if (r.changes) audit('webauthn.removed', { userId, credentialId }); return !!r.changes; },
    async removeAll(userId) { await ensure(); const r = await adb.run('DELETE FROM webauthn_credentials WHERE user_id = ?', [String(userId)]); if (r.changes) audit('webauthn.removed', { userId, all: true }); return r.changes; },
  };
}
export { webauthnAdminExtension } from './admin.js';
export { registerWebauthnCommands } from './cli.js';
export { createWebauthnHandlers } from './handlers.js';
