import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { check } from '../../../scripts/check-tracked.mjs';

const hasGit = (() => { try { execFileSync('git', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

function repo(files, { git = false, ignore = '' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'das-ct-'));
  for (const [f, text] of Object.entries(files)) { mkdirSync(join(root, f, '..'), { recursive: true }); writeFileSync(join(root, f), text); }
  if (ignore) writeFileSync(join(root, '.gitignore'), ignore);
  if (git) execFileSync('git', ['init', '-q'], { cwd: root });
  return root;
}

describe('scripts/check-tracked.mjs', () => {
  it.skipIf(!hasGit)('a source file that .gitignore swallows is found (the logs/ incident); other ignored files are not', () => {
    const root = repo({ 'packages/x/src/logs/a.js': 'export const a = 1;', 'packages/x/src/ok.js': '', 'packages/x/data/x.db': '' }, { git: true, ignore: 'logs/\n*.db\n' });
    const r = check(root);
    expect(r.gitChecked).toBe(true);
    expect(r.ignored).toEqual(['packages/x/src/logs/a.js']);
  });
  it('without .git only the import check runs', () => {
    expect(check(repo({ 'packages/x/src/a.js': '' })).gitChecked).toBe(false);
  });
});
