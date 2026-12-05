import path from 'node:path';
import { asyncDb } from '../database/async.js';

/**
 * Limits of the file log sinks that an administrator can change without a restart. They live in `app_settings` (one JSON row), so
 * every process that shares the database - the server, the console - sees the same values. A sink asks for its limits before each
 * write (the answer is cached for `cacheMs`), so a change takes effect within half a minute. What is not overridden here comes
 * from `logging.sinks` in the configuration.
 *
 * The key of an entry is the sink's file path as written in the configuration (resolved to an absolute path).
 */
export const LOG_LIMITS_KEY = 'logs.fileLimits';
const FIELDS = { maxBytes: [0, 1024 ** 4], keep: [0, 100], rotateDays: [0, 3650], maxAgeDays: [0, 3650] };

export class LogLimitsError extends Error {
  /** @param {'UNKNOWN_FIELD'|'BAD_VALUE'|'NOTHING_TO_SET'} code */
  constructor(code, message) { super(message ?? code); this.name = 'LogLimitsError'; this.code = code; }
}

/** The values a `set` would store: only the known fields, each an integer in range. */
export function validateLimits(input) {
  const out = {};
  for (const [k, v] of Object.entries(input ?? {})) {
    if (v === undefined) continue;
    if (!(k in FIELDS)) throw new LogLimitsError('UNKNOWN_FIELD', `unknown limit "${k}"`);
    const n = Number(v);
    if (!Number.isInteger(n) || n < FIELDS[k][0] || n > FIELDS[k][1]) throw new LogLimitsError('BAD_VALUE', `${k} must be an integer from ${FIELDS[k][0]} to ${FIELDS[k][1]}`);
    out[k] = n;
  }
  if (Object.keys(out).length === 0) throw new LogLimitsError('NOTHING_TO_SET');
  return out;
}

export function createLogLimitsStore({ db, cacheMs = 30_000, now = () => Date.now() }) {
  if (!db) throw new TypeError('createLogLimitsStore: db is required');
  const a = asyncDb(db);
  let cache = null; let cachedAt = 0; let ready = null;
  const key = (p) => path.resolve(p);
  const init = () => (ready ??= a.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)'));

  async function readAll(fresh = false) {
    if (!fresh && cache && now() - cachedAt < cacheMs) return cache;
    await init();
    const row = await a.get('SELECT value FROM app_settings WHERE key = ?', [LOG_LIMITS_KEY]);
    let parsed = {};
    try { parsed = row ? JSON.parse(row.value) : {}; } catch { parsed = {}; }
    cache = parsed && typeof parsed === 'object' ? parsed : {}; cachedAt = now();
    return cache;
  }
  async function write(all) {
    await init();
    if (Object.keys(all).length === 0) await a.run('DELETE FROM app_settings WHERE key = ?', [LOG_LIMITS_KEY]);
    else await a.run('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [LOG_LIMITS_KEY, JSON.stringify(all)]);
    cache = all; cachedAt = now();
  }

  return {
    /** What is overridden for one file (an object, empty when nothing is). Used by the sink before every write. */
    async overridesFor(file) { return (await readAll())[key(file)] ?? {}; },
    /** Every override: `{ '<absolute path>': { maxBytes?, keep?, rotateDays?, maxAgeDays? } }`, read from the database now. */
    async all() { return { ...(await readAll(true)) }; },
    /** Saves limits for one file (merged with what is already overridden). Throws LogLimitsError. */
    async set(file, input) {
      const v = validateLimits(input);
      const all = { ...(await readAll(true)) };
      all[key(file)] = { ...(all[key(file)] ?? {}), ...v };
      await write(all);
      return all[key(file)];
    },
    /** Back to the configuration for one file. Returns whether anything was overridden. */
    async reset(file) {
      const all = { ...(await readAll(true)) };
      const had = key(file) in all;
      delete all[key(file)];
      await write(all);
      return had;
    },
  };
}
