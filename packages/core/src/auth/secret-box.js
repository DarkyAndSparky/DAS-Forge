import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Encryption at rest for TOTP secrets (audit A10).
 * Format: `enc:v2:<iv>:<tag>:<ciphertext>` (base64url), AES-256-GCM,
 * key = HKDF-SHA256(secret, info 'das-forge/totp/v1'), and the row's id as
 * additional authenticated data (audit R-03): a secret copied to another row
 * (another user's authenticator) no longer opens. `enc:v1:` (no row binding) and
 * plaintext (legacy) values stay readable and are brought to the current format by
 * sealExistingTotpSecrets.
 * Current format `enc:v3:<keyId>:<iv>:<tag>:<ciphertext>`: like v2, and the id of the key is written in the clear
 * (first 8 hex digits of a SHA-256 over the derived key: it says WHICH key sealed the value and reveals nothing of it).
 * So after a rotation the right key is picked at once, and a value whose key was dropped from the configuration is
 * reported by that id ("sealed with key 3f9a1c20, which is not configured") instead of a bare "cannot decrypt".
 */
const PREFIX = 'enc:v1:';
const PREFIX2 = 'enc:v2:';
const PREFIX3 = 'enc:v3:';
const aadOf = (id) => Buffer.from(`das-forge/totp-row/${id}`);

/** A key argument may be one string or a list: the FIRST encrypts, every entry can decrypt (key rotation). */
export const keyList = (k) => (Array.isArray(k) ? k : k ? [k] : []).filter(Boolean);
const INFO = 'das-forge/totp/v1';

function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw new TypeError('encryptionKey must be a string of at least 16 characters');
  }
  return Buffer.from(hkdfSync('sha256', secret, 'das-forge', INFO, 32));
}

/** Short public id of a key (8 hex digits); the same key always gives the same id. */
export function keyIdOf(secret) {
  return createHash('sha256').update('das-forge/kid/v1').update(deriveKey(secret)).digest('hex').slice(0, 8);
}

export function isSealed(value) {
  return typeof value === 'string' && (value.startsWith(PREFIX) || value.startsWith(PREFIX2) || value.startsWith(PREFIX3));
}

/** True for a value bound to its row (v2 and v3). */
export const isBoundSecret = (value) => typeof value === 'string' && (value.startsWith(PREFIX2) || value.startsWith(PREFIX3));

/** True for a value in the current format (bound to its row and carrying the key id). */
export const isCurrentSecret = (value) => typeof value === 'string' && value.startsWith(PREFIX3);

/** The id of the key a v3 value was sealed with; null for older formats and for anything not sealed. */
export function sealedKeyId(value) {
  if (!isCurrentSecret(value)) return null;
  return value.slice(PREFIX3.length).split(':')[0] || null;
}

/** @param {{id?: number|string}} [opts] - the authenticator row the value belongs to; with it the v2 format is written */
export function sealSecret(plain, encryptionKey, { id } = {}) {
  const [current] = keyList(encryptionKey);
  if (!current) return plain;
  if (isSealed(plain)) return plain;
  encryptionKey = current;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(encryptionKey), iv);
  if (id !== undefined && id !== null) cipher.setAAD(aadOf(id));
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const body = `${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ct.toString('base64url')}`;
  return id !== undefined && id !== null ? `${PREFIX3}${keyIdOf(encryptionKey)}:${body}` : `${PREFIX}${body}`;
}

export function openSecret(stored, encryptionKey, { id } = {}) {
  if (!isSealed(stored)) return stored;
  const keys = keyList(encryptionKey);
  if (keys.length === 0) throw new Error('TOTP secret is encrypted but no encryptionKey was provided');
  let lastError;
  const kid = sealedKeyId(stored);
  if (kid) {
    const matching = keys.filter((k) => keyIdOf(k) === kid);
    if (matching.length === 0) {
      const err = /** @type {Error & {code?: string, keyId?: string}} */ (new Error(`TOTP secret is sealed with key ${kid}, which is not among the configured keys (add the old key to auth.previousTotpEncryptionKeys)`));
      err.code = 'SECRET_KEY_UNKNOWN';
      err.keyId = kid;
      throw err;
    }
    return openWith(stored, matching[0], { id });
  }
  for (const key of keys) {
    try {
      return openWith(stored, key, { id });
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export function openWith(stored, encryptionKey, { id } = {}) {
  const current = stored.startsWith(PREFIX3);
  const bound = current || stored.startsWith(PREFIX2);
  if (bound && (id === undefined || id === null)) throw new Error('Cannot decrypt TOTP secret (the row it belongs to was not given)');
  const parts = stored.slice(PREFIX.length).split(':');
  if (current && parts.shift() !== keyIdOf(encryptionKey)) throw new Error('Cannot decrypt TOTP secret (sealed with another key)');
  const [iv, tag, ct] = parts;
  if (!iv || !tag || !ct) throw new Error('Malformed encrypted TOTP secret');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(encryptionKey), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  if (bound) decipher.setAAD(aadOf(id));
  try {
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Cannot decrypt TOTP secret (wrong encryptionKey or corrupted data)');
  }
}

/**
 * Brings every TOTP secret to the CURRENT key: plaintext ones are encrypted, ones sealed with an
 * older key are re-encrypted (so an old key can be dropped from the config afterwards).
 * Returns how many rows changed. A row no listed key can open is left alone (with a console warning).
 */
export function sealExistingTotpSecrets(db, encryptionKey) {
  const keys = keyList(encryptionKey);
  if (keys.length === 0) return 0;
  let n = 0;
  let unreadable = 0;
  for (const row of db.all(`SELECT authenticator_id, secret FROM totp_credentials`)) {
    let plain;
    if (isSealed(row.secret)) {
      try {
        if (!isCurrentSecret(row.secret)) throw new Error('older format: brought to the current one below');
        openWith(row.secret, keys[0], { id: row.authenticator_id });
        continue; // already in the current format under the current key
      } catch {
        try {
          plain = openSecret(row.secret, keys, { id: row.authenticator_id });
        } catch {
          unreadable++;
          continue;
        }
      }
    } else {
      plain = row.secret;
    }
    db.run(`UPDATE totp_credentials SET secret = ? WHERE authenticator_id = ?`, [sealSecret(plain, keys[0], { id: row.authenticator_id }), row.authenticator_id]);
    n++;
  }
  if (unreadable > 0) {
    // eslint-disable-next-line no-console
    console.warn(`[das-forge] ${unreadable} TOTP secret(s) cannot be decrypted with the configured keys - add the old key to auth.previousTotpEncryptionKeys`);
  }
  return n;
}
