/**
 * A migration exports `up(db)`; with `await` it runs the same on SQLite and on PostgreSQL (the core rewrites the SQLite-only
 * parts: AUTOINCREMENT, datetime('now'), INTEGER keys).
 * Files are applied in name order at every start (and by `npm run cli -- migrate`); an applied one is never run again.
 * This one creates the example table behind src/notes.js: replace it with your own model.
 */
export async function up(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      body TEXT NOT NULL,
      author TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
