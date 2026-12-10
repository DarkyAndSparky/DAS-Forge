import { createHttpClient, assertBaseUrl, IntegrationError, safeUrl } from './http-client.js';

/**
 * 1С:Предприятие, own HTTP service (D3). Where OData is not enough (a posting with checks, a lookup by several fields, a
 * report), the 1С developer publishes an HTTP service and this client calls it. Form of the address (1С documentation):
 * `https://<host>/<publication>/hs/<root URL of the service>/<template>`; pass everything up to and including the root URL
 * as `baseUrl`. Auth: HTTP Basic with a service user; the password comes from the config as `env:NAME`.
 *
 * Contract with the 1С side (the ready-made module is docs/templates/onec-http-service.bsl): JSON in and out; a good answer
 * is 2xx with any JSON; an error is a status 4xx/5xx and a body `{"error": "text"}` (or `{"message": ...}`); the service has a
 * `GET <base>/ping` that returns `{"ok": true, "configuration": "...", "version": "...", "platform": "..."}`.
 *
 * Writes are not repeated by themselves (a repeat could create a second record). Pass an `idempotencyKey`: it is sent as the
 * `Idempotency-Key` header, the 1С module must keep it (see the module), and then a repeat after a network failure is safe,
 * so the client repeats such a request.
 *
 * @param {{ baseUrl: string, user: string, password: string, allowHttpHosts?: string[], timeoutMs?: number, http?: { request: Function } }} o
 */
export function createOnecHttp(o) {
  const base = assertBaseUrl(o.baseUrl, { allowHttpHosts: o.allowHttpHosts, what: 'onec-http' });
  if (!/\/hs\/[^/]+/.test(base.pathname)) throw new IntegrationError('BAD_URL', 'onec-http: the address must look like https://<host>/<publication>/hs/<root URL of the HTTP service>');
  const root = `${base.origin}${base.pathname.replace(/\/+$/, '')}`;
  const auth = `Basic ${Buffer.from(`${o.user}:${o.password}`, 'utf8').toString('base64')}`;
  const http = o.http ?? createHttpClient({ what: 'onec-http', timeoutMs: o.timeoutMs ?? 60_000, retries: 3 });

  function fail(res, what) {
    // a service that echoes the request must not carry the password into our messages, logs and the admin page
    const scrub = (s) => [o.password, auth, Buffer.from(`${o.user}:${o.password}`).toString('base64')].reduce((t, secret) => (secret ? String(t).split(secret).join('***') : t), String(s));
    const m0 = res.json?.error ?? res.json?.message ?? res.text.slice(0, 200).replace(/\s+/g, ' ');
    const m = typeof m0 === 'string' ? scrub(m0) : m0;
    const code = res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : res.status === 409 ? 'CONFLICT' : res.status === 422 ? 'REJECTED' : `HTTP_${res.status}`;
    const hint = res.status === 401 ? ' (check the service user and password and that the service allows this user)'
      : res.status === 404 ? ' (check the publication name, the root URL and the template of the HTTP service; the service must be published: "Публиковать HTTP-сервисы по умолчанию")' : '';
    throw new IntegrationError(code, `onec-http ${what}: ${typeof m === 'string' && m ? m : `HTTP ${res.status}`}${hint}`, { status: res.status });
  }

  function url(path, query) {
    const p = String(path ?? '').replace(/^\/+/, '');
    if (p.split('/').some((s) => s === '..' || s === '.')) throw new IntegrationError('BAD_PATH', 'onec-http: bad path');
    const q = query && Object.keys(query).length ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString().replace(/\+/g, '%20')}` : '';
    return `${root}/${p.split('/').map(encodeURIComponent).join('/')}${q}`;
  }

  async function call(method, path, { query, body, idempotencyKey } = /** @type {{query?: Record<string, any>, body?: any, idempotencyKey?: string}} */ ({})) {
    if (idempotencyKey !== undefined && !/^[A-Za-z0-9._:-]{8,100}$/.test(idempotencyKey)) throw new IntegrationError('BAD_KEY', 'onec-http: idempotencyKey must be 8-100 characters: letters, digits, . _ : -');
    const headers = { authorization: auth, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json; charset=utf-8';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    const res = await http.request(method, url(path, query), { headers, body: body === undefined ? undefined : JSON.stringify(body), retry: method === 'GET' ? true : Boolean(idempotencyKey) });
    if (res.status >= 400) fail(res, `${method} ${String(path).split('?')[0]}`);
    return res.json ?? (res.text ? { text: res.text } : null);
  }

  return {
    get: (path, query) => call('GET', path, { query }),
    post: (path, body, opts = {}) => call('POST', path, { body, idempotencyKey: opts.idempotencyKey, query: opts.query }),
    put: (path, body, opts = {}) => call('PUT', path, { body, idempotencyKey: opts.idempotencyKey, query: opts.query }),
    delete: (path, opts = {}) => call('DELETE', path, { idempotencyKey: opts.idempotencyKey, query: opts.query }),
    /** Connectivity, rights and the platform: GET <base>/ping. */
    async ping() { const j = await call('GET', 'ping'); return { ok: true, ...(j && typeof j === 'object' ? { configuration: j.configuration, version: j.version, platform: j.platform } : {}), url: safeUrl(root) }; },
    describe: () => ({ type: 'onec-http', url: safeUrl(root) }),
  };
}
