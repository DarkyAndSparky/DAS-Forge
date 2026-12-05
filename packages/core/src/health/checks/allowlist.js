import { checkAllowlist } from '../../security/allowlist.js';

/** Doctor: is the allow-list of modules and integrations switched on, and does the configuration match the signed manifest. Reads only. */
export function allowlistCheck({ appConfig = /** @type {Record<string, any>} */ ({}), rootDir = process.cwd(), env = process.env } = {}) {
  const name = 'Module allow-list';
  const mode = appConfig.security?.allowlist?.mode ?? 'off';
  if (mode === 'off') {
    return appConfig.env === 'production'
      ? { name, status: 'warn', message: 'the allow-list is off: a changed configuration can switch on any module or integration unnoticed - create keys with "allowlist keygen", sign with "allowlist sign" and set security.allowlist.mode to enforce' }
      : { name, status: 'ok', message: `the allow-list is off (${appConfig.env ?? 'development'}); recommended in production` };
  }
  const r = checkAllowlist(appConfig, { rootDir, env });
  if (r.ok) return { name, status: mode === 'enforce' ? 'ok' : 'warn', message: mode === 'enforce' ? `everything switched on is approved by the manifest signed ${r.signedAt} (key ${r.keyId})` : `everything switched on is approved, but the mode is "warn": set security.allowlist.mode to enforce so that a mismatch stops the application` };
  return { name, status: mode === 'enforce' ? 'fail' : 'warn', message: `${r.problems.length} problem(s): ${r.problems.slice(0, 3).join('; ')}` };
}
