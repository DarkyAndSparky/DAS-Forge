import semver from 'semver';
import { z } from 'zod';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const SECURITY = { public: [], session: [{ sessionCookie: [] }], bearer: [{ deviceToken: [] }], either: [{ sessionCookie: [] }, { deviceToken: [] }] };

/**
 * The description of the HTTP API a client (desktop or mobile application) is written against, as an OpenAPI 3.1 document, and the
 * "minimum client version" gate. Describe each route once next to its code (`api.route({...})`), serve `api.handler()` (for example at
 * `/openapi.json`, behind a sign-in), and let `api.drift(app)` (a unit test) say which real routes are undocumented and which described ones
 * no longer exist, so the document cannot silently rot.
 *
 * Bodies and answers are Zod schemas, turned into JSON Schema by Zod itself (`z.toJSONSchema`): no second description to keep in step.
 *
 * @param {{ title: string, version: string, description?: string, servers?: string[] }} info  `version` is the version of the API (what clients are written against), not of the program
 */
export function createApiDescription({ title, version, description, servers = [] }) {
  if (!title || !version) throw new TypeError('createApiDescription: title and version are required');
  const routes = [];

  /**
   * @param {{ method: 'get'|'post'|'put'|'patch'|'delete', path: string, summary: string, tags?: string[], auth?: 'public'|'session'|'bearer'|'either',
   *   body?: import('zod').ZodType, query?: Record<string, { description?: string, required?: boolean }>, responses?: Record<number, { description: string, schema?: import('zod').ZodType }> }} r
   *  `path` in Express notation (`/devices/:id`).
   */
  function route(r) {
    const method = String(r?.method ?? '').toLowerCase();
    if (!METHODS.includes(method)) throw new TypeError(`api.route: method must be one of ${METHODS.join(', ')}`);
    if (typeof r.path !== 'string' || !r.path.startsWith('/')) throw new TypeError('api.route: path starts with "/"');
    if (!r.summary) throw new TypeError('api.route: summary is required');
    if (routes.some((x) => x.method === method && x.path === r.path)) throw new Error(`api.route: ${method.toUpperCase()} ${r.path} is described twice`);
    routes.push({ ...r, method, auth: r.auth ?? 'session' });
    return api;
  }

  const oaPath = (p) => p.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
  const schemaOf = (s, io = 'input') => { const { $schema, ...rest } = z.toJSONSchema(s, { io, unrepresentable: 'any' }); return rest; };

  /** The OpenAPI 3.1 document. */
  function document() {
    const paths = {};
    for (const r of [...routes].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))) {
      const params = [
        ...[...r.path.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } })),
        ...Object.entries(r.query ?? {}).map(([name, q]) => ({ name, in: 'query', required: q.required === true, description: q.description, schema: { type: 'string' } })),
      ];
      const responses = {};
      for (const [code, v] of Object.entries(r.responses ?? { 200: { description: 'OK' } })) {
        responses[code] = { description: v.description, ...(v.schema ? { content: { 'application/json': { schema: schemaOf(v.schema, 'output') } } } : {}) };
      }
      (paths[oaPath(r.path)] ??= {})[r.method] = {
        summary: r.summary,
        ...(r.tags?.length ? { tags: r.tags } : {}),
        ...(params.length ? { parameters: params } : {}),
        ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: schemaOf(r.body) } } } } : {}),
        responses,
        security: SECURITY[r.auth] ?? SECURITY.session,
      };
    }
    return {
      openapi: '3.1.0',
      info: { title, version, ...(description ? { description } : {}) },
      ...(servers.length ? { servers: servers.map((url) => ({ url })) } : {}),
      paths,
      components: { securitySchemes: { sessionCookie: { type: 'apiKey', in: 'cookie', name: 'session' }, deviceToken: { type: 'http', scheme: 'bearer', description: 'Token of a device (dft_...)' } } },
    };
  }

  /** Express handler that answers with the document. Mount it behind a sign-in. */
  const handler = () => (_req, res) => res.json(document());

  /** Real routes of an Express app against the description: `{ undocumented: ['GET /x'], stale: ['POST /y'] }`. `ignore`: routes you do not describe (strings `METHOD /path` or RegExp). */
  function drift(app, { ignore = [] } = {}) {
    const actual = new Set(listRoutes(app));
    const described = new Set(routes.map((r) => `${r.method.toUpperCase()} ${r.path}`));
    const skip = (l) => ignore.some((i) => (i instanceof RegExp ? i.test(l) : i === l));
    return { undocumented: [...actual].filter((l) => !described.has(l) && !skip(l)).sort(), stale: [...described].filter((l) => !actual.has(l)).sort() };
  }

  const api = { route, document, handler, drift, routes: () => routes.map((r) => ({ method: r.method.toUpperCase(), path: r.path })) };
  return api;
}

/** `METHOD /path` of every route registered on an Express 5 app or router (mounted routers get the prefix `(mounted)`, as in route-guards). */
export function listRoutes(appOrRouter) {
  const root = appOrRouter?.router ?? appOrRouter;
  if (!Array.isArray(root?.stack)) throw new TypeError('listRoutes: expected an Express app or router');
  const out = [];
  const walk = (layers, prefix) => {
    for (const layer of layers) {
      if (layer.route) {
        const path = prefix + (Array.isArray(layer.route.path) ? layer.route.path[0] : String(layer.route.path));
        for (const m of METHODS) if (layer.route.methods?.[m]) out.push(`${m.toUpperCase()} ${path}`);
      } else if (layer.handle && Array.isArray(layer.handle.stack)) {
        const mount = layer.path ?? layer.pathPrefix ?? '(mounted)';
        walk(layer.handle.stack, prefix + (mount === '/' ? '' : mount));
      }
    }
  };
  walk(root.stack, '');
  return out;
}

/**
 * Middleware: tells a too-old client to update, instead of letting it fail in strange ways after the server changed.
 * A client sends `X-Client-Name: desktop` and `X-Client-Version: 1.4.2`; below the minimum for that name the answer is
 * `426` with `{ error: 'CLIENT_TOO_OLD', minVersion }`. Requests without the headers (a browser) pass; a malformed version is `400`.
 * Every answer carries `X-API-Version`. `exempt` paths (the meta endpoint, the health probe) always pass, so an old client can still
 * learn what to do.
 *
 * @param {{ apiVersion: string, minimum?: Record<string,string> | ((name:string)=>string|null|undefined), exempt?: string[], serverVersion?: string }} o
 */
export function clientVersionGate({ apiVersion, minimum = {}, exempt = ['/api/meta', '/health'] }) {
  if (!semver.valid(apiVersion)) throw new TypeError('clientVersionGate: apiVersion must be a version like 1.0.0');
  const minOf = (name) => (typeof minimum === 'function' ? minimum(name) : minimum[name]) ?? null;
  return (req, res, next) => {
    res.setHeader('X-API-Version', apiVersion);
    if (exempt.includes(req.path)) return next();
    const name = req.headers?.['x-client-name'];
    const raw = req.headers?.['x-client-version'];
    if (typeof raw !== 'string' || typeof name !== 'string') return next();
    const v = semver.valid(raw.trim());
    if (!v) return res.status(400).json({ error: 'CLIENT_VERSION_INVALID' });
    const min = minOf(name.trim().toLowerCase());
    if (min && semver.lt(v, min)) {
      res.setHeader('X-Min-Client-Version', min);
      return res.status(426).json({ error: 'CLIENT_TOO_OLD', minVersion: min, clientVersion: v });
    }
    return next();
  };
}

/** `GET /api/meta` answer: what a client may ask before it signs in. Public by design: only versions, nothing about the data. */
export function apiMetaHandler({ apiVersion, serverVersion = null, minimum = {} }) {
  return (_req, res) => res.json({ apiVersion, serverVersion, minClientVersions: typeof minimum === 'function' ? {} : minimum });
}
