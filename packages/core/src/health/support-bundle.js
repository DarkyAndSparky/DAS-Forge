import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import { redactMeta, redactText } from '../audit/chain.js';
import { defaultZip } from '../office/zip-backend.js';

/**
 * The support bundle: ONE zip a person can attach to a message instead of copying logs by hand (idea: Duplicati's
 * "create bug report"). It holds the environment, what the application chooses to add (the doctor report, the settings
 * with their sources, the migration list, the tail of the logs) and a manifest with a checksum of every file.
 *
 * What is never in it: the contents of the database, uploaded files, passwords, tokens, keys. Every text goes through the
 * same credential blanking as the audit log, line by line, so a long log is not skipped. The person is still asked to look.
 */

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
/** A text longer than this keeps its END (the newest lines matter most in a log). */
export const MAX_ENTRY_BYTES = 2 * 1024 * 1024;

/** A text with credentials blanked out line by line (`redactText` itself looks only at the first 8000 characters). */
export function redactLines(text) {
  return String(text).split(/\r?\n/).map((line) => redactText(line)).join('\n');
}

function clip(text) {
  if (Buffer.byteLength(text) <= MAX_ENTRY_BYTES) return { text, clipped: false };
  const tail = Buffer.from(text).subarray(-MAX_ENTRY_BYTES).toString('utf8').replace(/^[^\n]*\n/, '');
  return { text: `[... older lines cut: the file keeps the last ${MAX_ENTRY_BYTES} bytes ...]\n${tail}`, clipped: true };
}

const README = (version, at) => `DAS-Forge support bundle / Пакет диагностики
Made: ${at}   Version: ${version}

EN: This archive helps to find a problem. It holds the environment, the diagnostic report, settings WITHOUT secret values,
the migration list and the tail of the logs. It does NOT hold the database, uploaded files, passwords, tokens or keys; text is
cleaned of credentials automatically. Please still open the files and look before you send it. manifest.json lists every file
with its SHA-256.

RU: Этот архив помогает найти причину неполадки. В нём среда, отчёт диагностики, настройки БЕЗ значений секретов, список
миграций и конец журналов. В нём НЕТ базы данных, загруженных файлов, паролей, токенов и ключей; из текста автоматически
убираются учётные данные. Всё равно откройте файлы и посмотрите, прежде чем отправлять. В manifest.json у каждого файла
своя сумма SHA-256.
`;

/**
 * @param {object} o
 * @param {string} o.version - the application version
 * @param {() => Promise<Record<string, string | object>> | Record<string, string | object>} [o.collect] - what the application adds: file name -> text or an object (written as JSON)
 * @param {() => Date} [o.now]
 * @returns {Promise<{ entries: Array<[string, Buffer]>, files: Array<{ name: string, bytes: number, sha256: string, clipped?: boolean }>, problems: string[] }>}
 */
export async function buildSupportBundle({ version, collect, now = () => new Date() }) {
  const at = now().toISOString();
  const problems = [];
  const parts = new Map();
  const put = (name, value) => {
    if (!NAME.test(name)) { problems.push(`file name refused: ${redactText(String(name)).slice(0, 60)}`); return; }
    if (typeof value === 'string') { parts.set(name, redactLines(value)); return; }
    if (value && typeof value === 'object') { parts.set(name, JSON.stringify(redactMeta(value), null, 2)); return; }
    problems.push(`${name}: nothing to write (a text or an object is expected)`);
  };

  put('environment.json', {
    generatedAt: at,
    version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cpus: os.cpus().length,
    memoryMb: { total: Math.round(os.totalmem() / 1048576), free: Math.round(os.freemem() / 1048576) },
    processUptimeSeconds: Math.round(process.uptime()),
  });

  if (collect) {
    let extra = {};
    try { extra = (await collect()) ?? {}; } catch (err) { problems.push(`collecting failed: ${redactText(String(err?.message ?? err)).slice(0, 300)}`); }
    for (const [name, value] of Object.entries(extra)) {
      if (name === 'environment.json' || name === 'manifest.json' || name === 'README.txt') { problems.push(`${name}: the name is reserved`); continue; }
      put(name, value);
    }
  }

  const files = [];
  const entries = [];
  for (const [name, text0] of parts) {
    const { text, clipped } = clip(text0);
    const buf = Buffer.from(text, 'utf8');
    entries.push([name, buf]);
    files.push({ name, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), ...(clipped ? { clipped: true } : {}) });
  }
  if (problems.length > 0) {
    const buf = Buffer.from(`${problems.join('\n')}\n`, 'utf8');
    entries.push(['problems.txt', buf]);
    files.push({ name: 'problems.txt', bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') });
  }
  entries.unshift(['README.txt', Buffer.from(README(version, at), 'utf8')]);
  entries.push(['manifest.json', Buffer.from(JSON.stringify({ generatedAt: at, version, files }, null, 2), 'utf8')]);
  return { entries, files, problems };
}

/** The archive in memory (for the admin download); same entries as the file variant. */
export async function supportBundleBuffer(entries) {
  const chunks = [];
  for await (const c of await defaultZip.writeStream(entries)) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

/** Writes the archive; an existing file is never overwritten. */
export async function writeSupportBundle(file, entries) {
  const stream = await defaultZip.writeStream(entries);
  await pipeline(stream, createWriteStream(file, { flags: 'wx' }));
}
