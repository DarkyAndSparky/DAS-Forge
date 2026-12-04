import { existsSync, statSync } from 'node:fs';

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
export function supervisorFilesCheck({ env = process.env, stat = statSync, platform = process.platform } = {}) {
  const dir = env.DAS_SUPERVISOR_DIR;
  if (!dir) return null;
  const name = 'Supervisor control files';
  if (platform === 'win32') return { name, status: 'ok', message: `control folder ${dir}: on Windows give access only to the service account (icacls); the tokens inside protect the channel too` };
  const loose = [];
  for (const f of [dir, `${dir}/control.token`, `${dir}/web.token`]) {
    try { if (stat(f).mode & 0o077) loose.push(f); } catch { /* missing: the supervisor is not up yet */ }
  }
  return loose.length
    ? { name, status: 'fail', message: `readable by other users: ${loose.join(', ')} (chmod 700 for the folder, 600 for the tokens)` }
    : { name, status: 'ok', message: 'the control folder and the token files are private to the service user' };
}
