import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { runHook, validateHook, BackupHookError } from '../src/scheduler/backup-hooks.js';
import { createBackupJob } from '../src/scheduler/backup-job.js';
import { ApplicationConfigSchema } from '../src/config/schema.js';
import { createSqliteAdapter } from '../src/database/index.js';

const node = (code) => ({ command: process.execPath, args: ['-e', code] });

describe('runHook', () => {
  it('runs a program without a shell and passes the extra environment', async () => {
    const r = await runHook(node('process.stdout.write(process.env.DAS_X + ";" + process.argv.length)'), { env: { DAS_X: 'hi' } });
    expect(r.output).toBe('hi;1');
  });
  it('rejects on a non-zero exit, a timeout and a missing program, with a code', async () => {
    await expect(runHook(node('console.error("boom"); process.exit(3)'))).rejects.toMatchObject({ code: 'HOOK_FAILED', message: expect.stringContaining('exit code 3') });
    await expect(runHook({ ...node('setTimeout(()=>{}, 20000)'), timeoutSec: 1 })).rejects.toMatchObject({ code: 'HOOK_TIMEOUT' });
    await expect(runHook({ command: path.join(os.tmpdir(), 'no-such-program-xyz') })).rejects.toBeInstanceOf(BackupHookError);
  });
  it('validates the shape', () => {
    for (const bad of [null, {}, { command: '' }, { command: 'x', args: 'a' }, { command: 'x', timeoutSec: 0 }]) expect(() => validateHook(bad)).toThrow(BackupHookError);
  });
});

describe('backup job hooks', () => {
  const setup = () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hooks-'));
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE t (id INTEGER)');
    return { dir, db, marker: path.join(dir, 'marker.txt'), dest: [{ id: 'l', type: 'local', path: path.join(dir, 'out') }] };
  };
  it('a failing before-hook cancels the backup: nothing is written', async () => {
    const { dir, db, dest } = setup();
    const run = createBackupJob({ db, destinations: dest, retentionDays: 5, hooks: { before: node('process.exit(1)') } });
    await expect(run()).rejects.toMatchObject({ code: 'HOOK_FAILED' });
    expect(existsSync(path.join(dir, 'out'))).toBe(false);
  });
  it('the after-hook gets the outcome and runs also when the backup failed', async () => {
    const { dir, db, marker, dest } = setup();
    const after = node(`require('node:fs').appendFileSync(${JSON.stringify(marker)}, process.env.DAS_BACKUP_OK + ',')`);
    await createBackupJob({ db, destinations: dest, retentionDays: 5, hooks: { after } })();
    const bad = createBackupJob({ db, destinations: [{ id: 'x', type: 'unknown' }], retentionDays: 5, hooks: { after } });
    await expect(bad()).rejects.toThrow(/Backup failed/);
    expect(readFileSync(marker, 'utf8')).toBe('1,0,');
    expect(readdirSync(path.join(dir, 'out')).length).toBeGreaterThan(0);
  });
  it('a malformed hook fails when the job is built, and in the configuration', () => {
    const { db, dest } = setup();
    expect(() => createBackupJob({ db, destinations: dest, retentionDays: 5, hooks: { before: { command: '' } } })).toThrow(BackupHookError);
    const r = ApplicationConfigSchema.safeParse({ appName: 'x', backup: { hooks: { before: { command: '' } } } });
    expect(r.success).toBe(false);
  });
});
