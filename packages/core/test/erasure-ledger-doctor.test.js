import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { erasureLedgerChecks } from '../src/health/checks/erasure-ledger.js';

describe('doctor: erasure ledger', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ld-'));
  it('ok when writable and outside backups', () => {
    const b = path.join(dir, 'backups'); mkdirSync(b);
    expect(erasureLedgerChecks({ ledgerFile: path.join(dir, '.erasures.jsonl'), backupDirs: [b] })[0].status).toBe('ok');
  });
  it('warns when inside a backup folder', () => {
    expect(erasureLedgerChecks({ ledgerFile: path.join(dir, '.erasures.jsonl'), backupDirs: [dir] })[0].status).toBe('warn');
  });
  it('fails when the folder does not exist / is not writable', () => {
    expect(erasureLedgerChecks({ ledgerFile: path.join(dir, 'nope', 'x.jsonl') })[0].status).toBe('fail');
  });
  it('in-memory database: nothing to check', () => {
    expect(erasureLedgerChecks({ ledgerFile: null })[0].status).toBe('ok');
  });
});
