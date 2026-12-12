import { describe, it, expect } from 'vitest';
import { createSqliteAdapter, asyncDb } from '../src/database/index.js';
import { createSync } from '../src/sync/index.js';

describe('change feed: a change never exists without its feed entry', () => {
  it('a feed write failure rolls the change back and is counted', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
    const failures = [];
    const sync = createSync({ db, onFailure: (e, info) => failures.push(info) });
    await sync.record('things', 0); // creates the feed tables
    db.exec("CREATE TRIGGER feed_broken BEFORE INSERT ON change_feed BEGIN SELECT RAISE(ABORT, 'feed down'); END");
    const a = asyncDb(db);
    await expect(a.transaction(async () => {
      const r = await a.run('INSERT INTO things (name) VALUES (?)', ['x']);
      await sync.record('things', r.lastInsertRowid);
    })).rejects.toThrow(/feed down/);
    expect(await a.get('SELECT COUNT(*) AS n FROM things')).toEqual({ n: 0 });
    expect(failures).toEqual([{ entity: 'things', id: 1, op: 'upsert' }]);
  });
  it('with a working feed both are kept', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE things (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)');
    const sync = createSync({ db });
    const a = asyncDb(db);
    await a.transaction(async () => {
      const r = await a.run('INSERT INTO things (name) VALUES (?)', ['x']);
      await sync.record('things', r.lastInsertRowid);
    });
    expect((await a.get('SELECT COUNT(*) AS n FROM things')).n).toBe(1);
    expect(await sync.head()).toBe(1);
  });
});
