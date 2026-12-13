#!/usr/bin/env node
/**
 * Keeps the dependency tables of docs/guide/12-dependencies.md in step with the package.json files:
 * the block between <!--deps-table:NAME--> and <!--/deps-table:NAME--> is regenerated, the text around it is hand-written.
 * Run by `npm run docs` (build-docs.mjs); can also be run alone.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPENDENCY_PURPOSE } from '../packages/core/src/admin/dependencies.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
const guide = path.join(root, 'docs/guide/12-dependencies.md');

const cell = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

function coreTable() {
  const pkg = read('packages/core/package.json');
  const meta = pkg.peerDependenciesMeta ?? {};
  const rows = [
    ...Object.entries(pkg.dependencies ?? {}).map(([n, r]) => [n, r, 'dependency']),
    ...Object.entries(pkg.peerDependencies ?? {}).map(([n, r]) => [n, r, meta[n]?.optional ? 'peer, необязательная' : 'peer']),
  ];
  const lines = ['| Пакет | Версия | Тип | Загрузка | Назначение |', '|---|---|---|---|---|'];
  for (const [n, r, kind] of rows) {
    const p = DEPENDENCY_PURPOSE[n];
    lines.push(`| \`${n}\` | \`${r}\` | ${kind} | ${p ? (p.load === 'lazy' ? 'по требованию' : 'всегда') : '?'} | ${cell(p?.ru ?? 'НЕ ОПИСАН')} |`);
  }
  return lines.join('\n');
}

function appTable() {
  const pkg = read('templates/app/package.json');
  const lines = ['| Пакет | Версия |', '|---|---|'];
  for (const [n, r] of Object.entries(pkg.dependencies ?? {})) lines.push(`| \`${n}\` | \`${r}\` |`);
  return lines.join('\n');
}

function devTable() {
  const seen = new Map();
  for (const p of ['package.json', 'packages/core/package.json', 'examples/workshop/package.json', 'templates/app/package.json']) {
    for (const [n, r] of Object.entries(read(p).devDependencies ?? {})) if (!seen.has(n)) seen.set(n, [r, p.replace(/\/?package\.json$/, '') || 'корень']);
  }
  const lines = ['| Пакет | Версия | Где |', '|---|---|---|'];
  for (const [n, [r, where]] of seen) lines.push(`| \`${n}\` | \`${r}\` | ${where} |`);
  return lines.join('\n');
}

function overridesTable() {
  const o = read('package.json').overrides ?? {};
  const lines = ['| Пакет | Версия |', '|---|---|'];
  for (const [n, r] of Object.entries(o)) lines.push(`| \`${n}\` | \`${r}\` |`);
  return lines.join('\n');
}

export function updateDependencyGuide() {
  let text = readFileSync(guide, 'utf8');
  const blocks = { core: coreTable(), app: appTable(), dev: devTable(), overrides: overridesTable() };
  for (const [name, body] of Object.entries(blocks)) {
    const re = new RegExp(`(<!--deps-table:${name}-->)[\\s\\S]*?(<!--/deps-table:${name}-->)`);
    if (!re.test(text)) throw new Error(`docs/guide/12-dependencies.md: marker deps-table:${name} not found`);
    text = text.replace(re, `$1\n${body}\n$2`);
  }
  writeFileSync(guide, text);
}

// ---- README: the "stack" block (badges with logo, name and version, grouped), versions come from package.json / Cargo.toml ----
const PKG_FILES = ['package.json', 'packages/core/package.json', 'packages/db-postgres/package.json', 'packages/db-mariadb/package.json', 'packages/documents-pdf/package.json', 'packages/auth-webauthn/package.json', 'packages/auth-esign/package.json', 'packages/spreadsheets/package.json', 'examples/workshop/package.json', 'templates/app/package.json', 'templates/client/package.json'];

/** The version floor of a package as written in any package.json ("^4.6.7" -> "4.6"). */
function npmVersion(name) {
  for (const f of PKG_FILES) {
    const p = read(f);
    const r = { ...p.devDependencies, ...p.peerDependencies, ...p.dependencies }[name];
    if (r) return String(r).replace(/^[^\d]*/, '').split('.').slice(0, 2).join('.').replace(/\.0$/, '');
  }
  throw new Error(`README stack: ${name} is not in any package.json`);
}
function cargoVersion(name) {
  const text = readFileSync(path.join(root, 'templates/client/src-tauri/Cargo.toml'), 'utf8');
  const m = new RegExp(`^${name}\\s*=\\s*(?:"([^"]+)"|\\{[^}]*version\\s*=\\s*"([^"]+)")`, 'm').exec(text);
  if (!m) throw new Error(`README stack: ${name} is not in Cargo.toml`);
  return m[1] ?? m[2];
}
const badge = (name, version, logo, color = '24292f') =>
  `<img alt="${name} ${version}" src="https://img.shields.io/badge/${encodeURIComponent(name).replace(/-/g, '--')}-${encodeURIComponent(String(version)).replace(/-/g, '--')}-${color}?style=flat-square${logo ? `&logo=${logo}&logoColor=white` : ''}">`;

function stackBlock() {
  const nodeMin = (read('package.json').engines?.node ?? '').replace(/^[^\d]*/, '').split('.')[0];
  const nd = (label, pkg, logo, color) => badge(label, npmVersion(pkg), logo, color);
  const groups = [
    ['Платформа', [badge('Node.js', `≥${nodeMin}`, 'nodedotjs', '5fa06a'), nd('Express', 'express', 'express', '444444'), nd('Zod', 'zod', 'zod', '3068b7'), badge('node:sqlite', 'встроен', 'sqlite', '0f80cc'), nd('PostgreSQL (pg)', 'pg', 'postgresql', '336791'), nd('MariaDB', 'mariadb', 'mariadb', '003545'), nd('pino', 'pino', '', '687634'), nd('nodemailer', 'nodemailer', '', '22b573')]],
    ['Безопасность', [nd('argon2', 'argon2', '', '7f1d1d'), nd('helmet', 'helmet', '', '1f2937'), nd('express-rate-limit', 'express-rate-limit', '', '374151'), nd('otplib', 'otplib', '', '0f766e'), nd('DOMPurify', 'dompurify', '', '0f766e'), nd('ssh2', 'ssh2', '', '4b5563'), nd('express-session', 'express-session', '', '374151'), nd('cors', 'cors', '', '374151'), nd('ldapts', 'ldapts', '', '4b5563')]],
    ['Файлы и документы', [nd('sharp', 'sharp', '', '99cc00'), nd('docx', 'docx', 'microsoftword', '2b579a'), nd('yauzl', 'yauzl', '', '6b7280'), nd('yazl', 'yazl', '', '6b7280'), nd('qrcode', 'qrcode', '', '111827'), nd('unpdf', 'unpdf', '', 'b91c1c'), nd('libheif-js', 'libheif-js', '', '4b5563'), nd('multer', 'multer', '', '374151')]],
    ['Мониторинг и язык', [nd('Prometheus client', '@prometheus-io/client', 'prometheus', 'e6522c'), nd('i18next', 'i18next', 'i18next', '26a69a')]],
    ['Клиент (Tauri)', [badge('Tauri', cargoVersion('tauri'), 'tauri', 'ffc131'), badge('Rust', 'edition 2021', 'rust', 'b7410e'), badge('keyring', cargoVersion('keyring'), 'rust', '8a3b0c'), badge('tauri-plugin-http', cargoVersion('tauri-plugin-http'), 'tauri', 'c28f0d'), nd('Tauri CLI', '@tauri-apps/cli', 'tauri', 'ffc131')]],
    ['Качество', [nd('Vitest', 'vitest', 'vitest', '6e9f18'), nd('ESLint', 'eslint', 'eslint', '4b32c3'), nd('Playwright', '@playwright/test', 'playwright', '2ead33'), nd('TypeScript', 'typescript', 'typescript', '3178c6'), badge('CodeQL', 'GitHub', 'github', '24292f'), badge('Trivy', 'образ Docker', 'aqua', '1904da'), badge('gitleaks', 'секреты', '', '8b0000'), badge('Dependabot', 'зависимости', 'dependabot', '025e8c')]],
    ['Поставка', [badge('Docker', `node:${nodeMin}`, 'docker', '2496ed'), badge('GitHub Actions', 'CI и выпуск', 'githubactions', '2088ff'), badge('systemd', 'служба Linux', 'linux', '333333'), badge('PowerShell', 'Windows', 'powershell', '5391fe'), badge('nginx · HAProxy', 'балансировщик', 'nginx', '009639')]],
  ];
  const lines = ['| Блок | Технологии |', '|---|---|'];
  for (const [name, items] of groups) lines.push(`| **${name}** | ${items.join(' ')} |`);
  return lines.join('\n');
}

export function updateReadmeStack() {
  const file = path.join(root, 'README.md');
  let text = readFileSync(file, 'utf8');
  const re = /(<!--stack-->)[\s\S]*?(<!--\/stack-->)/;
  if (!re.test(text)) throw new Error('README.md: marker <!--stack--> not found');
  writeFileSync(file, text.replace(re, `$1\n${stackBlock()}\n$2`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  updateDependencyGuide();
  updateReadmeStack();
  console.log('docs/guide/12-dependencies.md and the README stack block: updated');
}
