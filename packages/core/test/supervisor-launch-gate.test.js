import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSupervisor } from '../src/ops/supervisor.js';

const tmp = mkdtempSync(path.join(tmpdir(), 'supgate-'));
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 15)); } };
const live = [];
function make(o) {
  const events = [];
  const s = createSupervisor({ cwd: tmp, dir: mkdtempSync(path.join(tmp, 'd-')), log: (e) => events.push(e), restartBaseMs: 20, restartMaxMs: 60, stopTimeoutMs: 400, startGraceMs: 0, ...o });
  live.push(s);
  return { s, events };
}
afterEach(async () => { while (live.length) await live.pop().shutdown(); });

describe('supervisor: check before every launch (A8)', () => {
  it('refuses the very first start and does not retry by itself', async () => {
    let calls = 0;
    const f = path.join(tmp, 'never.js'); writeFileSync(f, "require('fs').writeFileSync(" + JSON.stringify(path.join(tmp, 'ran')) + ",'1');setInterval(()=>{},1000);");
    const { s, events } = make({ command: [process.execPath, f], beforeLaunch: () => { calls += 1; return { ok: false, problems: ['file changed: src/a.js'] }; } });
    await s.run();
    expect(s.status().state).toBe('blocked');
    expect(s.status().pid).toBeNull();
    expect(s.status().blocked.problems).toEqual(['file changed: src/a.js']);
    expect(events.find((e) => e.event === 'launch-refused').problems).toEqual(['file changed: src/a.js']);
    await new Promise((r) => setTimeout(r, 200));
    expect(calls).toBe(1); // no restart loop
    expect(await import('node:fs').then((m) => m.existsSync(path.join(tmp, 'ran')))).toBe(false);
  });

  it('checks again on every restart: a file changed after the first start stops the next start, and "start" works after the fix', async () => {
    let ok = true; let calls = 0;
    const f = path.join(tmp, 'live.js'); writeFileSync(f, 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f], beforeLaunch: () => { calls += 1; return ok ? { ok: true } : { ok: false, problems: ['file changed: src/b.js'] }; } });
    await s.run();
    await waitFor(() => s.status().pid);
    expect(calls).toBe(1);
    ok = false; // someone edits a file while the application runs
    await s.restart();
    await waitFor(() => s.status().state === 'blocked');
    expect(s.status().pid).toBeNull();
    expect(calls).toBe(2);
    ok = true; // restored
    await s.start();
    await waitFor(() => s.status().pid);
    expect(s.status().blocked).toBeNull();
    expect(s.status().state).not.toBe('blocked');
  });

  it('a crash restart goes through the check too', async () => {
    let calls = 0;
    const f = path.join(tmp, 'crash.js'); writeFileSync(f, 'process.exit(2);');
    const { s } = make({ command: [process.execPath, f], rapidLimit: 10, beforeLaunch: () => { calls += 1; return calls >= 3 ? { ok: false, problems: ['file removed: x'] } : { ok: true }; } });
    await s.run();
    await waitFor(() => s.status().state === 'blocked');
    expect(calls).toBe(3);
  });

  it('a check that throws counts as a refusal (it never lets an unchecked start through)', async () => {
    const f = path.join(tmp, 'x.js'); writeFileSync(f, 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f], beforeLaunch: () => { throw new Error('disk gone'); } });
    await s.run();
    expect(s.status().state).toBe('blocked');
    expect(s.status().blocked.problems[0]).toContain('disk gone');
  });

  it('without the check nothing changes: it starts as before', async () => {
    const f = path.join(tmp, 'y.js'); writeFileSync(f, 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f] });
    await s.run();
    await waitFor(() => s.status().pid);
    expect(s.status().blocked).toBeNull();
  });
});

describe('integrityLaunchGate (the check the supervise command passes)', () => {
  async function project(mode) {
    const { mkdirSync, rmSync } = await import('node:fs');
    const { generateKeys } = await import('../src/security/allowlist.js');
    const { collectFiles, signIntegrity } = await import('../src/security/integrity.js');
    const { integrityLaunchGate } = await import('../src/cli/commands/supervisor.js');
    const dir = mkdtempSync(path.join(tmpdir(), 'gate-')); mkdirSync(path.join(dir, 'src'));
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1;\n');
    const k = generateKeys(); writeFileSync(path.join(dir, 'pub.pem'), k.publicPem);
    writeFileSync(path.join(dir, 'integrity.json'), JSON.stringify(signIntegrity(collectFiles(dir, ['src']), k.privatePem)));
    const cfg = { env: 'production', security: { allowlist: { publicKey: 'pub.pem' }, integrity: { mode, file: 'integrity.json', include: ['src'] } } };
    const said = [];
    return { dir, gate: integrityLaunchGate(cfg, { rootDir: dir, say: (x) => said.push(x) }), said, rmSync };
  }
  it('enforce: lets untouched files start, refuses after a change with the problem named', async () => {
    const { dir, gate } = await project('enforce');
    expect(gate()).toEqual({ ok: true });
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 666;\n');
    expect(gate()).toEqual({ ok: false, problems: ['file changed: src/a.js'] });
  });
  it('warn: logs the problem but lets the application start; off: never looks', async () => {
    const { dir, gate, said } = await project('warn');
    writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 666;\n');
    expect(gate()).toEqual({ ok: true });
    expect(said[0]).toContain('integrity-warning');
    const { integrityLaunchGate } = await import('../src/cli/commands/supervisor.js');
    expect(integrityLaunchGate({ security: { integrity: { mode: 'off' } } }, { rootDir: dir })()).toEqual({ ok: true });
  });
});
