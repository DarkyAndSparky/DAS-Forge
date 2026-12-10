import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { asyncDb } from '../src/database/async.js';
import { ensureAuthTablesAsync } from '../src/auth/index.js';
import { createBansAsync } from '../src/security/index.js';
import { createMaintenance } from '../src/maintenance/index.js';

/**
 * A database whose NEXT read can be held back after it has read: the answer is already old when it arrives, which is what a slow
 * network database does to a request that overlaps a change. `hold()` arms it; the returned `release()` lets that read finish.
 */
function slowReads(db) {
  const real = asyncDb(db);
  let gate = null;
  const held = (fn) => async (...args) => {
    const r = await fn(...args);
    const g = gate; gate = null; // only the first read after hold() is held
    if (g) await g.promise;
    return r;
  };
  const wrapped = { ...real, get: held(real.get), all: held(real.all) };
  const hold = () => { let release; const promise = new Promise((r) => { release = r; }); gate = { promise }; return release; };
  return { db: { ...db, async: wrapped }, hold };
}

describe('an older read must not overwrite a newer change in the cache (F5)', () => {
  it('bans: a check that read "no ban" before the ban was made does not hide the ban afterwards', async () => {
    const base = createSqliteAdapter({ file: ':memory:', walMode: false });
    await ensureAuthTablesAsync(base);
    const { db, hold } = slowReads(base);
    const bans = createBansAsync(db, { cacheMs: 60_000 }); // a long cache: a stale entry would hide the ban for a minute
    await bans.check({ ip: '9.9.9.9' }); // warm up the table
    bans.invalidate();

    const release = hold();
    const slow = bans.check({ ip: '9.9.9.9' }); // reads "no ban", then waits
    await new Promise((r) => setTimeout(r, 20));
    await bans.ban({ kind: 'ip', value: '9.9.9.9', reason: 'abuse' }); // meanwhile the address is banned (invalidates the cache)
    release();
    expect(await slow).toBe(null); // that request really started before the ban: its own answer may be the old one

    expect((await bans.check({ ip: '9.9.9.9' }))?.reason).toBe('abuse'); // but the NEXT one sees the ban at once
  });

  it('bans: the same for a banned network', async () => {
    const base = createSqliteAdapter({ file: ':memory:', walMode: false });
    await ensureAuthTablesAsync(base);
    const { db, hold } = slowReads(base);
    const bans = createBansAsync(db, { cacheMs: 60_000 });
    await bans.check({ ip: '10.5.5.5' });
    bans.invalidate();
    const release = hold();
    const slow = bans.check({ ip: '10.5.5.5' });
    await new Promise((r) => setTimeout(r, 20));
    await bans.ban({ kind: 'ip', value: '10.5.5.0/24', reason: 'botnet' });
    release();
    await slow;
    expect((await bans.check({ ip: '10.5.5.5' }))?.reason).toBe('botnet');
  });

  it('maintenance: a read that began before "enable" does not switch it back off in the cache', async () => {
    const base = createSqliteAdapter({ file: ':memory:', walMode: false });
    const { db, hold } = slowReads(base);
    const m = createMaintenance({ db, cacheMs: 60_000 });
    await m.getAsync({ fresh: true });
    m.invalidate();
    const release = hold();
    const slow = m.getAsync({ fresh: true }); // reads "off", then waits
    await new Promise((r) => setTimeout(r, 20));
    await m.enableAsync({ message: 'update' });
    release();
    await slow;
    expect((await m.getAsync()).enabled).toBe(true);
  });

  it('maintenance: the same for "disable" and for an invalidation from another process', async () => {
    const base = createSqliteAdapter({ file: ':memory:', walMode: false });
    const { db, hold } = slowReads(base);
    const m = createMaintenance({ db, cacheMs: 60_000 });
    await m.enableAsync({ message: 'x' });
    const release = hold();
    const slow = m.getAsync({ fresh: true }); // reads "on"
    await new Promise((r) => setTimeout(r, 20));
    await m.disableAsync();
    release(); await slow;
    expect((await m.getAsync()).enabled).toBe(false);
  });
});
