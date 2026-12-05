/**
 * Cluster checks (C2): is the database where several processes or machines can safely share it? Reads only.
 *
 *  - the built-in database file on a network drive (NFS, SMB, ...): file locks there are not reliable, the file can be damaged;
 *  - a split role (`web`, `admin`, `worker`) on the built-in database: fine on one machine, not across machines.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const NETWORK_FS = new Set(['nfs', 'nfs4', 'cifs', 'smb', 'smb3', 'smbfs', 'sshfs', 'fuse.sshfs', '9p', 'glusterfs', 'fuse.glusterfs', 'ceph', 'afs', 'davfs', 'fuse.rclone']);

/**
 * File system type of the mount that holds `file`, from the text of /proc/mounts (the longest matching mount point wins).
 * @param {string} file absolute path
 * @param {string} mounts
 * @returns {string|null}
 */
export function mountTypeOf(file, mounts) {
  let best = null;
  for (const line of mounts.split('\n')) {
    const [, point, type] = line.split(' ');
    if (!point || !type) continue;
    const p = point.replace(/\\040/g, ' ');
    const inside = file === p || file.startsWith(p.endsWith('/') ? p : `${p}/`);
    if (inside && (!best || p.length >= best.point.length)) best = { point: p, type };
  }
  return best?.type ?? null;
}

/**
 * @param {object} o
 * @param {Record<string, any>} [o.appConfig]
 * @param {string} [o.cwd]
 * @param {string|null} [o.mounts] text of /proc/mounts (read from the system when omitted on Linux)
 * @param {string} [o.platform]
 */
export function clusterChecks({ appConfig = {}, cwd = process.cwd(), mounts, platform = process.platform } = {}) {
  const out = [];
  const db = appConfig?.database ?? {};
  if (db.driver === 'postgres') {
    // PostgreSQL usually means several nodes: files kept in a folder of one node are invisible to the others.
    out.push(appConfig?.uploads?.target
      ? { name: 'Uploads on PostgreSQL', status: 'ok', message: `uploaded files go to the shared place "${appConfig.uploads.target}"` }
      : { name: 'Uploads on PostgreSQL', status: 'warn', message: 'uploaded files stay in a folder of this machine: a second node will not see them - set uploads.target (an id from storage.targets: a mounted share, S3, WebDAV, SFTP), or ignore this on a single node' });
    // Several nodes with their own self-issued certificates show clients a different certificate on every request.
    if ((appConfig?.server?.https?.mode ?? 'self-signed') === 'self-signed' && appConfig?.server?.https?.mode !== undefined) {
      out.push({ name: 'TLS on cluster nodes', status: 'warn', message: 'https.mode is "self-signed" with PostgreSQL: every node would issue its own certificate - terminate TLS on the balancer (https.mode "reverse-proxy" + trustProxy), or give all nodes the same certificate (standalone)' });
    }
    return out;
  }
  const file = String(db.file ?? 'data/app.db');
  if (file === ':memory:') return out;
  const abs = path.isAbsolute(file) || /^[/\\]{2}/.test(file) ? file : path.resolve(cwd, file);

  let netType = null;
  if (/^[/\\]{2}[^/\\]/.test(abs)) netType = 'UNC';
  else if (platform === 'linux') {
    let text = mounts;
    if (text === undefined) { try { text = readFileSync('/proc/mounts', 'utf8'); } catch { text = null; } }
    const t = text ? mountTypeOf(abs.replace(/\\/g, '/'), text) : null;
    if (t && NETWORK_FS.has(t)) netType = t;
  }
  out.push(netType
    ? { name: 'Database on a network drive', status: 'fail', message: `the built-in database file ${file} is on a network drive (${netType}): file locks there are not reliable and the database can be damaged - keep it on a local disk, or use PostgreSQL for several machines` }
    : { name: 'Database on a network drive', status: 'ok', message: 'the built-in database file is on a local disk' });

  const role = appConfig?.server?.role ?? 'all';
  if (role !== 'all') {
    out.push({ name: 'Role on the built-in database', status: 'warn', message: `server.role is "${role}" on the built-in database: processes with different roles work only on ONE machine (they share one file); for several machines use PostgreSQL` });
  }
  return out;
}

/**
 * The site is reached by NAME (F2): a link, a certificate and a Host check bound to an IP address break on every move.
 * @param {Record<string, any>} [appConfig]
 */
export function siteAddressCheck(appConfig = {}) {
  let host = '';
  try { host = new URL(appConfig?.email?.baseUrl ?? '').hostname; } catch { /* no base URL */ }
  if (host && (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('['))) {
    return { name: 'Site address', status: 'warn', message: `email.baseUrl uses the IP address ${host}: links in mails, the certificate and the Host check break when the server moves - use a domain name (a move is then a restore and a new DNS record)` };
  }
  return null;
}
