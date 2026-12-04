/**
 * The example data model: plain SQL over the `notes` table, no ORM. Replace it with your own domain code;
 * keep the shape: small async functions that take `db` first and return plain objects. `asyncDb` makes the same code run
 * on SQLite and on PostgreSQL (`database.driver`).
 */
import { database } from '@das-forge/core';
const toNote = (r) => ({ id: r.id, body: r.body, author: r.author, createdAt: r.created_at });

export async function listNotes(db, { limit = 100 } = {}) {
  return (await database.asyncDb(db).all('SELECT id, body, author, created_at FROM notes ORDER BY id DESC LIMIT ?', [Math.min(500, Math.max(1, Number(limit) || 100))])).map(toNote);
}

export async function createNote(db, { body, author }) {
  const adb = database.asyncDb(db);
  const id = Number((await adb.run('INSERT INTO notes (body, author) VALUES (?, ?)', [body, author])).lastInsertRowid);
  return toNote(await adb.get('SELECT id, body, author, created_at FROM notes WHERE id = ?', [id]));
}

/** @returns {Promise<boolean>} whether a row was removed */
export async function deleteNote(db, id) {
  return ((await database.asyncDb(db).run('DELETE FROM notes WHERE id = ?', [id])).changes ?? 0) > 0;
}
