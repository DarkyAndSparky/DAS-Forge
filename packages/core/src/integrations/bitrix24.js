import { createHttpClient, assertBaseUrl, IntegrationError, safeUrl } from './http-client.js';

/**
 * Bitrix24 REST over an inbound webhook (cloud and box alike): `https://<portal>/rest/<user>/<code>/<method>.json`.
 * The webhook URL is a secret: keep it in the config as `env:NAME`, it is never put into messages.
 *
 * Limits honoured: batch of at most 50 commands (no nesting); lists come 50 per page (`next`); a client-side leaky bucket
 * (default threshold 50, drain 2 per second - the cloud "standard" plan; raise for Enterprise, or set `bucket: null` for a
 * box where the limiter is off); QUERY_LIMIT_EXCEEDED (503) and OPERATION_TIME_LIMIT (429) are retried / reported.
 */

const BATCH_MAX = 50;

function flatten(params, prefix, out) {
  if (params === undefined || params === null) return out;
  if (typeof params === 'object') {
    for (const [k, v] of Object.entries(params)) flatten(v, prefix ? `${prefix}[${k}]` : k, out);
  } else out.push([prefix, String(params)]);
  return out;
}
/** Bitrix wants PHP-style nesting: `filter[>=ID]=5`, `select[0]=ID`. */
export function encodeParams(params) {
  return flatten(params, '', []).map(([k, v]) => `${encodeURIComponent(k).replace(/%5B/g, '[').replace(/%5D/g, ']')}=${encodeURIComponent(v)}`).join('&');
}

/**
 * @param {{ webhookUrl?: string, allowHttpHosts?: string[], bucket?: {threshold?:number, drainPerSec?:number}|null,
 *   now?: ()=>number, sleep?: (ms:number)=>Promise<void>, http?: { request: Function }, retries?: number,
 *   oauth?: { access: Function, refresh: Function } }} o
 */
export function createBitrix24(o) {
  // OAuth (a local application): `o.oauth` from createBitrix24OAuth gives the REST base and a live token per call; otherwise a webhook.
  let root = null;
  if (!o.oauth) {
    const base = assertBaseUrl(o.webhookUrl, { allowHttpHosts: o.allowHttpHosts, what: 'bitrix24' });
    if (!/\/rest\/\d+\/[^/]+\/?$/.test(base.pathname)) throw new IntegrationError('BAD_URL', 'bitrix24: the webhook URL must look like https://<portal>/rest/<user id>/<code>/');
    root = `${base.origin}${base.pathname.replace(/\/?$/, '/')}`;
  }
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const http = o.http ?? createHttpClient({ what: 'bitrix24', retries: o.retries ?? 4, sleep: o.sleep, retryUnsafe: true });
  const bucketCfg = o.bucket === null ? null : { threshold: 50, drainPerSec: 2, ...(o.bucket ?? {}) };
  let level = 0; let last = now();

  async function throttle(cost) {
    if (!bucketCfg) return;
    const t = now(); level = Math.max(0, level - ((t - last) / 1000) * bucketCfg.drainPerSec); last = t;
    if (level + cost > bucketCfg.threshold) {
      const wait = Math.ceil(((level + cost - bucketCfg.threshold) / bucketCfg.drainPerSec) * 1000);
      await sleep(wait);
      level = Math.max(0, level - (wait / 1000) * bucketCfg.drainPerSec); last = now();
    }
    level += cost;
  }

  function fail(res, method) {
    const j = res.json;
    const code = j?.error ?? `HTTP_${res.status}`;
    const msg = j?.error_description ?? `HTTP ${res.status}`;
    throw new IntegrationError(String(code), `bitrix24 ${method}: ${msg}`, { status: res.status, retryable: res.status === 503 || res.status === 429 });
  }

  /** One REST call. Returns the whole answer (`result`, `next`, `total`, `time`). */
  /** One HTTP exchange; with OAuth the token goes in `auth` and an expired one is renewed and the call repeated once. */
  async function send(method, build) {
    for (let attempt = 0; ; attempt++) {
      let base = root; let auth = null;
      if (o.oauth) { const a = await o.oauth.access(); base = a.endpoint; auth = a.token; }
      const res = await http.request('POST', `${base}${method}.json`, build(auth));
      if (o.oauth && attempt === 0 && res.status === 401 && ['expired_token', 'invalid_token'].includes(String(res.json?.error))) { await o.oauth.refresh(); continue; }
      return res;
    }
  }

  async function call(method, params = {}) {
    await throttle(1);
    const res = await send(method, (auth) => ({ headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: encodeParams(auth ? { ...params, auth } : params) }));
    if (res.status >= 400 || res.json?.error) {
      if (res.json?.error === 'OPERATION_TIME_LIMIT') throw new IntegrationError('OPERATION_TIME_LIMIT', `bitrix24 ${method}: operating-time limit reached, wait about 5 minutes`, { status: res.status, retryable: true, waitMs: 300_000 });
      fail(res, method);
    }
    return res.json;
  }

  /** Up to 50 commands in one request: [{ key, method, params }]. Returns { key: result }, throws on the first failed command unless `halt:false` and `collect:true`. */
  async function batch(commands, { halt = false, collect = false } = {}) {
    if (!Array.isArray(commands) || commands.length === 0) return {};
    if (commands.length > BATCH_MAX) throw new IntegrationError('BATCH_TOO_LARGE', `bitrix24 batch: at most ${BATCH_MAX} commands per request (got ${commands.length}); use callBatchAll`);
    const cmd = {};
    for (const c of commands) {
      if (c.method === 'batch') throw new IntegrationError('BATCH_NESTED', 'bitrix24 batch: nesting is not allowed');
      const q = encodeParams(c.params ?? {});
      cmd[c.key] = q ? `${c.method}?${q}` : c.method;
    }
    await throttle(1);
    const res = await send('batch', (auth) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ halt: halt ? 1 : 0, cmd, ...(auth ? { auth } : {}) }) }));
    if (res.status >= 400 || res.json?.error) fail(res, 'batch');
    const r = res.json?.result ?? {};
    const errors = r.result_error ?? {};
    // HTTP is 200 even when some commands failed: check each one.
    if (Object.keys(errors).length && !collect) {
      const [k, v] = Object.entries(errors)[0];
      throw new IntegrationError(String(v?.error ?? 'BATCH_COMMAND_FAILED'), `bitrix24 batch: command "${k}" failed: ${v?.error_description ?? v?.error ?? JSON.stringify(v)}`, { errors });
    }
    return collect ? { result: r.result ?? {}, errors } : (r.result ?? {});
  }

  /** Any number of commands, split into chunks of 50. */
  async function batchAll(commands, opts) {
    const out = collect(opts) ? { result: {}, errors: {} } : {};
    for (let i = 0; i < commands.length; i += BATCH_MAX) {
      const part = await batch(commands.slice(i, i + BATCH_MAX), opts);
      if (collect(opts)) { Object.assign(out.result, part.result); Object.assign(out.errors, part.errors); } else Object.assign(out, part);
    }
    return out;
  }
  function collect(opts) { return Boolean(opts?.collect); }

  /** Async iterator over a list method, 50 per page, following `next`. Large exports: filter by `>ID` and order by ID instead of huge `start`. */
  async function* list(method, params = {}, { maxItems = Infinity } = {}) {
    let start = 0; let n = 0;
    for (;;) {
      const r = await call(method, { ...params, start });
      const items = Array.isArray(r.result) ? r.result : Array.isArray(r.result?.items) ? r.result.items : Object.values(r.result?.tasks ?? r.result ?? {});
      for (const it of items) { yield it; if (++n >= maxItems) return; }
      if (r.next === undefined || r.next === null) return;
      start = r.next;
    }
  }

  const describe = () => (o.oauth ? { type: 'bitrix24-oauth', url: 'OAuth (the portal is taken from the stored tokens)' } : { type: 'bitrix24-webhook', url: safeUrl(root) });
  return { call, batch, batchAll, list, describe };
}
