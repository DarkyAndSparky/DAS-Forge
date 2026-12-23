import { createHash } from 'node:crypto';

/**
 * One-time password-reset tokens.
 *
 * Only the SHA-256 of a token is stored: a leaked database (or backup) does
 * not hand out working reset links. A token is single-use, expires, and
 * issuing a new one cancels the user's earlier ones. The raw token exists
 * only in the e-mailed link.
 */
export const hashResetToken = (token) => createHash('sha256').update(String(token)).digest('hex');
