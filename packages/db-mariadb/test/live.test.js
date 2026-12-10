import { describe, it, expect } from 'vitest';
import { createMariadbDatabase } from '../src/index.js';
import { ensureAuditTableAsync } from '@das-forge/core/audit';

/**
 * Against a real server, skipped unless DAS_TEST_MARIADB_URL is set. Easiest: `.\scripts\docker-test.ps1 -Mariadb` (see the package README).
 * The test drops and recreates its own tables: use a throw-away database.
 */
const url = process.env.DAS_TEST_MARIADB_URL;
describe.skipIf(!url)('mariadb, live server', () => {
  it('schema, writes, conflicts, transactions, locks, audit trigger', async () => {
    const db = await createMariadbDatabase({ connectionString: url, max: 4 });
    try {
      await db.exec('DROP TABLE IF EXISTS child; DROP TABLE IF EXISTS parent');
      await db.exec(`CREATE TABLE parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, at TEXT NOT NULL DEFAULT (datetime('now')), n INTEGER)`);
      await db.exec('CREATE TABLE child (k TEXT PRIMARY KEY, p INTEGER REFERENCES parent(id), note TEXT)');
      await db.exec('CREATE INDEX idx_child_note ON child(note)');
      const a = await db.run('INSERT INTO parent (name, n) VALUES (?, ?)', ['a', 5_000_000_000]);
      expect(a.lastInsertRowid).toBeGreaterThan(0);
      expect((await db.get('SELECT n FROM parent WHERE id = ?', [a.lastInsertRowid])).n).toBe(5_000_000_000);
      expect((await db.get('SELECT COUNT(*) AS c FROM parent')).c).toBe(1);
      expect((await db.get('SELECT at FROM parent')).at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
      await expect(db.run('INSERT INTO parent (name) VALUES (?)', ['a'])).rejects.toThrow(/UNIQUE constraint failed: parent\.name/);
      await expect(db.run('INSERT INTO child (k, p) VALUES (?, ?)', ['x', 999])).rejects.toThrow(/FOREIGN KEY constraint failed/);
      expect((await db.run('INSERT OR IGNORE INTO parent (name) VALUES (?)', ['a'])).changes).toBe(0);
      await db.run('INSERT INTO child (k, note) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET note = excluded.note', ['k', 'one']);
      await db.run('INSERT INTO child (k, note) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET note = excluded.note', ['k', 'two']);
      expect((await db.get('SELECT note FROM child WHERE k = ?', ['k'])).note).toBe('two');
      await expect(db.transaction(async (tx) => { await tx.run('UPDATE child SET note = ?', ['lost']); throw new Error('x'); })).rejects.toThrow('x');
      expect((await db.get('SELECT note FROM child')).note).toBe('two');
      await db.transaction(async (tx) => { await tx.transaction(async (t2) => { await t2.run('UPDATE child SET note = ?', ['nested']); }); }, { mode: 'immediate' });
      expect((await db.get('SELECT note FROM child')).note).toBe('nested');
      await db.exec('DROP TABLE IF EXISTS audit_log; DROP TABLE IF EXISTS audit_subjects');
      await ensureAuditTableAsync(db);
      await db.run("INSERT INTO audit_log (action) VALUES ('x')");
      await expect(db.run("UPDATE audit_log SET action = 'y'")).rejects.toThrow(/append-only/);
      expect(await db.ping()).toBe(true);
    } finally { await db.close(); }
  });
});
