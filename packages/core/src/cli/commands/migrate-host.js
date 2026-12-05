import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { promises as dns } from 'node:dns';
import { EXIT } from '../exit-codes.js';
import { clusterChecks, siteAddressCheck } from '../../health/checks/cluster.js';
import { checkIntegrity } from '../../security/integrity.js';

/** Environment variable that carries each secret (docs/guide/03-configuration.md); the names are shown, never the values. */
const SECRETS = [
  { path: 'auth.sessionSecret', env: 'DAS_SESSION_SECRET', need: true, why: 'sessions and signed cookies; a different value signs everybody out' },
  { path: 'auth.totpEncryptionKey', env: 'DAS_TOTP_KEY', need: false, why: 'second-factor secrets in the database; unset = derived from sessionSecret, so that one must match' },
  { path: 'backup.encryptionKey', env: 'DAS_BACKUP_KEY', need: false, why: 'opens the sealed backups (`.zip.enc`); without it they cannot be restored' },
  { path: 'audit.sealKey', env: 'DAS_AUDIT_SEAL_KEY', need: false, why: 'proves that audit rows were not forged; without it older rows no longer verify' },
];

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

/** Size of a folder in bytes (files only, no deeper than a few levels); 0 when absent. */
function folderSize(dir, depth = 0) {
  if (!dir || !existsSync(dir) || depth > 4) return 0;
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try { n += e.isDirectory() ? folderSize(p, depth + 1) : statSync(p).size; } catch { /* vanished */ }
  }
  return n;
}
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

/**
 * What has to travel when the application moves to another machine, and what is wrong with the setup for a move. Reads only.
 * @param {object} o
 * @param {Record<string, any>} o.appConfig
 * @param {string} [o.rootDir]
 * @param {string} [o.uploadsDir]
 * @param {string} [o.certDir]
 * @param {Record<string, string|undefined>} [o.env]
 * @param {string|null} [o.mounts]
 * @returns {{items: Array<{status: 'ok'|'warn'|'fail'|'info', name: string, message: string}>}}
 */
export function planHostMove({ appConfig, rootDir = process.cwd(), uploadsDir, certDir, env = process.env, mounts }) {
  /** @type {Array<{status: 'ok'|'warn'|'fail'|'info', name: string, message: string}>} */
  const items = [];
  const add = (status, name, message) => items.push({ status, name, message });

  for (const s of SECRETS) {
    const set = Boolean(get(appConfig, s.path));
    if (set) add('info', `Secret ${s.path}`, `is set - take it along (environment variable ${s.env} or secret file): ${s.why}`);
    else if (s.need) add('fail', `Secret ${s.path}`, `is not set (${s.env})`);
    else add('info', `Secret ${s.path}`, `not set: ${s.why}`);
  }
  const prev = (get(appConfig, 'auth.previousSessionSecrets') ?? []).length + (get(appConfig, 'auth.previousTotpEncryptionKeys') ?? []).length + (get(appConfig, 'audit.previousSealKeys') ?? []).length;
  if (prev > 0) add('info', 'Previous keys', `${prev} earlier key(s) (previousSessionSecrets, previousTotpEncryptionKeys, previousSealKeys) must travel too: old sessions, second factors and audit rows still verify with them`);

  const db = appConfig?.database ?? {};
  if (db.driver === 'postgres') add('info', 'Data', 'PostgreSQL: the data is in the database server - move it with pg_dump / pg_restore (or point the new host at the same server) and keep the connection settings');
  else {
    const file = path.resolve(rootDir, String(db.file ?? 'data/app.db'));
    add(existsSync(file) ? 'info' : 'warn', 'Data', existsSync(file) ? `built-in database ${file} (${mb(statSync(file).size)}): move it through \`backup run\` and \`backup restore\`, not by copying the open file` : `built-in database file ${file} not found`);
  }
  if (appConfig?.uploads?.target) add('info', 'Uploads', `uploaded files are in the shared place "${appConfig.uploads.target}": nothing to copy, the new host needs the same storage.targets entry and its secrets`);
  else if (uploadsDir) add('info', 'Uploads', `${uploadsDir} (${mb(folderSize(uploadsDir))}) is part of \`backup run\`; check that the restored folder has the same size`);
  if (certDir && existsSync(certDir)) add('info', 'Certificates', `${certDir}: the key pair travels with the host, or the new host issues its own (certs commands)`);
  const integrityFile = path.resolve(rootDir, appConfig?.security?.integrity?.file ?? 'security/integrity.json');
  if (existsSync(integrityFile)) add('info', 'Integrity list', `${integrityFile} is part of the application files; after the move run \`integrity check\`, after any legitimate change \`integrity lock\``);
  add('info', 'Configuration', 'app.config.js and the environment (variables, secret files, the service file from `service`) - without secrets in git');

  for (const c of clusterChecks({ appConfig, cwd: rootDir, mounts })) add(c.status, c.name, c.message);
  const site = siteAddressCheck(appConfig);
  if (site) add(site.status, site.name, site.message);
  return { items };
}

/**
 * The same machine after the move: is everything in place?
 * @param {Parameters<typeof planHostMove>[0] & {resolve?: (host: string) => Promise<unknown>}} o
 */
export async function verifyHostMove(o) {
  const { appConfig, rootDir = process.cwd(), env = process.env, resolve = (h) => dns.lookup(h) } = o;
  /** @type {Array<{status: 'ok'|'warn'|'fail', name: string, message: string}>} */
  const items = [];
  const add = (status, name, message) => items.push({ status, name, message });

  for (const s of SECRETS) {
    const set = Boolean(get(appConfig, s.path));
    if (set) add('ok', `Secret ${s.path}`, 'is set');
    else if (s.need) add('fail', `Secret ${s.path}`, `is missing on this host (${s.env}): ${s.why}`);
    else if (s.path === 'backup.encryptionKey' && appConfig?.backup?.enabled === false) add('ok', `Secret ${s.path}`, 'backups are off');
    else add('warn', `Secret ${s.path}`, `not set here (${s.env}): ${s.why} - fine if the old host did not use it either`);
  }
  const db = appConfig?.database ?? {};
  if (db.driver !== 'postgres') {
    const file = path.resolve(rootDir, String(db.file ?? 'data/app.db'));
    add(existsSync(file) ? 'ok' : 'fail', 'Data', existsSync(file) ? `built-in database present (${mb(statSync(file).size)})` : `built-in database ${file} is missing: restore the copy first (backup restore)`);
  }
  if (!appConfig?.uploads?.target && o.uploadsDir) add(existsSync(o.uploadsDir) ? 'ok' : 'warn', 'Uploads', existsSync(o.uploadsDir) ? `${o.uploadsDir} present (${mb(folderSize(o.uploadsDir))})` : `${o.uploadsDir} is missing (fine if nothing was uploaded)`);

  const integrityFile = path.resolve(rootDir, appConfig?.security?.integrity?.file ?? 'security/integrity.json');
  if (existsSync(integrityFile)) {
    try {
      const forced = { ...appConfig, security: { ...appConfig.security, integrity: { ...appConfig.security.integrity, mode: appConfig.security.integrity.mode === 'off' ? 'warn' : appConfig.security.integrity.mode } } };
      const r = checkIntegrity(forced, { rootDir, env });
      add(r.ok ? 'ok' : 'fail', 'Integrity list', r.ok ? 'the application files match the signed list' : `the files differ from the signed list (${r.problems.slice(0, 2).join('; ')}): install the same version, or sign again with \`integrity lock\``);
    } catch (e) { add('warn', 'Integrity list', String(e.message)); }
  }
  for (const c of clusterChecks({ appConfig, cwd: rootDir, mounts: o.mounts })) if (c.status !== 'ok') add(c.status, c.name, c.message);
  const site = siteAddressCheck(appConfig);
  if (site) add(site.status, site.name, site.message);
  let host = '';
  try { host = new URL(appConfig?.email?.baseUrl ?? '').hostname; } catch { /* none */ }
  if (host && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host !== 'localhost') {
    try { await resolve(host); add('ok', 'Site name', `${host} resolves`); } catch { add('warn', 'Site name', `${host} does not resolve from this host: the DNS record for the new address is not there yet (or no network)`); }
  }
  add('ok', 'Next', 'run `doctor` for the full check, then `health` and a sign-in');
  return { items };
}

/**
 * `migrate-host plan` (on the old host) and `migrate-host verify` (on the new one). Read-only.
 * @param {any} cli
 * @param {{appConfig: Record<string, any>, rootDir?: string, uploadsDir?: string, certDir?: string, env?: Record<string, string|undefined>}} opts
 */
export function registerMigrateHostCommands(cli, { appConfig, rootDir = process.cwd(), uploadsDir, certDir, env = process.env }) {
  const mark = { ok: 'OK  ', info: '    ', warn: 'WARN', fail: 'FAIL' };
  const print = (title, items, json) => {
    if (json) { console.log(JSON.stringify(items, null, 2)); return; } // eslint-disable-line no-console
    console.log(title); // eslint-disable-line no-console
    for (const i of items) console.log(`${mark[i.status] ?? '    '} ${i.name}: ${i.message}`); // eslint-disable-line no-console
  };
  cli.command('migrate-host plan', {
    description: 'Before moving to another machine: what has to travel and what is wrong for a move (app migrate-host plan [--json])',
    async handler({ flags }) {
      const { items } = planHostMove({ appConfig, rootDir, uploadsDir, certDir, env });
      print('What to take to the new host (read-only; secret VALUES are never printed):', items, flags.json);
      return items.some((i) => i.status === 'fail') ? EXIT.CHECK_FAILED : 0;
    },
  });
  cli.command('migrate-host verify', {
    description: 'On the new machine after the move: is everything in place? (app migrate-host verify [--json])',
    async handler({ flags }) {
      const { items } = await verifyHostMove({ appConfig, rootDir, uploadsDir, certDir, env });
      print('This host after the move:', items, flags.json);
      return items.some((i) => i.status === 'fail') ? EXIT.CHECK_FAILED : 0;
    },
  });
}
