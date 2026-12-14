import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import { mkdtempSync, writeFileSync, existsSync, writeFileSync as w, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSupervisor, supervisorRequest, supervisorPaths, probeHealth } from '../src/ops/supervisor.js';
import { defaultHealthUrl, registerSupervisorCommands } from '../src/cli/commands/supervisor.js';

const tmp = mkdtempSync(path.join(tmpdir(), 'sup-'));
const script = (name, code) => { const f = path.join(tmp, name); writeFileSync(f, code); return f; };
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting'); await new Promise((r) => setTimeout(r, 25)); } };
const fast = { restartBaseMs: 20, restartMaxMs: 60, stopTimeoutMs: 400, startGraceMs: 0 };
const live = [];
const make = (o) => { const events = []; const s = createSupervisor({ cwd: tmp, dir: mkdtempSync(path.join(tmp, 'd-')), log: (e) => events.push(e), ...fast, ...o }); live.push(s); return { s, events }; };
afterEach(async () => { while (live.length) await live.pop().shutdown(); });

describe('supervisor', () => {
  it('restarts a crashed application', async () => {
    const marker = path.join(tmp, 'crashed-once');
    const f = script('crash-once.js', `const fs=require('fs');if(!fs.existsSync(${JSON.stringify(marker)})){fs.writeFileSync(${JSON.stringify(marker)},'1');process.exit(3);}setInterval(()=>{},1000);`);
    const { s, events } = make({ command: [process.execPath, f] });
    await s.run();
    await waitFor(() => s.status().restarts === 1 && s.status().pid);
    expect(events.some((e) => e.event === 'exit' && e.code === 3 && e.reason === 'crashed')).toBe(true);
    expect(s.status().lastExit.code).toBe(3);
  });

  it('gives up when it keeps crashing, and "start" tries again', async () => {
    const f = script('always-crash.js', 'process.exit(1);');
    const { s, events } = make({ command: [process.execPath, f], rapidLimit: 2 });
    await s.run();
    await waitFor(() => s.status().state === 'failed');
    expect(events.some((e) => e.event === 'gave-up')).toBe(true);
    await s.start();
    await waitFor(() => s.status().state === 'starting' || s.status().state === 'backoff');
  });

  it('kills and restarts a hung application (health fails), SIGKILL when it ignores SIGTERM', async () => {
    const f = script('hang.js', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000);");
    const { s, events } = make({ command: [process.execPath, f], healthUrl: 'http://127.0.0.1:1/health', healthIntervalMs: 30, healthFailures: 2, probe: async () => false });
    await s.run();
    await waitFor(() => events.some((e) => e.event === 'hung'));
    if (process.platform !== 'win32') await waitFor(() => events.some((e) => e.event === 'kill')); // on Windows SIGTERM already kills
    await waitFor(() => s.status().restarts >= 1);
    expect(events.some((e) => e.event === 'exit' && e.reason === 'hung')).toBe(true);
  });

  it('a slow start inside the grace period is not a failure', async () => {
    const f = script('slow.js', 'setInterval(()=>{},1000);');
    const { s, events } = make({ command: [process.execPath, f], healthUrl: 'http://127.0.0.1:1/h', healthIntervalMs: 20, healthFailures: 1, startGraceMs: 60_000, probe: async () => false });
    await s.run();
    await new Promise((r) => setTimeout(r, 300));
    expect(events.some((e) => e.event === 'hung')).toBe(false);
    expect(s.status().state).toBe('starting');
  });

  it('becomes "running" once health answers', async () => {
    const f = script('ok.js', 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f], healthUrl: 'http://127.0.0.1:1/h', healthIntervalMs: 20, probe: async () => true });
    await s.run();
    await waitFor(() => s.status().state === 'running');
  });
});

describe('control channel', () => {
  it('status, restart, stop, start; wrong token and missing supervisor are refused', async () => {
    const f = script('app.js', 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f] });
    await s.run();
    const dir = s.paths.dir;
    const st = await supervisorRequest(dir, 'status');
    expect(st.pid).toBeGreaterThan(0);
    await supervisorRequest(dir, 'restart');
    await waitFor(async () => { const x = await supervisorRequest(dir, 'status'); return x.pid && x.pid !== st.pid; });
    await supervisorRequest(dir, 'stop');
    await waitFor(async () => (await supervisorRequest(dir, 'status')).state === 'stopped');
    expect((await supervisorRequest(dir, 'status')).pid).toBe(null);
    await supervisorRequest(dir, 'start');
    await waitFor(async () => (await supervisorRequest(dir, 'status')).pid);
    // a wrong token
    const p = supervisorPaths(dir); const good = readFileSync(p.tokenFile, 'utf8'); w(p.tokenFile, 'x'.repeat(good.length));
    await expect(supervisorRequest(dir, 'status')).rejects.toMatchObject({ code: 'SUPERVISOR_DENIED' });
    w(p.tokenFile, good);
    await expect(supervisorRequest(path.join(tmp, 'nowhere'), 'status')).rejects.toMatchObject({ code: 'SUPERVISOR_NOT_RUNNING' });
    await expect(supervisorRequest(dir, 'format-disk')).rejects.toMatchObject({ code: 'SUPERVISOR_ERROR' });
  });
  it('shutdown removes the token and the socket', async () => {
    const f = script('app2.js', 'setInterval(()=>{},1000);');
    const { s } = make({ command: [process.execPath, f] });
    await s.run(); const p = s.paths;
    expect(existsSync(p.tokenFile)).toBe(true);
    await s.shutdown(); live.length = 0;
    expect(existsSync(p.tokenFile)).toBe(false); expect(existsSync(p.socket)).toBe(false);
  });
});

describe('health probe and CLI', () => {
  it('probe: 2xx is ok, 500 is not, non-loopback is refused', async () => {
    let code = 200; const srv = http.createServer((q, r) => { r.statusCode = code; r.end('x'); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/health`;
    expect(await probeHealth(url)).toBe(true); code = 500; expect(await probeHealth(url)).toBe(false);
    expect(await probeHealth('http://example.com/health')).toBe(false);
    srv.close();
  });
  it('default health url follows the server settings', () => {
    expect(defaultHealthUrl({ server: { host: '0.0.0.0', port: 9002, https: { mode: 'self-signed' } } })).toBe('https://127.0.0.1:9002/health');
    expect(defaultHealthUrl({ server: { host: '127.0.0.1', port: 3000, https: { mode: 'reverse-proxy' } } })).toBe('http://127.0.0.1:3000/health');
  });
  it('supervisor commands report a missing supervisor with exit code 3', async () => {
    const cmds = {}; registerSupervisorCommands({ command: (n, d) => { cmds[n] = d; } }, { dir: path.join(tmp, 'none') });
    const e = console.error; console.error = () => {};
    expect(await cmds['supervisor status'].handler({ flags: {} })).toBe(3);
    console.error = e;
    expect(Object.keys(cmds)).toEqual(expect.arrayContaining(['supervise', 'supervisor restart', 'supervisor stop', 'supervisor start']));
  });
});

import { supervisorFilesCheck, broadPrincipals } from '../src/health/checks/supervisor.js';
import { localizeMessage } from '../src/health/localize.js';

describe('roles, lockout and files check', () => {
  const app = () => script('roles-app.js', 'setInterval(()=>{},1000);');
  it('the web token may restart but not stop or start; the console token may do all', async () => {
    const { s } = make({ command: [process.execPath, app()] });
    await s.run(); const dir = s.paths.dir; const web = { tokenName: 'web.token' };
    expect((await supervisorRequest(dir, 'status', web)).webStop).toBe(false);
    await supervisorRequest(dir, 'restart', web);
    await expect(supervisorRequest(dir, 'stop', web)).rejects.toMatchObject({ code: 'SUPERVISOR_FORBIDDEN' });
    await expect(supervisorRequest(dir, 'start', web)).rejects.toMatchObject({ code: 'SUPERVISOR_FORBIDDEN' });
    await supervisorRequest(dir, 'stop'); await waitFor(async () => (await supervisorRequest(dir, 'status')).state === 'stopped');
  });
  it('a stop that arrives while a restart is in progress cancels the restart', async () => {
    const { s } = make({ command: [process.execPath, app()], stopTimeoutMs: 2000 });
    await s.run(); const dir = s.paths.dir;
    await supervisorRequest(dir, 'restart'); // the old child is told to stop, the new one is not started yet
    await supervisorRequest(dir, 'stop');
    await waitFor(async () => (await supervisorRequest(dir, 'status')).state === 'stopped');
    await new Promise((r) => setTimeout(r, 300)); // the child must not come back
    expect((await supervisorRequest(dir, 'status')).state).toBe('stopped');
  });
  it('the web role may stop when allowWebStop is on', async () => {
    const { s } = make({ command: [process.execPath, app()], allowWebStop: true });
    await s.run(); await supervisorRequest(s.paths.dir, 'stop', { tokenName: 'web.token' });
    await waitFor(async () => (await supervisorRequest(s.paths.dir, 'status')).state === 'stopped');
  });
  it('the child gets only the web token in its environment', async () => {
    const out = path.join(tmp, 'env-dump.json');
    const f = script('dump-env.js', `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({t: process.env.DAS_SUPERVISOR_TOKEN, d: process.env.DAS_SUPERVISOR_DIR}));setInterval(()=>{},1000);`);
    const { s } = make({ command: [process.execPath, f] });
    await s.run(); await waitFor(() => existsSync(out)); await new Promise((r) => setTimeout(r, 50));
    const got = JSON.parse(readFileSync(out, 'utf8'));
    expect(got.t).toBe(readFileSync(s.paths.webTokenFile, 'utf8').trim()); expect(got.t).not.toBe(readFileSync(s.paths.tokenFile, 'utf8').trim()); expect(got.d).toBe(s.paths.dir);
  });
  it('five wrong tokens lock the channel for a minute, even for the right token; each refusal is logged', async () => {
    const { s, events } = make({ command: [process.execPath, app()] });
    await s.run(); const dir = s.paths.dir;
    for (let i = 0; i < 5; i++) await expect(supervisorRequest(dir, 'status', { token: 'wrong' })).rejects.toMatchObject({ code: 'SUPERVISOR_DENIED' });
    await expect(supervisorRequest(dir, 'status')).rejects.toMatchObject({ code: 'SUPERVISOR_LOCKED' });
    expect(events.filter((e) => e.event === 'denied')).toHaveLength(5); expect(events.some((e) => e.event === 'locked')).toBe(true);
    expect(JSON.stringify(events)).not.toContain('"wrong"');
  });
  it('files check: loose permissions fail, private pass, Windows explains, no folder means no check', () => {
    const env = { DAS_SUPERVISOR_DIR: '/d' };
    expect(supervisorFilesCheck({ env: {} })).toBe(null);
    expect(supervisorFilesCheck({ env, platform: 'linux', stat: () => ({ mode: 0o100600 }) }).status).toBe('ok');
    const bad = supervisorFilesCheck({ env, platform: 'linux', stat: (f) => ({ mode: f === '/d' ? 0o40755 : 0o100600 }) });
    expect(bad).toMatchObject({ status: 'fail', message: expect.stringContaining('/d') }); expect(localizeMessage(bad.message, 'ru')).toContain('доступно другим пользователям');
    expect(supervisorFilesCheck({ env, platform: 'win32', icacls: () => null }).status).toBe('ok');
  });
});

describe('Windows: access list of the control folder (A7)', () => {
  const env = { DAS_SUPERVISOR_DIR: 'C:\\app\\data\\supervisor' };
  const closed = 'C:\\app\\data\\supervisor NT AUTHORITY\\SYSTEM:(OI)(CI)(F)\n                   DESKTOP\\svc:(OI)(CI)(F)\n\nSuccessfully processed 1 files; Failed processing 0 files';
  const open = closed + '\n BUILTIN\\Users:(OI)(CI)(RX)';
  it('finds the wide groups in English and Russian listings, ignores deny entries', () => {
    expect(broadPrincipals(closed)).toEqual([]);
    expect(broadPrincipals('x Everyone:(F)\n BUILTIN\\Users:(RX)\n NT AUTHORITY\\Authenticated Users:(M)')).toEqual(['Everyone', 'Users', 'Authenticated Users']);
    expect(broadPrincipals('C:\\d Все:(F)\n BUILTIN\\Пользователи:(RX)\n NT AUTHORITY\\Прошедшие проверку:(M)')).toEqual(['Everyone', 'Users', 'Authenticated Users']);
    expect(broadPrincipals('C:\\d Everyone:(DENY)(W)')).toEqual([]);
    expect(broadPrincipals('C:\\d DESKTOP\\EveryoneElse:(F)')).toEqual([]);
  });
  it('fails with the command to run when the folder is open, passes when it is closed', () => {
    const bad = supervisorFilesCheck({ env, platform: 'win32', icacls: () => open });
    expect(bad.status).toBe('fail');
    expect(bad.message).toContain('icacls');
    expect(bad.message).toContain('Users');
    expect(supervisorFilesCheck({ env, platform: 'win32', icacls: () => closed }).status).toBe('ok');
  });
});
