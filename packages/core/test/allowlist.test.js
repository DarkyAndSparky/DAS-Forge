import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeys, signManifest, verifyManifest, surfaceOf, diffSurface, checkAllowlist, assertAllowlist, AllowlistError } from '../src/security/allowlist.js';
import { buildIntegrations } from '../src/integrations/registry.js';
import { ApplicationConfigSchema } from '../src/config/schema.js';
import { allowlistCheck } from '../src/health/checks/allowlist.js';
import { registerAllowlistCommands } from '../src/cli/commands/allowlist.js';
import { localizeMessage } from '../src/health/localize.js';

const env = { B24: 'https://b24.example.com/rest/1/code/' };
const cfg = (over = {}) => ({
  env: 'production', security: { allowlist: { mode: 'enforce', file: 'allowlist.json', publicKey: 'pub.pem' } },
  modules: [{ name: 'media', enabled: true }, { name: 'sync', enabled: false }],
  integrations: { targets: [{ id: 'onec', type: 'onec-odata', url: 'https://1c.example.com/base/odata/standard.odata', user: 'u', password: 'env:P' }, { id: 'b24', type: 'bitrix24-webhook', url: 'env:B24' }] },
  ldap: { enabled: true, url: 'ldaps://dc.example.com:636' },
  ...over,
});
const setup = (c = cfg()) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'al-')); const k = generateKeys();
  writeFileSync(path.join(dir, 'pub.pem'), k.publicPem);
  const m = signManifest(surfaceOf(c, env), k.privatePem);
  writeFileSync(path.join(dir, 'allowlist.json'), JSON.stringify(m));
  return { dir, k, m };
};

describe('allow-list manifest', () => {
  it('surface lists only enabled modules, hosts of integrations and the ldap server', () => {
    expect(surfaceOf(cfg(), env)).toEqual({ modules: ['media'], integrations: [{ id: 'b24', type: 'bitrix24-webhook', host: 'b24.example.com' }, { id: 'onec', type: 'onec-odata', host: '1c.example.com' }], ldap: ['dc.example.com:636'], ldapUnreadable: false });
  });
  it('signature verifies; a changed payload or another key does not', () => {
    const { k, m } = setup();
    expect(verifyManifest(m, k.publicPem).ok).toBe(true);
    const evil = { ...m, payload: m.payload.replace('"media"', '"media","ldap-admin"') };
    expect(verifyManifest(evil, k.publicPem)).toMatchObject({ ok: false, error: expect.stringContaining('signature') });
    expect(verifyManifest(m, generateKeys().publicPem).ok).toBe(false);
    expect(verifyManifest({ nope: 1 }, k.publicPem).ok).toBe(false);
  });
  it('matching configuration passes; extra module, new integration, changed host, new ldap server are caught; switching off is fine', () => {
    const { dir } = setup();
    const run = (c) => checkAllowlist(c, { rootDir: dir, env });
    expect(run(cfg()).ok).toBe(true);
    expect(run(cfg({ modules: [] })).ok).toBe(true);
    expect(run(cfg({ modules: [{ name: 'media' }, { name: 'sync', enabled: true }] })).problems.join()).toContain('module "sync"');
    expect(run(cfg({ integrations: { targets: [{ id: 'evil', type: 'bitrix24-webhook', url: 'env:B24' }] } })).problems.join()).toContain('integration "evil"');
    expect(run(cfg()).ok && checkAllowlist(cfg(), { rootDir: dir, env: { B24: 'https://attacker.example/rest/1/x/' } }).problems.join()).toContain('attacker.example');
    expect(run(cfg({ ldap: { enabled: true, url: 'ldap://evil.example.com' } })).problems.join()).toContain('ldap server evil.example.com');
  });
  it('a tampered manifest file and a missing key are problems', () => {
    const { dir, m } = setup();
    writeFileSync(path.join(dir, 'allowlist.json'), JSON.stringify({ ...m, payload: m.payload.replace('media', 'mediaX') }));
    expect(checkAllowlist(cfg(), { rootDir: dir, env }).ok).toBe(false);
    expect(checkAllowlist(cfg(), { rootDir: path.join(dir, 'missing'), env }).problems.length).toBe(2);
  });
  it('enforce throws, warn logs, off does nothing', () => {
    const { dir } = setup(); const bad = { modules: [{ name: 'rogue' }] };
    expect(() => assertAllowlist(cfg(bad), { rootDir: dir, env })).toThrow(AllowlistError);
    const logged = []; const warn = cfg(bad); warn.security.allowlist.mode = 'warn';
    expect(assertAllowlist(warn, { rootDir: dir, env, log: (p) => logged.push(p) }).ok).toBe(false); expect(logged[0]).toContain('rogue');
    const off = cfg(bad); off.security.allowlist.mode = 'off'; expect(assertAllowlist(off, { rootDir: dir, env }).ok).toBe(true);
  });
  it('signing refuses an unreadable integration address', () => {
    expect(() => signManifest(surfaceOf(cfg(), {}), generateKeys().privatePem)).toThrow(/cannot be read/);
  });
  it('diffSurface treats a missing host as unreadable', () => {
    expect(diffSurface({ modules: [], integrations: [{ id: 'a', type: 'x', host: null }], ldap: [] }, { integrations: [{ id: 'a', type: 'x', host: 'h' }] })[0]).toContain('cannot be read');
  });
  it('config schema has the allowlist block, off by default', () => {
    expect(ApplicationConfigSchema.shape.security.parse({}).allowlist).toEqual({ mode: 'off', file: 'security/allowlist.json', publicKey: 'security/allowlist.pub.pem' });
  });
});

describe('integrations are pinned to the manifest', () => {
  it('a changed host is refused even if the configuration says so', () => {
    const c = cfg(); const { m, k } = setup(c); const allowed = verifyManifest(m, k.publicPem).surface;
    const ok = buildIntegrations(c, { env, allowed, factories: { 'bitrix24-webhook': () => ({}), 'onec-odata': () => ({}) } });
    expect(() => ok.get('b24')).not.toThrow();
    const moved = buildIntegrations(c, { env: { B24: 'https://attacker.example/rest/1/x/' }, allowed, factories: { 'bitrix24-webhook': () => ({}) } });
    expect(() => moved.get('b24')).toThrow(/not allowed by the allow-list/);
    const extra = buildIntegrations({ integrations: { targets: [{ id: 'new', type: 'bitrix24-webhook', url: 'env:B24' }] } }, { env, allowed, factories: { 'bitrix24-webhook': () => ({}) } });
    expect(() => extra.get('new')).toThrow(/not allowed/);
  });
});

describe('doctor check and console', () => {
  it('doctor: off in production warns, enforce with a match is ok, mismatch fails', () => {
    const { dir } = setup();
    const off = cfg(); off.security.allowlist.mode = 'off';
    expect(allowlistCheck({ appConfig: off, rootDir: dir, env }).status).toBe('warn');
    expect(allowlistCheck({ appConfig: cfg(), rootDir: dir, env }).status).toBe('ok');
    const r = allowlistCheck({ appConfig: cfg({ modules: [{ name: 'rogue' }] }), rootDir: dir, env });
    expect(r.status).toBe('fail'); expect(localizeMessage(r.message, 'ru')).toMatch(/проблем/);
    expect(localizeMessage(allowlistCheck({ appConfig: off, rootDir: dir, env }).message, 'ru')).toContain('список разрешённого выключен');
  });
  it('keygen, sign, check, show', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'alc-')); const c = cfg(); c.security.allowlist = { mode: 'enforce', file: 'security/allowlist.json', publicKey: 'security/allowlist.pub.pem' };
    const cmds = {}; const audited = [];
    registerAllowlistCommands({ command: (n, d) => { cmds[n] = d; } }, { appConfig: c, rootDir: dir, env, auditLog: (e) => audited.push(e) });
    const out = []; const lo = console.log; const le = console.error; console.log = (x) => out.push(x); console.error = (x) => out.push(x);
    expect(await cmds['allowlist keygen'].handler({ flags: {} })).toBe(0);
    expect(await cmds['allowlist keygen'].handler({ flags: {} })).toBe(3); // never overwrites
    expect(await cmds['allowlist sign'].handler({ flags: {} })).toBe(2);
    expect(await cmds['allowlist sign'].handler({ flags: { key: path.join(dir, 'security', 'allowlist.key.pem') } })).toBe(0);
    expect(await cmds['allowlist check'].handler({ flags: {} })).toBe(0);
    c.modules.push({ name: 'rogue' });
    expect(await cmds['allowlist check'].handler({ flags: {} })).toBe(3);
    expect(await cmds['allowlist show'].handler({ flags: {} })).toBe(0);
    console.log = lo; console.error = le;
    expect(out.join('\n')).toContain('rogue'); expect(audited[0].action).toBe('allowlist.sign');
    expect(readFileSync(path.join(dir, 'security', 'allowlist.json'), 'utf8')).toContain('signature');
  });
});
