// Проверка мест хранения на тестовых стендах: читает data/stands/targets.json (его пишет scripts/stands.ps1) и для каждого места
// делает то же, что `app storage test`: подключиться, записать тестовый файл, прочитать, удалить.
// Запуск: node scripts/stands-check.mjs [путь-к-targets.json]
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.resolve(process.argv[2] ?? path.join(root, 'data', 'stands', 'targets.json'));
if (!existsSync(file)) { console.error(`Нет файла ${file}: сначала .\\scripts\\stands.ps1 -Up`); process.exit(2); }
const { storage } = await import(pathToFileURL(path.join(root, 'packages', 'core', 'src', 'index.js')).href);
const targets = JSON.parse(readFileSync(file, 'utf8'));
let bad = 0;
for (const t of targets) {
  let r;
  try { r = await storage.testStorageTarget(t); } catch (e) { r = { ok: false, steps: [{ name: 'connect', ok: false, ms: 0, error: String(e?.message ?? e) }] }; }
  console.log(`${r.ok ? '✓' : '✗'} ${t.id} (${t.type})`);
  for (const s of r.steps ?? []) console.log(`    ${s.ok ? 'ok  ' : 'FAIL'} ${s.name} (${s.ms} ms)${s.error ? `: ${s.error}` : ''}`);
  if (!r.ok) bad += 1;
}
console.log(bad === 0 ? '\nВсе места работают.' : `\nНе работает мест: ${bad}.`);
process.exit(bad === 0 ? 0 : 1);
