import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Checks of the source itself (idea: Aquilum's "health" tests, which fail the build on unused dependencies, shared mechanisms
 * used outside their gateway, and silenced warnings). They read the files, run nothing, and need no database.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.m?js$/.test(name)) out.push(p);
  }
  return out;
}

const packages = readdirSync(path.join(root, 'packages')).filter((n) => statSync(path.join(root, 'packages', n)).isDirectory());
const sources = packages.flatMap((p) => {
  try { return walk(path.join(root, 'packages', p, 'src')).map((f) => ({ pkg: p, file: path.relative(root, f).split(path.sep).join('/'), text: readFileSync(f, 'utf8') })); } catch { return []; }
});

/** The code without comments and without `//` inside strings being mistaken for comments (good enough for a word search). */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const where = (re) => sources.filter((s) => re.test(code(s.text))).map((s) => s.file).sort();

describe('shared mechanisms have a few gateways', () => {
  // Adding a file here is a decision: say in the comment why it may do it. A new file that does it without being listed fails.
  it('child processes are started only where listed', () => {
    expect(where(/from 'node:child_process'|from 'child_process'|require\('(node:)?child_process'\)/)).toEqual([
      'packages/auth-esign/src/openssl-cms.js', // OpenSSL for CMS/CAdES
      'packages/core/src/config/dpapi.js', // Windows DPAPI through the system's PowerShell: the secret on the standard input, fixed arguments
      'packages/core/src/health/checks/external.js', // doctor: version of external tools
      'packages/core/src/health/checks/supervisor.js', // doctor: service manager
      'packages/core/src/media/probe.js', // ffprobe
      'packages/core/src/ops/supervisor.js', // the supervisor itself
      'packages/core/src/scheduler/backup-cloud.js', // rclone
      'packages/core/src/scheduler/backup-hooks.js', // backup.hooks: the administrator's own before/after commands, without a shell
      'packages/db-mariadb/src/index.js', // mariadb-dump / mariadb client
      'packages/db-postgres/src/index.js', // pg_dump / pg_restore
    ]);
  });

  it('the SQLite engine (DatabaseSync) is opened only by the adapter and the backup code', () => {
    expect(where(/\bDatabaseSync\b/)).toEqual([
      'packages/core/src/database/snapshot-worker.js',
      'packages/core/src/database/sqlite-adapter.js',
      'packages/core/src/scheduler/backup-job.js',
      'packages/core/src/scheduler/backup-ops.js',
    ]);
  });

  it('plain http/https clients are imported only by the safe fetch, the server, the supervisor and the S3/WebDAV backup targets', () => {
    expect(where(/from 'node:https?'|from 'https?'/)).toEqual([
      'packages/core/src/http/safe-fetch.js',
      'packages/core/src/http/server.js',
      'packages/core/src/ops/supervisor.js',
      'packages/core/src/scheduler/backup-cloud.js',
    ]);
  });

  it('process.exit is called only by the command line and the bootstrap', () => {
    expect(where(/process\.exit\(/)).toEqual([
      'packages/core/src/cli/commands/supervisor.js',
      'packages/core/src/http/bootstrap.js',
    ]);
  });
});

describe('warnings are not silenced', () => {
  // Ratchet: the number may fall, never grow. Every directive carries its reason on the same or the line above.
  const BASELINE = 27;
  it('the number of eslint-disable directives in the sources does not grow', () => {
    const n = sources.reduce((sum, s) => sum + (s.text.match(/eslint-disable/g) ?? []).length, 0);
    expect(n, `eslint-disable directives: ${n} (baseline ${BASELINE}). Fix the cause, or if it is truly needed raise the baseline in this test and say why in the commit.`).toBeLessThanOrEqual(BASELINE);
  });

  it('no @ts-nocheck, and no unexplained @ts-ignore', () => {
    const bad = sources.filter((s) => /@ts-nocheck/.test(s.text) || /@ts-ignore(?![^\n]{12,})/.test(s.text)).map((s) => s.file);
    expect(bad).toEqual([]);
  });

  it('no debugger statements and no leftover markers of unfinished work', () => {
    const bad = sources.filter((s) => /^\s*debugger\s*;?\s*$/m.test(s.text) || /\b(FIXME|XXX)\b/.test(s.text)).map((s) => s.file);
    expect(bad).toEqual([]);
  });
});

describe('every declared dependency is used', () => {
  for (const pkg of packages) {
    it(`${pkg}: each "dependencies" entry appears in its sources`, () => {
      const json = JSON.parse(readFileSync(path.join(root, 'packages', pkg, 'package.json'), 'utf8'));
      const text = sources.filter((s) => s.pkg === pkg).map((s) => s.text).join('\n');
      const names = Object.keys(json.dependencies ?? {});
      const unused = names.filter((n) => !text.includes(`'${n}'`) && !text.includes(`'${n}/`) && !text.includes(`"${n}"`) && !text.includes(`"${n}/`));
      expect(unused, `declared but never imported: ${unused.join(', ')}. Remove it, or if only tests use it, move it to devDependencies.`).toEqual([]);
    });
  }
});
