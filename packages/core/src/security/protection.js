import { checkAllowlist } from './allowlist.js';
import { checkIntegrity } from './integrity.js';
import { supervisorRequest } from '../ops/supervisor.js';

/**
 * Data for the admin page "Installation protection" (and nothing else): the allow-list, the integrity lock and the supervisor.
 * Reads only, except `supervisor.command` which forwards "restart" / "stop" to the running supervisor.
 * Signing (`allowlist sign`, `integrity lock`) is deliberately NOT here: it needs the private key, which lives off the server.
 *
 * @param {{appConfig: Record<string, any>, rootDir: string, env?: Record<string, string|undefined>, supervisorDir?: string|null}} o
 *   supervisorDir: control folder of the supervisor (default: the one the supervisor put into the environment)
 */
export function createProtectionAdmin({ appConfig, rootDir, env = process.env, supervisorDir = env.DAS_SUPERVISOR_DIR ?? null }) {
  const asked = (key) => (appConfig.security?.[key]?.mode === 'off' ? { ...appConfig, security: { ...appConfig.security, [key]: { ...appConfig.security[key], mode: 'warn' } } } : appConfig);
  // the application only ever holds the web role: DAS_SUPERVISOR_TOKEN from the supervisor, else the web.token file
  const web = { token: env.DAS_SUPERVISOR_TOKEN ?? null, tokenName: 'web.token' };
  return {
    allowlist: () => ({ configuredMode: appConfig.security?.allowlist?.mode ?? 'off', ...checkAllowlist(asked('allowlist'), { rootDir, env }) }),
    integrity: () => ({ configuredMode: appConfig.security?.integrity?.mode ?? 'off', ...checkIntegrity(asked('integrity'), { rootDir, env }) }),
    supervisor: supervisorDir ? {
      status: () => supervisorRequest(supervisorDir, 'status', web),
      /** @param {'restart'|'stop'} cmd */
      command: (cmd) => { if (cmd !== 'restart' && cmd !== 'stop') throw new Error('only restart and stop are available from the web page'); return supervisorRequest(supervisorDir, cmd, web); },
    } : null,
  };
}
