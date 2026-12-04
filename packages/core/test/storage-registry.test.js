import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildStorageRegistry, applyStorageRegistry } from '../src/storage/registry.js';
import { StorageConfigSchema, ApplicationConfigSchema } from '../src/config/schema.js';

const sftp = (id, over = {}) => ({ id, type: 'sftp', config: { host: 'nas.lan', username: 'bk', hostKeySha256: `SHA256:${Buffer.alloc(32, 1).toString('base64')}`, remotePath: '/bk', password: 'env:P', ...over } });
const cfg = (o = {}) => ({ backup: { enabled: true, targets: [] }, storage: { targets: [] }, audit: { offsite: { enabled: false, targets: [] }, archiveDir: '' }, logging: { sinks: [] }, ...o });

describe('storage registry', () => {
  it('reads the places, the streams that use them, the audit archive and the log sinks into one picture', () => {
    const r = buildStorageRegistry(cfg({
      storage: { targets: [sftp('nas'), { id: 'usb', type: 'local', path: '/mnt/usb' }] },
      backup: { enabled: true, targets: ['nas', 'usb'] },
      audit: { archiveDir: '/var/audit', offsite: { enabled: true, targets: ['nas'] } },
      logging: { sinks: [{ type: 'file', path: '/var/log/app.log' }, { type: 'syslog', host: 'log.lan', protocol: 'tls' }] },
    }));
    expect(r.targets.map((t) => [t.id, t.remote, t.usedBy])).toEqual([['nas', true, ['backup', 'audit-offsite']], ['usb', false, ['backup']]]);
    const flow = Object.fromEntries(r.flows.map((f) => [f.stream, f]));
    expect(flow.backup).toMatchObject({ places: ['nas', 'usb'], offHost: true });
    expect(flow['audit-offsite']).toMatchObject({ places: ['nas'], offHost: true });
    expect(flow['audit-archive']).toMatchObject({ places: ['/var/audit'], offHost: false });
    expect(flow.logs.offHost).toBe(true);
    expect(r.issues).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/env:P/); // no secret in the picture (the full description is internal)
  });

  it('a backup that only stays on this host is visible as such', () => {
    const r = buildStorageRegistry(cfg({ storage: { targets: [{ id: 'usb', type: 'local', path: '/mnt/usb' }] }, backup: { enabled: true, targets: ['usb'] } }));
    expect(r.flows.find((f) => f.stream === 'backup').offHost).toBe(false);
  });

  it('reports an unknown id, a repeated id, and a local folder named as another host', () => {
    const r = buildStorageRegistry(cfg({
      storage: { targets: [sftp('x'), sftp('x'), { id: 'loc', type: 'local', path: '/a' }] },
      backup: { enabled: true, targets: ['ghost'] },
      audit: { offsite: { enabled: true, targets: ['nope', 'loc'] } },
    }));
    const text = r.issues.join('\n');
    expect(text).toMatch(/"x" is used twice/);
    expect(text).toMatch(/backup.targets: no place "ghost"/);
    expect(text).toMatch(/audit.offsite.targets: no place "nope"/);
    expect(text).toMatch(/"loc" is a local folder/);
  });

  it('applyStorageRegistry resolves paths and derives backup.destinations from backup.targets; repeatable', () => {
    const c = cfg({ storage: { targets: [{ id: 'usb', type: 'local', path: 'data/usb' }, { id: 'other', type: 'local', path: 'x' }] }, backup: { enabled: true, targets: ['usb'] } });
    const r1 = applyStorageRegistry(c, '/srv/app');
    expect(c.backup.destinations.map((d) => [d.id, d.path])).toEqual([['usb', path.resolve('/srv/app', 'data/usb')]]);
    const r2 = applyStorageRegistry(c, '/srv/app');
    expect(c.backup.destinations.length).toBe(1);
    expect(r2.issues).toEqual([]);
    expect(r1.targets.length).toBe(2);
  });
});

describe('storage.targets in the configuration', () => {
  it('is validated like a backup destination and refuses a repeated id', () => {
    expect(StorageConfigSchema.safeParse({ targets: [{ id: 'a', type: 'local', path: '/x' }, { id: 'a', type: 'local', path: '/y' }] }).success).toBe(false);
    expect(StorageConfigSchema.safeParse({ targets: [{ id: 'a', type: 's3' }] }).success).toBe(false);
    expect(StorageConfigSchema.safeParse({ targets: [{ id: 'a', type: 'local', path: '/x' }] }).success).toBe(true);
  });
  it('is part of the application configuration with an empty default, and backup.destinations is gone', () => {
    expect(ApplicationConfigSchema.shape.storage).toBeDefined();
    expect(ApplicationConfigSchema.shape.backup.parse({}).targets).toEqual([]);
    expect(() => ApplicationConfigSchema.shape.backup.parse({ destinations: [] })).toThrow();
  });
});
