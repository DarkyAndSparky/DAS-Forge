import { asyncDb } from '../database/index.js';

/**
 * Shared counter store for `createRateLimiter({ store })` (express-rate-limit `Store`): the request budget lives in the
 * database, so several server processes behind one balancer share ONE limit instead of one per process (B7).
 * One row per key and window; the increment is a single atomic upsert, so concurrent processes never lose a hit.
 * Works on SQLite and PostgreSQL through `asyncDb`.
 *
 * Cost: one small write per limited request. Keep the in-memory default for a single process.
 *
 * @param {object} opts
 * @param {Record<string, any>} opts.db - database (any driver)
 * @param {string} [opts.table='rate_limits']
 * @param {string} [opts.prefix=''] - separates several limiters sharing a table
 * @param {() => number} [opts.now]
 */
export function createDbRateStore({ db, table = 'rate_limits', prefix = '', now = Date.now }) {
  if (!db) throw new TypeError('createDbRateStore: db is required');
  if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new TypeError('createDbRateStore: bad table name');
  const adb = asyncDb(db);
  let windowMs = 60_000;
  let ready = null;
  const k = (key) => prefix + key;
  const ensure = () => (ready ??= adb.exec(`CREATE TABLE IF NOT EXISTS ${table} (
    key TEXT PRIMARY KEY,
    hits BIGINT NOT NULL,
    reset_at BIGINT NOT NULL
  )`).catch((e) => { ready = null; throw e; }));
  const info = (row) => ({ totalHits: Number(row.hits), resetTime: new Date(Number(row.reset_at)) });

  return {
    localKeys: false,
    prefix,
    init(options) { windowMs = options.windowMs; return ensure(); },
    async increment(key) {
      await ensure();
      const t = now();
      const row = await adb.get(
        `INSERT INTO ${table} (key, hits, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET
           hits = CASE WHEN ${table}.reset_at <= ? THEN 1 ELSE ${table}.hits + 1 END,
           reset_at = CASE WHEN ${table}.reset_at <= ? THEN ? ELSE ${table}.reset_at END
         RETURNING hits, reset_at`,
        [k(key), t + windowMs, t, t, t + windowMs],
      );
      return info(row);
    },
    async get(key) {
      await ensure();
      const row = await adb.get(`SELECT hits, reset_at FROM ${table} WHERE key = ? AND reset_at > ?`, [k(key), now()]);
      return row ? info(row) : undefined;
    },
    async decrement(key) {
      await ensure();
      await adb.run(`UPDATE ${table} SET hits = hits - 1 WHERE key = ? AND hits > 0`, [k(key)]);
    },
    async resetKey(key) {
      await ensure();
      await adb.run(`DELETE FROM ${table} WHERE key = ?`, [k(key)]);
    },
    /** Delete expired windows; the standard cleanup job calls it. @returns {Promise<number>} */
    async purgeExpired() {
      await ensure();
      const r = await adb.run(`DELETE FROM ${table} WHERE reset_at <= ?`, [now()]);
      return r?.changes ?? 0;
    },
  };
}
