import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { createLinkStore, createOnecSync, hashData } from '../src/integrations/links.js';
import { IntegrationError } from '../src/integrations/http-client.js';

/** a small imitation of 1С over OData: a table of records with Ref_Keys */
function fakeOData({ failCreateOnce = false } = {}) {
  const rows = new Map(); let n = 0; const log = [];
  return {
    rows, log,
    async create(entity, data) { log.push(['create', entity]); if (failCreateOnce) { failCreateOnce = false; throw new IntegrationError('NETWORK', 'down'); } const k = `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`; rows.set(k, { entity, Ref_Key: k, ...data }); return { Ref_Key: k, ...data }; },
    async update(entity, key, data) { log.push(['update', entity, key]); if (!rows.has(key)) throw new IntegrationError('NOT_FOUND', 'gone', { status: 404 }); Object.assign(rows.get(key), data); return {}; },
    async select(entity, { filter }) { const { field, value } = filter[0]; return { items: [...rows.values()].filter((r) => r.entity === entity && r[field] === value) }; },
  };
}
const setup = (o) => { const db = createSqliteAdapter({ file: ':memory:' }); const links = createLinkStore({ db }); const odata = fakeOData(o); return { db, links, odata, sync: createOnecSync({ odata, links, integrationId: 'one' }) }; };
const E = 'Catalog_Номенклатура';

describe('link store and safe write to 1С (D5)', () => {
  it('stores, finds, lists and removes links; the same id in another integration or entity is separate', async () => {
    const { links } = setup();
    await links.set('one', E, 'A-1', 'ref-1', { hash: 'h' });
    await links.set('one', E, 'A-1', 'ref-2', { hash: 'h2' });
    await links.set('two', E, 'A-1', 'ref-x');
    await links.set('one', 'Document_X', 'A-1', 'ref-d');
    expect(await links.get('one', E, 'A-1')).toMatchObject({ refKey: 'ref-2', hash: 'h2' });
    expect((await links.byRefKey('one', E, 'ref-2')).externalId).toBe('A-1');
    expect((await links.list('one')).map((l) => l.refKey).sort()).toEqual(['ref-2', 'ref-d']);
    expect((await links.list('one', { entity: E })).length).toBe(1);
    await links.remove('one', E, 'A-1');
    expect(await links.get('one', E, 'A-1')).toBeNull();
    expect(await links.get('two', E, 'A-1')).not.toBeNull();
  });
  it('the hash does not depend on the order of keys', () => {
    expect(hashData({ a: 1, b: { c: 2, d: [1, { y: 1, x: 2 }] } })).toBe(hashData({ b: { d: [1, { x: 2, y: 1 }], c: 2 }, a: 1 }));
    expect(hashData({ a: 1 })).not.toBe(hashData({ a: 2 }));
  });
  it('creates once, then does nothing for the same data and updates for changed data', async () => {
    const { sync, odata } = setup();
    const a = await sync.upsert(E, 'sku-1', { Description: 'Болт', Code: '1' });
    expect(a.action).toBe('created');
    const b = await sync.upsert(E, 'sku-1', { Code: '1', Description: 'Болт' });
    expect(b).toEqual({ action: 'unchanged', refKey: a.refKey });
    const c = await sync.upsert(E, 'sku-1', { Description: 'Болт М8', Code: '1' });
    expect(c).toEqual({ action: 'updated', refKey: a.refKey });
    expect(odata.rows.size).toBe(1);
    expect(odata.log.map((l) => l[0])).toEqual(['create', 'update']);
  });
  it('a repeat after a failed create does not leave a duplicate (nothing was created, nothing linked)', async () => {
    const { sync, odata, links } = setup({ failCreateOnce: true });
    await expect(sync.upsert(E, 'sku-2', { Description: 'Гайка' })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(await links.get('one', E, 'sku-2')).toBeNull();
    expect((await sync.upsert(E, 'sku-2', { Description: 'Гайка' })).action).toBe('created');
    expect(odata.rows.size).toBe(1);
  });
  it('two simultaneous calls for the same record create one record', async () => {
    const { sync, odata } = setup();
    const r = await Promise.all([1, 2, 3, 4].map(() => sync.upsert(E, 'sku-3', { Description: 'Шайба' })));
    expect(r.map((x) => x.action).sort()).toEqual(['created', 'unchanged', 'unchanged', 'unchanged']);
    expect(odata.rows.size).toBe(1);
  });
  it('different records are not blocked by each other', async () => {
    const { sync, odata } = setup();
    await Promise.all(['a', 'b', 'c'].map((id) => sync.upsert(E, id, { Description: id })));
    expect(odata.rows.size).toBe(3);
  });
  it('adopts a record that already exists in 1С (findBy) instead of creating a second one', async () => {
    const { sync, odata, links } = setup();
    const existing = await odata.create(E, { Code: 'X-9', Description: 'старое' });
    const r = await sync.upsert(E, 'ours-9', { Code: 'X-9', Description: 'новое' }, { findBy: { field: 'Code', value: 'X-9' } });
    expect(r).toEqual({ action: 'linked', refKey: existing.Ref_Key });
    expect(odata.rows.size).toBe(1);
    expect(odata.rows.get(existing.Ref_Key).Description).toBe('новое');
    expect((await links.get('one', E, 'ours-9')).refKey).toBe(existing.Ref_Key);
  });
  it('refuses to guess when the search field is not unique in 1С', async () => {
    const { sync, odata } = setup();
    await odata.create(E, { Code: 'D' }); await odata.create(E, { Code: 'D' });
    await expect(sync.upsert(E, 'z', { Code: 'D' }, { findBy: { field: 'Code', value: 'D' } })).rejects.toMatchObject({ code: 'AMBIGUOUS' });
  });
  it('creates the record again when it was deleted in 1С', async () => {
    const { sync, odata } = setup();
    const a = await sync.upsert(E, 'sku-5', { Description: 'v1' });
    odata.rows.delete(a.refKey);
    const b = await sync.upsert(E, 'sku-5', { Description: 'v2' });
    expect(b.action).toBe('recreated');
    expect(b.refKey).not.toBe(a.refKey);
  });
  it('says the key when the record was created but the link could not be saved', async () => {
    const { odata } = setup();
    const broken = { get: async () => null, set: async () => { throw new Error('disk full'); }, remove: async () => {} };
    const sync = createOnecSync({ odata, links: broken, integrationId: 'one' });
    await expect(sync.upsert(E, 'sku-6', { Description: 'x' })).rejects.toMatchObject({ code: 'LINK_NOT_SAVED', refKey: expect.stringMatching(/^0{8}-/) });
  });
  it('needs an external id; other errors of 1С pass through and keep the link', async () => {
    const { sync, links, odata } = setup();
    expect(() => sync.upsert(E, '', {})).toThrow(/external id/);
    const a = await sync.upsert(E, 'sku-7', { Description: 'v1' });
    odata.update = async () => { throw new IntegrationError('HTTP_500', 'boom'); };
    await expect(sync.upsert(E, 'sku-7', { Description: 'v2' })).rejects.toMatchObject({ code: 'HTTP_500' });
    expect((await links.get('one', E, 'sku-7')).refKey).toBe(a.refKey);
  });
});
