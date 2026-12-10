import { readFileSync } from 'node:fs';

/**
 * Privilege separation (A6): "user" or "user:group" (names or numbers) -> { uid, gid, name }. Names are looked up in /etc/passwd and
 * /etc/group (Node has no call for it); without a group, the user's own main group. POSIX only: on Windows the service account is set in
 * the service manager (see the operations guide).
 * @param {string} spec
 * @param {{read?: (file: string) => string}} [o]
 * @returns {{uid: number, gid: number, name: string}}
 */
export function resolveRunAs(spec, { read = (f) => readFileSync(f, 'utf8') } = {}) {
  const [userPart, groupPart] = String(spec ?? '').split(':');
  if (!userPart) throw new Error('--run-as needs a user (user or user:group)');
  const table = (file) => { try { return read(file).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(':')); } catch { return []; } };
  const num = (s) => (/^\d+$/.test(s) ? Number(s) : null);
  const u = table('/etc/passwd').find((r) => r[0] === userPart || r[2] === userPart);
  const uid = u ? Number(u[2]) : num(userPart);
  if (uid == null) throw new Error(`user "${userPart}" is not in /etc/passwd`);
  let gid = u ? Number(u[3]) : null;
  if (groupPart) {
    const g = table('/etc/group').find((r) => r[0] === groupPart || r[2] === groupPart);
    gid = g ? Number(g[2]) : num(groupPart);
    if (gid == null) throw new Error(`group "${groupPart}" is not in /etc/group`);
  }
  if (gid == null) throw new Error(`group of "${userPart}" is unknown: give it as user:group`);
  if (uid === 0 || gid === 0) throw new Error('--run-as must name an unprivileged user and group, not root');
  return { uid, gid, name: u?.[0] ?? String(uid) };
}
