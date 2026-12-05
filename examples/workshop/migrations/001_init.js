/**
 * Example migration: `up(db)` is async and awaits every statement - the migrator (runMigrationsAsync) awaits it, so the
 * same file runs on SQLite and on PostgreSQL (the database layer rewrites `AUTOINCREMENT` and `datetime('now')` for PostgreSQL).
 */
export async function up(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
