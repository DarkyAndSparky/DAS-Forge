import { describe, it, expect } from 'vitest';
import { createDbRateStore } from '../src/http/rate-limit-store.js';
import { createSqliteAdapter } from '../src/database/index.js';
const openDatabase = () => createSqliteAdapter({ file: ':memory:' });

const store = (db, now, extra = {}) => { const s = createDbRateStore({ db, now, ...extra }); s.init({ windowMs: 1000 }); return s; };

describe('createDbRateStore (SQLite)', () => {
  it('counts per key, resets after the window, decrements and resets a key', async () => {
    const db = openDatabase();
    let t = 1_000_000;
    const s = store(db, () => t);
    expect((await s.increment('a')).totalHits).toBe(1);
    expect((await s.increment('a')).totalHits).toBe(2);
    expect((await s.increment('b')).totalHits).toBe(1);
    await s.decrement('a');
    expect((await s.get('a')).totalHits).toBe(1);
    t += 1500;
    expect(await s.get('a')).toBeUndefined();
    expect((await s.increment('a')).totalHits).toBe(1);
    await s.resetKey('a');
    expect(await s.get('a')).toBeUndefined();
    expect(await s.purgeExpired()).toBe(1); // b
  });
  it('two stores on one database share the budget; prefixes separate limiters', async () => {
    const db = openDatabase();
    const s1 = store(db, () => 5); const s2 = store(db, () => 5); const s3 = store(db, () => 5, { prefix: 'login:' });
    await s1.increment('k'); await s2.increment('k');
    expect((await s1.increment('k')).totalHits).toBe(3);
    expect((await s3.increment('k')).totalHits).toBe(1);
  });
  it('rejects a bad table name', () => {
    expect(() => createDbRateStore({ db: openDatabase(), table: 'x; DROP' })).toThrow();
  });
});
