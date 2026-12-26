import { readFileSync, writeFileSync } from 'node:fs';
import { flagInt, flagString, ArgError } from '../arg-parser.js';
import { dpapiProtect, dpapiUnprotect, DPAPI_SCOPES } from '../../config/dpapi.js';

/**
 * `app secret generate [--bytes n] [--count n]`: prints random secrets (base64url) for auth.sessionSecret,
 * auth.totpEncryptionKey and backup.encryptionKey. Nothing is written anywhere; the person pastes the value into
 * the secret store or an environment variable.
 * `secret protect --out file [--scope user|machine] [--generate [--bytes n]]` (Windows): protects a secret with DPAPI and
 * writes it to a file that only this Windows user (or machine) can open; the secret comes from the standard input
 * (never from the command line) or is generated and never shown. `secret check file` says whether the file opens.
 * @param {Record<string, any>} cli
 * @param {{generate?: (bytes:number)=>string|Promise<string>, protect?: typeof dpapiProtect, unprotect?: typeof dpapiUnprotect, readStdin?: () => string, stdinIsTty?: () => boolean}} [options] - replaceable in tests
 */
export function registerSecretCommands(cli, options = {}) {
  const { generate, protect = dpapiProtect, unprotect = dpapiUnprotect, readStdin = () => readFileSync(0, 'utf8'), stdinIsTty = () => Boolean(process.stdin.isTTY) } = options;
  cli.command('secret generate', {
    description: 'Print a new random secret (for sessionSecret, totpEncryptionKey, backup key)',
    usage: '[--bytes n] [--count n]',
    handler({ flags }) {
      const bytes = flagInt(flags, 'bytes', { min: 16, max: 128 }) ?? 32;
      const count = flagInt(flags, 'count', { min: 1, max: 20 }) ?? 1;
      const make = generate ?? (async (n) => (await import('../../config/secrets.js')).generateSecret(n));
      return Promise.resolve().then(async () => {
        for (let i = 0; i < count; i += 1) {
          console.log(await make(bytes));
        }
        return 0;
      });
    },
  });

  const scopeOf = (flags) => {
    const scope = flagString(flags, 'scope') ?? 'user';
    if (!DPAPI_SCOPES.includes(scope)) throw new ArgError(`--scope must be one of: ${DPAPI_SCOPES.join(', ')}`);
    return /** @type {'user'|'machine'} */ (scope);
  };

  cli.command('secret protect', {
    description: 'Protect a secret with Windows DPAPI into a file (for NAME_DPAPI_FILE)',
    usage: '--out file [--scope user|machine] [--generate [--bytes n]] [--force]',
    async handler({ flags }) {
      const out = flagString(flags, 'out');
      if (!out) throw new ArgError('--out needs a file name');
      const scope = scopeOf(flags);
      let secret;
      if (flags.generate) {
        const bytes = flagInt(flags, 'bytes', { min: 16, max: 128 }) ?? 32;
        secret = await (generate ?? (async (n) => (await import('../../config/secrets.js')).generateSecret(n)))(bytes);
      } else {
        if (stdinIsTty()) throw new ArgError('pass the secret through the standard input (echo ... | app secret protect --out file) or use --generate');
        secret = readStdin().replace(/\r?\n$/, '');
        if (secret === '') throw new ArgError('the standard input is empty');
      }
      const blob = protect(secret, { scope });
      writeFileSync(out, `${blob}\n`, { flag: flags.force ? 'w' : 'wx', mode: 0o600 });
      console.log(`Protected value written to ${out} (scope: ${scope}). Point <NAME>_DPAPI_FILE at it${scope === 'machine' ? ' and set <NAME>_DPAPI_SCOPE=machine' : ''}.`);
      console.log('Only this Windows ' + (scope === 'machine' ? 'computer' : 'user') + ' can open it. A copy of the file elsewhere is useless, so keep the original secret in your own safe place if you may need it again.');
      return 0;
    },
  });

  cli.command('secret check', {
    description: 'Check that a DPAPI-protected file opens here (prints its length, never the secret)',
    usage: '<file> [--scope user|machine]',
    handler({ positionals, flags }) {
      const file = positionals[0];
      if (!file) throw new ArgError('give the file name');
      const value = unprotect(readFileSync(file, 'utf8'), { scope: scopeOf(flags) });
      console.log(`The file opens: ${value.length} characters.`);
      return Promise.resolve(0);
    },
  });
}
