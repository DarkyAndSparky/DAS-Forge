import { createHash } from 'node:crypto';
import { IntegrationError } from './http-client.js';
import { asyncDb } from '../database/async.js';

/**
 * "Our ID -> the record in the other system" (D5). A write to 1С through OData has no idempotency of its own: a repeat after a
 * network failure creates a second record. The link table remembers which `Ref_Key` of 1С belongs to which record of ours, so that
 * the second call updates instead of creating.
 *
 * Table `integration_links` (integration, entity, external id) -> ref key, hash of the data last sent, time.
 * The "external id" is OUR id of the record (an order number, a row id); the ref key is the identifier 1С gave.
 *
 * @param {{ db: any }} o
 */
export function createLinkStore({ db }) {
  const adb = asyncDb(db);
  let ready = null;
  const ensure = () => (ready ??= (async () => {
    await adb.exec('CREATE TABLE IF NOT EXISTS integration_links (integration_id TEXT NOT NULL, entity TEXT NOT NULL, external_id TEXT NOT NULL, ref_key TEXT NOT NULL, data_hash TEXT, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, PRIMARY KEY (integration_id, entity, external_id))');
    await adb.exec('CREATE INDEX IF NOT EXISTS idx_integration_links_ref ON integration_links (integration_id, entity, ref_key)');
  })());
  const row = (r) => (r ? { integrationId: r.integration_id, entity: r.entity, externalId: r.external_id, refKey: r.ref_key, hash: r.data_hash ?? null, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at) } : null);
  return {
    async get(integrationId, entity, externalId) {
      await ensure();
      return row(await adb.get('SELECT * FROM integration_links WHERE integration_id = ? AND entity = ? AND external_id = ?', [integrationId, entity, String(externalId)]));
    },
    async byRefKey(integrationId, entity, refKey) {
      await ensure();
      return row(await adb.get('SELECT * FROM integration_links WHERE integration_id = ? AND entity = ? AND ref_key = ?', [integrationId, entity, refKey]));
    },
    async set(integrationId, entity, externalId, refKey, { hash = null } = {}) {
      await ensure();
      const now = Date.now();
      const upd = await adb.run('UPDATE integration_links SET ref_key = ?, data_hash = ?, updated_at = ? WHERE integration_id = ? AND entity = ? AND external_id = ?', [refKey, hash, now, integrationId, entity, String(externalId)]);
      if (!upd.changes) await adb.run('INSERT INTO integration_links (integration_id, entity, external_id, ref_key, data_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [integrationId, entity, String(externalId), refKey, hash, now, now]);
    },
    async remove(integrationId, entity, externalId) {
      await ensure();
      await adb.run('DELETE FROM integration_links WHERE integration_id = ? AND entity = ? AND external_id = ?', [integrationId, entity, String(externalId)]);
    },
    async list(integrationId, { entity, limit = 100, offset = 0 } = /** @type {{entity?: string, limit?: number, offset?: number}} */ ({})) {
      await ensure();
      const rows = await adb.all(`SELECT * FROM integration_links WHERE integration_id = ?${entity ? ' AND entity = ?' : ''} ORDER BY entity, external_id LIMIT ? OFFSET ?`, [integrationId, ...(entity ? [entity] : []), Math.min(limit, 1000), offset]);
      return rows.map(row);
    },
  };
}

/** Same data -> same hash, whatever the order of the keys. */
export function hashData(data) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' && !(v instanceof Date) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return createHash('sha256').update(JSON.stringify(sort(data))).digest('hex');
}

/**
 * Safe write into 1С over OData: create once, update afterwards.
 *
 * `upsert(entity, externalId, data, { findBy })`:
 *  1. a link exists -> the data are compared with the last sent ones: the same -> `unchanged` (nothing is sent); different -> PATCH, `updated`.
 *     When 1С no longer has the record (it was deleted there), the link is dropped and the record is created again (`recreated`).
 *  2. no link, `findBy: { field, value }` given -> 1С is searched first (by a code, an article, a number); a found record is adopted
 *     (`linked`) and updated. This is also the protection when two instances of the application write at the same time:
 *     put a unique field in 1С and give it here.
 *  3. otherwise the record is created (`created`) and the Ref_Key is remembered.
 * Two calls for the same record inside one process wait for each other, so they cannot create two records.
 *
 * @param {{ odata: any, links: ReturnType<typeof createLinkStore>, integrationId: string }} o
 */
export function createOnecSync({ odata, links, integrationId }) {
  const locks = new Map();
  /** @template T @param {string} k @param {() => Promise<T>} fn @returns {Promise<T>} */
  async function exclusive(k, fn) {
    const prev = locks.get(k) ?? Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    const chain = prev.then(() => mine);
    locks.set(k, chain);
    await prev;
    try { return await fn(); } finally { release(); if (locks.get(k) === chain) locks.delete(k); }
  }

  /** @param {string} entity @param {string|number} externalId @param {Record<string, any>} data @param {{findBy?: {field: string, value: any}}} [opts] */
  function upsert(entity, externalId, data, opts = {}) {
    if (externalId === undefined || externalId === null || String(externalId) === '') throw new IntegrationError('NO_ID', 'sync: the external id is required');
    return exclusive(`${entity}\u0000${externalId}`, async () => {
      const hash = hashData(data);
      const link = await links.get(integrationId, entity, externalId);
      if (link) {
        if (link.hash === hash) return { action: 'unchanged', refKey: link.refKey };
        try {
          await odata.update(entity, link.refKey, data);
          await links.set(integrationId, entity, externalId, link.refKey, { hash });
          return { action: 'updated', refKey: link.refKey };
        } catch (err) {
          if (err?.code !== 'NOT_FOUND') throw err;
          await links.remove(integrationId, entity, externalId);
          const res = await createNew(entity, externalId, data, hash);
          return { ...res, action: 'recreated' };
        }
      }
      if (opts.findBy) {
        const found = await odata.select(entity, { filter: [{ field: opts.findBy.field, op: 'eq', value: opts.findBy.value }], top: 2 });
        if (found.items.length > 1) throw new IntegrationError('AMBIGUOUS', `sync: ${entity} has ${found.items.length} records with ${opts.findBy.field} = ${String(opts.findBy.value).slice(0, 40)}; the field must be unique`);
        if (found.items.length === 1) {
          const refKey = found.items[0].Ref_Key;
          if (!refKey) throw new IntegrationError('NO_REF', 'sync: 1С did not return Ref_Key (is Ref_Key in $select?)');
          await odata.update(entity, refKey, data);
          await links.set(integrationId, entity, externalId, refKey, { hash });
          return { action: 'linked', refKey };
        }
      }
      return createNew(entity, externalId, data, hash);
    });
  }

  async function createNew(entity, externalId, data, hash) {
    const made = await odata.create(entity, data);
    const refKey = made?.Ref_Key;
    if (!refKey) throw new IntegrationError('NO_REF', `sync: 1С created the record but did not return Ref_Key; look for it in 1С by the data of "${String(externalId).slice(0, 40)}"`);
    try { await links.set(integrationId, entity, externalId, refKey, { hash }); } catch (err) {
      // the record exists in 1С but the link was not saved: the caller must know the key, or the next call would create a second record
      throw new IntegrationError('LINK_NOT_SAVED', `sync: ${entity} "${String(externalId).slice(0, 40)}" was created in 1С (Ref_Key ${refKey}) but the link could not be saved: ${err?.message ?? err}`, { refKey });
    }
    return { action: 'created', refKey };
  }

  return { upsert };
}
