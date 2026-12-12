import { describe, it, expect } from 'vitest';
import { createSqliteAdapter, asyncDb, transactional, afterCommit, setAfterCommitErrorHandler } from '../src/database/index.js';

const mk = () => { const db = createSqliteAdapter({ file: ':memory:' }); db.exec('CREATE TABLE t (x)'); return db; };

describe('afterCommit', () => {
  it('runs after COMMIT, in order; not when the transaction rolls back', async () => {
    const db = mk(); const a = asyncDb(db); const seen = [];
    await transactional(db, async () => {
      await a.run("INSERT INTO t VALUES ('a')");
      afterCommit(async () => seen.push(['one', (await a.get('SELECT COUNT(*) AS n FROM t')).n]));
      afterCommit(() => seen.push(['two']));
      expect(seen).toEqual([]); // nothing yet: still inside
    });
    expect(seen).toEqual([['one', 1], ['two']]);
    seen.length = 0;
    await expect(transactional(db, async () => {
      await a.run("INSERT INTO t VALUES ('b')");
      afterCommit(() => seen.push('mail'));
      throw new Error('nope');
    })).rejects.toThrow('nope');
    expect(seen).toEqual([]);
    expect((await a.get('SELECT COUNT(*) AS n FROM t')).n).toBe(1);
  });

  it('nested: callbacks of a failed inner part are dropped, of a successful one wait for the outer commit', async () => {
    const db = mk(); const seen = [];
    await transactional(db, async () => {
      await transactional(db, async () => { afterCommit(() => seen.push('inner-ok')); });
      await transactional(db, async () => { afterCommit(() => seen.push('inner-bad')); throw new Error('x'); }).catch(() => {});
      expect(seen).toEqual([]);
    });
    expect(seen).toEqual(['inner-ok']);
  });

  it('a failing callback does not undo the change or stop the others; the handler hears about it', async () => {
    const db = mk(); const a = asyncDb(db); const seen = []; const errors = [];
    setAfterCommitErrorHandler((e) => errors.push(e.message));
    try {
      await transactional(db, async () => {
        await a.run("INSERT INTO t VALUES ('a')");
        afterCommit(() => { throw new Error('mail down'); });
        afterCommit(() => seen.push('second'));
      });
    } finally { setAfterCommitErrorHandler(null); }
    expect((await a.get('SELECT COUNT(*) AS n FROM t')).n).toBe(1);
    expect(seen).toEqual(['second']);
    expect(errors).toEqual(['mail down']);
  });

  it('outside a transaction the callback simply runs', async () => {
    const seen = [];
    afterCommit(() => seen.push('now'));
    await new Promise((r) => setTimeout(r, 5));
    expect(seen).toEqual(['now']);
  });
});
