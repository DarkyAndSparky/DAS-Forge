import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { placementChecks } from '../src/health/checks/placement.js';
import { localizeMessage, localizeName } from '../src/health/localize.js';

const base = (extra = {}) => ({
  backup: { enabled: true, targets: ['l'], ...extra.backup },
  storage: { targets: [{ id: 'l', type: 'local', path: '/data/backups' }, { id: 's', type: 'sftp', config: { host: 'b.example', username: 'u', privateKey: 'env:K' } }, ...(extra.targets ?? [])] },
  audit: { archiveDir: '/data/audit', offsite: { enabled: false, targets: [], ...extra.offsite } },
  logging: { sinks: extra.sinks ?? [] },
});
const by = (r, n) => r.find((c) => c.name === n);
const dbWith = (id, ok, err = null) => {
  const d = new DatabaseSync(':memory:');
  d.exec('CREATE TABLE audit_offsite_state (target_id TEXT, last_ok_at TEXT, last_error TEXT)');
  d.prepare('INSERT INTO audit_offsite_state VALUES (?,?,?)').run(id, ok, err);
  return { get: (q, p = []) => d.prepare(q).get(...p) };
};

describe('placementChecks', () => {
  it('warns when everything stays on this host', async () => {
    const r = await placementChecks({ appConfig: base(), env: {} });
    expect(by(r, 'Backup on another host').status).toBe('warn');
    expect(by(r, 'Logs off the host').status).toBe('warn');
    expect(by(r, 'Audit journal off the host').status).toBe('warn');
  });
  it('is fine with remote copy, remote sink and a recent send', async () => {
    const cfg = base({ backup: { targets: ['l', 's'] }, offsite: { enabled: true, targets: ['s'] }, sinks: [{ type: 'syslog', host: 'log.example' }] });
    const now = Date.parse('2026-11-29T00:00:00Z');
    const r = await placementChecks({ appConfig: cfg, env: { DAS_BACKUP_KEY_FILE: '/etc/das/key' }, db: dbWith('s', '2026-11-28T00:00:00Z'), now: () => now });
    for (const n of ['Backup on another host', 'Logs off the host', 'Audit send: s', 'Backup key location']) expect(by(r, n).status).toBe('ok');
  });
  it('warns on an old or missing send and shows the error', async () => {
    const cfg = base({ offsite: { enabled: true, targets: ['s'] } });
    const now = Date.parse('2026-11-29T00:00:00Z');
    const old = await placementChecks({ appConfig: cfg, db: dbWith('s', '2026-11-10T00:00:00Z', 'timeout'), now: () => now, env: {} });
    expect(by(old, 'Audit send: s').status).toBe('warn');
    expect(by(old, 'Audit send: s').message).toContain('19 days');
    const none = await placementChecks({ appConfig: cfg, db: null, now: () => now, env: {} });
    expect(by(none, 'Audit send: s').message).toContain('nothing has been sent');
  });
  it('fails when the key file lies in the backup folder', async () => {
    const r = await placementChecks({ appConfig: base(), env: { DAS_BACKUP_KEY_FILE: '/data/backups/key.txt' } });
    expect(by(r, 'Backup key location').status).toBe('fail');
  });
  it('warns without a key when copies leave the host, and reports registry issues', async () => {
    const r = await placementChecks({ appConfig: base({ backup: { targets: ['s', 'nope'] } }), env: {} });
    expect(by(r, 'Backup key location').status).toBe('warn');
    expect(by(r, 'Storage settings').message).toContain('nope');
  });
  it('warns about a log file that is never rotated', async () => {
    const r = await placementChecks({ appConfig: base({ sinks: [{ type: 'file', path: '/var/log/das/access.log', maxBytes: 0, keep: 5 }, { type: 'file', path: '/var/log/das/app.log', maxBytes: 52428800, keep: 5 }] }), env: {} });
    expect(by(r, 'Log file size: /var/log/das/access.log').status).toBe('warn');
    expect(by(r, 'Log file size: /var/log/das/app.log').status).toBe('ok');
    for (const c of r.filter((x) => x.name.startsWith('Log file'))) { expect(localizeMessage(c.message, 'ru')).toMatch(/[а-я]/i); expect(localizeName(c.name, 'ru')).toMatch(/[а-я]/i); }
  });
  it('is translated into Russian', async () => {
    const r = await placementChecks({ appConfig: base(), env: {} });
    for (const c of r) { expect(localizeMessage(c.message, 'ru'), c.name).toMatch(/[а-я]/i); }
  });
});
