import { describe, it, expect } from 'vitest';
import { clusterChecks, mountTypeOf } from '../src/health/checks/cluster.js';

const by = (r, n) => r.find((c) => c.name === n);
const mounts = ['/dev/sda1 / ext4 rw 0 0', 'srv:/share /mnt/share nfs4 rw 0 0', '/dev/sdb1 /mnt/share/local-copy ext4 rw 0 0'].join('\n');

describe('cluster checks (C2)', () => {
  it('finds the mount that holds a file (the longest mount point wins)', () => {
    expect(mountTypeOf('/mnt/share/app/data.db', mounts)).toBe('nfs4');
    expect(mountTypeOf('/mnt/share/local-copy/x.db', mounts)).toBe('ext4');
    expect(mountTypeOf('/srv/x.db', mounts)).toBe('ext4');
  });
  it('fails for the built-in database on a network drive, passes on a local disk, skips PostgreSQL', () => {
    const cfg = (file) => ({ database: { driver: 'node:sqlite', file } });
    expect(by(clusterChecks({ appConfig: cfg('/mnt/share/app/data.db'), mounts, platform: 'linux' }), 'Database on a network drive').status).toBe('fail');
    expect(by(clusterChecks({ appConfig: cfg('/srv/app.db'), mounts, platform: 'linux' }), 'Database on a network drive').status).toBe('ok');
    expect(by(clusterChecks({ appConfig: cfg('\\\\nas\\share\\app.db'), platform: 'win32' }), 'Database on a network drive').status).toBe('fail');
    expect(by(clusterChecks({ appConfig: { database: { driver: 'postgres' } }, mounts }), 'Database on a network drive')).toBeUndefined();
    expect(by(clusterChecks({ appConfig: { database: { driver: 'postgres' } }, mounts }), 'Uploads on PostgreSQL').status).toBe('warn');
    expect(by(clusterChecks({ appConfig: { database: { driver: 'postgres' }, uploads: { target: 'nas' } }, mounts }), 'Uploads on PostgreSQL').status).toBe('ok');
  });
  it('warns about self-signed certificates with PostgreSQL (each node would issue its own)', () => {
    const cfg = (mode) => ({ database: { driver: 'postgres' }, uploads: { target: 'nas' }, server: { https: { mode } } });
    expect(by(clusterChecks({ appConfig: cfg('self-signed') }), 'TLS on cluster nodes').status).toBe('warn');
    expect(by(clusterChecks({ appConfig: cfg('reverse-proxy') }), 'TLS on cluster nodes')).toBeUndefined();
    expect(by(clusterChecks({ appConfig: cfg('standalone') }), 'TLS on cluster nodes')).toBeUndefined();
  });
  it('warns about a split role on the built-in database only', () => {
    const r = clusterChecks({ appConfig: { server: { role: 'worker' }, database: { driver: 'node:sqlite', file: '/srv/a.db' } }, mounts, platform: 'linux' });
    expect(by(r, 'Role on the built-in database').status).toBe('warn');
    expect(by(clusterChecks({ appConfig: { database: { file: '/srv/a.db' } }, mounts, platform: 'linux' }), 'Role on the built-in database')).toBeUndefined();
  });
});
