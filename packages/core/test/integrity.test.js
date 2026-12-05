import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeys } from '../src/security/allowlist.js';
import { collectFiles, signIntegrity, checkIntegrity, assertIntegrity, IntegrityError } from '../src/security/integrity.js';
import { integrityCheck } from '../src/health/checks/integrity.js';
import { registerIntegrityCommands } from '../src/cli/commands/integrity.js';
import { localizeMessage } from '../src/health/localize.js';

const cfg = (mode = 'enforce') => ({ env: 'production', security: { allowlist: { publicKey: 'pub.pem' }, integrity: { mode, file: 'integrity.json', include: ['src', 'package.json'] } } });
function app() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ig-')); mkdirSync(path.join(dir, 'src', 'sub'), { recursive: true }); mkdirSync(path.join(dir, 'data'));
  writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\n'); writeFileSync(path.join(dir, 'src', 'sub', 'b.js'), 'export const b = 2;\n');
  writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}\n'); writeFileSync(path.join(dir, 'data', 'db.sqlite'), 'runtime data');
  const k = generateKeys(); writeFileSync(path.join(dir, 'pub.pem'), k.publicPem);
  const lock = () => writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(signIntegrity(collectFiles(dir, ['src', 'package.json']), k.privatePem)));
  lock(); return { dir, k, lock };
}

describe('integrity lock', () => {
  it('collects posix paths, skips data/logs, ignores CRLF vs LF in text files', () => {
    const { dir } = app();
    const a = collectFiles(dir, ['src', 'package.json']); expect(Object.keys(a)).toEqual(['package.json', 'src/a.js', 'src/sub/b.js']);
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\r\n');
    expect(collectFiles(dir, ['src']) ['src/a.js']).toBe(a['src/a.js']);
  });
  it('untouched files pass', () => { const { dir } = app(); expect(checkIntegrity(cfg(), { rootDir: dir })).toMatchObject({ ok: true, total: 3 }); });
  it('a changed, an added and a removed file are all caught; runtime data is not', () => {
    const { dir } = app();
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 666;\n'); writeFileSync(path.join(dir, 'src', 'backdoor.js'), 'x'); rmSync(path.join(dir, 'src', 'sub', 'b.js')); writeFileSync(path.join(dir, 'data', 'db.sqlite'), 'changed data');
    const r = checkIntegrity(cfg(), { rootDir: dir });
    expect(r.problems).toEqual(expect.arrayContaining(['file changed: src/a.js', 'file added: src/backdoor.js', 'file removed: src/sub/b.js'])); expect(r.problems).toHaveLength(3);
  });
  it('lock again after a legitimate change passes; a forged list does not', () => {
    const { dir, k, lock } = app();
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 2;\n'); lock();
    expect(checkIntegrity(cfg(), { rootDir: dir }).ok).toBe(true);
    const forged = signIntegrity(collectFiles(dir, ['src']), generateKeys().privatePem); writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(forged));
    expect(checkIntegrity(cfg(), { rootDir: dir }).problems[0]).toContain('signature');
    const m = JSON.parse(JSON.stringify(signIntegrity({ 'src/a.js': 'x' }, k.privatePem))); m.payload = m.payload.replace('"x"', '"y"'); writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(m));
    expect(checkIntegrity(cfg(), { rootDir: dir }).ok).toBe(false);
  });
  it('enforce throws, warn logs, off passes; missing list is a problem', () => {
    const { dir } = app(); writeFileSync(path.join(dir, 'src', 'a.js'), 'evil');
    expect(() => assertIntegrity(cfg(), { rootDir: dir })).toThrow(IntegrityError);
    const logged = []; expect(assertIntegrity(cfg('warn'), { rootDir: dir, log: (p) => logged.push(p) }).ok).toBe(false); expect(logged[0]).toContain('src/a.js');
    expect(assertIntegrity(cfg('off'), { rootDir: dir }).ok).toBe(true);
    expect(checkIntegrity(cfg(), { rootDir: path.join(dir, 'nowhere') }).problems.length).toBe(2);
  });
  it('a manifest of the allow-list kind is not accepted as an integrity list', async () => {
    const { dir, k } = app(); const { signManifest } = await import('../src/security/allowlist.js');
    writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(signManifest({ modules: [], integrations: [], ldap: [], ldapUnreadable: false }, k.privatePem)));
    expect(checkIntegrity(cfg(), { rootDir: dir }).problems[0]).toContain('not an integrity list');
  });
  it('long problem lists are capped', () => {
    const { dir } = app(); for (let i = 0; i < 30; i++) writeFileSync(path.join(dir, 'src', `n${i}.js`), 'x');
    const r = checkIntegrity(cfg(), { rootDir: dir }); expect(r.problems).toHaveLength(21); expect(r.problems.at(-1)).toContain('10 more');
  });
  it('doctor check and translation', () => {
    const { dir } = app();
    expect(integrityCheck({ appConfig: cfg(), rootDir: dir }).status).toBe('ok');
    writeFileSync(path.join(dir, 'src', 'a.js'), 'evil');
    const r = integrityCheck({ appConfig: cfg(), rootDir: dir }); expect(r.status).toBe('fail');
    expect(integrityCheck({ appConfig: cfg('warn'), rootDir: dir }).status).toBe('warn');
    expect(integrityCheck({ appConfig: cfg('off'), rootDir: dir }).status).toBe('warn');
    expect(localizeMessage(integrityCheck({ appConfig: cfg('off'), rootDir: dir }).message, 'ru')).toContain('контроль целостности выключен');
  });
  it('console: lock then check, tamper, check fails', async () => {
    const { dir, k } = app(); rmSync(path.join(dir, 'integrity.json'));
    writeFileSync(path.join(dir, 'k.pem'), k.privatePem);
    const c = cfg(); const cmds = {}; const audited = [];
    registerIntegrityCommands({ command: (n, d) => { cmds[n] = d; } }, { appConfig: c, rootDir: dir, auditLog: (e) => audited.push(e) });
    const lo = console.log; const le = console.error; console.log = () => {}; console.error = () => {};
    expect(await cmds['integrity lock'].handler({ flags: {} })).toBe(2);
    expect(await cmds['integrity lock'].handler({ flags: { key: path.join(dir, 'k.pem') } })).toBe(0);
    expect(await cmds['integrity check'].handler({ flags: {} })).toBe(0);
    writeFileSync(path.join(dir, 'src', 'a.js'), 'tampered');
    expect(await cmds['integrity check'].handler({ flags: {} })).toBe(3);
    console.log = lo; console.error = le;
    expect(audited[0]).toMatchObject({ action: 'integrity.lock' }); expect(readFileSync(path.join(dir, 'integrity.json'), 'utf8')).toContain('signature');
  });
});
