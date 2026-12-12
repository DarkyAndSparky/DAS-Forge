/**
 * MariaDB driver (ADR-0010). `createMariadbDatabase()` gives the asynchronous database contract of `@das-forge/core`
 * (`get / all / run / exec / transaction`, `dialect: 'mariadb'`) over a `mariadb` pool, so every module that works through
 * `asyncDb(db)` works on MariaDB without a change. Needs MariaDB 10.5 or newer (10.6+ recommended) and the `mariadb` package.
 *
 * - SQL written for the core (`?` placeholders, SQLite flavour) goes through the core dialect layer (`translate(sql, 'mariadb')`):
 *   `INSERT OR IGNORE`, upserts (`ON DUPLICATE KEY UPDATE`), 64-bit integers, UTC timestamp defaults, key TEXT columns as `VARCHAR(191)`.
 * - Every connection runs with `sql_mode` ANSI + strict (double-quoted identifiers, `||` joins text, bad values are errors, not warnings),
 *   UTC time zone and `utf8mb4`.
 * - `run()` returns `{ changes, lastInsertRowid }` like the SQLite adapter (MariaDB reports the new id itself, no `RETURNING` needed).
 * - Numbers: `BIGINT`/`COUNT(*)`/`DECIMAL` come back as JavaScript numbers, dates as text.
 * - An index on a TEXT column gets a prefix length (the column types are asked from the server); an index on an expression is skipped
 *   (MariaDB has none; the audit date-filter index is only a speed-up).
 * - Transactions use one pooled connection; code inside (also after an `await`) is recognised through AsyncLocalStorage. Nested ones are
 *   savepoints. `immediate` / `exclusive` take a named lock (`GET_LOCK`), the counterpart of SQLite's single writer. NOTE: MariaDB commits
 *   implicitly at every DDL statement (CREATE/ALTER/DROP): do not rely on a rollback for schema changes.
 * - Copies are made with `mariadb-dump` (`snapshotToAsync`); the host needs the MariaDB client tools.
 *
 * `mariadb` is a peer dependency: install it next to this package, or pass your own pool (`options.pool`) or module (`options.mariadb`).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { translate, splitStatements } from '@das-forge/core/database';

const run = promisify(execFile);
const MODES = ['deferred', 'immediate', 'exclusive'];
const LOCK_NAME = 'das-forge:writer';
const LOCK_WAIT_S = 30;
const PREFIX = 191;
const INIT_SQL = [
  "SET SESSION sql_mode = 'ANSI,STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'",
  "SET SESSION time_zone = '+00:00'",
];

/**
 * The core recognises a violated constraint by the SQLite wording ("UNIQUE constraint failed: users.username"), so a MariaDB error
 * is given the same message; the original text stays in `detail`, the error number in `errno`, the original error in `cause`.
 * `where` is "table.column" when it can be told (see `describe` in `createMariadbDatabase`).
 */
export function mapError(err, where = '') {
  const wording = {
    1062: 'UNIQUE constraint failed',
    1451: 'FOREIGN KEY constraint failed',
    1452: 'FOREIGN KEY constraint failed',
    1048: 'NOT NULL constraint failed',
    4025: 'CHECK constraint failed',
    3819: 'CHECK constraint failed',
  }[err?.errno];
  if (!wording) return err;
  const col = err.errno === 1048 ? /Column '([^']+)'/.exec(String(err.sqlMessage ?? err.message))?.[1] : null;
  const at = where || (col ? `${col}` : '');
  return Object.assign(new Error(`${wording}${at ? `: ${at}` : ''}`, { cause: err }), { code: err.code, errno: err.errno, detail: err.sqlMessage ?? err.message });
}

const clean = (params) => (params ?? []).map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const isRows = (r) => Array.isArray(r);
const tableOfWrite = (sql) => /^\s*(?:INSERT(?:\s+IGNORE)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([A-Za-z_][\w$]*)"?/i.exec(sql)?.[1] ?? null;

/** `CREATE [UNIQUE] INDEX [IF NOT EXISTS] name ON table (cols)` -> its parts, or null for anything else. */
export function parseCreateIndex(sql) {
  // The tail (spaces, ';') is cut by a loop, not by the pattern: `\s*;?\s*$` after a greedy `[\s\S]*` backtracks polynomially (ReDoS).
  let end = sql.length;
  while (end > 0 && (sql[end - 1] === ';' || /\s/.test(sql[end - 1]))) end -= 1;
  if (sql[end - 1] !== ')') return null;
  const m = /^(\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?"?[\w$]+"?\s+ON\s+"?([\w$]+)"?\s*)\(([\s\S]*)$/i.exec(sql.slice(0, end - 1));
  if (!m) return null;
  const parts = []; let depth = 0; let cur = '';
  for (const ch of m[3]) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return { head: m[1], table: m[2], columns: parts.map((p) => p.trim()) };
}

/** Connection settings of a `mariadb://user:password@host:port/db` URL. */
export function connectionOptions(connectionString) {
  const u = new URL(connectionString);
  const o = {};
  if (u.hostname) o.host = decodeURIComponent(u.hostname);
  if (u.port) o.port = Number(u.port);
  if (u.username) o.user = decodeURIComponent(u.username);
  if (u.password) o.password = decodeURIComponent(u.password);
  if (u.pathname.length > 1) o.database = decodeURIComponent(u.pathname.slice(1));
  return o;
}

async function loadMariadb(options) {
  if (options.mariadb) return options.mariadb;
  try {
    // @ts-ignore -- mariadb is an optional peer dependency: it may not be installed (the error below says what to do)
    const mod = await import('mariadb');
    return mod.default ?? mod;
  } catch (cause) {
    throw new Error('@das-forge/db-mariadb needs the "mariadb" package: run `npm install mariadb`, or pass `mariadb` / `pool` in the options.', { cause });
  }
}

/**
 * @param {object} options
 * @param {string} [options.connectionString] - mariadb://user:password@host:3306/database
 * @param {any} [options.pool] - a ready `mariadb` pool (`query()`, `getConnection()`, `end()`); not closed by `close()` unless `ownsPool`
 * @param {boolean} [options.ownsPool] - close the given pool in `close()`
 * @param {string} [options.mariadbDump] - the `mariadb-dump` program (default: found on PATH)
 * @param {object} [options.mariadb] - the `mariadb` module (default: `import('mariadb')`)
 * @param {number} [options.max=10] - pool size
 * @param {boolean|object} [options.ssl]
 * @param {number} [options.queryTimeoutMs]
 * @returns {Promise<object>} the asynchronous database; `db.async` is the same object, so `asyncDb(db)` returns it unchanged
 */
export async function createMariadbDatabase(options = {}) {
  let pool = options.pool;
  let ownsPool = options.ownsPool ?? false;
  if (!pool) {
    if (!options.connectionString) throw new TypeError('createMariadbDatabase: connectionString or pool is required');
    const maria = await loadMariadb(options);
    pool = (maria.createPool ?? maria.default?.createPool)({
      ...connectionOptions(options.connectionString),
      connectionLimit: options.max ?? 10,
      ssl: options.ssl || undefined,
      queryTimeout: options.queryTimeoutMs,
      bigIntAsNumber: true, insertIdAsNumber: true, decimalAsNumber: true, dateStrings: true,
      charset: 'utf8mb4', timezone: 'Z', multipleStatements: false,
      initSql: INIT_SQL,
    });
    ownsPool = true;
  }

  const als = new AsyncLocalStorage();
  const types = new Map(); // "table.column" -> is a text/blob column (cached once the table exists)
  let seq = 0;

  const executor = () => als.getStore()?.conn ?? pool;
  const raw = (text, params) => executor().query(text, clean(params));

  /** "table.column" of the index named in a duplicate-key error, for the SQLite-style message. */
  async function describe(err, sql) {
    if (err?.errno !== 1062) return '';
    const table = tableOfWrite(sql);
    const key = /for key '([^']+)'/.exec(String(err.sqlMessage ?? err.message))?.[1];
    if (!table || !key) return table ?? '';
    try {
      const name = key.includes('.') ? key.split('.').pop() : key;
      const rows = await raw('SELECT column_name AS c FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? ORDER BY seq_in_index', [table, name]);
      const cols = (isRows(rows) ? rows : []).map((r) => r.c);
      return cols.length ? cols.map((c) => `${table}.${c}`).join(', ') : table;
    } catch { return table; }
  }
  const query = async (text, params) => {
    try { return await raw(text, params); } catch (err) { throw mapError(err, await describe(err, text)); }
  };

  async function isTextColumn(table, column) {
    const k = `${table}.${column}`.toLowerCase();
    if (types.has(k)) return types.get(k);
    const rows = await raw('SELECT data_type AS t FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?', [table, column]);
    const t = isRows(rows) ? rows[0]?.t : undefined;
    if (t === undefined) return false;
    const yes = /text|blob/i.test(t);
    types.set(k, yes);
    return yes;
  }
  /** MariaDB cannot index a whole TEXT column: give it a prefix; skip an index on an expression. Returns null when nothing is to be run. */
  async function fixIndex(text) {
    const ix = parseCreateIndex(text);
    if (!ix) return text;
    const cols = [];
    for (const c of ix.columns) {
      const m = /^"?([A-Za-z_][\w$]*)"?(\s+(?:ASC|DESC))?$/i.exec(c);
      if (!m) return null; // an expression or something else MariaDB cannot index
      cols.push((await isTextColumn(ix.table, m[1])) ? `"${m[1]}"(${PREFIX})${m[2] ?? ''}` : c);
    }
    return `${ix.head}(${cols.join(', ')})`;
  }
  async function prepare(sql) {
    const text = translate(sql, 'mariadb');
    return /^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(text) ? fixIndex(text) : text;
  }

  const db = {
    dialect: 'mariadb',
    pool,
    async get(sql, params = []) {
      const r = await query(await prepare(sql), params);
      return isRows(r) ? r[0] : undefined;
    },
    async all(sql, params = []) {
      const r = await query(await prepare(sql), params);
      return isRows(r) ? [...r] : [];
    },
    async run(sql, params = []) {
      const text = await prepare(sql);
      if (text === null) return { changes: 0, lastInsertRowid: 0 };
      const r = await query(text, params);
      return isRows(r) ? { changes: 0, lastInsertRowid: 0 } : { changes: Number(r.affectedRows ?? 0), lastInsertRowid: Number(r.insertId ?? 0) };
    },
    async exec(sql) {
      for (const part of splitStatements(sql)) {
        const text = await prepare(part);
        if (text !== null) await query(text, []);
      }
    },
    async transaction(fn, { mode = 'deferred' } = {}) {
      if (typeof fn !== 'function') throw new TypeError('transaction: a function is required');
      if (!MODES.includes(mode)) throw new TypeError(`transaction: unknown mode "${mode}"`);
      const open = als.getStore();
      if (open) {
        const sp = `das_asp_${++seq}`;
        await open.conn.query(`SAVEPOINT ${sp}`);
        try {
          const r = await fn(db);
          await open.conn.query(`RELEASE SAVEPOINT ${sp}`);
          return r;
        } catch (err) {
          try { await open.conn.query(`ROLLBACK TO SAVEPOINT ${sp}`); await open.conn.query(`RELEASE SAVEPOINT ${sp}`); } catch { /* never hide the first error */ }
          throw err;
        }
      }
      const conn = await pool.getConnection();
      let failure = null; let locked = false;
      try {
        return await als.run({ conn }, async () => {
          if (mode !== 'deferred') {
            const r = await conn.query('SELECT GET_LOCK(?, ?) AS ok', [LOCK_NAME, LOCK_WAIT_S]);
            if (Number(r?.[0]?.ok) !== 1) throw Object.assign(new Error('could not get the writer lock in time'), { code: 'LOCK_TIMEOUT' });
            locked = true;
          }
          await conn.beginTransaction();
          try {
            const r = await fn(db);
            await conn.commit();
            return r;
          } catch (err) {
            failure = err;
            try { await conn.rollback(); } catch { /* never hide the first error */ }
            throw err;
          }
        });
      } finally {
        if (locked) { try { await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]); } catch { failure ??= new Error('connection lost'); } }
        // a connection that failed in the middle of a transaction is thrown away instead of going back to the pool
        if (failure && /connection|closed|ECONN|socket/i.test(String(failure.message))) { try { (conn.destroy ?? conn.end).call(conn); } catch { /* gone */ } } else conn.release();
      }
    },
    /** `SELECT 1`: is the server reachable? */
    async ping() {
      await query('SELECT 1');
      return true;
    },
    /**
     * A copy made with `mariadb-dump` (one consistent transaction, a plain SQL file); with `check`, the file must end with the dump's own
     * "Dump completed" line. Needs the MariaDB client tools and the `connectionString` option.
     * @returns {Promise<{ file: string, integrityOk?: boolean }>}
     */
    async snapshotToAsync(dest, { check = false } = {}) {
      if (!options.connectionString) throw new Error('snapshotToAsync needs the connectionString option (mariadb-dump connects on its own)');
      const o = connectionOptions(options.connectionString);
      const env = { ...process.env, ...(o.password ? { MYSQL_PWD: o.password } : {}) };
      const args = ['--single-transaction', '--routines', '--triggers', '--default-character-set=utf8mb4', `--result-file=${dest}`];
      if (o.host) args.push('-h', o.host);
      if (o.port) args.push('-P', String(o.port));
      if (o.user) args.push('-u', o.user);
      args.push(o.database ?? '--all-databases');
      await run(options.mariadbDump ?? 'mariadb-dump', args, { env });
      if (!check) return { file: dest };
      const { readFile } = await import('node:fs/promises');
      const tail = (await readFile(dest, 'utf8')).slice(-300);
      return { file: dest, integrityOk: /Dump completed/.test(tail) };
    },
    async close() {
      if (ownsPool) await pool.end();
    },
  };
  db.async = db;
  return db;
}
