/**
 * Audit policy by category (audit B2). Not every operation needs the same guarantee that its audit entry exists:
 *
 *  - `critical`: the entry is part of the operation. If it cannot be written the operation fails. Write it INSIDE the
 *    transaction of the operation (`withAudit`), so both are undone together.
 *  - `normal`: the entry must not be lost: a failed write is retried (a bounded in-memory queue drained by the next
 *    successful write - the durable outbox is B3.2), counted, and reported to the failure handler.
 *  - `low`: best effort: a failed write is counted and reported, nothing more.
 *
 * `categoryOf(action)` decides by the action code; `setAuditPolicy({ critical, low })` replaces the lists (patterns may end with `*`).
 */
export const AUDIT_CATEGORIES = Object.freeze(['critical', 'normal', 'low']);

/** Operations that change who may do what, remove people or their data, weaken or reset protection, or replace the data itself. */
export const DEFAULT_CRITICAL = Object.freeze([
  'admin.user.*', 'device.token.revoke', 'device.token.freeze', 'auth.totp_remove', 'auth.password_reset', 'auth.password_change',
  'privacy.erase', 'privacy.incident.*', 'backup.restore', 'security.ban', 'security.unban',
  'admin.passwordpolicy.*', 'admin.ipban.*', 'admin.mfaroles.*', 'admin.passworddict.*', 'admin.stepup',
  'allowlist.sign', 'integrity.lock', 'audit.purge', 'audit.personal_data.purge',
]);

/** Noise that is useful but not worth failing anything for: sign-in traffic, rejected hosts, reports, alert bookkeeping. */
export const DEFAULT_LOW = Object.freeze([
  'auth.login*', 'auth.session_extend', 'auth.logout', 'security.host_rejected', 'security.csp_violation', 'alert.*', 'admin.mail.test', 'admin.logs.test',
]);

let criticalList = [...DEFAULT_CRITICAL];
let lowList = [...DEFAULT_LOW];

const matches = (list, action) => list.some((p) => (p.endsWith('*') ? action.startsWith(p.slice(0, -1)) : action === p));

/** @param {{critical?: string[], low?: string[]}} [lists] replaces the default lists; call without arguments to go back to them */
export function setAuditPolicy({ critical = [...DEFAULT_CRITICAL], low = [...DEFAULT_LOW] } = {}) {
  criticalList = [...critical];
  lowList = [...low];
}

/** @returns {'critical'|'normal'|'low'} */
export function categoryOf(action) {
  const a = String(action ?? '');
  if (matches(criticalList, a)) return 'critical';
  if (matches(lowList, a)) return 'low';
  return 'normal';
}

/** `fn({category, action, error})` runs for every audit entry that could not be written (count it, raise an alert). Pass null to remove. */
let failureHandler = null;
export function setAuditFailureHandler(fn) { failureHandler = typeof fn === 'function' ? fn : null; }
export function reportAuditFailure(info) {
  try { failureHandler?.(info); } catch { /* the reporter must not break the caller */ }
}

// One queue per database handle: an entry that failed on one database is never written to another.
const MAX_PENDING = 1000;
const queues = new WeakMap();
let total = 0;
export const pendingAuditCount = () => total;
export function queueAuditRetry(key, item) {
  const q = queues.get(key) ?? [];
  if (q.length >= MAX_PENDING) { q.shift(); total -= 1; }
  q.push(item); total += 1;
  queues.set(key, q);
}
export function takeAuditRetries(key) {
  const q = queues.get(key) ?? [];
  queues.set(key, []);
  total -= q.length;
  return q;
}
