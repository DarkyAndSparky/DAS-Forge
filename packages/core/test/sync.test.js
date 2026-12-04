import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { createSync, etagOf, conditionalGet, checkIfMatch } from '../src/sync/index.js';
import { createApiDescription } from '../src/http/api-description.js';

const servers = [];
afterEach(async () => { while (servers.length) await new Promise((r) => servers.pop().close(r)); });

/** A tiny "table" with a provider: person 'bob' may not see items marked secret. */
function world() {
  const db = createSqliteAdapter({ file: ':memory:' });
  const rows = new Map();
  const visible = (user, r) => r && (user.name === 'alice' || !r.secret);
  const provider = {
    get: (user, id) => (visible(user, rows.get(id)) ? { ...rows.get(id) } : null),
    page: (user, { cursor, limit }) => {
      const all = [...rows.values()].filter((r) => visible(user, r)).sort((x, y) => x.id.localeCompare(y.id)).filter((r) => !cursor || r.id > cursor);
      const items = all.slice(0, limit).map((r) => ({ ...r }));
      return { items, next: all.length > limit ? items.at(-1).id : null };
    },
  };
  const api = createApiDescription({ title: 'T', version: '1.0.0' });
  const sync = createSync({ db, api });
  sync.register('item', provider);
  const put = async (id, data = {}) => { rows.set(id, { id, version: (rows.get(id)?.version ?? 0) + 1, ...data }); await sync.record('item', id, 'upsert'); };
  const del = async (id) => { rows.delete(id); await sync.record('item', id, 'delete'); };
  return { db, sync, api, rows, put, del, alice: { name: 'alice' }, bob: { name: 'bob' } };
}

describe('sync: the change feed', () => {
  it('gives the end state per record, in order, with ETags', async () => {
    const w = world();
    await w.put('a', { n: 1 }); await w.put('b', { n: 1 }); await w.put('a', { n: 2 }); await w.del('b');
    const r = await w.sync.changes({ user: w.alice, since: 0 });
    expect(r.changes.map((c) => [c.id, c.op])).toEqual([['a', 'upsert'], ['b', 'delete']]);
    const a = r.changes.find((c) => c.id === 'a');
    expect(a.record).toMatchObject({ n: 2, version: 2 });
    expect(a.etag).toBe('"v2"');
    expect(r.next).toBe(4);
    expect(r.hasMore).toBe(false);
    expect((await w.sync.changes({ user: w.alice, since: r.next })).changes).toEqual([]);
  });

  it('a record the person may not see arrives as a delete, never as data', async () => {
    const w = world();
    await w.put('s', { secret: true, n: 1 });
    expect((await w.sync.changes({ user: w.alice, since: 0 })).changes[0].record.n).toBe(1);
    const forBob = (await w.sync.changes({ user: w.bob, since: 0 })).changes;
    expect(forBob).toEqual([{ seq: 1, entity: 'item', id: 's', op: 'delete' }]);
  });

  it('pages with hasMore and a cursor', async () => {
    const w = world();
    for (const id of ['a', 'b', 'c', 'd', 'e']) await w.put(id);
    const p1 = await w.sync.changes({ user: w.alice, since: 0, limit: 2 });
    expect(p1).toMatchObject({ next: 2, hasMore: true });
    const p2 = await w.sync.changes({ user: w.alice, since: p1.next, limit: 10 });
    expect(p2.changes.map((c) => c.id)).toEqual(['c', 'd', 'e']);
    expect(p2.hasMore).toBe(false);
  });

  it('purge removes old entries and an older cursor must start again', async () => {
    const w = world();
    await w.put('a');
    expect(await w.sync.purge({ now: Date.now() + 40 * 86_400_000 })).toBe(1);
    await expect(w.sync.changes({ user: w.alice, since: 0 })).rejects.toMatchObject({ code: 'CURSOR_EXPIRED' });
    await w.put('b');
    expect((await w.sync.changes({ user: w.alice, since: 1 })).changes.map((c) => c.id)).toEqual(['b']);
    expect(await w.sync.purge()).toBe(0);
  });

  it('entityHooks write create, update and delete into the feed', async () => {
    const w = world();
    const h = w.sync.entityHooks('item');
    await h.afterCreate({ record: { id: '1' } }); await h.afterUpdate({ record: { id: '1' } }); await h.afterDelete({ record: { id: '1' } });
    const rows = w.db.all('SELECT entity, entity_id, op FROM change_feed ORDER BY seq');
    expect(rows.map((r) => r.op)).toEqual(['upsert', 'upsert', 'delete']);
    await expect(w.sync.record('item', '1', 'bad')).rejects.toThrow(TypeError);
  });

  it('snapshot pages through the visible records and tells the head', async () => {
    const w = world();
    for (const id of ['a', 'b', 'c']) await w.put(id);
    await w.put('z', { secret: true });
    const s1 = await w.sync.snapshot({ user: w.bob, entity: 'item', limit: 2 });
    expect(s1.items.map((i) => i.record.id)).toEqual(['a', 'b']);
    expect(s1.nextCursor).toBe('b');
    expect(s1.head).toBe(4);
    const s2 = await w.sync.snapshot({ user: w.bob, entity: 'item', cursor: s1.nextCursor, limit: 2 });
    expect(s2.items.map((i) => i.record.id)).toEqual(['c']);
    expect(s2.nextCursor).toBeNull();
    expect(await w.sync.snapshot({ user: w.bob, entity: 'nope' })).toBeNull();
  });
});

describe('sync: ETag helpers', () => {
  const fake = (headers) => { const res = { code: 200, h: {}, set(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; } }; return [{ headers }, res]; };

  it('etagOf: the version when there is one, else a content hash that ignores key order', () => {
    expect(etagOf({ version: 3, x: 1 })).toBe('"v3"');
    expect(etagOf({ a: 1, b: { c: 2, d: 3 } })).toBe(etagOf({ b: { d: 3, c: 2 }, a: 1 }));
    expect(etagOf({ a: 1 })).not.toBe(etagOf({ a: 2 }));
  });
  it('conditionalGet answers 304 for a tag the client already has, also in the weak form', () => {
    const rec = { id: 1, version: 2 };
    let [req, res] = fake({}); expect(conditionalGet(req, res, rec)).toBe(false); expect(res.h.ETag).toBe('"v2"');
    [req, res] = fake({ 'if-none-match': 'W/"v2"' }); expect(conditionalGet(req, res, rec)).toBe(true); expect(res.code).toBe(304);
    [req, res] = fake({ 'if-none-match': '"v1"' }); expect(conditionalGet(req, res, rec)).toBe(false);
  });
  it('checkIfMatch: 412 for a stale tag, 428 when required and missing, free when optional', () => {
    const rec = { id: 1, version: 2 };
    let [req, res] = fake({ 'if-match': '"v1"' }); expect(checkIfMatch(req, res, rec)).toBe(false); expect(res.code).toBe(412); expect(res.body.etag).toBe('"v2"');
    [req, res] = fake({ 'if-match': '"v2"' }); expect(checkIfMatch(req, res, rec)).toBe(true);
    [req, res] = fake({ 'if-match': '*' }); expect(checkIfMatch(req, res, rec)).toBe(true);
    [req, res] = fake({}); expect(checkIfMatch(req, res, rec)).toBe(true);
    [req, res] = fake({}); expect(checkIfMatch(req, res, rec, { required: true })).toBe(false); expect(res.code).toBe(428);
  });
});

describe('sync: routes', () => {
  async function serve() {
    const w = world();
    const app = express();
    const requireAuth = () => (req, res, next) => { req.user = req.headers['x-user'] === 'bob' ? w.bob : w.alice; next(); };
    w.sync.mount({ app, requireAuth });
    app.use((err, _req, res, _next) => res.status(500).json({ error: String(err.message) }));
    const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    servers.push(s);
    const get = async (path, user) => { const r = await fetch(`http://127.0.0.1:${s.address().port}${path}`, { headers: user ? { 'x-user': user } : {} }); return { status: r.status, body: await r.json() }; };
    return { w, get, app };
  }

  it('head, changes, snapshot and the 410 / 400 / 404 answers', async () => {
    const { w, get } = await serve();
    await w.put('a'); await w.put('s', { secret: true });
    expect((await get('/api/sync/head')).body).toEqual({ head: 2, entities: ['item'] });
    const ch = await get('/api/sync/changes?since=0&entity=item', 'bob');
    expect(ch.body.changes.map((c) => [c.id, c.op])).toEqual([['a', 'upsert'], ['s', 'delete']]);
    expect((await get('/api/sync/snapshot/item?limit=1')).body.nextCursor).toBe('a');
    expect((await get('/api/sync/snapshot/nope')).status).toBe(404);
    expect((await get('/api/sync/changes?since=-1')).status).toBe(400);
    expect((await get('/api/sync/changes?limit=0')).status).toBe(400);
    await w.sync.purge({ now: Date.now() + 40 * 86_400_000 });
    const gone = await get('/api/sync/changes?since=0');
    expect(gone.status).toBe(410);
    expect(gone.body.error).toBe('CURSOR_EXPIRED');
  });

  it('the routes are described in the API document, none missing', async () => {
    const { w, app } = await serve();
    expect(Object.keys(w.api.document().paths)).toEqual(expect.arrayContaining(['/api/sync/head', '/api/sync/changes', '/api/sync/snapshot/{entity}']));
    expect(w.api.drift(app, { ignore: [] })).toEqual({ undocumented: [], stale: [] });
  });
});
