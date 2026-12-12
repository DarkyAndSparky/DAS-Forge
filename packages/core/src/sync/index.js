import { createHash } from 'node:crypto';
import { z } from 'zod';
import { asyncDb } from '../database/async.js';
import { sendError } from '../http/respond.js';

/**
 * Offline synchronisation for clients (a warehouse, a round without a network): a change feed plus ETag helpers.
 *
 * How a client works:
 *  1. First run: `GET {base}/sync/snapshot/:entity` page by page (`cursor`); the first answer's `head` is remembered.
 *  2. Later: `GET {base}/sync/changes?since=<head>` -> `{ changes, next, hasMore, head }`; each change is `{ seq, entity, id, op, record }`
 *     with `op` `upsert` (with the record as THIS person may see it) or `delete` (deleted, or no longer visible to them); the client keeps `next`.
 *  3. A cursor older than the retention is answered 410 `CURSOR_EXPIRED`: start again from the snapshot.
 *  4. Offline edits are sent with `If-Match: <ETag>` (see `etagOf`, `checkIfMatch`) and `Idempotency-Key`: 412 means somebody changed it meanwhile.
 *
 * Call `record` INSIDE the transaction that changes the record (`asyncDb(db).transaction(...)`): if the feed entry cannot be
 * written, the change is rolled back and the caller sees the error - a record never changes without its feed entry.
 *
 * The server side: the feed only says WHAT changed (entity, id, op); the data is read through the entity's provider at pull time, so
 * every person gets only what they may see. Writers call `record(...)`; for the entity store use `entityHooks(name)` as its `hooks`.
 *
 * Limit: with a database that has several connections (PostgreSQL) a hook may record a change a moment before the writing
 * transaction commits; a client that pulls exactly then sees the old state until the next change of that record. Call `record` after the commit
 * when that matters.
 *
 * @param {object} o
 * @param {Record<string, any>} o.db
 * @param {number} [o.retentionDays=30]
 * @param {Record<string, any>} [o.api] - a `createApiDescription()`
 * @param {(err: Error, info: {entity: string, id: string|number, op: string}) => void} [o.onFailure] - called when a change could not be written to the feed (the error is still thrown): count it in a metric
 */
export function createSync({ db, retentionDays = 30, api = null, onFailure = null } = {}) {
  if (!db) throw new TypeError('createSync: db is required');
  const a = asyncDb(db);
  const providers = new Map();
  let ready = null;
  const init = () => (ready ??= (async () => {
    await a.exec(`CREATE TABLE IF NOT EXISTS change_feed (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL, entity_id TEXT NOT NULL, op TEXT NOT NULL, changed_at INTEGER NOT NULL
    )`);
    await a.exec('CREATE INDEX IF NOT EXISTS idx_change_feed_entity ON change_feed (entity, seq)');
    await a.exec('CREATE TABLE IF NOT EXISTS change_feed_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)');
  })());

  /**
   * What a client may read of one kind of record.
   * @param {string} name
   * @param {{ get(user, id): Promise<object|null>|object|null, page(user, { cursor, limit }): Promise<{ items: object[], next: string|null }>|{ items: object[], next: string|null } }} provider
   *  `get` returns the record as this person may see it, or null (missing or hidden); `page` lists records in a stable order, `next` is the cursor of the next page or null.
   */
  function register(name, provider) {
    if (!/^[a-z][a-z0-9_-]{0,40}$/i.test(name)) throw new TypeError(`sync.register: bad entity name "${name}"`);
    if (typeof provider?.get !== 'function' || typeof provider?.page !== 'function') throw new TypeError('sync.register: the provider needs get() and page()');
    providers.set(name, provider);
  }

  /** Notes that a record changed. @param {'upsert'|'delete'} [op='upsert'] */
  async function record(entity, id, op = 'upsert') {
    if (op !== 'upsert' && op !== 'delete') throw new TypeError('sync.record: op is upsert or delete');
    try {
      await init();
      await a.run('INSERT INTO change_feed (entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?)', [entity, String(id), op, Date.now()]);
    } catch (err) {
      try { onFailure?.(/** @type {Error} */ (err), { entity, id, op }); } catch { /* a failing counter must not hide the error */ }
      throw err; // never swallowed: call it inside the transaction of the change so both are undone together
    }
  }

  /** `hooks` for an entity descriptor: every create, update and delete lands in the feed. */
  function entityHooks(name) {
    return {
      afterCreate: ({ record: r }) => record(name, r.id, 'upsert'),
      afterUpdate: ({ record: r }) => record(name, r.id, 'upsert'),
      afterDelete: ({ record: r }) => record(name, r.id, 'delete'),
    };
  }

  async function head() { await init(); const r = await a.get('SELECT MAX(seq) AS m FROM change_feed'); return Number(r?.m ?? 0); }
  async function floor() { await init(); const r = await a.get("SELECT v FROM change_feed_meta WHERE k = 'purged_to'"); return Number(r?.v ?? 0); }

  /** Removes entries older than the retention; a cursor before them has to start again. @returns {Promise<number>} how many */
  async function purge({ now = Date.now() } = {}) {
    await init();
    const cutoff = now - retentionDays * 86_400_000;
    const last = await a.get('SELECT MAX(seq) AS m FROM change_feed WHERE changed_at < ?', [cutoff]);
    if (last?.m == null) return 0;
    const res = await a.run('DELETE FROM change_feed WHERE seq <= ?', [Number(last.m)]);
    await a.run("INSERT INTO change_feed_meta (k, v) VALUES ('purged_to', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", [Number(last.m)]);
    return Number(res.changes ?? 0);
  }

  /**
   * The changes after `since`, as `user` may see them.
   * @throws {Error} code CURSOR_EXPIRED
   */
  async function changes({ user, since = 0, limit = 200, entities = null }) {
    await init();
    if (since < await floor()) throw Object.assign(new Error('the cursor is older than the retention'), { code: 'CURSOR_EXPIRED' });
    const names = [...providers.keys()].filter((n) => !entities || entities.includes(n));
    if (!names.length) return { changes: [], next: since, hasMore: false, head: await head() };
    const rows = await a.all(`SELECT seq, entity, entity_id, op FROM change_feed WHERE seq > ? AND entity IN (${names.map(() => '?').join(',')}) ORDER BY seq LIMIT ?`, [since, ...names, limit + 1]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const next = page.length ? Number(page[page.length - 1].seq) : since;
    // one entry per record: the latest wins (the client only needs the end state)
    const latest = new Map();
    for (const r of page) latest.set(`${r.entity}\0${r.entity_id}`, r);
    const out = [];
    for (const r of latest.values()) {
      const base = { seq: Number(r.seq), entity: r.entity, id: r.entity_id };
      if (r.op === 'delete') { out.push({ ...base, op: 'delete' }); continue; }
      const rec = await providers.get(r.entity).get(user, r.entity_id);
      out.push(rec ? { ...base, op: 'upsert', record: rec, etag: etagOf(rec) } : { ...base, op: 'delete' }); // gone or no longer visible
    }
    return { changes: out.sort((x, y) => x.seq - y.seq), next, hasMore, head: await head() };
  }

  async function snapshot({ user, entity, cursor = null, limit = 200 }) {
    await init();
    const p = providers.get(entity);
    if (!p) return null;
    const { items, next } = await p.page(user, { cursor, limit });
    return { items: items.map((rec) => ({ record: rec, etag: etagOf(rec) })), nextCursor: next ?? null, head: await head() };
  }

  const Q = z.object({ since: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(500).default(200), entity: z.string().max(200).optional() });
  const SnapQ = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) });

  function mount({ app, requireAuth, basePath = '/api/sync' }) {
    if (api) describe(api, basePath);
    app.get(`${basePath}/head`, requireAuth(), async (_req, res, next) => { try { res.json({ head: await head(), entities: [...providers.keys()] }); } catch (e) { next(e); } });
    app.get(`${basePath}/changes`, requireAuth(), async (req, res, next) => {
      try {
        const q = Q.safeParse(req.query);
        if (!q.success) return sendError(req, res, 400, { error: 'VALIDATION', fields: [] });
        res.json(await changes({ user: req.user, since: q.data.since, limit: q.data.limit, entities: q.data.entity ? q.data.entity.split(',') : null }));
      } catch (e) { if (e?.code === 'CURSOR_EXPIRED') return res.status(410).json({ error: e.code }); next(e); }
    });
    app.get(`${basePath}/snapshot/:entity`, requireAuth(), async (req, res, next) => {
      try {
        const q = SnapQ.safeParse(req.query);
        if (!q.success) return sendError(req, res, 400, { error: 'VALIDATION', fields: [] });
        const s = await snapshot({ user: req.user, entity: req.params.entity, cursor: q.data.cursor ?? null, limit: q.data.limit });
        if (!s) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
        res.json(s);
      } catch (e) { next(e); }
    });
  }

  return { ready: init, register, record, entityHooks, changes, snapshot, head, purge, mount };
}

const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));

/** The ETag of a record: its `version` when it has one, else a hash of its content. */
export function etagOf(record) {
  if (record && Number.isInteger(record.version)) return `"v${record.version}"`;
  return `"${createHash('sha256').update(stable(record)).digest('hex').slice(0, 20)}"`;
}

const tags = (h) => String(h ?? '').split(',').map((s) => s.trim().replace(/^W\//, '')).filter(Boolean);

/** `GET` with `If-None-Match`: when the client already has this version, answers 304 and returns true. Otherwise sets `ETag` and returns false. */
export function conditionalGet(req, res, record) {
  const tag = etagOf(record);
  if (typeof res.set === 'function') res.set('ETag', tag);
  const inm = tags(req.headers?.['if-none-match']);
  if (inm.includes('*') || inm.includes(tag)) { res.status(304).end(); return true; }
  return false;
}

/**
 * A write with `If-Match`: true when it may go on. Without the header a write is allowed (`required: false`) or answered 428;
 * with a stale tag it is answered 412 and false is returned (the answer is sent).
 */
export function checkIfMatch(req, res, currentRecord, { required = false } = {}) {
  const im = tags(req.headers?.['if-match']);
  if (!im.length) {
    if (!required) return true;
    res.status(428).json({ error: 'PRECONDITION_REQUIRED' });
    return false;
  }
  if (im.includes('*') || im.includes(etagOf(currentRecord))) return true;
  res.status(412).json({ error: 'PRECONDITION_FAILED', etag: etagOf(currentRecord) });
  return false;
}

function describe(api, b) {
  const tags = ['sync'];
  const err = (d) => ({ description: d, schema: z.object({ error: z.string() }) });
  api.route({ method: 'get', path: `${b}/head`, tags, auth: 'either', summary: 'The newest change number and the synchronised entities', responses: { 200: { description: 'Head', schema: z.object({ head: z.number(), entities: z.array(z.string()) }) } } });
  api.route({ method: 'get', path: `${b}/changes`, tags, auth: 'either', summary: 'Changes after a cursor, as this person may see them', responses: { 200: { description: 'Changes', schema: z.object({ changes: z.array(z.object({ seq: z.number(), entity: z.string(), id: z.string(), op: z.enum(['upsert', 'delete']), record: z.unknown().optional(), etag: z.string().optional() })), next: z.number(), hasMore: z.boolean(), head: z.number() }) }, 410: err('The cursor is older than the retention: start from the snapshot') } });
  api.route({ method: 'get', path: `${b}/snapshot/:entity`, tags, auth: 'either', summary: 'All records of one entity, page by page', responses: { 200: { description: 'Page', schema: z.object({ items: z.array(z.object({ record: z.unknown(), etag: z.string() })), nextCursor: z.string().nullable(), head: z.number() }) }, 404: err('No such entity') } });
}
