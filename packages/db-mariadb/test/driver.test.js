import { describe, it, expect } from 'vitest';
import { createMariadbDatabase, mapError, parseCreateIndex, connectionOptions } from '../src/index.js';

/** A pool that records every statement; `answer(sql, params)` gives the result. */
function fakePool(answer = () => []) {
  const log = [];
  const mk = () => ({
    async query(sql, params) { log.push(sql.replace(/\s+/g, ' ').trim()); const r = answer(sql, params); if (r instanceof Error) throw r; return r; },
    async beginTransaction() { log.push('BEGIN'); }, async commit() { log.push('COMMIT'); }, async rollback() { log.push('ROLLBACK'); },
    release() { log.push('RELEASE'); },
  });
  const direct = mk();
  return { log, query: direct.query, getConnection: async () => mk(), end: async () => log.push('END') };
}

describe('mariadb driver (fake pool)', () => {
  it('translates, returns rows and the SQLite-style run result', async () => {
    const pool = fakePool((sql) => (/^SELECT/.test(sql) ? [{ n: 3 }] : { affectedRows: 1, insertId: 7 }));
    const db = await createMariadbDatabase({ pool });
    expect(db.dialect).toBe('mariadb');
    expect(db.async).toBe(db);
    expect(await db.get('SELECT 1 AS n')).toEqual({ n: 3 });
    expect(await db.all('SELECT 1 AS n')).toEqual([{ n: 3 }]);
    expect(await db.run('INSERT OR IGNORE INTO t (a) VALUES (?)', [1])).toEqual({ changes: 1, lastInsertRowid: 7 });
    expect(pool.log).toContain('INSERT IGNORE INTO t (a) VALUES (?)');
  });
  it('exec runs a script statement by statement', async () => {
    const pool = fakePool(); const db = await createMariadbDatabase({ pool });
    await db.exec("CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT DEFAULT 'x;y'); CREATE TABLE b (id TEXT PRIMARY KEY)");
    expect(pool.log).toEqual([
      "CREATE TABLE a (id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, t TEXT DEFAULT 'x;y')",
      'CREATE TABLE b (id VARCHAR(191) PRIMARY KEY)',
    ]);
  });
  it('gives TEXT columns an index prefix and skips expression indexes', async () => {
    const pool = fakePool((sql, p) => (/information_schema.columns/.test(sql) ? [{ t: p[1] === 'actor' ? 'text' : 'bigint' }] : []));
    const db = await createMariadbDatabase({ pool });
    await db.exec('CREATE INDEX IF NOT EXISTS i1 ON audit_log(actor, created)');
    await db.exec("CREATE INDEX i2 ON audit_log((CASE WHEN x THEN 1 END))");
    expect(pool.log.filter((l) => l.startsWith('CREATE'))).toEqual(['CREATE INDEX IF NOT EXISTS i1 ON audit_log("actor"(191), created)']);
  });
  it('transactions: commit, rollback with the first error, savepoints, writer lock', async () => {
    const pool = fakePool((sql) => (/GET_LOCK/.test(sql) ? [{ ok: 1 }] : []));
    const db = await createMariadbDatabase({ pool });
    await db.transaction(async (tx) => { await tx.run('UPDATE t SET a = 1'); });
    await expect(db.transaction(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await db.transaction(async (tx) => { await tx.transaction(async () => {}); });
    await db.transaction(async () => {}, { mode: 'immediate' });
    const l = pool.log.join(' | ');
    expect(l).toContain('BEGIN | UPDATE t SET a = 1 | COMMIT | RELEASE');
    expect(l).toContain('BEGIN | ROLLBACK | RELEASE');
    expect(l).toMatch(/SAVEPOINT das_asp_1.*RELEASE SAVEPOINT das_asp_1/);
    expect(l).toMatch(/GET_LOCK.*BEGIN \| COMMIT \| SELECT RELEASE_LOCK/);
    await expect(db.transaction(async () => {}, { mode: 'nope' })).rejects.toThrow(TypeError);
  });
  it('the writer lock timeout is an error and the connection is released', async () => {
    const pool = fakePool((sql) => (/GET_LOCK/.test(sql) ? [{ ok: 0 }] : []));
    const db = await createMariadbDatabase({ pool });
    await expect(db.transaction(async () => {}, { mode: 'exclusive' })).rejects.toMatchObject({ code: 'LOCK_TIMEOUT' });
    expect(pool.log.at(-1)).toBe('RELEASE');
  });
  it('maps constraint errors to the SQLite wording and names table.column', async () => {
    const dup = Object.assign(new Error('x'), { errno: 1062, code: 'ER_DUP_ENTRY', sqlMessage: "Duplicate entry 'a' for key 'username'" });
    const pool = fakePool((sql) => (/information_schema.statistics/.test(sql) ? [{ c: 'username' }] : dup));
    const db = await createMariadbDatabase({ pool });
    await expect(db.run('INSERT INTO users (username) VALUES (?)', ['a'])).rejects.toThrow('UNIQUE constraint failed: users.username');
    expect(mapError({ errno: 1452 }).message).toBe('FOREIGN KEY constraint failed');
    expect(mapError({ errno: 1048, sqlMessage: "Column 'name' cannot be null" }).message).toBe('NOT NULL constraint failed: name');
    const other = new Error('other'); expect(mapError(other)).toBe(other);
  });
  it('needs a connection string or a pool; close ends only a pool it owns', async () => {
    await expect(createMariadbDatabase({})).rejects.toThrow(TypeError);
    const pool = fakePool(); await (await createMariadbDatabase({ pool })).close();
    expect(pool.log).not.toContain('END');
  });
  it('helpers: URL parts, index parsing', () => {
    expect(connectionOptions('mariadb://u:p%40ss@h:3307/d')).toEqual({ host: 'h', port: 3307, user: 'u', password: 'p@ss', database: 'd' });
    expect(parseCreateIndex('CREATE UNIQUE INDEX i ON t (a DESC, b)').columns).toEqual(['a DESC', 'b']);
    expect(parseCreateIndex('SELECT 1')).toBeNull();
  });
});
