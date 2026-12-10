import { existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

/**
 * Who restarts the application if it dies. The application cannot restart itself, so in production something outside must:
 * systemd, NSSM (Windows), Docker with a restart policy, Kubernetes, pm2. Reads the environment only.
 */
export function supervisorCheck({ appConfig = /** @type {Record<string, any>} */ ({}), env = process.env, exists = existsSync } = {}) {
  const name = 'Process supervisor';
  let by = null;
  if (env.DAS_SUPERVISED) by = env.DAS_SUPERVISED;
  else if (env.INVOCATION_ID) by = 'systemd';
  else if (env.KUBERNETES_SERVICE_HOST) by = 'kubernetes';
  else if (env.pm_id !== undefined) by = 'pm2';
  else if (exists('/.dockerenv')) by = 'docker';
  if (by === 'docker') return { name, status: 'ok', message: 'runs in a container: make sure the restart policy is "unless-stopped" or "always" (docker-compose: restart: unless-stopped)' };
  if (by) return { name, status: 'ok', message: `restarted by ${by} if the process dies` };
  if (appConfig.env === 'production') return { name, status: 'warn', message: 'nothing restarts the application if it dies: run it as a service (systemd or NSSM; "service print --kind systemd|nssm" prints a ready file, see the guide chapter "Operations")' };
  return { name, status: 'ok', message: `no supervisor (${appConfig.env ?? 'development'}): needed in production` };
}

/**
 * The control folder of the supervisor and its two token files must not be readable by other users (POSIX: no group/other bits).
 * Only when the application runs under the supervisor (DAS_SUPERVISOR_DIR is set); on Windows the folder ACL is set by the operator.
 */
export function supervisorFilesCheck({ env = process.env, stat = statSync, platform = process.platform, icacls = runIcacls } = {}) {
  const dir = env.DAS_SUPERVISOR_DIR;
  if (!dir) return null;
  const name = 'Supervisor control files';
  if (platform === 'win32') {
    const out = icacls(dir);
    if (out == null) return { name, status: 'ok', message: `control folder ${dir}: could not read the access list; give access only to the service account (icacls, see the operations guide)` };
    const wide = broadPrincipals(out);
    return wide.length
      ? { name, status: 'fail', message: `control folder ${dir} is open to ${wide.join(', ')}: run  icacls "${dir}" /inheritance:r /grant:r "%USERNAME%:(OI)(CI)F" "SYSTEM:(OI)(CI)F"  (the service account instead of %USERNAME%)` }
      : { name, status: 'ok', message: 'the control folder is closed to the groups Everyone, Users and Authenticated Users' };
  }
  const loose = [];
  for (const f of [dir, `${dir}/control.token`, `${dir}/web.token`]) {
    // with DAS_RUN_AS the folder is passable (x) for the application's account, but nobody else may read or write in it
    const mask = f === dir && env.DAS_RUN_AS ? 0o066 : 0o077;
    try { if (stat(f).mode & mask) loose.push(f); } catch { /* missing: the supervisor is not up yet */ }
  }
  return loose.length
    ? { name, status: 'fail', message: `readable by other users: ${loose.join(', ')} (chmod 700 for the folder, 600 for the tokens)` }
    : { name, status: 'ok', message: 'the control folder and the token files are private to the service user' };
}

/** Reads the access list of a folder on Windows (`icacls <dir>`); null when the command is not there or fails. */
function runIcacls(dir) {
  try {
    const r = spawnSync('icacls', [dir], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    return r.status === 0 ? String(r.stdout) : null;
  } catch { return null; }
}

/**
 * Which wide groups are in an `icacls` listing: Everyone, Users, Authenticated Users (English and Russian names, and the well-known SIDs).
 * A group counts only when it has a right to read or more; `(DENY)` entries are ignored.
 * @param {string} text
 * @returns {string[]}
 */
export function broadPrincipals(text) {
  /** @type {Array<[string, RegExp]>} */
  const wide = [
    ['Everyone', /(^|[\s\\])(Everyone|Все|\*S-1-1-0)(?=:)/i],
    ['Users', /(BUILTIN\\Users|BUILTIN\\Пользователи|\*S-1-5-32-545)(?=:)/i],
    ['Authenticated Users', /(Authenticated Users|Прошедшие проверку|\*S-1-5-11)(?=:)/i],
  ];
  const found = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    if (/\(DENY\)/i.test(line)) continue;
    for (const [label, re] of wide) if (re.test(line)) found.add(label);
  }
  return [...found];
}
