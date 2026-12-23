#!/usr/bin/env node
// Dead code and duplicates (idea: Aquilum's health checks), without a new dependency.
//   node scripts/code-hygiene.mjs            list the findings
//   node scripts/code-hygiene.mjs --check    fail if a number grew past the baseline (used by the test)
//   node scripts/code-hygiene.mjs --update   lower the baseline (never raise it without a reason)
//
// 1. Orphan exports: a name exported from a file that is not a barrel (index.js), which no other file of packages, examples,
//    templates or scripts mentions, and which no barrel re-exports. Mentions in the file itself do not count.
// 2. Duplicated code: runs of DUP_LINES consecutive meaningful lines that appear in more than one place in packages/*/src.
// Both are heuristics for a ceiling that may only fall; a finding is a question, not a verdict.
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(root, 'scripts', 'code-hygiene-baseline.json');
export const DUP_LINES = 12;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(m?js|cjs)$/.test(name)) out.push(p);
  }
  return out;
}
const rel = (f) => path.relative(root, f).split(path.sep).join('/');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

export function analyze() {
  const packages = readdirSync(path.join(root, 'packages')).filter((n) => statSync(path.join(root, 'packages', n)).isDirectory());
  const srcFiles = packages.flatMap((p) => walk(path.join(root, 'packages', p, 'src')));
  const allFiles = [...packages.flatMap((p) => walk(path.join(root, 'packages', p))), ...walk(path.join(root, 'examples')), ...walk(path.join(root, 'templates')), ...walk(path.join(root, 'scripts')), ...walk(path.join(root, 'fuzz'))];
  const texts = new Map(allFiles.map((f) => [f, stripComments(readFileSync(f, 'utf8'))]));

  // --- orphan exports
  const barrelText = [...texts].filter(([f]) => path.basename(f) === 'index.js' && srcFiles.includes(f)).map(([, t]) => t).join('\n');
  const orphans = [];
  for (const f of srcFiles) {
    if (path.basename(f) === 'index.js') continue;
    const text = texts.get(f);
    const names = new Set();
    for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop(); if (n) names.add(n); }
    for (const name of names) {
      const re = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`);
      if (re.test(barrelText)) continue;
      let used = false;
      for (const [g, t] of texts) { if (g !== f && re.test(t)) { used = true; break; } }
      if (!used) orphans.push(`${rel(f)}: ${name}`);
    }
  }

  // --- duplicated runs
  const seen = new Map(); // run hash -> first place
  const dupLines = new Set(); // "file:line" of every line inside a repeated run
  for (const f of srcFiles) {
    const lines = readFileSync(f, 'utf8').split('\n').map((l, i) => ({ n: i + 1, t: l.trim() })).filter((l) => l.t.length > 12 && !/^(\/\/|\*|\/\*|import\s|export\s+\{|\}|\)|\];?$)/.test(l.t));
    for (let i = 0; i + DUP_LINES <= lines.length; i += 1) {
      const key = lines.slice(i, i + DUP_LINES).map((l) => l.t).join('\n');
      const first = seen.get(key);
      if (!first) { seen.set(key, `${rel(f)}:${lines[i].n}`); continue; }
      if (first === `${rel(f)}:${lines[i].n}`) continue;
      for (let k = i; k < i + DUP_LINES; k += 1) dupLines.add(`${rel(f)}:${lines[k].n}`);
    }
  }
  const dupByFile = {};
  for (const l of dupLines) { const f = l.slice(0, l.lastIndexOf(':')); dupByFile[f] = (dupByFile[f] ?? 0) + 1; }
  return { orphans: orphans.sort(), duplicatedLines: dupLines.size, dupByFile };
}

export function readBaseline() {
  return JSON.parse(readFileSync(BASELINE, 'utf8'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const r = analyze();
  const arg = process.argv[2];
  if (arg === '--update') {
    writeFileSync(BASELINE, `${JSON.stringify({ orphanExports: r.orphans.length, duplicatedLines: r.duplicatedLines }, null, 2)}\n`);
    console.log(`baseline: orphan exports ${r.orphans.length}, duplicated lines ${r.duplicatedLines}`);
  } else if (arg === '--check') {
    const b = readBaseline();
    const bad = [];
    if (r.orphans.length > b.orphanExports) bad.push(`orphan exports ${r.orphans.length} > baseline ${b.orphanExports}`);
    if (r.duplicatedLines > b.duplicatedLines) bad.push(`duplicated lines ${r.duplicatedLines} > baseline ${b.duplicatedLines}`);
    if (bad.length) { console.error(`code-hygiene: ${bad.join('; ')}`); process.exit(1); }
    console.log(`code-hygiene: ok (orphan exports ${r.orphans.length}/${b.orphanExports}, duplicated lines ${r.duplicatedLines}/${b.duplicatedLines})`);
  } else {
    console.log(`Orphan exports (${r.orphans.length}):`);
    for (const o of r.orphans) console.log(`  ${o}`);
    const top = Object.entries(r.dupByFile).sort((a, b) => b[1] - a[1]).slice(0, 20);
    console.log(`\nDuplicated lines: ${r.duplicatedLines}; most in:`);
    for (const [f, n] of top) console.log(`  ${n}  ${f}`);
  }
}
