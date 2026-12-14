import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { backoffDelay } from '../util/backoff.js';

/**
 * Supervisor: a small parent process that runs the application as a child, restarts it when it dies OR hangs, and takes
 * "restart" / "stop" / "start" commands from the admin panel and from the console.
 *
 *  - crash: restart with growing pauses (1 s, 2 s, 4 s ... up to 60 s); a child that ran stably for `stableMs` resets the count;
 *    more than `rapidLimit` restarts within `rapidWindowMs` -> state "failed", no more restarts (a bug, not a blip) until `start`;
 *  - hang: the process is alive but `GET <healthUrl>` fails `healthFailures` times in a row (after the start grace period) ->
 *    SIGTERM, wait `stopTimeoutMs`, then SIGKILL, then restart. The probe goes to this machine only (loopback);
 *  - control: a unix socket (named pipe on Windows) in `dir`, one JSON line per request with a secret token. Two tokens, two roles:
 *    `control.token` (console: status, restart, stop, start) and `web.token` (the application's admin page, given to the child in
 *    DAS_SUPERVISOR_TOKEN: status and restart; stop only when `allowWebStop` is set; never start). Both files are mode 600: keep `dir` private;
 *    five wrong tokens within a minute lock the channel for a minute (and each refusal is logged);
 *  - the supervisor itself is started by the operating system's service (systemd, NSSM), which restarts the supervisor.
 * On Windows a stop is immediate (Node cannot send SIGTERM there), the application gets no time to drain connections.
 */

export function supervisorPaths(dir, platform = process.platform) {
  const abs = path.resolve(dir);
  const sock = platform === 'win32' ? `\\\\.\\pipe\\das-supervisor-${createHash('sha256').update(abs).digest('hex').slice(0, 16)}` : path.join(abs, 'control.sock');
  return { dir: abs, tokenFile: path.join(abs, 'control.token'), webTokenFile: path.join(abs, 'web.token'), socket: sock };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
/** One health probe: true for a 2xx answer. Loopback only; the certificate is not checked there (a self-signed one is normal). */
export function probeHealth(url, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let u; try { u = new URL(url); } catch { return resolve(false); }
    if (!LOOPBACK.has(u.hostname)) return resolve(false);
    const mod = u.protocol === 'https:' ? https : http;
    // The probe only ever talks to this machine (loopback is checked above) and the app's own certificate is usually self-issued.
    const req = mod.get(u, { timeout: timeoutMs, rejectUnauthorized: false, headers: { 'user-agent': 'das-supervisor' } }, (res) => { res.resume(); resolve(res.statusCode >= 200 && res.statusCode < 300); });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/**
 * @param {{command: string[], cwd?: string, env?: object, dir: string, healthUrl?: string|null, healthIntervalMs?: number, healthTimeoutMs?: number,
 *   healthFailures?: number, startGraceMs?: number, stopTimeoutMs?: number, restartBaseMs?: number, restartMaxMs?: number, stableMs?: number,
 *   rapidLimit?: number, rapidWindowMs?: number, allowWebStop?: boolean, runAs?: {uid: number, gid: number, name?: string}|null, getuid?: () => number, beforeLaunch?: () => ({ok: boolean, problems?: string[]}|Promise<{ok: boolean, problems?: string[]}>), log?: (e: object) => void, spawn?: typeof nodeSpawn, probe?: (url: string, ms: number) => Promise<boolean>, now?: () => number}} o
 */
export function createSupervisor(o) {
  const { command, cwd = process.cwd(), dir, healthUrl = null, healthIntervalMs = 15_000, healthTimeoutMs = 5000, healthFailures = 4, startGraceMs = 60_000, stopTimeoutMs = 35_000,
    restartBaseMs = 1000, restartMaxMs = 60_000, stableMs = 120_000, rapidLimit = 5, rapidWindowMs = 300_000, allowWebStop = false } = o;
  const log = o.log ?? (() => {});
  const spawn = o.spawn ?? nodeSpawn;
  // A6: the supervisor (root) starts the application under another, unprivileged account; the app cannot read control.token or touch the supervisor
  const runAs = o.runAs ?? null;
  const getuid = o.getuid ?? (() => process.getuid?.() ?? -1);
  const probe = o.probe ?? probeHealth;
  const now = o.now ?? Date.now;
  const paths = supervisorPaths(dir);
  /** Asked before EVERY start of the child (first start, restart after a crash or a hang, manual start). `{ ok: false }` refuses it. */
  const beforeLaunch = o.beforeLaunch ?? null;

  let state = 'stopped'; let child = null; let startedAt = null; let timer = null; let healthTimer = null; let epoch = 0;
  let crashes = 0; let totalRestarts = 0; let recent = []; let lastExit = null; let health = { ok: null, at: null, failures: 0 };
  let exitWaiters = []; let blocked = null;
  let token = null; let webToken = null; let server = null; let denied = []; let lockedUntil = 0;

  const set = (s, extra = {}) => { if (state !== s) log({ event: 'state', from: state, to: s, ...extra }); state = s; };
  const status = () => ({ state, pid: child?.pid ?? null, startedAt, uptimeMs: child && startedAt ? now() - startedAt : 0, restarts: totalRestarts, lastExit, health: { ...health }, recentRestarts: recent.length, webStop: allowWebStop, healthUrl: healthUrl ? 'configured' : null, blocked });

  function clearTimers() { clearTimeout(timer); clearInterval(healthTimer); timer = null; healthTimer = null; }

  async function launch() {
    clearTimers();
    if (beforeLaunch) {
      let verdict;
      try { verdict = await beforeLaunch(); } catch (err) { verdict = { ok: false, problems: [`the check itself failed: ${String(err?.message ?? err).slice(0, 200)}`] }; }
      if (verdict && verdict.ok === false) {
        // A changed file is not a blip that a restart cures: stay down (no restart loop) until someone fixes it and says "start".
        blocked = { at: new Date(now()).toISOString(), problems: (verdict.problems ?? []).slice(0, 20) };
        set('blocked', { problems: blocked.problems });
        log({ event: 'launch-refused', problems: blocked.problems });
        return;
      }
    }
    blocked = null;
    epoch += 1; const mine = epoch;
    health = { ok: null, at: null, failures: 0 };
    const c = spawn(command[0], command.slice(1), { cwd, stdio: 'inherit', windowsHide: true, shell: false, ...(runAs ? { uid: runAs.uid, gid: runAs.gid } : {}), env: { ...process.env, ...(o.env ?? {}), DAS_SUPERVISED: 'supervisor', DAS_SUPERVISOR_DIR: paths.dir, ...(runAs ? { DAS_RUN_AS: runAs.name ?? String(runAs.uid) } : {}), ...(webToken ? { DAS_SUPERVISOR_TOKEN: webToken } : {}) } });
    child = c; startedAt = now(); set('starting', { pid: c.pid });
    c.on('error', (err) => { log({ event: 'spawn-error', message: String(err.message).slice(0, 200) }); });
    c.on('exit', (code, signal) => onExit(mine, code, signal));
    if (healthUrl) healthTimer = setInterval(() => { void check(mine); }, healthIntervalMs);
  }

  async function check(mine) {
    if (mine !== epoch || !child || state === 'stopping') return;
    const ok = await probe(healthUrl, healthTimeoutMs);
    if (mine !== epoch || !child || state === 'stopping') return;
    health = { ok, at: new Date(now()).toISOString(), failures: ok ? 0 : health.failures + 1 };
    if (ok) { if (state === 'starting') set('running'); return; }
    if (now() - startedAt < startGraceMs) return; // still starting: not a failure yet
    if (health.failures >= healthFailures) {
      log({ event: 'hung', failures: health.failures });
      void terminate('hung');
    }
  }

  /** SIGTERM, then SIGKILL after stopTimeoutMs. Resolves when the child is gone. */
  function terminate(reason) {
    return new Promise((resolve) => {
      if (!child) return resolve(undefined);
      exitWaiters.push(resolve);
      if (state !== 'stopping') { pendingReason = reason; set('stopping', { reason }); try { child.kill('SIGTERM'); } catch { /* already gone */ } }
      const c = child;
      const k = setTimeout(() => { if (child === c) { log({ event: 'kill', reason: 'did not stop in time' }); try { c.kill('SIGKILL'); } catch { /* gone */ } } }, stopTimeoutMs);
      k.unref?.();
    });
  }
  let pendingReason = null; let wantStart = false;

  function onExit(mine, code, signal) {
    if (mine !== epoch) return;
    const wasStopping = state === 'stopping';
    const reason = wasStopping ? pendingReason : 'crashed';
    const ranMs = startedAt ? now() - startedAt : 0;
    lastExit = { code, signal, at: new Date(now()).toISOString(), reason, ranMs };
    child = null; clearTimers(); log({ event: 'exit', code, signal, reason });
    const waiters = exitWaiters; exitWaiters = []; waiters.forEach((w) => w());
    if (wasStopping && (reason === 'manual' || reason === 'shutdown')) { set('stopped'); if (wantStart) { wantStart = false; crashes = 0; recent = []; void launch(); } return; }
    // crashed or hung: restart with a growing pause, unless it keeps happening
    if (ranMs >= stableMs) crashes = 0;
    crashes += 1; totalRestarts += 1;
    const t = now(); recent = recent.filter((x) => t - x < rapidWindowMs); recent.push(t);
    if (recent.length > rapidLimit) { set('failed'); log({ event: 'gave-up', restartsInWindow: recent.length, windowMs: rapidWindowMs }); return; }
    const wait = backoffDelay(crashes, { baseMs: restartBaseMs, maxMs: restartMaxMs });
    set('backoff', { inMs: wait });
    timer = setTimeout(() => { timer = null; if (state === 'backoff') void launch(); }, wait);
  }

  async function start() { if (child || state === 'stopping') return; crashes = 0; recent = []; await launch(); }
  // a stop that arrives while a restart is waiting for the old child to exit cancels the restart (otherwise the child comes back)
  async function stop(reason = 'manual') { clearTimers(); wantStart = false; if (!child) { set('stopped'); return; } await terminate(reason); }
  async function restart() {
    clearTimers();
    if (!child) { crashes = 0; recent = []; await launch(); return; }
    wantStart = true; await terminate('manual');
  }

  // ---- control channel
  function startControl() {
    if (runAs && getuid() !== 0) throw new Error('runAs: only a supervisor that runs as root can start the application under another account');
    // with another account for the app the folder must be passable (x) for it, so that it can reach the socket; the tokens stay 0600 (the app gets the web token in its environment)
    const dirMode = runAs ? 0o711 : 0o700;
    mkdirSync(paths.dir, { recursive: true, mode: dirMode });
    try { chmodSync(paths.dir, dirMode); } catch { /* windows */ }
    token = randomBytes(32).toString('hex'); webToken = randomBytes(32).toString('hex');
    for (const [f, t] of [[paths.tokenFile, token], [paths.webTokenFile, webToken]]) {
      writeFileSync(f, t, { mode: 0o600 });
      try { chmodSync(f, 0o600); } catch { /* windows */ }
    }
    if (process.platform !== 'win32') rmSync(paths.socket, { force: true });
    server = net.createServer((sock) => {
      let buf = '';
      sock.setTimeout(5000, () => sock.destroy());
      sock.on('data', (d) => {
        buf += d; if (buf.length > 4096) return sock.destroy();
        const i = buf.indexOf('\n'); if (i < 0) return;
        void handle(buf.slice(0, i)).then((r) => sock.end(`${JSON.stringify(r)}\n`));
      });
      sock.on('error', () => {});
    });
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(paths.socket, () => { try { chmodSync(paths.socket, runAs ? 0o666 : 0o600); } catch { /* windows pipe */ } resolve(undefined); });
    });
  }
  const same = (given, want) => { const x = Buffer.from(String(given ?? '')); const y = Buffer.from(want); return x.length === y.length && timingSafeEqual(x, y); };
  async function handle(line) {
    let req; try { req = JSON.parse(line); } catch { return { ok: false, error: 'BAD_REQUEST' }; }
    const t = now();
    if (t < lockedUntil) return { ok: false, error: 'LOCKED' };
    const isControl = same(req.token, token); const isWeb = same(req.token, webToken); // both always computed
    if (!isControl && !isWeb) {
      denied = denied.filter((x) => t - x < 60_000); denied.push(t);
      log({ event: 'denied', wrongTokens: denied.length });
      if (denied.length >= 5) { lockedUntil = t + 60_000; denied = []; log({ event: 'locked', forMs: 60_000 }); }
      return { ok: false, error: 'DENIED' };
    }
    const role = isControl ? 'console' : 'web';
    if (req.cmd === 'status') return { ok: true, status: status() };
    const allowed = role === 'console' || req.cmd === 'restart' || (req.cmd === 'stop' && allowWebStop);
    if (['restart', 'stop', 'start'].includes(req.cmd) && !allowed) { log({ event: 'forbidden', cmd: req.cmd, role }); return { ok: false, error: 'FORBIDDEN' }; }
    if (req.cmd === 'restart') { log({ event: 'command', cmd: 'restart', role }); void restart(); return { ok: true, status: status() }; }
    if (req.cmd === 'stop') { log({ event: 'command', cmd: 'stop', role }); void stop(); return { ok: true, status: status() }; }
    if (req.cmd === 'start') { log({ event: 'command', cmd: 'start', role }); void start(); return { ok: true, status: status() }; }
    return { ok: false, error: 'UNKNOWN_COMMAND' };
  }

  /** Control channel up, then the application is started. */
  async function run() { await startControl(); await start(); }
  async function shutdown() {
    await stop('shutdown');
    await new Promise((r) => (server ? server.close(() => r(undefined)) : r(undefined)));
    server = null; if (process.platform !== 'win32') rmSync(paths.socket, { force: true });
    rmSync(paths.tokenFile, { force: true }); rmSync(paths.webTokenFile, { force: true });
  }
  return { run, start, stop, restart, shutdown, status, paths };
}

/**
 * Talks to a running supervisor (from the admin panel or the console). Rejects with `.code`:
 * SUPERVISOR_NOT_RUNNING (no token file or nothing listens), SUPERVISOR_DENIED (wrong token), SUPERVISOR_LOCKED (too many wrong tokens),
 * SUPERVISOR_FORBIDDEN (this role may not do that), SUPERVISOR_ERROR. `token`/`tokenName`: the application passes the web token.
 */
export function supervisorRequest(dir, cmd, { timeoutMs = 4000, token: given = null, tokenName = 'control.token' } = {}) {
  const p = supervisorPaths(dir);
  const fail = (code, message) => Object.assign(new Error(message), { code });
  return new Promise((resolve, reject) => {
    let tok = given; try { tok ??= readFileSync(path.join(p.dir, tokenName), 'utf8').trim(); } catch { return reject(fail('SUPERVISOR_NOT_RUNNING', `no supervisor found in ${p.dir} (it is not running, or the directory is wrong)`)); }
    const sock = net.connect(p.socket); let buf = '';
    sock.setTimeout(timeoutMs, () => { sock.destroy(); reject(fail('SUPERVISOR_ERROR', 'the supervisor did not answer in time')); });
    sock.on('connect', () => sock.write(`${JSON.stringify({ token: tok, cmd })}\n`));
    sock.on('data', (d) => { buf += d; });
    sock.on('end', () => {
      let r; try { r = JSON.parse(buf); } catch { return reject(fail('SUPERVISOR_ERROR', 'unreadable answer')); }
      if (r.ok) return resolve(r.status);
      reject(fail({ DENIED: 'SUPERVISOR_DENIED', LOCKED: 'SUPERVISOR_LOCKED', FORBIDDEN: 'SUPERVISOR_FORBIDDEN' }[r.error] ?? 'SUPERVISOR_ERROR', `supervisor refused: ${r.error}`));
    });
    sock.on('error', () => reject(fail('SUPERVISOR_NOT_RUNNING', `cannot connect to the supervisor in ${p.dir} (it is not running)`)));
  });
}
