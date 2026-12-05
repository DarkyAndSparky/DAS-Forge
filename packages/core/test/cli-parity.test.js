import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { createCli } from '../src/cli/cli.js';
import { registerDeviceCommands } from '../src/cli/commands/devices.js';
import { registerPasswordPolicyCommands } from '../src/cli/commands/password-policy.js';
import { registerLogsCommands } from '../src/cli/commands/logs.js';
import { createPasswordPolicy } from '../src/auth/password-policy-store.js';

async function run(cli, argv) {
  const out = []; const err = []; const l = console.log; const e = console.error;
  console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => err.push(a.join(' '));
  let code; try { code = await cli.run(argv); } finally { console.log = l; console.error = e; }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('devices commands', () => {
  const rows = [{ id: 1, userId: 5, username: 'ivanov', name: 'Laptop', platform: 'windows', method: 'pairing', status: 'active', lastUsedAt: Date.parse('2026-11-28T10:00:00Z') }, { id: 2, userId: 6, username: 'petrov', name: null, platform: null, method: 'password', status: 'revoked', lastUsedAt: null }];
  const calls = [];
  const devices = { listAll: async () => ({ rows, total: 2 }), revoke: async (a) => { calls.push(a); return a.id === 1 ? 1 : 0; } };
  const cli = createCli({ name: 'app' }); registerDeviceCommands(cli, { devices });
  it('lists, filters by user, prints JSON', async () => {
    const all = await run(cli, ['devices', 'list']);
    expect(all.out).toContain('#1  ivanov'); expect(all.out).toContain('2026-11-28T10:00:00.000Z'); expect(all.out).toContain('never');
    expect((await run(cli, ['devices', 'list', '--user', 'petrov'])).out).not.toContain('ivanov');
    expect(JSON.parse((await run(cli, ['devices', 'list', '--json'])).out).total).toBe(2);
  });
  it('revokes by id, records the actor, and refuses a bad id', async () => {
    expect((await run(cli, ['devices', 'revoke', '1'])).code).toBe(0);
    expect(calls[0]).toMatchObject({ id: 1, actor: 'cli' });
    expect((await run(cli, ['devices', 'revoke', '9'])).code).not.toBe(0);
    expect((await run(cli, ['devices', 'revoke', 'x'])).code).not.toBe(0);
  });
});

describe('password-policy commands', () => {
  const db = (() => { const d = new DatabaseSync(':memory:'); return { run: (q, p = []) => d.prepare(q).run(...p), get: (q, p = []) => d.prepare(q).get(...p), all: (q, p = []) => d.prepare(q).all(...p), exec: (q) => d.exec(q) }; })();
  const events = [];
  const cli = createCli({ name: 'app' });
  registerPasswordPolicyCommands(cli, { passwordPolicy: createPasswordPolicy({ db, config: {} }), auditLog: (e) => events.push(e) });
  it('shows, sets a profile and numbers, writes audit records, resets', async () => {
    expect((await run(cli, ['password-policy', 'show'])).out).toContain('minLength: 12');
    const set = await run(cli, ['password-policy', 'set', '--profile', 'fstec']);
    expect(set.code).toBe(0); expect(set.out).toContain('requireClasses: 4');
    expect(events[0]).toMatchObject({ action: 'admin.passwordpolicy.set', actor: 'cli' });
    const longer = await run(cli, ['password-policy', 'set', '--min-length', '14']);
    expect(longer.code).not.toBe(0); expect(longer.err).toContain('ADMIN_MIN_LENGTH_INVALID'); // the administrators' minimum may not be below everyone's
    expect((await run(cli, ['password-policy', 'set', '--min-length', '14', '--admin-min-length', '16'])).out).toContain('minLength: 14');
    expect(JSON.parse((await run(cli, ['password-policy', 'show', '--json'])).out).minLength).toBe(14);
    await run(cli, ['password-policy', 'reset']);
    expect(events.at(-1).action).toBe('admin.passwordpolicy.reset');
    expect((await run(cli, ['password-policy', 'show'])).out).toContain('minLength: 12');
  });
  it('refuses wrong values and an empty call', async () => {
    const bad = await run(cli, ['password-policy', 'set', '--min-length', '3']);
    expect(bad.code).not.toBe(0); expect(bad.err).toContain('MIN_LENGTH_INVALID');
    expect((await run(cli, ['password-policy', 'set', '--profile', 'nope'])).code).not.toBe(0);
    expect((await run(cli, ['password-policy', 'set'])).code).not.toBe(0);
  });
});

describe('logs commands', () => {
  let closed = 0;
  const dest = (ok) => () => ({ describe: () => [{ type: 'syslog', target: 'graylog:514', streams: null, minLevel: 'info' }], stats: () => [{ sent: 3 }], test: async () => [{ type: 'syslog', target: 'graylog:514', ok, ...(ok ? {} : { error: 'timeout' }) }], close: async () => { closed += 1; } });
  it('status and test report, close the destination, and audit the test', async () => {
    const events = [];
    const cli = createCli({ name: 'app' }); registerLogsCommands(cli, { logDestination: dest(true), auditLog: (e) => events.push(e) });
    expect((await run(cli, ['logs', 'status'])).out).toContain('syslog  graylog:514');
    const t = await run(cli, ['logs', 'test']);
    expect(t.code).toBe(0); expect(t.out).toContain('✓ syslog');
    expect(events[0]).toMatchObject({ action: 'admin.logs.test', result: 'success' });
    expect(closed).toBe(2);
    const cli2 = createCli({ name: 'app' }); registerLogsCommands(cli2, { logDestination: dest(false) });
    const f = await run(cli2, ['logs', 'test']);
    expect(f.code).not.toBe(0); expect(f.out).toContain('timeout');
  });
  it('says plainly when there are no sinks', async () => {
    const cli = createCli({ name: 'app' }); registerLogsCommands(cli, { logDestination: () => null });
    expect((await run(cli, ['logs', 'status'])).out).toContain('no log sinks');
    expect((await run(cli, ['logs', 'test'])).code).not.toBe(0);
  });
});
