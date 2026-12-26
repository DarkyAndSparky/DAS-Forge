import { randomInt } from 'node:crypto';
import { ensureAuthTables } from './schema.js';
import { hashPassword } from './password.js';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I - avoids transcription errors reading off a printed sheet

export function randomCode() {
  let out = '';
  for (let i = 0; i < 8; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * §22: generates `count` one-time recovery codes, stores only their
 * argon2 hash (reusing core/auth's own hashPassword - a recovery code
 * is exactly as sensitive as a password, there's no reason to invent a
 * second hashing primitive for it), and returns the PLAINTEXT codes
 * once - this is the only moment they're ever visible; they cannot be
 * retrieved again after this call returns, only regenerated (which
 * invalidates the old set).
 *
 * Always a full reset: any existing codes for this user are deleted
 * first, matching the doc's "Regenerate" button semantics (§17) - there
 * is no "add more codes to the existing set" operation, which would
 * make it unclear to the user which sheet of codes is still valid.
 */
export async function generateRecoveryCodes(db, userId, { count = 8 } = {}) {
  ensureAuthTables(db);

  // Hash everything first (the awaits), then swap the whole set in one transaction:
  // a failure half-way must not leave the user with no codes or an incomplete sheet (audit K08).
  const codes = Array.from({ length: count }, randomCode);
  const hashes = [];
  for (const code of codes) hashes.push(await hashPassword(code));
  db.transaction(() => {
    db.run(`DELETE FROM recovery_codes WHERE user_id = ?`, [userId]);
    for (const hash of hashes) db.run(`INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)`, [userId, hash]);
  });
  return codes;
}
