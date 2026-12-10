#!/usr/bin/env node
// Versions of the desktop/mobile client (templates/client: Tauri + Rust) under control.
//
//   node scripts/check-client-deps.mjs            -> the table "what we ask for / what is the newest" (needs the internet: crates.io, npm)
//   node scripts/check-client-deps.mjs --strict   -> exit code 1 when a package is a major version behind, or the set does not fit together
//   node scripts/check-client-deps.mjs --offline  -> only the rules that need no internet (what `release-check` runs)
//
// The rules: every Rust package asks for major.minor at least (a bare "2" leaves the build to chance), the Tauri crate, tauri-build and the
// Tauri CLI (npm) stand on the same major and minor (Tauri warns about a mismatch and some builds fail), and each package is named once.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'das-forge-client-deps-check (https://github.com/DarkyAndSparky/DAS-Forge)';

/** The packages listed in a Cargo.toml: `[{ name, req, section }]` (the same crate in several target sections is listed per section). */
export function parseCargoDeps(text) {
  const out = [];
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    const head = /^\[(.+)\]$/.exec(line);
    if (head) { section = head[1]; continue; }
    if (!/(^|\.)(dependencies|build-dependencies|dev-dependencies)$/.test(section)) continue;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{[^}]*?version\s*=\s*"([^"]+)")/.exec(line);
    if (m) out.push({ name: m[1], req: m[2] ?? m[3], section });
  }
  return out;
}

/** "2.13" / "^2.13.1" / "=3.6.3" -> { major, minor, patch } (missing parts are null). */
export function parseReq(req) {
  const m = /^[\^~=]?\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(req).trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: m[2] == null ? null : Number(m[2]), patch: m[3] == null ? null : Number(m[3]) };
}

/** How far behind is `req` from `latest` ("2.13.0"): 'current', 'minor' (newer features exist) or 'major' (a new major version exists). */
export function behind(req, latest) {
  const r = parseReq(req); const l = parseReq(latest);
  if (!r || !l) return 'unknown';
  if (l.major > r.major) return 'major';
  if (l.major === r.major && (l.minor ?? 0) > (r.minor ?? 0)) return 'minor';
  return 'current';
}

/** The rules that need no internet. Returns a list of sentences; empty = fine. */
export function offlineProblems({ cargo, cliReq }) {
  const problems = [];
  const names = new Map();
  for (const d of cargo) {
    const key = `${d.name}|${d.section}`;
    if (names.has(key)) problems.push(`${d.name} is listed twice in [${d.section}]`);
    names.set(key, d);
    const r = parseReq(d.req);
    if (!r) problems.push(`${d.name}: cannot read the version "${d.req}"`);
    else if (r.minor == null) problems.push(`${d.name} = "${d.req}": give major.minor at least (for example "${r.major}.0"), a bare major leaves the build to chance`);
  }
  const one = (n) => cargo.find((d) => d.name === n);
  const tauri = one('tauri'); const build = one('tauri-build'); const cli = parseReq(cliReq ?? '');
  const t = tauri && parseReq(tauri.req);
  if (t && build) { const b = parseReq(build.req); if (b && b.major !== t.major) problems.push(`tauri-build (${build.req}) and tauri (${tauri.req}) must be the same major version`); }
  if (t && cli && (cli.major !== t.major || (cli.minor != null && t.minor != null && cli.minor !== t.minor))) {
    problems.push(`@tauri-apps/cli "${cliReq}" and the tauri crate "${tauri.req}" must have the same major.minor (the CLI and the library are released together)`);
  }
  if (!tauri) problems.push('the tauri crate is not in Cargo.toml');
  if (!cli) problems.push('@tauri-apps/cli is not in templates/client/package.json (or its version cannot be read)');
  return problems;
}

export function readClient() {
  const cargo = parseCargoDeps(readFileSync(path.join(root, 'templates/client/src-tauri/Cargo.toml'), 'utf8'));
  const pkg = JSON.parse(readFileSync(path.join(root, 'templates/client/package.json'), 'utf8'));
  return { cargo, cliReq: pkg.devDependencies?.['@tauri-apps/cli'] ?? null };
}

async function json(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const { cargo, cliReq } = readClient();
  const problems = offlineProblems({ cargo, cliReq });
  if (args.has('--offline')) {
    for (const p of problems) console.error(`✗ ${p}`);
    if (problems.length === 0) console.log('client versions: ok (offline rules)');
    process.exit(problems.length ? 1 : 0);
  }
  const rows = [];
  for (const d of [...new Map(cargo.map((x) => [x.name, x])).values()]) {
    try { const j = await json(`https://crates.io/api/v1/crates/${d.name}`); rows.push({ kind: 'crate', name: d.name, req: d.req, latest: j.crate.max_stable_version }); }
    catch (e) { rows.push({ kind: 'crate', name: d.name, req: d.req, latest: null, err: String(e.message) }); }
  }
  if (cliReq) {
    try { const j = await json('https://registry.npmjs.org/@tauri-apps/cli/latest'); rows.push({ kind: 'npm', name: '@tauri-apps/cli', req: cliReq, latest: j.version }); }
    catch (e) { rows.push({ kind: 'npm', name: '@tauri-apps/cli', req: cliReq, latest: null, err: String(e.message) }); }
  }
  // a major version we decided to skip on purpose (the reason is in Cargo.toml); shown as 'held', not as a problem
  const HELD = { keyring: 3 };
  const w = Math.max(...rows.map((r) => r.name.length));
  console.log(`${'package'.padEnd(w)}  kind   we ask   newest   state`);
  for (const r of rows) {
    let state = r.latest ? behind(r.req, r.latest) : `no answer (${r.err})`;
    if (state === 'major' && HELD[r.name] === parseReq(r.req)?.major) state = 'held';
    if (state === 'major') problems.push(`${r.name}: a new major version exists (${r.req} -> ${r.latest}); read its migration notes before changing`);
    console.log(`${r.name.padEnd(w)}  ${r.kind.padEnd(5)}  ${String(r.req).padEnd(7)}  ${String(r.latest ?? '?').padEnd(7)}  ${state}`);
  }
  console.log('\n"minor" = newer features/fixes exist inside the same major: raise the number in Cargo.toml / package.json and build once (scripts/tauri-check.ps1).');
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(args.has('--strict') && problems.length ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
