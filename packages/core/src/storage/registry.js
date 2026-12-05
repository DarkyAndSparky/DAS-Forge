/**
 * The register of places that keep what must survive the host: backups, the audit trail, and logs.
 *
 * `storage.targets` lists the places once (a folder, a mounted share, an SFTP server); the streams that use them name them by id:
 * `backup.targets`, `audit.offsite.targets`. The registry reads those, plus `audit.archiveDir` and `logging.sinks`, into one
 * picture - "where does everything go, and does a copy leave this machine?" - and finds configuration mistakes before the
 * first backup fails at night.
 */
import { resolveDestinations } from '../scheduler/destinations.js';

const REMOTE_TYPES = new Set(['mount', 'sftp', 's3', 'webdav', 'rclone']);

/** Where a target writes, for people to read: never a password, a key or a query string. */
export function describePlace(d) {
  try {
    if (d.type === 'sftp') {
      const c = d.config ?? {};
      return `sftp://${c.username ? `${c.username}@` : ''}${c.host ?? '?'}${c.port && c.port !== 22 ? `:${c.port}` : ''}${String(c.remotePath ?? '').startsWith('/') ? '' : '/'}${c.remotePath ?? ''}`;
    }
    if (d.type === 's3') { const c = d.config ?? {}; return `s3://${c.bucket ?? '?'}${c.prefix ? `/${String(c.prefix).replace(/^\/+/, '')}` : ''} (${new URL(c.endpoint).host})`; }
    if (d.type === 'webdav') { const c = d.config ?? {}; const u = new URL(c.url); return `webdav ${u.origin}${u.pathname.replace(/\/+$/, '')}${c.remotePath ? `/${String(c.remotePath).replace(/^\/+/, '')}` : ''}`; }
    if (d.type === 'rclone') return `rclone ${String(d.config?.remote ?? '?')}`;
    if (d.type === 'mount' || d.type === 'local') return String(d.path ?? '');
  } catch { /* an odd config is reported by the schema */ }
  return String(d.path ?? d.type);
}

function sinkPlace(s) {
  try {
    if (s.type === 'file') return String(s.path ?? '');
    if (s.type === 'syslog') return `${s.protocol ?? 'udp'}://${s.host ?? 'localhost'}:${s.port ?? 514}`;
    if (s.type === 'http') { const u = new URL(String(s.url)); return `${u.origin}${u.pathname}`; }
  } catch { /* the sink reports an unparsable address itself */ }
  return s.type === 'stdout' ? 'stdout' : '';
}

/**
 * @param {Record<string, any>} appConfig - a validated application configuration
 * @returns {{
 *   targets: Array<{id: string, type: string, remote: boolean, where: string, usedBy: string[]}>,
 *   logSinks: Array<object>, issues: string[],
 *   destinationsOf: (ids: string[]) => object[],
 *   flows: Array<{stream: string, places: string[], offHost: boolean, note?: string}>,
 * }}
 */
export function buildStorageRegistry(appConfig) {
  const issues = [];
  const byId = new Map();
  for (const d of appConfig?.storage?.targets ?? []) {
    if (byId.has(d.id)) { issues.push(`storage.targets: the id "${d.id}" is used twice`); continue; }
    const entry = { id: d.id, type: d.type, remote: REMOTE_TYPES.has(d.type), where: describePlace(d), usedBy: [] };
    // The full description (it may name secrets as env: references) stays internal: not enumerable, so it never reaches JSON, a page or a log line.
    Object.defineProperty(entry, 'destination', { value: d, enumerable: false });
    byId.set(d.id, entry);
  }

  const backupIds = appConfig?.backup?.targets ?? [];
  const off = appConfig?.audit?.offsite;
  const offIds = off?.enabled ? off.targets ?? [] : [];
  for (const [stream, key, ids] of [['backup', 'backup.targets', backupIds], ['audit-offsite', 'audit.offsite.targets', offIds]]) {
    for (const id of ids) {
      const t = byId.get(id);
      if (!t) issues.push(`${key}: no place "${id}" in storage.targets`);
      else {
        t.usedBy.push(stream);
        if (!t.remote && stream === 'audit-offsite') issues.push(`${key}: "${id}" is a local folder, not another host`);
      }
    }
  }
  const targets = [...byId.values()];

  const logSinks = (appConfig?.logging?.sinks ?? []).map((s, i) => ({
    id: `logs[${i}]`, type: s.type, where: sinkPlace(s), remote: s.type === 'syslog' ? s.host !== 'localhost' && s.host !== '127.0.0.1' : s.type === 'http',
    streams: s.streams ?? ['app', 'access', 'audit', 'security'],
  }));

  const destinationsOf = (ids) => ids.map((id) => byId.get(id)?.destination).filter(Boolean);
  const remote = (ids) => ids.some((id) => byId.get(id)?.remote);
  const flows = [
    { stream: 'backup', places: backupIds, offHost: remote(backupIds), note: appConfig?.backup?.enabled === false ? 'switched off' : undefined },
    { stream: 'audit-archive', places: appConfig?.audit?.archiveDir ? [appConfig.audit.archiveDir] : [], offHost: false, note: 'a folder on this host, written before old rows are deleted' },
    { stream: 'audit-offsite', places: offIds, offHost: remote(offIds), note: off?.enabled ? undefined : 'switched off' },
    { stream: 'logs', places: logSinks.map((l) => `${l.id} ${l.where}`), offHost: logSinks.some((l) => l.remote) },
  ];
  return { targets, logSinks, issues, destinationsOf, flows };
}

/**
 * The application's start-up step: resolves the paths of `storage.targets` against `baseDir` and derives
 * `appConfig.backup.destinations` (the full descriptions of the places named in `backup.targets`) for the backup job, the CLI
 * and the admin page. Repeatable. @returns the registry
 */
export function applyStorageRegistry(appConfig, baseDir) {
  if (appConfig.storage?.targets?.length) appConfig.storage.targets = resolveDestinations(appConfig.storage.targets, baseDir);
  const registry = buildStorageRegistry(appConfig);
  appConfig.backup.destinations = registry.destinationsOf(appConfig.backup.targets ?? []);
  return registry;
}
