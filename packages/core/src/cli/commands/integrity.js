import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { checkIntegrity, collectFiles, signIntegrity } from '../../security/integrity.js';

/**
 * `integrity lock --key private.pem` signs the SHA-256 of the application files (run it after every legitimate update);
 * `integrity check [--json]` compares the files with the signed list (exit code 3 on a difference).
 * @param {{command: Function, [k: string]: any}} cli
 * @param {{appConfig: Record<string, any>, rootDir?: string, env?: Record<string, string|undefined>, auditLog?: (e: object) => unknown}} opts
 */
export function registerIntegrityCommands(cli, { appConfig, rootDir = process.cwd(), env = process.env, auditLog = null }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  const err = (s) => console.error(s); // eslint-disable-line no-console
  const cfg = () => appConfig.security.integrity;

  cli.command('integrity lock', {
    description: 'Sign the checksums of the application files (app integrity lock --key private.pem [--out file]); run after every legitimate update',
    async handler({ flags }) {
      const keyFile = flagString(flags, 'key');
      if (!keyFile) { err('--key <private key file> is required'); return EXIT.USAGE; }
      try {
        const files = collectFiles(rootDir, cfg().include);
        if (Object.keys(files).length === 0) { err(`no files found in ${cfg().include.join(', ')} under ${rootDir}`); return EXIT.CHECK_FAILED; }
        const m = signIntegrity(files, readFileSync(path.resolve(keyFile), 'utf8'));
        const out = path.resolve(rootDir, flagString(flags, 'out') ?? cfg().file);
        writeFileSync(out, `${JSON.stringify(m, null, 2)}\n`);
        if (auditLog) await auditLog({ actor: 'cli', action: 'integrity.lock', entity: 'integrity', meta: { keyId: m.keyId, files: Object.keys(files).length } });
        say(`signed ${Object.keys(files).length} files (key ${m.keyId}) into ${out}; review the change in git before deploying`);
        return 0;
      } catch (e) { err(String(e.message)); return EXIT.CHECK_FAILED; }
    },
  });

  cli.command('integrity check', {
    description: 'Compare the application files with the signed list (app integrity check [--json]); exit code 3 on a difference',
    async handler({ flags }) {
      const asked = cfg().mode === 'off' ? { ...appConfig, security: { ...appConfig.security, integrity: { ...cfg(), mode: 'warn' } } } : appConfig;
      const r = checkIntegrity(asked, { rootDir, env });
      if (flags.json) say(JSON.stringify({ configuredMode: cfg().mode, ok: r.ok, problems: r.problems, total: r.total, keyId: r.keyId, signedAt: r.signedAt }, null, 2));
      else {
        say(`mode: ${cfg().mode}${cfg().mode === 'off' ? ' (the startup check is off; this is a one-off comparison)' : ''}`);
        if (r.keyId) say(`${r.total} files in the list signed ${r.signedAt} with key ${r.keyId}`);
        if (r.ok) say('OK: the files match the list'); else for (const p of r.problems) say(`PROBLEM: ${p}`);
      }
      return r.ok ? 0 : EXIT.CHECK_FAILED;
    },
  });
}
