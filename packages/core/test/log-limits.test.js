import { describe, it, expect, afterEach } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, utimesSync, readFileSync } from 'node:fs';
import { createSqliteAdapter } from '../src/database/index.js';
import { createLogLimitsStore, validateLimits, LogLimitsError } from '../src/logs/limits-store.js';
import { createFileSink } from '../src/logs/sinks.js';
import { createLogDestination } from '../src/logs/destination.js';
import { createCli } from '../src/cli/cli.js';
import { registerLogsCommands } from '../src/cli/commands/logs.js';
import { placementChecks } from '../src/health/checks/placement.js';

const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), 'loglim-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });
const fast = { flushIntervalMs: 1 };
const mem = () => createSqliteAdapter({ file: ':memory:' });

describe('limits store', () => {
  it('validates, merges, resets and persists in the database', async () => {
    const db = mem(); const s = createLogLimitsStore({ db });
    expect(await s.overridesFor('/x/a.log')).toEqual({});
    await s.set('/x/a.log', { keep: 3 }); await s.set('/x/a.log', { maxAgeDays: 7 });
    expect(await createLogLimitsStore({ db }).overridesFor('/x/a.log')).toEqual({ keep: 3, maxAgeDays: 7 }); // another process sees it
    expect(await s.reset('/x/a.log')).toBe(true); expect(await s.reset('/x/a.log')).toBe(false);
    expect(await s.all()).toEqual({});
  });
  it('refuses unknown fields, fractions, negatives, too large values and an empty call', () => {
    for (const bad of [{ colour: 1 }, { keep: 1.5 }, { keep: -1 }, { keep: 101 }, { maxAgeDays: 4000 }, {}]) expect(() => validateLimits(bad)).toThrow(LogLimitsError);
  });
  it('caches for cacheMs, so a busy log does not ask the database on every line', async () => {
    let t = 0; const db = mem(); const s = createLogLimitsStore({ db, cacheMs: 1000, now: () => t });
    await s.overridesFor('/a'); await createLogLimitsStore({ db }).set('/a', { keep: 9 });
    expect(await s.overridesFor('/a')).toEqual({}); t = 1500; expect(await s.overridesFor('/a')).toEqual({ keep: 9 });
  });
});

describe('file sink with adjustable limits', () => {
  it('uses the override instead of the configured value, and a database failure does not stop the log', async () => {
    const dir = tmp(); const file = path.join(dir, 'app.log');
    let over = { maxBytes: 100, keep: 1 };
    const s = createFileSink({ file, maxBytes: 0, keep: 5, limits: async () => over, ...fast });
    for (let i = 0; i < 6; i += 1) { s.write(`${'y'.repeat(60)}-${i}\n`); await s.flush(); }
    expect(readdirSync(dir).sort()).toEqual(['app.log', 'app.log.1']);
    over = null; // falls back to the configured values (no size limit)
    s.write('more\n'); await s.flush();
    const bad = createFileSink({ file: path.join(dir, 'b.log'), limits: async () => { throw new Error('db down'); }, ...fast });
    bad.write('still written\n'); await bad.flush();
    expect(readFileSync(path.join(dir, 'b.log'), 'utf8')).toBe('still written\n');
    await s.close(); await bad.close();
  });
  it('lowering keep removes the surplus old files; old files go by age', async () => {
    const dir = tmp(); const file = path.join(dir, 'app.log'); const DAY = 86_400_000;
    for (let i = 1; i <= 6; i += 1) writeFileSync(`${file}.${i}`, 'x');
    let clock = Date.parse('2026-11-30T00:00:00Z');
    const old = (clock - 40 * DAY) / 1000; utimesSync(`${file}.2`, old, old);
    writeFileSync(file, 'current\n'); const fresh = clock / 1000; for (const f of [file, `${file}.1`, `${file}.3`]) utimesSync(f, fresh, fresh);
    const s = createFileSink({ file, keep: 3, maxAgeDays: 30, now: () => clock, ...fast });
    s.write('line\n'); await s.flush(); await s.close();
    expect(readdirSync(dir).sort()).toEqual(['app.log', 'app.log.1', 'app.log.3']); // .2 too old, .4-.6 beyond keep
  });
});

describe('console and doctor', () => {
  const run = async (cli, argv) => { const out = []; const err = []; const l = console.log; const e = console.error; console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => err.push(a.join(' ')); let code; try { code = await cli.run(argv); } finally { console.log = l; console.error = e; } return { code, out: out.join('\n'), err: err.join('\n') }; };
  it('shows, sets, refuses and restores through logs limits*, with audit records', async () => {
    const dir = tmp(); const file = path.join(dir, 'app.log'); const db = mem(); const events = [];
    const dest = () => createLogDestination({ sinks: [{ type: 'file', path: file, maxBytes: 1048576, keep: 4 }], limits: createLogLimitsStore({ db }), warn: () => {} });
    const cli = createCli({ name: 'app' }); registerLogsCommands(cli, { logDestination: dest, auditLog: (e) => events.push(e) });
    expect((await run(cli, ['logs', 'limits'])).out).toContain('size 1 MB, keep 4');
    const set = await run(cli, ['logs', 'limits-set', file, '--max-mb', '50', '--keep', '20', '--max-age-days', '90']);
    expect(set.code).toBe(0); expect(events[0]).toMatchObject({ action: 'admin.logs.limits', actor: 'cli' });
    const shown = await run(cli, ['logs', 'limits', '--json']);
    expect(JSON.parse(shown.out)[0].effective).toMatchObject({ maxBytes: 50 * 1048576, keep: 20, maxAgeDays: 90 });
    expect((await run(cli, ['logs', 'limits-set', file, '--keep', '999'])).code).not.toBe(0);
    expect((await run(cli, ['logs', 'limits-set', '/etc/passwd', '--keep', '1'])).code).not.toBe(0);
    expect((await run(cli, ['logs', 'limits-reset', file])).code).toBe(0);
    expect(events.at(-1).action).toBe('admin.logs.limits.reset');
    expect((await run(cli, ['logs', 'limits'])).out).toContain('size 1 MB, keep 4');
  });
  it('doctor judges the limits that apply now, not only the configured ones', async () => {
    const db = mem(); const file = '/var/log/das/access.log';
    const cfg = { storage: { targets: [] }, backup: { enabled: false }, audit: {}, logging: { sinks: [{ type: 'file', path: file }] } };
    const name = `Log file size: ${file}`;
    expect((await placementChecks({ appConfig: cfg, db, env: {} })).find((c) => c.name === name).status).toBe('warn');
    await createLogLimitsStore({ db }).set(file, { maxBytes: 52428800, keep: 20, maxAgeDays: 90 });
    const after = (await placementChecks({ appConfig: cfg, db, env: {} })).find((c) => c.name === name);
    expect(after.status).toBe('ok'); expect(after.message).toContain('older than 90 days deleted');
  });
});
