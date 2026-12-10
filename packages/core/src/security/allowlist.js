import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { resolveEnvRef } from '../logs/sinks.js';

/**
 * Protected allow-list of what the application is allowed to switch on: enabled modules, integrations (with the host each one
 * talks to) and the LDAP server. The owner signs a manifest with a private key kept OFF the server (Ed25519, node:crypto);
 * the server holds only the public key. At startup the configuration must be a subset of the manifest: an extra module,
 * a new integration or a changed host is refused (mode `enforce`) or reported (mode `warn`).
 *
 * What it stops: a crafted or tampered configuration that quietly turns on a module or points an integration at another server.
 * What it does not stop: an attacker who can already change the configuration, the manifest AND the public key (the server is
 * lost then). Keep the manifest and the key read-only for the application user; the doctor checks the mode.
 */

export class AllowlistError extends Error {
  constructor(problems) { super(`allow-list: ${problems.join('; ')}`); this.name = 'AllowlistError'; this.code = 'ALLOWLIST_VIOLATION'; this.problems = problems; }
}

const hostOf = (u) => { try { return new URL(u).host; } catch { return null; } };
const ldapHost = (u) => { const m = /^ldaps?:\/\/([^\s/]+)$/.exec(String(u ?? '')); return m ? m[1] : null; };

/** Host an integration talks to (null when it cannot be read, e.g. the variable is not set). */
export function integrationHost(t, env = process.env) {
  try { return hostOf(t.type.startsWith('onec-') ? t.url : t.type === 'bitrix24-oauth' ? t.portal : resolveEnvRef(t.url, env)); } catch { return null; }
}

/** What the configuration switches on, in a canonical form. `env` resolves `env:NAME` addresses of integrations. */
export function surfaceOf(config, env = process.env) {
  const integrations = (config.integrations?.targets ?? []).map((t) => {
    return { id: t.id, type: t.type, host: integrationHost(t, env) };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const ld = config.ldap && config.ldap.enabled !== false ? [ldapHost(config.ldap.url)] : [];
  return {
    modules: (config.modules ?? []).filter((m) => m.enabled !== false).map((m) => m.name).sort(),
    integrations,
    ldap: ld.filter(Boolean),
    ldapUnreadable: ld.some((x) => !x),
  };
}

/** Problems when `actual` switches on more than `allowed` permits (switching things OFF is always fine). */
export function diffSurface(actual, allowed) {
  const p = [];
  const mods = new Set(allowed.modules ?? []);
  for (const m of actual.modules) if (!mods.has(m)) p.push(`module "${m}" is enabled but not in the manifest`);
  for (const i of actual.integrations) {
    const a = (allowed.integrations ?? []).find((x) => x.id === i.id);
    if (!a) p.push(`integration "${i.id}" (${i.type}) is not in the manifest`);
    else if (a.type !== i.type) p.push(`integration "${i.id}" changed type: ${a.type} -> ${i.type}`);
    else if (i.host === null) p.push(`integration "${i.id}": its address cannot be read (variable not set?), the host cannot be checked`);
    else if (a.host !== i.host) p.push(`integration "${i.id}" points to ${i.host}, the manifest allows ${a.host}`);
  }
  const lds = new Set(allowed.ldap ?? []);
  if (actual.ldapUnreadable) p.push('ldap: the server address cannot be read');
  for (const h of actual.ldap) if (!lds.has(h)) p.push(`ldap server ${h} is not in the manifest`);
  return p;
}

export const keyIdOf = (publicPem) => createHash('sha256').update(createPublicKey(publicPem).export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16);

export function generateKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicPem: publicKey.export({ type: 'spki', format: 'pem' }), privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** The signed manifest (a JSON-serialisable object). The signature covers the exact `payload` text. */
export function signManifest(surface, privatePem, { now = () => new Date() } = {}) {
  if (surface.ldapUnreadable) throw new Error('cannot sign: the ldap address is not readable');
  if (surface.integrations.some((i) => i.host === null)) throw new Error('cannot sign: an integration address cannot be read (is its environment variable set?)');
  const priv = createPrivateKey(privatePem);
  const pub = createPublicKey(priv).export({ type: 'spki', format: 'pem' });
  const payload = JSON.stringify({ format: 1, signedAt: now().toISOString(), modules: surface.modules, integrations: surface.integrations, ldap: surface.ldap });
  return { format: 1, keyId: keyIdOf(pub), payload, signature: sign(null, Buffer.from(payload), priv).toString('base64') };
}

/** { ok, surface?, keyId?, signedAt?, error? } - never throws. */
export function verifyManifest(manifest, publicPem) {
  try {
    if (manifest?.format !== 1 || typeof manifest.payload !== 'string' || typeof manifest.signature !== 'string') return { ok: false, error: 'the manifest file is malformed' };
    const good = verify(null, Buffer.from(manifest.payload), createPublicKey(publicPem), Buffer.from(manifest.signature, 'base64'));
    if (!good) return { ok: false, error: 'the signature does not match (the manifest was changed or signed with another key)' };
    const s = JSON.parse(manifest.payload);
    return { ok: true, surface: s, keyId: keyIdOf(publicPem), signedAt: s.signedAt };
  } catch (e) { return { ok: false, error: `cannot verify: ${String(e.message).slice(0, 120)}` }; }
}

/** Reads manifest + public key named in `security.allowlist` and compares with the configuration. Never throws. */
export function checkAllowlist(config, { rootDir = process.cwd(), env = process.env } = {}) {
  const cfg = config.security?.allowlist ?? { mode: 'off', file: 'security/allowlist.json', publicKey: 'security/allowlist.pub.pem' };
  if (cfg.mode === 'off') return { mode: 'off', ok: true, problems: [], allowed: null };
  const problems = [];
  let manifest = null; let pub = null;
  const file = path.resolve(rootDir, cfg.file);
  try { manifest = JSON.parse(readFileSync(file, 'utf8')); } catch { problems.push(`the manifest ${cfg.file} cannot be read (create it with "allowlist sign")`); }
  try { pub = cfg.publicKey.startsWith('env:') ? resolveEnvRef(cfg.publicKey, env) : readFileSync(path.resolve(rootDir, cfg.publicKey), 'utf8'); } catch { problems.push(`the public key ${cfg.publicKey} cannot be read`); }
  let allowed = null; let keyId = null; let signedAt = null;
  if (manifest && pub) {
    const v = verifyManifest(manifest, pub);
    if (!v.ok) problems.push(v.error); else { allowed = v.surface; keyId = v.keyId; signedAt = v.signedAt; problems.push(...diffSurface(surfaceOf(config, env), allowed)); }
  }
  return { mode: cfg.mode, ok: problems.length === 0, problems, allowed, keyId, signedAt };
}

/**
 * Startup gate. `enforce`: throws AllowlistError on any problem (the application does not start);
 * `warn`: calls `log(problem)` for each; `off`: nothing. Returns the check result (its `allowed` feeds buildIntegrations).
 */
export function assertAllowlist(config, { rootDir, env, log = () => {} } = /** @type {{rootDir?: string, env?: Record<string, string|undefined>, log?: (m: string) => void}} */ ({})) {
  const r = checkAllowlist(config, { rootDir, env });
  if (!r.ok) { if (r.mode === 'enforce') throw new AllowlistError(r.problems); for (const p of r.problems) log(p); }
  return r;
}

/** Writes a new key pair: the private key (mode 600) is to be moved OFF the server, the public key stays. */
export function writeKeyPair(dir) {
  mkdirSync(dir, { recursive: true });
  const k = generateKeys();
  const priv = path.join(dir, 'allowlist.key.pem'); const pub = path.join(dir, 'allowlist.pub.pem');
  if (existsSync(priv) || existsSync(pub)) throw new Error(`keys already exist in ${dir}; refusing to overwrite`);
  writeFileSync(priv, k.privatePem, { mode: 0o600 }); try { chmodSync(priv, 0o600); } catch { /* windows */ }
  writeFileSync(pub, k.publicPem);
  return { priv, pub, keyId: keyIdOf(k.publicPem) };
}
