import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dpapiProtect, dpapiUnprotect, DpapiError } from '../src/config/dpapi.js';
import { applyEnvOverrides, describeEnv } from '../src/config/env.js';
import { createCli, registerSecretCommands } from '../src/cli/index.js';

/** A stand-in for Windows PowerShell: "protects" by reversing the text, so the tests need no Windows. */
function fakeExec(calls = []) {
  return (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const script = args[args.length - 1];
    if (script.includes('::Protect(')) return Buffer.from([...opts.input].reverse().join('')).toString('base64');
    return [...Buffer.from(opts.input.trim(), 'base64').toString()].reverse().join('');
  };
}
const win = { platform: 'win32' };

describe('dpapi', () => {
  it('protects and opens through PowerShell, the secret only on the standard input', () => {
    const calls = [];
    const blob = dpapiProtect('s3cret-value', { ...win, exec: fakeExec(calls) });
    expect(dpapiUnprotect(blob, { ...win, exec: fakeExec(calls) })).toBe('s3cret-value');
    for (const c of calls) {
      expect(c.cmd).toBe('powershell.exe');
      expect(c.args.join(' ')).not.toContain('s3cret-value');
      expect(c.args.join(' ')).not.toContain(blob);
      expect(c.opts.windowsHide).toBe(true);
    }
    expect(calls[0].args[calls[0].args.length - 1]).toContain('CurrentUser');
    dpapiProtect('x', { ...win, scope: 'machine', exec: fakeExec(calls) });
    expect(calls[2].args[calls[2].args.length - 1]).toContain('LocalMachine');
  });
  it('says so on another system, for a bad scope or format, and when PowerShell fails', () => {
    expect(() => dpapiProtect('x', { platform: 'linux', exec: fakeExec() })).toThrow(expect.objectContaining({ code: 'DPAPI_UNAVAILABLE' }));
    expect(() => dpapiProtect('x', { ...win, scope: 'everyone', exec: fakeExec() })).toThrow(expect.objectContaining({ code: 'DPAPI_SCOPE' }));
    expect(() => dpapiUnprotect('not base64 !!', { ...win, exec: fakeExec() })).toThrow(expect.objectContaining({ code: 'DPAPI_FORMAT' }));
    const failing = () => { const e = new Error('boom'); e.stderr = 'Key not valid for use in specified state.\nat line 1'; throw e; };
    const err = (() => { try { dpapiUnprotect('AAAA', { ...win, exec: failing }); } catch (e) { return e; } return null; })();
    expect(err).toBeInstanceOf(DpapiError);
    expect(err.message).toContain('Key not valid for use in specified state.');
    expect(err.message).not.toContain('at line 1');
  });
});

describe('<NAME>_DPAPI_FILE', () => {
  const unprotect = (b64, { scope }) => `opened(${scope}):${b64.trim()}`;
  it('is read when neither the variable nor _FILE is set, and shown by describeEnv without the value', () => {
    const cfg = applyEnvOverrides({}, { DAS_SESSION_SECRET_DPAPI_FILE: 'C:/s/x.dpapi' }, { readFile: () => 'BLOB\n', unprotect });
    expect(cfg.auth.sessionSecret).toBe('opened(user):BLOB');
    const machine = applyEnvOverrides({}, { DAS_SESSION_SECRET_DPAPI_FILE: 'x', DAS_SESSION_SECRET_DPAPI_SCOPE: 'machine' }, { readFile: () => 'B', unprotect });
    expect(machine.auth.sessionSecret).toBe('opened(machine):B');
    const plain = applyEnvOverrides({}, { DAS_SESSION_SECRET: 'direct', DAS_SESSION_SECRET_DPAPI_FILE: 'x' }, { readFile: () => 'B', unprotect });
    expect(plain.auth.sessionSecret).toBe('direct');
    const d = describeEnv({ DAS_SESSION_SECRET_DPAPI_FILE: 'x', DAS_SESSION_SECRET_DPAPI_SCOPE: 'machine' });
    expect(d.known.find((k) => k.name === 'DAS_SESSION_SECRET').source).toBe('dpapi');
    expect(d.unknown).toEqual([]);
  });
  it('a file that cannot be opened stops the start with the variable name, without the secret', () => {
    const bad = () => { throw new DpapiError('DPAPI call failed: Key not valid', 'DPAPI_FAILED'); };
    expect(() => applyEnvOverrides({}, { DAS_SESSION_SECRET_DPAPI_FILE: 'C:/s/x.dpapi' }, { readFile: () => 'B', unprotect: bad })).toThrow(/DAS_SESSION_SECRET_DPAPI_FILE points at "C:\/s\/x.dpapi" which could not be opened: DPAPI call failed/);
  });
});

describe('secret protect / secret check', () => {
  const run = async (args, o) => {
    const out = []; const orig = console.log; console.log = (x) => out.push(String(x));
    try {
      const cli = createCli({ name: 'app' });
      registerSecretCommands(cli, { protect: (s, x) => dpapiProtect(s, { ...x, ...win, exec: fakeExec() }), unprotect: (b, x) => dpapiUnprotect(b, { ...x, ...win, exec: fakeExec() }), ...o });
      return { code: await cli.run(args), out: out.join('\n') };
    } finally { console.log = orig; }
  };
  const file = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'dpapi-')), 'x.dpapi');
  it('protects a secret from the standard input, never prints it, does not overwrite, and check opens it', async () => {
    const f = file();
    const r = await run(['secret', 'protect', '--out', f], { stdinIsTty: () => false, readStdin: () => 'my-very-long-secret-value\n' });
    expect(r.code).toBe(0);
    expect(r.out).not.toContain('my-very-long-secret-value');
    expect(readFileSync(f, 'utf8')).not.toContain('my-very-long-secret-value');
    expect(await run(['secret', 'check', f])).toMatchObject({ code: 0, out: expect.stringContaining('25 characters') });
    const again = await run(['secret', 'protect', '--out', f], { stdinIsTty: () => false, readStdin: () => 'other' });
    expect(again.code).not.toBe(0); // an existing file is not overwritten without --force
    expect(await run(['secret', 'check', f])).toMatchObject({ code: 0, out: expect.stringContaining('25 characters') });
  });
  it('--generate makes a secret nobody sees; a terminal without --generate is refused', async () => {
    const f = file();
    const r = await run(['secret', 'protect', '--out', f, '--generate', '--bytes', '32'], { generate: () => 'G'.repeat(43) });
    expect(r.code).toBe(0);
    expect(r.out).not.toContain('GGGG');
    expect(existsSync(f)).toBe(true);
    writeFileSync(f, 'keep');
    const refused = await run(['secret', 'protect', '--out', file()], { stdinIsTty: () => true });
    expect(refused.code).not.toBe(0);
  });
});
