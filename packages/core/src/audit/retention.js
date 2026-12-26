import { verifyArchive, archiveBeforeAsync } from './archive.js';
import { purgeOlderThanAsync, logAsync } from './async.js';

/**
 * Retention of the audit log. This is plain functions, not cron jobs: core/audit doesn't know about core/scheduler (no reverse
 * dependency between modules); the app wires them into a scheduled job (`registerStandardJobs`). The bulk deletes themselves are
 * `purgeOlderThanAsync` / `purgePersonalDataAsync` in `./async.js`.
 */

/** `archiveAndPurge()` over `asyncDb`: archive, check the file, then delete; on any failure nothing is deleted. */
export async function archiveAndPurgeAsync(db, beforeIso, { archiveDir, record = true, actor = null, batchSize = 5000 } = {}) {
  if (!archiveDir) throw new TypeError('archiveAndPurge() requires archiveDir');
  const archive = await archiveBeforeAsync(db, beforeIso, { dir: archiveDir });
  if (archive) {
    const v = verifyArchive(archive.file);
    if (!v.ok || v.rows !== archive.rows) throw new Error(`audit archive check failed (${v.reason ?? 'row count'}); nothing was deleted`);
  }
  const removed = await purgeOlderThanAsync(db, beforeIso, { record: false, actor, batchSize });
  if (record) await logAsync(db, { actor, action: 'audit.purge', meta: { before: beforeIso, removed, archive: archive ? { file: archive.file.split(/[\\/]/).pop(), rows: archive.rows, sha256: archive.sha256, lastId: archive.lastId, lastHash: archive.lastHash } : null } });
  return { removed, archive };
}
