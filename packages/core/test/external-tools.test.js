import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { externalToolChecks } from '../src/health/checks/external.js';
import { localizeMessage, localizeName } from '../src/health/localize.js';
import { MediaProbeError } from '../src/media/probe.js';
import { createRemoteTarget } from '../src/scheduler/backup-remote.js';
import { createDatabase } from '../src/database/factory.js';

const by = (r, n) => r.find((c) => c.name === n);

describe('external tools: every message says where to get the tool', () => {
  it('ffprobe error names the download page', () => {
    expect(new MediaProbeError('FFPROBE_MISSING').message).toContain('https://ffmpeg.org/download.html');
    expect(new MediaProbeError('FFPROBE_MISSING').code).toBe('FFPROBE_MISSING');
  });
  it('rclone error names the install page and the repository', async () => {
    const t = createRemoteTarget({ id: 'r', type: 'rclone', config: { remote: 'x:', binary: '/nonexistent/rclone' } });
    await expect(t.preflight()).rejects.toThrow(/https:\/\/rclone\.org\/install\/.*https:\/\/github\.com\/rclone\/rclone/);
  });
  it('postgres error names the server download page', async () => {
    await expect(createDatabase({ driver: 'postgres', url: 'env:U' }, { env: { U: 'postgres://x' }, importDriver: () => Promise.reject(new Error('nope')) })).rejects.toThrow(/postgresql\.org\/download/);
  });
});

describe('externalToolChecks', () => {
  const cfg = { storage: { targets: [{ id: 'g', type: 'rclone', config: { remote: 'gd:x' } }] }, media: { enabled: true, ffprobePath: '/opt/ffprobe' }, database: { driver: 'postgres' } };
  it('warns with links when programs and packages are missing', async () => {
    const r = await externalToolChecks({ appConfig: cfg, run: async () => null, ffprobeAvailable: async () => false, resolvePackage: () => false });
    expect(by(r, 'Program: rclone').message).toContain('https://rclone.org/install/');
    expect(by(r, 'Program: ffprobe').message).toContain('https://ffmpeg.org/download.html');
    expect(by(r, 'Package: PostgreSQL driver').status).toBe('fail');
    for (const c of r) { expect(localizeMessage(c.message, 'ru'), c.name).toMatch(/[а-я]/i); expect(localizeName(c.name, 'ru'), c.name).toMatch(/[а-я]/i); }
  });
  it('is quiet and ok when everything is there, and silent for features that are off', async () => {
    const r = await externalToolChecks({ appConfig: cfg, run: async () => 'rclone v1.7', ffprobeAvailable: async () => true, resolvePackage: () => true });
    expect(r.every((c) => c.status === 'ok')).toBe(true);
    expect(await externalToolChecks({ appConfig: {} })).toEqual([]);
  });
  it('media on without a path says files are not examined', async () => {
    const r = await externalToolChecks({ appConfig: { media: { enabled: true } } });
    expect(by(r, 'Program: ffprobe').message).toContain('without being examined');
    expect(localizeMessage(by(r, 'Program: ffprobe').message, 'ru')).toMatch(/без проверки/);
  });
});

describe('the guide lists the external tools', () => {
  const guide = readFileSync(path.join(import.meta.dirname, '../../../docs/guide/12-dependencies.md'), 'utf8');
  it.each(['rclone', 'ffprobe', 'PostgreSQL', 'https://rclone.org/install/', 'https://ffmpeg.org/download.html', 'https://www.postgresql.org/download/'])('mentions %s', (w) => expect(guide).toContain(w));
});
