import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createCli } from '../src/cli/cli.js';
import { registerSupportBundleCommand } from '../src/cli/commands/support-bundle.js';
import { buildSupportBundle, redactLines } from '../src/health/support-bundle.js';
import yauzl from 'yauzl';

let dir;
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'das-bundle-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

async function run(cli, argv) {
  const out = []; const err = []; const l = console.log; const e = console.error;
  console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => err.push(a.join(' '));
  let code; try { code = await cli.run(argv); } finally { console.log = l; console.error = e; }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const names = (entries) => entries.map(([n]) => n);
const textOf = (entries, name) => entries.find(([n]) => n === name)[1].toString('utf8');

describe('support bundle contents', () => {
  it('holds the environment, the readme, the app files and a manifest with a checksum of each', async () => {
    const { entries, files } = await buildSupportBundle({ version: '9.9.9', collect: () => ({ 'doctor.json': { ok: true }, 'log-tail.txt': 'started\nready' }) });
    expect(names(entries)).toEqual(['README.txt', 'environment.json', 'doctor.json', 'log-tail.txt', 'manifest.json']);
    expect(JSON.parse(textOf(entries, 'environment.json'))).toMatchObject({ version: '9.9.9', node: process.version });
    const manifest = JSON.parse(textOf(entries, 'manifest.json'));
    expect(manifest.files.map((f) => f.name)).toEqual(['environment.json', 'doctor.json', 'log-tail.txt']);
    for (const f of files) expect(f.sha256).toBe(createHash('sha256').update(entries.find(([n]) => n === f.name)[1]).digest('hex'));
    expect(textOf(entries, 'README.txt')).toContain('НЕТ базы данных');
  });

  it('blanks credentials in text (every line, also far into a long log) and in objects', async () => {
    const long = `${'x'.repeat(9000)}\n`.repeat(3) + 'Authorization: Bearer abcdefghijklmnop12345\nlogin ok password=hunter2hunter2\n';
    const { entries } = await buildSupportBundle({ version: '1', collect: () => ({ 'log.txt': long, 'config.json': { auth: { sessionSecret: 'topsecretvalue', host: 'h' }, url: 'https://x/?token=abc123abc123' } }) });
    const log = textOf(entries, 'log.txt');
    expect(log).not.toContain('abcdefghijklmnop12345');
    expect(log).not.toContain('hunter2hunter2');
    const cfg = textOf(entries, 'config.json');
    expect(cfg).not.toContain('topsecretvalue');
    expect(cfg).not.toContain('abc123abc123');
    expect(cfg).toContain('"host": "h"');
    expect(redactLines('a\npassword: zzzzzzzz')).toBe('a\npassword: [REDACTED]');
  });

  it('keeps the END of a very long text and says so', async () => {
    const big = Array.from({ length: 120000 }, (_, i) => `line ${i} ${'y'.repeat(20)}`).join('\n');
    const { entries, files } = await buildSupportBundle({ version: '1', collect: () => ({ 'log.txt': big }) });
    const t = textOf(entries, 'log.txt');
    expect(t.startsWith('[... older lines cut')).toBe(true);
    expect(t).toContain('line 119999');
    expect(files.find((f) => f.name === 'log.txt').clipped).toBe(true);
  });

  it('refuses bad or reserved names and survives a failing collector, noting both in problems.txt', async () => {
    const r = await buildSupportBundle({ version: '1', collect: () => ({ '../evil.txt': 'x', 'manifest.json': 'x', 'ok.txt': 'fine' }) });
    expect(names(r.entries)).toContain('ok.txt');
    expect(names(r.entries)).not.toContain('../evil.txt');
    expect(r.problems.length).toBe(2);
    const failing = await buildSupportBundle({ version: '1', collect: () => { throw new Error('boom password=secret1234'); } });
    expect(names(failing.entries)).toContain('problems.txt');
    expect(textOf(failing.entries, 'problems.txt')).toContain('collecting failed');
    expect(textOf(failing.entries, 'problems.txt')).not.toContain('secret1234');
  });
});

describe('the support-bundle command', () => {
  it('writes a readable zip, refuses to overwrite, and reports json', async () => {
    const events = [];
    const cli = createCli({ name: 'app' });
    registerSupportBundleCommand(cli, { version: '1.2.3', collect: () => ({ 'doctor.json': { ok: true } }), auditLog: (e) => events.push(e) });
    const out = path.join(dir, 'b.zip');
    const r = await run(cli, ['support-bundle', '--out', out]);
    expect(r.code).toBe(0);
    expect(existsSync(out)).toBe(true);
    const listed = await new Promise((resolve, reject) => yauzl.fromBuffer(readFileSync(out), { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      const list = [];
      zip.on('entry', (e) => { list.push(e.fileName); zip.readEntry(); });
      zip.on('end', () => resolve(list));
      zip.readEntry();
    }));
    expect(listed).toEqual(['README.txt', 'environment.json', 'doctor.json', 'manifest.json']);
    expect(events[0]).toMatchObject({ actor: 'cli', action: 'admin.support_bundle.create' });
    expect((await run(cli, ['support-bundle', '--out', out])).code).not.toBe(0);
    const j = await run(cli, ['support-bundle', '--out', path.join(dir, 'c.zip'), '--json']);
    expect(JSON.parse(j.out).files.map((f) => f.name)).toContain('doctor.json');
  });
});
