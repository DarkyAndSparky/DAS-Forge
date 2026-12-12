import { asyncDb } from './async.js';

/**
 * One behaviour contract for every database driver (SQLite, PostgreSQL, MariaDB). A driver's test file calls this once with
 * its own way to open a clean database; the same checks then run on each engine, so a difference shows up as a failing test
 * instead of a surprise in production.
 *
 * The SQL below is the portable SQLite-flavoured dialect the core itself writes (the PostgreSQL and MariaDB drivers translate it).
 *
 * @param {object} opts
 * @param {string} opts.name - shown in the test names ("sqlite", "postgres", ...)
 * @param {() => Promise<any>|any} opts.createDb - returns a clean database (sync adapter or async driver)
 * @param {(adb: any) => Promise<void>|void} [opts.closeDb] - defaults to `adb.close()`
 * @param {{ describe: any, it: Function, expect: Function }} opts.runner - the test runner's functions (vitest)
 * @param {boolean} [opts.skip] - skip the whole suite (no server configured)
 */
export function runDatabaseContract({ name, createDb, closeDb, runner, skip = false }) {
  const { describe, it, expect } = runner;
  const suite = skip && typeof describe.skip === 'function' ? describe.skip : describe;

  /** Opens a database, hands the async view to `fn`, always closes it. */
  async function withDb(fn) {
    const raw = await createDb();
    try {
      return await fn(asyncDb(raw), raw);
    } finally {
      if (closeDb) await closeDb(raw);
      else await raw.close();
    }
  }
  const fresh = async (adb, ...tables) => { for (const t of tables) await adb.exec(`DROP TABLE IF EXISTS ${t}`); };

  suite(`database contract: ${name}`, () => {
    it('reports its dialect', () => withDb(async (adb) => {
      expect(['sqlite', 'postgres', 'mariadb']).toContain(adb.dialect);
    }));

    it('inserts, reads, updates and counts; 64-bit numbers survive', () => withDb(async (adb) => {
      await fresh(adb, 'ct_a');
      await adb.exec('CREATE TABLE ct_a (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, n INTEGER)');
      const r = await adb.run('INSERT INTO ct_a (name, n) VALUES (?, ?)', ['one', 5_000_000_000]);
      expect(Number(r.lastInsertRowid)).toBeGreaterThan(0);
      expect(r.changes).toBe(1);
      const row = await adb.get('SELECT name, n FROM ct_a WHERE id = ?', [r.lastInsertRowid]);
      expect(row.name).toBe('one');
      expect(Number(row.n)).toBe(5_000_000_000);
      expect(typeof (await adb.get('SELECT COUNT(*) AS c FROM ct_a')).c).toBe('number');
      expect((await adb.run('UPDATE ct_a SET name = ? WHERE id = ?', ['uno', r.lastInsertRowid])).changes).toBe(1);
      expect((await adb.all('SELECT name FROM ct_a')).map((x) => x.name)).toEqual(['uno']);
      expect(await adb.get('SELECT * FROM ct_a WHERE id = ?', [999_999])).toBeUndefined();
      await fresh(adb, 'ct_a');
    }));

    it('the clock default is a UTC "YYYY-MM-DD HH:MM:SS" string', () => withDb(async (adb) => {
      await fresh(adb, 'ct_t');
      await adb.exec("CREATE TABLE ct_t (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')))");
      await adb.run('INSERT INTO ct_t DEFAULT VALUES');
      const { at } = await adb.get('SELECT at FROM ct_t');
      expect(String(at)).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
      const skewMs = Math.abs(Date.parse(`${String(at).slice(0, 19).replace(' ', 'T')}Z`) - Date.now());
      expect(skewMs).toBeLessThan(5 * 60_000);
      await fresh(adb, 'ct_t');
    }));

    it('constraint errors read the same on every engine', () => withDb(async (adb) => {
      await fresh(adb, 'ct_child', 'ct_parent');
      await adb.exec('CREATE TABLE ct_parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE)');
      await adb.exec('CREATE TABLE ct_child (k TEXT PRIMARY KEY, p INTEGER REFERENCES ct_parent(id), note TEXT NOT NULL DEFAULT \'\')');
      await adb.run('INSERT INTO ct_parent (name) VALUES (?)', ['a']);
      await expect(adb.run('INSERT INTO ct_parent (name) VALUES (?)', ['a'])).rejects.toThrow(/UNIQUE constraint failed/);
      await expect(adb.run('INSERT INTO ct_child (k, p) VALUES (?, ?)', ['x', 999])).rejects.toThrow(/FOREIGN KEY constraint failed/);
      await expect(adb.run('INSERT INTO ct_parent (name) VALUES (NULL)')).rejects.toThrow(/NOT NULL constraint failed/);
      await fresh(adb, 'ct_child', 'ct_parent');
    }));

    it('INSERT OR IGNORE and ON CONFLICT DO UPDATE', () => withDb(async (adb) => {
      await fresh(adb, 'ct_kv');
      await adb.exec('CREATE TABLE ct_kv (k TEXT PRIMARY KEY, v TEXT)');
      expect((await adb.run('INSERT OR IGNORE INTO ct_kv (k, v) VALUES (?, ?)', ['a', '1'])).changes).toBe(1);
      expect((await adb.run('INSERT OR IGNORE INTO ct_kv (k, v) VALUES (?, ?)', ['a', '2'])).changes).toBe(0);
      await adb.run('INSERT INTO ct_kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', ['a', '3']);
      expect((await adb.get('SELECT v FROM ct_kv WHERE k = ?', ['a'])).v).toBe('3');
      await fresh(adb, 'ct_kv');
    }));

    it('a transaction commits, and rolls back on a throw', () => withDb(async (adb) => {
      await fresh(adb, 'ct_tx');
      await adb.exec('CREATE TABLE ct_tx (x TEXT)');
      await adb.transaction(async (atx) => { await atx.run('INSERT INTO ct_tx VALUES (?)', ['kept']); });
      await expect(adb.transaction(async (atx) => { await atx.run('INSERT INTO ct_tx VALUES (?)', ['lost']); throw new Error('boom'); })).rejects.toThrow('boom');
      expect((await adb.all('SELECT x FROM ct_tx')).map((r) => r.x)).toEqual(['kept']);
      await fresh(adb, 'ct_tx');
    }));

    it('nested transactions are savepoints: the inner rollback keeps the outer work', () => withDb(async (adb) => {
      await fresh(adb, 'ct_sp');
      await adb.exec('CREATE TABLE ct_sp (x TEXT)');
      await adb.transaction(async (atx) => {
        await atx.run('INSERT INTO ct_sp VALUES (?)', ['outer']);
        await atx.transaction(async (inner) => { await inner.run('INSERT INTO ct_sp VALUES (?)', ['inner-lost']); throw new Error('x'); }).catch(() => {});
        await atx.transaction(async (inner) => { await inner.run('INSERT INTO ct_sp VALUES (?)', ['inner-kept']); });
      });
      expect((await adb.all('SELECT x FROM ct_sp ORDER BY x')).map((r) => r.x)).toEqual(['inner-kept', 'outer']);
      await fresh(adb, 'ct_sp');
    }));

    it('statements from outside never land inside an open transaction that rolls back', () => withDb(async (adb) => {
      await fresh(adb, 'ct_iso');
      await adb.exec('CREATE TABLE ct_iso (x TEXT)');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const jobs = [];
      for (let i = 0; i < 10; i += 1) {
        jobs.push(adb.transaction(async (atx) => { await atx.run('INSERT INTO ct_iso VALUES (?)', [`atx${i}`]); await wait(2); throw new Error('no'); }).catch(() => {}));
        jobs.push(adb.run('INSERT INTO ct_iso VALUES (?)', [`plain${i}`]));
      }
      await Promise.all(jobs);
      const xs = (await adb.all('SELECT x FROM ct_iso')).map((r) => r.x);
      expect(xs.filter((x) => x.startsWith('plain')).length).toBe(10);
      expect(xs.filter((x) => x.startsWith('atx')).length).toBe(0);
      await fresh(adb, 'ct_iso');
    }));

    it('immediate transactions serialise read-decide-write (no lost update)', () => withDb(async (adb) => {
      await fresh(adb, 'ct_ctr');
      await adb.exec('CREATE TABLE ct_ctr (id INTEGER PRIMARY KEY, n INTEGER NOT NULL)');
      await adb.run('INSERT INTO ct_ctr (id, n) VALUES (1, 0)');
      await Promise.all(Array.from({ length: 8 }, () => adb.transaction(async (atx) => {
        const { n } = await atx.get('SELECT n FROM ct_ctr WHERE id = 1');
        await atx.run('UPDATE ct_ctr SET n = ? WHERE id = 1', [Number(n) + 1]);
      }, { mode: 'immediate' })));
      expect(Number((await adb.get('SELECT n FROM ct_ctr WHERE id = 1')).n)).toBe(8);
      await fresh(adb, 'ct_ctr');
    }));

    it('audit rows cannot be updated (delete stays possible for retention)', () => withDb(async (adb) => {
      const { ensureAuditTableAsync } = await import('../audit/async.js');
      await fresh(adb, 'audit_log', 'audit_subjects');
      await ensureAuditTableAsync(adb);
      await adb.run("INSERT INTO audit_log (action) VALUES ('x')");
      await expect(adb.run("UPDATE audit_log SET action = 'y'")).rejects.toThrow(/append-only/);
      expect((await adb.run('DELETE FROM audit_log')).changes).toBe(1);
    }));

    it('can make a backup copy (snapshotTo or snapshotToAsync)', () => withDb(async (_db, raw) => {
      expect(typeof raw.snapshotTo === 'function' || typeof raw.snapshotToAsync === 'function').toBe(true);
    }));
  });
}
