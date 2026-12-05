import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { planHostMove, verifyHostMove } from '../src/cli/commands/migrate-host.js';

const cfg = (extra = {}) => ({ auth: { sessionSecret: 'x'.repeat(20) }, database: { file: 'data/app.db' }, email: { baseUrl: 'https://app.example.org' }, ...extra });

describe('migrate-host', () => {
  it('plan names secrets without printing values', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mh-'));
    const { items } = planHostMove({ appConfig: cfg({ backup: { encryptionKey: 'k'.repeat(20) } }), rootDir: root, mounts: '' });
    const text = JSON.stringify(items);
    expect(text).toContain('DAS_SESSION_SECRET');
    expect(text).not.toContain('xxxxxxxx');
    expect(text).not.toContain('kkkkkkkk');
  });
  it('plan fails without a session secret and warns about IP site address', () => {
    const { items } = planHostMove({ appConfig: { database: {}, email: { baseUrl: 'http://10.0.0.5' } }, rootDir: tmpdir(), mounts: '' });
    expect(items.some((i) => i.status === 'fail')).toBe(true);
    expect(items.some((i) => i.name === 'Site address' && i.status === 'warn')).toBe(true);
  });
  it('verify checks database and name resolution', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'mh-'));
    let r = await verifyHostMove({ appConfig: cfg(), rootDir: root, mounts: '', resolve: async () => ({}) });
    expect(r.items.find((i) => i.name === 'Data').status).toBe('fail');
    mkdirSync(path.join(root, 'data')); writeFileSync(path.join(root, 'data/app.db'), 'x');
    r = await verifyHostMove({ appConfig: cfg(), rootDir: root, mounts: '', resolve: async () => { throw new Error('nx'); } });
    expect(r.items.find((i) => i.name === 'Data').status).toBe('ok');
    expect(r.items.find((i) => i.name === 'Site name').status).toBe('warn');
  });
});
