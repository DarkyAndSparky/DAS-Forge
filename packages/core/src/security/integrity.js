import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { trimTrailingSlashes } from '../util/trim-slashes.js';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveEnvRef } from '../logs/sinks.js';
import { keyIdOf, verifyManifest } from './allowlist.js';

/**
 * Integrity lock: SHA-256 of every application file (default: `src`, `bin`, `package.json`, `package-lock.json`), signed with the
 * same off-server key as the allow-list. At startup the files are compared with the signed list: a changed, added or missing
 * file is a problem (mode `enforce` refuses to start). After a LEGITIMATE update (new code, `npm ci` with the new lock file)
 * the owner runs `integrity lock` again; the diff of `security/integrity.json` in git shows what changed.
 *
 * Packages: `package-lock.json` is part of the list and `npm ci` checks every package against the sha512 recorded there, so a
 * changed lock file is caught here and a changed package by npm. To cover the core itself add `node_modules/@das-forge/core`.
 * Text files are hashed with line endings normalised to LF, so a Windows checkout (CRLF) and a Linux server agree.
 */

const TEXT = new Set(['.js', '.mjs', '.cjs', '.json', '.md', '.html', '.css', '.txt', '.yml', '.yaml', '.svg', '.map', '.ts']);
const SKIP = new Set(['.git', 'logs', 'data', 'coverage', '.DS_Store', 'Thumbs.db']);

function hashFile(file) {
  let buf = readFileSync(file);
  if (TEXT.has(path.extname(file).toLowerCase())) buf = Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return createHash('sha256').update(buf).digest('hex');
}

/** { 'src/a.js': '<sha256>', ... } for the `include` entries (files or folders, relative to rootDir), POSIX separators, sorted. */
export function collectFiles(rootDir, include) {
  const out = {};
  const walk = (abs, rel) => {
    let st; try { st = statSync(abs); } catch { return; }
    if (st.isDirectory()) { for (const n of readdirSync(abs).sort()) if (!SKIP.has(n)) walk(path.join(abs, n), `${rel}/${n}`); }
    else if (st.isFile()) out[rel] = hashFile(abs);
  };
  for (const inc of include) walk(path.resolve(rootDir, inc), trimTrailingSlashes(inc.replaceAll('\\', '/')));
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function signIntegrity(files, privatePem, { now = () => new Date() } = {}) {
  const priv = createPrivateKey(privatePem);
  const payload = JSON.stringify({ format: 1, kind: 'integrity', signedAt: now().toISOString(), files });
  return { format: 1, keyId: keyIdOf(createPublicKey(priv).export({ type: 'spki', format: 'pem' })), payload, signature: sign(null, Buffer.from(payload), priv).toString('base64') };
}

/** Compares current files with the signed list. Never throws. { mode, ok, problems, total, signedAt, keyId } */
export function checkIntegrity(config, { rootDir = process.cwd(), env = process.env, maxProblems = 20 } = {}) {
  const cfg = config.security?.integrity ?? { mode: 'off' };
  if (cfg.mode === 'off') return { mode: 'off', ok: true, problems: [] };
  const problems = [];
  let manifest = null; let pub = null;
  try { manifest = JSON.parse(readFileSync(path.resolve(rootDir, cfg.file), 'utf8')); } catch { problems.push(`the list ${cfg.file} cannot be read (create it with "integrity lock")`); }
  const pk = config.security?.allowlist?.publicKey ?? 'security/allowlist.pub.pem';
  try { pub = pk.startsWith('env:') ? resolveEnvRef(pk, env) : readFileSync(path.resolve(rootDir, pk), 'utf8'); } catch { problems.push(`the public key ${pk} cannot be read`); }
  let signedAt = null; let keyId = null; let total = 0;
  if (manifest && pub) {
    const v = verifyManifest(manifest, pub);
    if (!v.ok || v.surface.kind !== 'integrity') problems.push(v.ok ? 'this is not an integrity list' : v.error);
    else {
      signedAt = v.signedAt; keyId = v.keyId; const want = v.surface.files; total = Object.keys(want).length;
      const have = collectFiles(rootDir, cfg.include);
      for (const f of Object.keys(want)) { if (!(f in have)) problems.push(`file removed: ${f}`); else if (have[f] !== want[f]) problems.push(`file changed: ${f}`); }
      for (const f of Object.keys(have)) if (!(f in want)) problems.push(`file added: ${f}`);
    }
  }
  const more = problems.length - maxProblems;
  return { mode: cfg.mode, ok: problems.length === 0, problems: more > 0 ? [...problems.slice(0, maxProblems), `... and ${more} more`] : problems, total, signedAt, keyId };
}

export class IntegrityError extends Error {
  constructor(problems) { super(`integrity: ${problems.join('; ')}`); this.name = 'IntegrityError'; this.code = 'INTEGRITY_VIOLATION'; this.problems = problems; }
}

/** Startup gate, like assertAllowlist: enforce throws, warn calls `log(problem)`, off does nothing. */
export function assertIntegrity(config, { rootDir, env, log = () => {} } = /** @type {{rootDir?: string, env?: Record<string, string|undefined>, log?: (m: string) => void}} */ ({})) {
  const r = checkIntegrity(config, { rootDir, env });
  if (!r.ok) { if (r.mode === 'enforce') throw new IntegrityError(r.problems); for (const p of r.problems) log(p); }
  return r;
}
