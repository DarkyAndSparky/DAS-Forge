import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { createSharedEventBus } from '../src/realtime/shared-event-bus.js';

/** One fake PostgreSQL: NOTIFY reaches every connection that said LISTEN. */
function fakePg() {
  const listeners = new Set();
  const pool = {
    async query(sql, params) { if (sql.includes('pg_notify')) for (const c of listeners) c.emit('notification', { channel: params[0], payload: params[1] }); return { rows: [] }; },
    async connect() {
      const c = new EventEmitter();
      c.query = async (sql) => { if (sql.startsWith('LISTEN')) listeners.add(c); if (sql.startsWith('UNLISTEN')) listeners.delete(c); return { rows: [] }; };
      c.release = () => { listeners.delete(c); };
      c.drop = () => { listeners.delete(c); c.emit('end'); };
      return c;
    },
  };
  return { db: { dialect: 'postgres', pool }, listeners };
}

describe('createSharedEventBus', () => {
  it('an event published in one process reaches the subscribers of the other, and not twice in its own', async () => {
    const pg = fakePg();
    const web = createSharedEventBus({ db: pg.db });
    const admin = createSharedEventBus({ db: pg.db });
    await web.start(); await admin.start();
    const seenWeb = []; const seenAdmin = [];
    web.subscribe('assets', (e) => seenWeb.push(e));
    admin.subscribe('assets', (e) => seenAdmin.push(e));
    expect(web.publish('assets', { id: 5 })).toBe(1);
    await new Promise((r) => setTimeout(r, 5));
    expect(seenWeb).toEqual([{ id: 5 }]);
    expect(seenAdmin).toEqual([{ id: 5 }]);
    await web.stop(); await admin.stop();
  });

  it('a too big event stays local and is reported', async () => {
    const pg = fakePg(); const logs = [];
    const a = createSharedEventBus({ db: pg.db, log: (m) => logs.push(m) });
    const b = createSharedEventBus({ db: pg.db });
    await a.start(); await b.start();
    const seen = []; b.subscribe('c', (e) => seen.push(e));
    a.publish('c', { blob: 'x'.repeat(8000) });
    await new Promise((r) => setTimeout(r, 5));
    expect(seen).toEqual([]);
    expect(logs[0]).toMatch(/too big/);
    await a.stop(); await b.stop();
  });

  it('listens again after the connection broke', async () => {
    const pg = fakePg();
    const a = createSharedEventBus({ db: pg.db, retryMs: 10 });
    await a.start();
    [...pg.listeners][0].drop();
    expect(pg.listeners.size).toBe(0);
    await new Promise((r) => setTimeout(r, 40));
    expect(pg.listeners.size).toBe(1);
    await a.stop();
    expect(pg.listeners.size).toBe(0);
  });

  it('without PostgreSQL it is the plain in-process bus', async () => {
    const a = createSharedEventBus({});
    await a.start();
    const seen = []; a.subscribe('x', (e) => seen.push(e));
    expect(a.publish('x', 1)).toBe(1);
    expect(seen).toEqual([1]);
    await a.stop();
  });
});
