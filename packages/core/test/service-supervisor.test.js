import { describe, it, expect } from 'vitest';
import { renderServiceFile } from '../src/ops/service-files.js';
import { supervisorCheck } from '../src/health/checks/supervisor.js';
import { registerServiceCommands } from '../src/cli/commands/service.js';
import { localizeMessage, localizeName } from '../src/health/localize.js';

describe('service files', () => {
  it('systemd restarts on failure, limits restart storms, marks itself supervised', () => {
    const t = renderServiceFile({ kind: 'systemd', name: 'workshop', workdir: '/srv/w', node: '/usr/bin/node', user: 'app' });
    for (const x of ['Restart=on-failure', 'RestartSec=5', 'StartLimitBurst=5', 'DAS_SUPERVISED=systemd', 'WorkingDirectory=/srv/w', 'ExecStart=/usr/bin/node src/server.js', 'User=app', 'EnvironmentFile=-/etc/workshop.env']) expect(t).toContain(x);
  });
  it('nssm registers restart, delay, throttle and rotation', () => {
    const t = renderServiceFile({ kind: 'nssm', name: 'workshop', workdir: 'C:\\apps\\w' });
    for (const x of ['nssm install workshop', 'AppExit Default Restart', 'AppRestartDelay 5000', 'AppThrottle', 'AppRotateFiles 1', 'DAS_SUPERVISED=nssm', 'https://nssm.cc/download']) expect(t).toContain(x);
  });
  it('refuses injection through names, paths and env', () => {
    expect(() => renderServiceFile({ kind: 'systemd', name: 'a b', workdir: '/x' })).toThrow(/name/);
    expect(() => renderServiceFile({ kind: 'systemd', workdir: '/x\nExecStartPre=rm -rf /' })).toThrow();
    expect(() => renderServiceFile({ kind: 'nssm', workdir: 'C:\\a" & calc & "' })).toThrow();
    expect(() => renderServiceFile({ kind: 'systemd', workdir: '/x', env: { 'A B': '1' } })).toThrow();
    expect(() => renderServiceFile({ kind: 'sc', workdir: '/x' })).toThrow(/kind/);
  });
});

describe('supervisor check', () => {
  const none = () => false;
  it('production without a supervisor warns; with one is ok; development is ok', () => {
    expect(supervisorCheck({ appConfig: { env: 'production' }, env: {}, exists: none }).status).toBe('warn');
    expect(supervisorCheck({ appConfig: { env: 'production' }, env: { DAS_SUPERVISED: 'nssm' }, exists: none })).toMatchObject({ status: 'ok', message: expect.stringContaining('nssm') });
    expect(supervisorCheck({ appConfig: { env: 'production' }, env: { INVOCATION_ID: 'x' }, exists: none }).message).toContain('systemd');
    expect(supervisorCheck({ appConfig: { env: 'production' }, env: {}, exists: (p) => p === '/.dockerenv' }).message).toContain('unless-stopped');
    expect(supervisorCheck({ appConfig: { env: 'development' }, env: {}, exists: none }).status).toBe('ok');
  });
  it('is translated', () => {
    const c = supervisorCheck({ appConfig: { env: 'production' }, env: {}, exists: none });
    expect(localizeName(c.name, 'ru')).toBe('Перезапуск при падении'); expect(localizeMessage(c.message, 'ru')).toContain('запустите его как службу');
  });
});

describe('service print command', () => {
  it('prints a file, refuses a missing kind', async () => {
    const cmds = {}; registerServiceCommands({ command: (n, d) => { cmds[n] = d; } }, { defaultName: 'x' });
    const out = []; const o = console.log; const e = console.error; console.log = (v) => out.push(v); console.error = () => {};
    expect(await cmds['service print'].handler({ flags: { kind: 'systemd' } })).toBe(0);
    expect(await cmds['service print'].handler({ flags: {} })).toBe(2);
    console.log = o; console.error = e; expect(out[0]).toContain('Restart=on-failure');
  });
});
