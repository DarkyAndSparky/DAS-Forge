import { describe, it, expect, afterEach } from 'vitest';
import { spawn as nodeSpawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSupervisor } from '../src/ops/supervisor.js';
import { resolveRunAs } from '../src/ops/run-as.js';
import { supervisorFilesCheck } from '../src/health/checks/supervisor.js';

const files = {
  '/etc/passwd': 'root:x:0:0:root:/root:/bin/bash\nsvc:x:998:997:service:/srv/app:/usr/sbin/nologin\n# comment\n',
  '/etc/group': 'root:x:0:\nsvcgrp:x:996:svc\n',
};
const read = (f) => { if (!(f in files)) throw new Error('no file'); return files[f]; };

describe('privilege separation: who the application runs as (A6)', () => {
  it('reads user and group by name or number', () => {
    expect(resolveRunAs('svc', { read })).toEqual({ uid: 998, gid: 997, name: 'svc' });
    expect(resolveRunAs('svc:svcgrp', { read })).toEqual({ uid: 998, gid: 996, name: 'svc' });
    expect(resolveRunAs('998:996', { read })).toEqual({ uid: 998, gid: 996, name: 'svc' });
    expect(resolveRunAs('1234:1234', { read })).toEqual({ uid: 1234, gid: 1234, name: '1234' });
  });
  it('refuses an unknown user or group, root, and a number without a group', () => {
    expect(() => resolveRunAs('nobody-here', { read })).toThrow(/not in \/etc\/passwd/);
    expect(() => resolveRunAs('svc:nogroup', { read })).toThrow(/not in \/etc\/group/);
    expect(() => resolveRunAs('root', { read })).toThrow(/not root/);
    expect(() => resolveRunAs('svc:0', { read })).toThrow(/not root/);
    expect(() => resolveRunAs('1234', { read })).toThrow(/user:group/);
    expect(() => resolveRunAs('', { read })).toThrow(/needs a user/);
  });
});

describe.skipIf(process.platform === 'win32')('supervisor with runAs', () => {
  const live = [];
  afterEach(async () => { while (live.length) await live.pop().shutdown(); });
  const tmp = mkdtempSync(path.join(tmpdir(), 'runas-'));
  const app = path.join(tmp, 'app.js');
  writeFileSync(app, 'setInterval(()=>{},1000);');
  const make = (o) => {
    const seen = [];
    // the fake start drops uid/gid so that the test needs no root, and keeps what was asked for
    const spawn = (cmd, args, opts) => { seen.push(opts); const { uid, gid, ...rest } = opts; return nodeSpawn(cmd, args, rest); };
    const dir = path.join(mkdtempSync(path.join(tmp, 'd-')), 'sup');
    const s = createSupervisor({ command: [process.execPath, app], cwd: tmp, dir, spawn, log: () => {}, startGraceMs: 0, stopTimeoutMs: 400, ...o });
    live.push(s);
    return { s, seen, dir };
  };

  it('starts the application with the given uid and gid and tells it so', async () => {
    const { s, seen } = make({ runAs: { uid: 998, gid: 997, name: 'svc' }, getuid: () => 0 });
    await s.run();
    expect(seen[0].uid).toBe(998);
    expect(seen[0].gid).toBe(997);
    expect(seen[0].env.DAS_RUN_AS).toBe('svc');
  });
  it('lets the folder be passed through but keeps the tokens private', async () => {
    const { s, dir } = make({ runAs: { uid: 998, gid: 997, name: 'svc' }, getuid: () => 0 });
    await s.run();
    expect(statSync(dir).mode & 0o777).toBe(0o711);
    expect(statSync(path.join(dir, 'control.token')).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(dir, 'control.sock')).mode & 0o777).toBe(0o666);
  });
  it('without runAs the folder stays private (700) and the socket 600', async () => {
    const { s, dir } = make({});
    await s.run();
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(dir, 'control.sock')).mode & 0o777).toBe(0o600);
  });
  it('does not start under another account unless the supervisor is root', async () => {
    const { s } = make({ runAs: { uid: 998, gid: 997 }, getuid: () => 1000 });
    await expect(s.run()).rejects.toThrow(/runs as root/);
  });
  it('without runAs nothing changes: no uid, no DAS_RUN_AS', async () => {
    const { s, seen } = make({});
    await s.run();
    expect(seen[0].uid).toBeUndefined();
    expect(seen[0].env.DAS_RUN_AS).toBeUndefined();
  });
});

describe('doctor with a separate account', () => {
  const env = { DAS_SUPERVISOR_DIR: '/d', DAS_RUN_AS: 'svc' };
  const mode = { '/d': 0o40711, '/d/control.token': 0o100600, '/d/web.token': 0o100600 };
  it('accepts a folder that is passable (711) but not one that is readable by others', () => {
    expect(supervisorFilesCheck({ env, platform: 'linux', stat: (f) => ({ mode: mode[f] }) }).status).toBe('ok');
    expect(supervisorFilesCheck({ env, platform: 'linux', stat: (f) => ({ mode: f === '/d' ? 0o40755 : mode[f] }) }).status).toBe('fail');
    expect(supervisorFilesCheck({ env, platform: 'linux', stat: (f) => ({ mode: f === '/d/control.token' ? 0o100644 : mode[f] }) }).status).toBe('fail');
  });
  it('without a separate account 711 is still too open', () => {
    expect(supervisorFilesCheck({ env: { DAS_SUPERVISOR_DIR: '/d' }, platform: 'linux', stat: (f) => ({ mode: mode[f] }) }).status).toBe('fail');
  });
});
