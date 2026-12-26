import { atomic } from '../database/atomic.js';
import { ensureAuthTables } from './schema.js';

export function rowToAuthenticator(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    status: row.status,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
  };
}

/** Every authenticator for a user, newest first - never includes the secret (that's totp_credentials, never selected here). */
export function listAuthenticators(db, userId) {
  ensureAuthTables(db);
  return db.all(`SELECT * FROM authenticators WHERE user_id = ? ORDER BY id DESC`, [userId]).map(rowToAuthenticator);
}

/**
 * Removes an authenticator (§18: "нельзя разрешить пользователю удалить
 * последний фактор, если policy требует MFA"). `mfaRequired` is the
 * caller's own policy decision (core/auth has no concept of per-role
 * security policy - that's exactly the kind of thing the earlier
 * discussion flagged as config the APP owns, not core); this function
 * only enforces the invariant once told whether it applies.
 *
 * @returns {{ok: boolean, reason?: 'not_found'|'last_required_factor'}}
 */
export function removeAuthenticator(db, userId, authenticatorId, { mfaRequired = false } = {}) {
  ensureAuthTables(db);

  // The count and the delete are one transaction: two removals at the same moment (two processes) cannot both see
  // "two factors left" and leave the user with none (G-04).
  return atomic(db, () => {
    const target = db.get(`SELECT * FROM authenticators WHERE id = ? AND user_id = ?`, [authenticatorId, userId]);
    if (!target) return { ok: false, reason: 'not_found' };

    if (mfaRequired && target.status === 'active') {
      const { c: activeCount } = db.get(
        `SELECT COUNT(*) AS c FROM authenticators WHERE user_id = ? AND status = 'active'`,
        [userId]
      );
      if (activeCount <= 1) {
        return { ok: false, reason: 'last_required_factor' };
      }
    }

    db.run(`DELETE FROM authenticators WHERE id = ?`, [authenticatorId]);
    return { ok: true };
  });
}
