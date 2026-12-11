#!/usr/bin/env node
/**
 * Are all the source files the build needs really in the repository?
 *
 * The incident this guards against: a `.gitignore` rule (`logs/`) also matched the source folder `packages/core/src/logs/`, the files were
 * on the author's disk but never reached Git, and a clean clone failed with TS2307 "cannot find module".
 *
 * In a Git checkout, no source file (js, mjs, json, md, html, css, ps1, ...) in the source folders may be IGNORED by Git while present on disk.
 * (Missing relative imports are caught by `packages/core/test/imports-resolve.test.js`; this script covers the Git side.)
 *
 * `node scripts/check-tracked.mjs`  (exit code 1 on a finding). Run from the repository root, also before every delivery.
 */
import { readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SOURCE_EXT = /\.(?:js|mjs|cjs|json|md|html|css|ps1|sh|toml|yml|yaml|svg|txt)$/i;
const SKIP_DIR = new Set(['node_modules', '.git', 'coverage', 'target', 'test-results', 'playwright-report', 'dist']);

/** Every file below `dir` (relative paths with `/`), without the skipped folders. */
export function walk(root, dir = root, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(root, p, out); else out.push(relative(root, p).split(sep).join('/'));
  }
  return out;
}

/** @returns {{ignored: string[], gitChecked: boolean}} */
export function check(root) {
  let ignored = []; let gitChecked = false;
  if (existsSync(join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      ignored = out.split('\0').filter(Boolean).filter((f) => !f.split('/').some((p) => SKIP_DIR.has(p)) && /^(packages\/[^/]+\/(src|test)|templates|examples|scripts|docs)\//.test(f) && SOURCE_EXT.test(f)
        && !/\.(?:db|zip)$/i.test(f));
      gitChecked = true;
    } catch { /* git missing: only the import check ran */ }
  }
  return { ignored, gitChecked };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const r = check(root);
  for (const f of r.ignored) console.error(`FAIL  ${f}: ignored by .gitignore but present - it would not reach the repository (fix the rule or add a "!" exception)`);
  if (r.ignored.length) process.exit(1);
  console.log(`check-tracked: ok (${r.gitChecked ? 'no source file is hidden by .gitignore' : 'no .git here, the Git check was skipped'})`);
}
