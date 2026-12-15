import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listBackups, verifyBackupFile } from './backup-ops.js';
import { asyncDb } from '../database/async.js';
import { logAsync } from '../audit/async.js';
import { createRemoteTarget, REMOTE_KINDS, assertPlainName } from './backup-remote.js';

export const DEFAULT_MAX_FETCH_BYTES = 512 * 1024 * 1024;
const DAY_MS = 86_400_000;

/**
 * Which copies of one remote target to test: the newest, plus `extra` older ones. The older ones rotate with the day
 * number, so over a few weeks every copy gets its turn without a random generator (a run is repeatable and testable).
 * @param {Array<{name:string, size:number}>} files - newest first
 */
export function pickSamples(files, { extra = 1, now = Date.now() } = {}) {
  if (files.length === 0) return [];
  const picked = [{ ...files[0], sample: 'newest' }];
  const rest = files.slice(1);
  const day = Math.floor(now / DAY_MS);
  const used = new Set();
  for (let i = 0; i < Math.min(extra, rest.length); i += 1) {
    let idx = (day + i * 7) % rest.length;
    while (used.has(idx)) idx = (idx + 1) % rest.length;
    used.add(idx);
    picked.push({ ...rest[idx], sample: 'older' });
  }
  return picked;
}

/**
 * Scheduled test of the newest backup (A4): the newest local/mounted copy of every destination is decrypted into a
 * private temporary folder, its archive is checked and `PRAGMA integrity_check` is run on the database inside; the
 * temporary files are removed (`verifyBackupFile` does all of that). A backup nobody ever opened is a hope, not a copy.
 *
 * Like `createBackupJob`, the returned function throws when anything failed (`err.results` carries each outcome), so the
 * scheduler records the error and the alert hooks fire. Destinations without a copy count as a failure: an empty folder
 * is exactly what this job must notice.
 *
 * @param {object} o
 * @param {Array} o.destinations - from BackupConfigSchema.destinations
 * @param {(opts:object) => object} o.createAdapterFn - opens a SQLite file (as for `verifyBackupFile`)
 * @param {string|null} [o.encryptionKey]
 * @param {(entry:{ok:boolean, destinationId:string, file?:string, sample?:string, skipped?:boolean, message:string}) => void} [o.onResult] - for the audit entry / metric
 * @param {Function} [o.verifyFn] - replaceable in tests; default `verifyBackupFile`
 *
 * Remote targets (sftp, s3, webdav, rclone) are tested too: the newest copy and `extraSamples` older ones (rotating with
 * the day) are downloaded into a private temporary folder, verified exactly like a local copy and deleted. A download
 * budget (`maxFetchBytes` per run) keeps a night job from pulling gigabytes: an older copy that does not fit is skipped
 * (and said so); a newest copy that does not fit is a failure, because then nothing was tested.
 * @param {number} [o.extraSamples] - older remote copies per target (default 1)
 * @param {number} [o.maxFetchBytes] - download budget per run (default 512 MiB)
 * @param {Function} [o.createTargetFn] - replaceable in tests; default `createRemoteTarget`
 * @param {object|null} [o.ssh2]
 * @param {object} [o.env]
 * @param {() => number} [o.now]
 * @returns {() => Promise<Array<{destinationId:string, ok:boolean, file?:string, message:string}>>}
 */
export function createBackupVerifyJob({ destinations, createAdapterFn, encryptionKey = null, onResult = () => {}, verifyFn = verifyBackupFile, extraSamples = 1, maxFetchBytes = DEFAULT_MAX_FETCH_BYTES, createTargetFn = createRemoteTarget, ssh2 = null, env = process.env, now = Date.now }) {
  return async function runBackupVerify() {
    const all = listBackups(destinations).filter((b) => b.file);
    const results = [];
    for (const d of destinations.filter((x) => x.type === 'local' || x.type === 'mount')) {
      const newest = all.find((b) => b.destinationId === d.id); // listBackups sorts newest first
      let r;
      if (!newest) r = { destinationId: d.id, ok: false, message: 'no backup found to verify' };
      else {
        const v = await verifyFn(createAdapterFn, newest.path, { encryptionKey });
        r = { destinationId: d.id, ok: v.ok, file: newest.file, message: v.message };
      }
      results.push(r);
      try { onResult(r); } catch { /* reporting must not hide the result */ }
    }
    let budget = maxFetchBytes;
    for (const d of destinations.filter((x) => REMOTE_KINDS.has(x.type) && x.type !== 'mount')) {
      let target;
      try {
        target = createTargetFn(d, { ssh2, env });
        await target.preflight?.();
        const files = (await target.list()).slice().sort((a, b) => (a.name < b.name ? 1 : -1)); // names carry the time: newest first
        const samples = pickSamples(files, { extra: extraSamples, now: now() });
        if (samples.length === 0) {
          const r = { destinationId: d.id, ok: false, message: 'no backup found to verify' };
          results.push(r);
          try { onResult(r); } catch { /* see above */ }
        }
        for (const f of samples) {
          let r;
          if (f.size > budget) {
            r = f.sample === 'newest'
              ? { destinationId: d.id, ok: false, file: f.name, sample: f.sample, message: `the newest copy (${f.size} bytes) is larger than the download budget left (${budget} bytes): raise maxFetchBytes, nothing was tested` }
              : { destinationId: d.id, ok: true, skipped: true, file: f.name, sample: f.sample, message: 'skipped: does not fit the download budget' };
          } else {
            budget -= f.size;
            const dir = mkdtempSync(path.join(os.tmpdir(), 'das-verify-remote-'));
            try {
              const local = path.join(dir, assertPlainName(f.name));
              await target.fetch(f.name, local);
              const v = await verifyFn(createAdapterFn, local, { encryptionKey });
              r = { destinationId: d.id, ok: v.ok, file: f.name, sample: f.sample, message: v.message };
            } catch (err) {
              r = { destinationId: d.id, ok: false, file: f.name, sample: f.sample, message: `could not fetch or verify: ${err.message}` };
            } finally {
              rmSync(dir, { recursive: true, force: true });
            }
          }
          results.push(r);
          try { onResult(r); } catch { /* see above */ }
        }
      } catch (err) {
        const r = { destinationId: d.id, ok: false, message: `target not reachable: ${err.message}` };
        results.push(r);
        try { onResult(r); } catch { /* see above */ }
      } finally {
        try { await target?.close(); } catch { /* closing must not hide the result */ }
      }
    }

    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      const err = new Error(`Backup verification failed for ${failed.length}/${results.length} check(s): ${failed.map((f) => `${f.destinationId}${f.file ? `/${f.file}` : ''}: ${f.message}`).join('; ')}`);
      err.results = results;
      throw err;
    }
    return results;
  };
}

/**
 * Puts the scheduled backup check on the scheduler as the job `backup-verify` (the administrator can move or switch it off
 * in the Tasks section) and writes every check to the audit trail (`system.backup_verify`).
 * Nothing is registered when backups are off or `verifySchedule` is empty.
 *
 * @param {{registerJob: Function}} scheduler
 * @param {object} o
 * @param {Record<string, any>} o.db
 * @param {{enabled?: boolean, destinations?: Array, encryptionKey?: string|null, verifySchedule?: string, verifyExtraSamples?: number, verifyMaxFetchMb?: number}} o.backup - the `backup` section of the configuration
 * @param {(opts:object) => object} o.createAdapterFn
 * @param {{warn?: Function}|null} [o.logger]
 * @returns {Function|null} the job function, or null when nothing was registered
 */
export function registerBackupVerifyJob(scheduler, { db, backup, createAdapterFn, logger = null }) {
  if (!backup.enabled || !backup.verifySchedule) return null;
  const job = createBackupVerifyJob({
    destinations: backup.destinations ?? [],
    createAdapterFn,
    encryptionKey: backup.encryptionKey ?? null,
    extraSamples: backup.verifyExtraSamples ?? 1,
    maxFetchBytes: (backup.verifyMaxFetchMb ?? 512) * 1024 * 1024,
    onResult: (r) => {
      logAsync(asyncDb(db), { actor: 'system', action: 'system.backup_verify', entity: 'backup', result: r.ok ? 'success' : 'failure', meta: { destination: r.destinationId, file: r.file ?? null, sample: r.sample ?? null, skipped: r.skipped === true, message: r.message } })
        .catch((err) => logger?.warn?.('backup-verify: audit entry failed', { error: err.message }));
    },
  });
  scheduler.registerJob('backup-verify', backup.verifySchedule, job);
  return job;
}
