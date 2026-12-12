import { describe, it, expect } from 'vitest';
import { createSqliteAdapter, asyncDb } from '../src/database/index.js';

// A synchronous write must not slip into an open asynchronous transaction (it would vanish with a rollback).
describe('mixed sync/async use of one SQLite connection', () => {
  it('refuses a plain sync write while an async transaction is open, and keeps the async rollback clean', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE t(x TEXT)');
    const a = asyncDb(db);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const p = a.transaction(async (tx) => {
      await tx.run("INSERT INTO t VALUES ('async')");
      await wait(30);
      throw new Error('boom');
    }).catch((e) => e.message);
    await wait(5);
    expect(() => db.run("INSERT INTO t VALUES ('sync')")).toThrow(/asynchronous transaction is open/);
    expect(() => db.exec("INSERT INTO t VALUES ('sync2')")).toThrow(/asynchronous transaction is open/);
    expect(() => db.all('SELECT x FROM t')).toThrow(/asynchronous transaction is open/); // no dirty reads either
    expect(() => db.get('SELECT x FROM t')).toThrow(/asynchronous transaction is open/);
    expect(() => db.transaction(() => db.run("INSERT INTO t VALUES ('sync3')"))).toThrow();
    expect(await p).toBe('boom');
    expect(db.all('SELECT x FROM t')).toEqual([]);
    db.run("INSERT INTO t VALUES ('after')"); // the guard is gone once the transaction ended
    expect(db.all('SELECT x FROM t').map((r) => r.x)).toEqual(['after']);
    db.close();
  });
  it('lets the transaction itself and queued async calls through', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE t(x TEXT)');
    const a = asyncDb(db);
    await Promise.all([
      a.transaction(async (tx) => { await tx.run("INSERT INTO t VALUES ('1')"); await tx.transaction(async (n) => { await n.run("INSERT INTO t VALUES ('2')"); }); }),
      a.run("INSERT INTO t VALUES ('3')"),
    ]);
    expect(db.all('SELECT COUNT(*) AS n FROM t')[0].n).toBe(3);
    db.close();
  });
  it('a statement that waited for a transaction never lands inside the next one (rolled-back transactions take nothing else with them)', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    db.exec('CREATE TABLE t(x TEXT)');
    const a = asyncDb(db);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const jobs = [];
    for (let i = 0; i < 20; i += 1) {
      jobs.push(a.transaction(async (tx) => { await tx.run('INSERT INTO t VALUES (?)', [`tx${i}`]); await wait(1); throw new Error('no'); }).catch(() => {}));
      jobs.push(a.run('INSERT INTO t VALUES (?)', [`plain${i}`]));
    }
    await Promise.all(jobs);
    const rows = db.all('SELECT x FROM t').map((r) => r.x);
    expect(rows.filter((x) => x.startsWith('plain')).length).toBe(20);
    expect(rows.filter((x) => x.startsWith('tx')).length).toBe(0);
    db.close();
  });
});
