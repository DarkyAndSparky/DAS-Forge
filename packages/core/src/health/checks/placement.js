/**
 * Placement checks: do the copies, the logs and the audit journal live somewhere that survives the loss of this
 * host, and is the key that opens them kept away from them? Reads only; built on the storage registry.
 *
 *  - backup copy on another host;
 *  - logs sent off the host;
 *  - audit journal: where the archive goes, and (off-site) when the last successful send was;
 *  - the backup key must not sit in a folder that holds the backups.
 */
import path from 'node:path';
import { buildStorageRegistry } from '../../storage/registry.js';

const DAY = 86_400_000;

/**
 * @param {object} o
 * @param {Record<string, any>} [o.appConfig]
 * @param {{get: Function, [k: string]: any}} [o.db]
 * @param {Record<string, string|undefined>} [o.env]
 * @param {() => number} [o.now]
 * @param {number} [o.maxSendAgeDays=7]
 */
export async function placementChecks({ appConfig = {}, db = null, env = process.env, now = () => Date.now(), maxSendAgeDays = 7 } = {}) {
  const out = [];
  const reg = buildStorageRegistry(appConfig);
  const flow = (s) => reg.flows.find((f) => f.stream === s);

  for (const issue of reg.issues) out.push({ name: 'Storage settings', status: 'warn', message: issue });

  // A log file that is never rotated grows until the disk is full (and keeps old personal data forever).
  let changed = {};
  try { const row = await db?.get('SELECT value FROM app_settings WHERE key = ?', ['logs.fileLimits']); changed = row ? JSON.parse(row.value) : {}; } catch { changed = {}; } // limits changed in the admin / console win
  for (const sink of (appConfig?.logging?.sinks ?? []).filter((x) => x.type === 'file')) {
    const k = { ...sink, ...(changed[path.resolve(sink.path)] ?? {}) };
    const name = `Log file size: ${sink.path}`;
    const parts = [];
    if (k.maxBytes > 0) parts.push(`at ${Math.round(k.maxBytes / 1048576)} MB`);
    if (k.rotateDays > 0) parts.push(`every ${k.rotateDays} days`);
    out.push(parts.length > 0
      ? { name, status: 'ok', message: `rotated ${parts.join(' and ')}, ${k.keep ?? 5} old files kept${k.maxAgeDays > 0 ? `, older than ${k.maxAgeDays} days deleted` : ''}` }
      : { name, status: 'warn', message: 'the file is never rotated and grows until the disk is full - set maxBytes (for example 52428800) or rotateDays, and keep / maxAgeDays, in this logging.sinks entry' });
  }

  const backup = flow('backup');
  if (appConfig?.backup?.enabled !== false) {
    out.push(backup.offHost
      ? { name: 'Backup on another host', status: 'ok', message: `a copy goes to ${backup.places.filter((id) => reg.targets.find((t) => t.id === id)?.remote).join(', ')}` }
      : { name: 'Backup on another host', status: 'warn', message: 'every backup stays on this host: a disk failure or a break-in takes the data and its copies together - add an "sftp", "s3", "webdav", "rclone" or "mount" place to storage.targets and list it in backup.targets' });
  }

  const logs = flow('logs');
  out.push(logs.offHost
    ? { name: 'Logs off the host', status: 'ok', message: 'logs are also sent to another host' }
    : { name: 'Logs off the host', status: 'warn', message: 'logs stay on this host: whoever breaks in can erase the traces - add a syslog or http sink to logging.sinks' });

  const off = appConfig?.audit?.offsite;
  if (!off?.enabled) {
    out.push({ name: 'Audit journal off the host', status: 'warn', message: `the journal is kept on this host only (in the database${appConfig?.audit?.archiveDir ? ` and in ${appConfig.audit.archiveDir}` : ''}); set audit.offsite.enabled and list a remote place in audit.offsite.targets` });
  } else {
    const t = now();
    for (const id of off.targets ?? []) {
      let st = null;
      try { st = await db?.get('SELECT last_ok_at, last_error FROM audit_offsite_state WHERE target_id = ?', [id]); } catch { /* table absent: nothing sent yet */ }
      const ok = Date.parse(st?.last_ok_at ?? '');
      const name = `Audit send: ${id}`;
      if (Number.isNaN(ok)) out.push({ name, status: 'warn', message: st?.last_error ? `nothing has been sent yet; last error: ${st.last_error}` : 'nothing has been sent yet' });
      else if (t - ok > maxSendAgeDays * DAY) out.push({ name, status: 'warn', message: `the last successful send was ${Math.floor((t - ok) / DAY)} days ago (more than ${maxSendAgeDays})${st?.last_error ? `; last error: ${st.last_error}` : ''}` });
      else out.push({ name, status: 'ok', message: `last successful send ${Math.floor((t - ok) / DAY)} days ago` });
    }
  }

  // The key must not lie next to what it opens.
  const keyFile = env?.DAS_BACKUP_KEY_FILE ? path.resolve(env.DAS_BACKUP_KEY_FILE) : null;
  const hasKey = Boolean(appConfig?.backup?.encryptionKey || keyFile);
  const local = reg.targets.filter((x) => !x.remote && x.usedBy.includes('backup')).map((x) => x.destination?.path).filter(Boolean).map((p) => path.resolve(p));
  const dirs = [...local, ...(appConfig?.backup?.dir ? [path.resolve(appConfig.backup.dir)] : [])];
  const inside = keyFile ? dirs.find((d) => keyFile === d || keyFile.startsWith(d + path.sep)) : null;
  if (inside) out.push({ name: 'Backup key location', status: 'fail', message: `the key file ${keyFile} lies inside the backup folder ${inside}: whoever gets the copies gets the key - move it elsewhere` });
  else if (!hasKey && (backup.offHost || off?.enabled)) out.push({ name: 'Backup key location', status: 'warn', message: 'no encryption key is set while copies leave this host - set backup.encryptionKey (DAS_BACKUP_KEY or DAS_BACKUP_KEY_FILE), kept apart from the copies' });
  else if (hasKey) out.push({ name: 'Backup key location', status: 'ok', message: keyFile ? 'the key file is outside the backup folders' : 'the key comes from the settings, not from a file next to the copies' });
  return out;
}
