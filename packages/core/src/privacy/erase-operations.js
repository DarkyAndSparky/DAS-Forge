import { asyncDb } from '../database/async.js';

/**
 * The register of erasure operations (audit A1): one row per `privacy erase`, with the state
 * (`pending|partial|completed|failed`) and the result of every part. A `partial` or `failed` row is what
 * `privacy erase --resume <id>` finishes later; only the parts not yet done run again.
 */
export const ERASURE_STATES = Object.freeze(['pending', 'partial', 'completed', 'failed']);

const DDL = `CREATE TABLE IF NOT EXISTS erasure_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    username TEXT,
    mode TEXT NOT NULL,
    state TEXT NOT NULL,
    actor TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    details TEXT NOT NULL DEFAULT '{}'
  )`;

/** @param {Record<string, any>} db */
export async function ensureErasureOperationsTableAsync(db) {
  await asyncDb(db).exec(DDL);
}

const parse = (row) => {
  if (!row) return null;
  let details = {};
  try { details = JSON.parse(row.details || '{}'); } catch { /* keep empty */ }
  return { id: row.id, userId: row.user_id, username: row.username, mode: row.mode, state: row.state, actor: row.actor, startedAt: row.started_at, finishedAt: row.finished_at, details };
};

/** @param {Record<string, any>} db */
export function createErasureOperations(db) {
  const a = asyncDb(db);
  return {
    ensure: () => a.exec(DDL),
    async begin({ userId, username, mode, actor }) {
      await a.exec(DDL);
      const r = await a.run('INSERT INTO erasure_operations (user_id, username, mode, state, actor, started_at) VALUES (?, ?, ?, ?, ?, ?)', [userId, username ?? null, mode, 'pending', actor ?? null, new Date().toISOString()]);
      return Number(r.lastInsertRowid);
    },
    async update(id, { state, details }) {
      const done = state === 'completed' || state === 'failed' || state === 'partial';
      await a.run('UPDATE erasure_operations SET state = ?, details = ?, finished_at = ? WHERE id = ?', [state, JSON.stringify(details ?? {}), done ? new Date().toISOString() : null, id]);
    },
    async get(id) {
      await a.exec(DDL);
      return parse(await a.get('SELECT * FROM erasure_operations WHERE id = ?', [id]));
    },
    /** @param {{unfinished?: boolean, limit?: number}} [o] */
    async list({ unfinished = false, limit = 100 } = {}) {
      await a.exec(DDL);
      const lim = Math.min(1000, Math.max(1, Math.trunc(limit) || 100));
      const rows = unfinished
        ? await a.all("SELECT * FROM erasure_operations WHERE state != 'completed' ORDER BY id DESC LIMIT ?", [lim])
        : await a.all('SELECT * FROM erasure_operations ORDER BY id DESC LIMIT ?', [lim]);
      return rows.map(parse);
    },
  };
}
