import { createHttpClient, assertBaseUrl, IntegrationError, safeUrl } from './http-client.js';

/**
 * 1С:Предприятие, standard OData interface (OData v3, platform 8.3.5+; the same on 8.3 and 8.5).
 * Base URL: `https://<host>/<publication>/odata/standard.odata`. Auth: HTTP Basic with a dedicated service user
 * (role with full rights or `УдаленныйДоступOData`); the password comes from the config as `env:NAME`.
 *
 * The entity names (`Catalog_Номенклатура`, `Document_ПоступлениеТоваровУслуг`, ...) differ between configurations and
 * versions, so nothing is hardcoded: `entitySets()` reads them from `$metadata` of the real base.
 * 1С has no batch and no documented rate limits: writes go one record at a time, reads are paged ($top/$skip).
 */

/** Value -> OData v3 literal. Strings get doubled apostrophes; Date -> datetime'..'; { guid } -> guid'..'. */
export function literal(v) {
  if (v === null || v === undefined) return 'null';
  if (v instanceof Date) return `datetime'${v.toISOString().slice(0, 19)}'`;
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new IntegrationError('BAD_VALUE', 'odata: number is not finite'); return String(v); }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'object' && typeof v.guid === 'string') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.guid)) throw new IntegrationError('BAD_VALUE', 'odata: not a guid');
    return `guid'${v.guid}'`;
  }
  if (typeof v === 'object' && typeof v.datetime === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v.datetime)) throw new IntegrationError('BAD_VALUE', 'odata: datetime must be yyyy-mm-ddThh:mm:ss');
    return `datetime'${v.datetime}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

const OPS = new Set(['eq', 'ne', 'gt', 'ge', 'lt', 'le']);
/**
 * Safe `$filter` builder. `[{ field, op, value }, ...]` joined with `and`; ops eq ne gt ge lt le, `startswith`, `endswith`, `substringof`.
 * Field names must be plain identifiers (letters incl. Cyrillic, digits, underscore, `/` for a path).
 */
export function buildFilter(conds) {
  return (conds ?? []).map(({ field, op = 'eq', value }) => {
    if (!/^[\p{L}_][\p{L}\p{N}_]*(\/[\p{L}_][\p{L}\p{N}_]*)*$/u.test(String(field))) throw new IntegrationError('BAD_FIELD', `odata: bad field name "${String(field).slice(0, 40)}"`);
    if (OPS.has(op)) return `${field} ${op} ${literal(value)}`;
    if (op === 'startswith' || op === 'endswith') return `${op}(${field},${literal(String(value))})`;
    if (op === 'substringof') return `substringof(${literal(String(value))},${field})`;
    throw new IntegrationError('BAD_OP', `odata: unsupported operator "${op}"`);
  }).join(' and ');
}

function resourcePath(name) {
  if (!/^[A-Za-z]+_[\p{L}\p{N}_]+$/u.test(name)) throw new IntegrationError('BAD_ENTITY', `odata: bad entity name "${String(name).slice(0, 60)}" (expected like Catalog_Номенклатура)`);
  return encodeURIComponent(name);
}
const key = (id) => `(${literal({ guid: id })})`;

/** @param {{ baseUrl: string, user: string, password: string, allowHttpHosts?: string[], timeoutMs?: number, pageSize?: number, http?: { request: Function } }} o */
export function createOnecOData(o) {
  const base = assertBaseUrl(o.baseUrl, { allowHttpHosts: o.allowHttpHosts, what: 'onec-odata' });
  const root = `${base.origin}${base.pathname.replace(/\/+$/, '')}`;
  const auth = `Basic ${Buffer.from(`${o.user}:${o.password}`, 'utf8').toString('base64')}`;
  const http = o.http ?? createHttpClient({ what: 'onec-odata', timeoutMs: o.timeoutMs ?? 60_000, retries: 3 });
  const pageSize = o.pageSize ?? 100;

  function fail(res, what) {
    const m = res.json?.['odata.error']?.message?.value ?? res.json?.error?.message?.value ?? res.text.slice(0, 200).replace(/\s+/g, ' ');
    const code = res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : res.status === 501 ? 'NOT_IMPLEMENTED' : `HTTP_${res.status}`;
    const hint = res.status === 401 ? ' (check the service user and password; the user needs the role УдаленныйДоступOData)' : res.status === 404 ? ' (check the publication name and that the object is exposed via the standard OData interface)' : '';
    throw new IntegrationError(code, `onec-odata ${what}: ${m || `HTTP ${res.status}`}${hint}`, { status: res.status });
  }
  const hdr = (extra) => ({ authorization: auth, accept: 'application/json', ...extra });

  async function get(path, query) {
    const q = new URLSearchParams({ $format: 'json', ...query }).toString().replace(/\+/g, '%20');
    const res = await http.request('GET', `${root}/${path}?${q}`, { headers: hdr() });
    if (res.status >= 400) fail(res, `GET ${path.split('(')[0]}`);
    return res.json;
  }

  /** Entity set names from `$metadata`; use it to discover the real names of the base. */
  async function entitySets() {
    const res = await http.request('GET', `${root}/$metadata`, { headers: { authorization: auth, accept: 'application/xml' } });
    if (res.status >= 400) fail(res, 'GET $metadata');
    return [...res.text.matchAll(/<EntitySet\s+Name="([^"]+)"/g)].map((m) => m[1]).sort();
  }
  /** Quick connectivity/permission check: fetches $metadata and counts the entity sets. */
  async function ping() { const sets = await entitySets(); return { ok: true, entitySets: sets.length, url: safeUrl(root) }; }

  /** One page. `filter` is a string or a list of conditions. Returns { items, total? }. */
  async function select(entity, { filter, top = pageSize, skip = 0, orderby, select: fields, count = false } = /** @type {{filter?: any, top?: number, skip?: number, orderby?: string, select?: string[], count?: boolean}} */ ({})) {
    const q = { $top: String(top), $skip: String(skip) };
    const f = Array.isArray(filter) ? buildFilter(filter) : filter;
    if (f) q.$filter = f;
    if (orderby) q.$orderby = orderby;
    if (fields?.length) q.$select = fields.join(',');
    if (count) q.$inlinecount = 'allpages';
    const j = await get(resourcePath(entity), q);
    return { items: j?.value ?? [], total: j?.['odata.count'] !== undefined ? Number(j['odata.count']) : undefined };
  }
  /** Every record, page by page. */
  async function* iterate(entity, opts = {}) {
    const top = opts.top ?? pageSize; let skip = 0; let n = 0;
    for (;;) {
      const { items } = await select(entity, { ...opts, top, skip });
      for (const it of items) { yield it; if (++n >= (opts.maxItems ?? Infinity)) return; }
      if (items.length < top) return;
      skip += top;
    }
  }
  async function getById(entity, id) { return get(`${resourcePath(entity)}${key(id)}`, {}); }

  async function write(method, path, body, what) {
    const res = await http.request(method, `${root}/${path}${path.includes('?') ? '&' : '?'}$format=json`, { headers: hdr({ 'content-type': 'application/json' }), body: body === undefined ? undefined : JSON.stringify(body), retry: false });
    if (res.status >= 400) fail(res, what);
    return res.json;
  }
  /** Create. Do not send Ref_Key / DataVersion. Not retried automatically (a repeat could duplicate): use an own external-id check first. */
  const create = (entity, data) => write('POST', resourcePath(entity), data, `create ${entity}`);
  /** Update only the given fields (PATCH). For a tabular section 1С needs ALL its rows. */
  const update = (entity, id, data) => write('PATCH', `${resourcePath(entity)}${key(id)}`, data, `update ${entity}`);
  /** Delete at once (1С does not mark for deletion through OData). */
  const remove = (entity, id) => write('DELETE', `${resourcePath(entity)}${key(id)}`, undefined, `delete ${entity}`);
  const post = (entity, id, { operational = false } = {}) => write('POST', `${resourcePath(entity)}${key(id)}/Post${operational ? '?PostingModeOperational=true' : ''}`, undefined, `post ${entity}`);
  const unpost = (entity, id) => write('POST', `${resourcePath(entity)}${key(id)}/Unpost`, undefined, `unpost ${entity}`);

  return { entitySets, ping, select, iterate, getById, create, update, remove, post, unpost, describe: () => ({ type: 'onec-odata', url: safeUrl(root) }) };
}
