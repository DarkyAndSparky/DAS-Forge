import path from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { checkAllowlist, signManifest, surfaceOf, writeKeyPair } from '../../security/allowlist.js';

/**
 * `allowlist keygen|sign|check|show`: the protected allow-list of modules, integrations and LDAP (security.allowlist).
 * keygen makes the key pair (move the private key OFF the server); sign writes the manifest from the CURRENT configuration;
 * check compares configuration and manifest (exit code 3 on a problem); show prints what the configuration switches on.
 * @param {{command: Function, [k: string]: any}} cli
 * @param {{appConfig: Record<string, any>, rootDir?: string, env?: Record<string, string|undefined>, auditLog?: (e: object) => unknown}} opts
 */
export function registerAllowlistCommands(cli, { appConfig, rootDir = process.cwd(), env = process.env, auditLog = null }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  const err = (s) => console.error(s); // eslint-disable-line no-console
  const cfg = () => appConfig.security.allowlist;

  cli.command('allowlist keygen', {
    description: 'Create the signing key pair (app allowlist keygen [--dir d]); keep the PRIVATE key off the server',
    async handler({ flags }) {
      try {
        const r = writeKeyPair(path.resolve(rootDir, flagString(flags, 'dir') ?? 'security'));
        say(`public key:  ${r.pub}  (stays on the server; set security.allowlist.publicKey to it)`);
        say(`private key: ${r.priv}  (MOVE it to your own computer or a safe place and delete it from the server; anyone who has it can approve any module)`);
        say(`key id: ${r.keyId}`);
        return 0;
      } catch (e) { err(String(e.message)); return EXIT.CHECK_FAILED; }
    },
  });

  cli.command('allowlist sign', {
    description: 'Sign what the configuration switches on now (app allowlist sign --key private.pem [--out file])',
    async handler({ flags }) {
      const keyFile = flagString(flags, 'key');
      if (!keyFile) { err('--key <private key file> is required'); return EXIT.USAGE; }
      try {
        const m = signManifest(surfaceOf(appConfig, env), readFileSync(path.resolve(keyFile), 'utf8'));
        const out = path.resolve(rootDir, flagString(flags, 'out') ?? cfg().file);
        writeFileSync(out, `${JSON.stringify(m, null, 2)}\n`);
        if (auditLog) await auditLog({ actor: 'cli', action: 'allowlist.sign', entity: 'allowlist', meta: { keyId: m.keyId, file: path.basename(out) } });
        say(`signed manifest written to ${out} (key ${m.keyId}); review it in git before deploying`);
        return 0;
      } catch (e) { err(String(e.message)); return EXIT.CHECK_FAILED; }
    },
  });

  cli.command('allowlist check', {
    description: 'Compare the configuration with the signed manifest (app allowlist check [--json]); exit code 3 on a problem',
    async handler({ flags }) {
      const r = checkAllowlist({ ...appConfig, security: { ...appConfig.security, allowlist: { ...cfg(), mode: cfg().mode === 'off' ? 'warn' : cfg().mode } } }, { rootDir, env });
      if (flags.json) say(JSON.stringify({ configuredMode: cfg().mode, ok: r.ok, problems: r.problems, keyId: r.keyId, signedAt: r.signedAt }, null, 2));
      else {
        say(`mode: ${cfg().mode}${cfg().mode === 'off' ? ' (the startup check is off; this is a one-off comparison)' : ''}`);
        if (r.keyId) say(`manifest signed ${r.signedAt} with key ${r.keyId}`);
        if (r.ok) say('OK: everything switched on is approved'); else for (const p of r.problems) say(`PROBLEM: ${p}`);
      }
      return r.ok ? 0 : EXIT.CHECK_FAILED;
    },
  });

  cli.command('allowlist show', {
    description: 'Show what the configuration switches on: modules, integrations with hosts, LDAP (app allowlist show [--json])',
    async handler({ flags }) {
      const s = surfaceOf(appConfig, env);
      if (flags.json) say(JSON.stringify(s, null, 2));
      else {
        say(`modules: ${s.modules.join(', ') || '-'}`);
        for (const i of s.integrations) say(`integration ${i.id} (${i.type}) -> ${i.host ?? 'address not readable'}`);
        say(`ldap: ${s.ldap.join(', ') || '-'}`);
      }
      return 0;
    },
  });
}
