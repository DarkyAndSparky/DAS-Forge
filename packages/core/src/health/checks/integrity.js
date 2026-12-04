import { checkIntegrity } from '../../security/integrity.js';

/** Doctor: do the application files match the signed integrity list. Reads files (hashing), no changes. */
export function integrityCheck({ appConfig = /** @type {Record<string, any>} */ ({}), rootDir = process.cwd(), env = process.env } = {}) {
  const name = 'Application integrity';
  const mode = appConfig.security?.integrity?.mode ?? 'off';
  if (mode === 'off') {
    return appConfig.env === 'production'
      ? { name, status: 'warn', message: 'the integrity lock is off: a changed or added application file would go unnoticed - sign the files with "integrity lock" and set security.integrity.mode to enforce' }
      : { name, status: 'ok', message: `the integrity lock is off (${appConfig.env ?? 'development'}); recommended in production` };
  }
  const r = checkIntegrity(appConfig, { rootDir, env });
  if (r.ok) return { name, status: mode === 'enforce' ? 'ok' : 'warn', message: mode === 'enforce' ? `${r.total} files match the list signed ${r.signedAt} (key ${r.keyId})` : 'files match, but the mode is "warn": set security.integrity.mode to enforce' };
  return { name, status: mode === 'enforce' ? 'fail' : 'warn', message: `${r.problems.length} problem(s): ${r.problems.slice(0, 3).join('; ')}` };
}
