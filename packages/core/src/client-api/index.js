import { createHash } from 'node:crypto';
import { z } from 'zod';
import { asyncDb } from '../database/async.js';
import { logAsync } from '../audit/async.js';
import { validateBody } from '../http/validation-middleware.js';
import { sendError } from '../http/respond.js';
import { KINDS, PLATFORM_LICENSE } from '../policy/defaults.js';
import { readDependencies } from '../admin/sections-ops.js';
import { CORE_VERSION } from '../version.js';
import { CORE_IDENTITY } from '../branding/core-identity.js';
import { getCompanyBrandingAsync } from '../branding/company-branding.js';
import { readableOn } from '../branding/appearance.js';
import { conditionalGet } from '../sync/index.js';

/**
 * The server side of the "minimum client" (a desktop or phone application of the platform), as JSON:
 *
 *  - `GET  {base}/legal`             (public) the documents with their versions: `{ documents: [{ kind, version, title, required, custom, updatedAt, url }] }`
 *  - `GET  {base}/legal/:kind`       (public) one document with its text (Markdown) and, for the licence, the platform's fixed part
 *  - `GET  {base}/me/legal`          what the signed-in person has to accept and what was accepted: `{ upToDate, pending, accepted }`
 *  - `POST {base}/me/legal/accept`   `{ kind, version }` records the acceptance (409 when the version is no longer current)
 *  - `GET  {base}/about`             (public) the application, the core, the licence and where the sources are
 *  - `GET  {base}/about/components`  (public) the components and their licences (needs `dependencySources`)
 *  - `GET  {base}/branding`          (public) the company's name, accent colours, support address and logos, so the application looks like the server
 *  - `GET  {base}/me/account`        the person's account; `GET {base}/me/devices`, `DELETE {base}/me/devices/:id` their own devices
 *
 * A document's version is a hash of its Russian and English text, so editing it in the administrator's section "Политики" asks everyone
 * to accept again, and accepting in one language holds for the other. Who accepted which version, when and from where is kept in
 * `legal_acceptances` and written to the journal (`legal.accept`). `requireAcceptance()` answers 428 until the required documents are accepted.
 *
 * @param {object} o
 * @param {Record<string, any>} o.db
 * @param {Record<string, any>} o.policy - `policy.createPolicy(...)`: the source of the texts
 * @param {string[]} [o.required=['license']] - kinds a person must accept
 * @param {Record<string, any>} [o.deviceTokens] - for the person's devices
 * @param {object[]} [o.dependencySources] - as for `createPolicy`
 * @param {string} [o.logoBase='/branding/logo'] - where the server serves the uploaded logos (`branding.mountLogoRoute`); `null` = no logos
 * @param {string} [o.appName] @param {string} [o.appVersion] @param {string} [o.coreVersion]
 * @param {Record<string, any>} [o.api] - a `createApiDescription()`: the routes describe themselves in it
 */
export function createClientApi({ db, policy, required = ['license'], deviceTokens = null, dependencySources = [], appName = '', appVersion = '', coreVersion = CORE_VERSION, logoBase = '/branding/logo', api = null } = {}) {
  if (!db || !policy) throw new TypeError('createClientApi: db and policy are required');
  for (const k of required) if (!KINDS.includes(k)) throw new TypeError(`createClientApi: unknown document "${k}" (use ${KINDS.join(', ')})`);
  const a = asyncDb(db);
  let ready = null;
  const init = () => (ready ??= a.exec(`CREATE TABLE IF NOT EXISTS legal_acceptances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, version TEXT NOT NULL, accepted_at INTEGER NOT NULL,
    ip TEXT, client_name TEXT, client_version TEXT,
    UNIQUE (user_id, kind, version)
  )`));

  const TITLES = { usage: { ru: 'Политика использования', en: 'Usage policy' }, cookies: { ru: 'Cookie', en: 'Cookies' }, license: { ru: 'Лицензионное соглашение', en: 'Licence agreement' }, accessibility: { ru: 'Доступность', en: 'Accessibility' } };
  const localeOf = (req) => (req.query?.lang === 'en' ? 'en' : req.query?.lang === 'ru' ? 'ru' : req.locale === 'en' ? 'en' : 'ru');

  /** The current state of one document in a language. */
  async function document(kind, locale = 'ru') {
    if (!KINDS.includes(kind)) return null;
    const [ru, en] = await Promise.all([policy.getTextAsync('ru', kind), policy.getTextAsync('en', kind)]);
    const platform = kind === 'license' ? `${PLATFORM_LICENSE.ru}\0${PLATFORM_LICENSE.en}` : '';
    const version = createHash('sha256').update(`${ru.body}\0${en.body}\0${platform}`).digest('hex').slice(0, 12);
    const cur = locale === 'en' ? en : ru;
    return { kind, version, title: TITLES[kind][locale], required: required.includes(kind), custom: ru.custom || en.custom, updatedAt: cur.updatedAt, body: cur.body, platformBody: kind === 'license' ? PLATFORM_LICENSE[locale] : null };
  }
  const brief = ({ body, platformBody, ...d }) => ({ ...d, url: `${policy.basePath}${d.kind === 'usage' ? '' : `/${d.kind}`}` });

  /** What the person must still accept (`pending`) and what they accepted. */
  async function status(userId, locale = 'ru') {
    await init();
    const rows = await a.all('SELECT kind, version, accepted_at FROM legal_acceptances WHERE user_id = ? ORDER BY id DESC', [userId]);
    const pending = [];
    for (const kind of required) {
      const d = await document(kind, locale);
      if (!rows.some((r) => r.kind === kind && r.version === d.version)) pending.push({ kind, version: d.version, title: d.title });
    }
    return { upToDate: pending.length === 0, pending, accepted: rows.map((r) => ({ kind: r.kind, version: r.version, acceptedAt: Number(r.accepted_at) })) };
  }

  /** Records that a person accepted the current version. @throws {Error} code VERSION_CHANGED (with `current`) or UNKNOWN_DOCUMENT */
  async function accept(userId, { kind, version, ip = null, clientName = null, clientVersion = null, actor = null } = {}) {
    await init();
    const d = await document(kind);
    if (!d) throw Object.assign(new Error('unknown document'), { code: 'UNKNOWN_DOCUMENT' });
    if (d.version !== version) throw Object.assign(new Error('the document changed'), { code: 'VERSION_CHANGED', current: d.version });
    const had = await a.get('SELECT id FROM legal_acceptances WHERE user_id = ? AND kind = ? AND version = ?', [userId, kind, version]);
    if (had) return { accepted: true, already: true };
    await a.run('INSERT INTO legal_acceptances (user_id, kind, version, accepted_at, ip, client_name, client_version) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, kind, version, Date.now(), ip, clientName ? String(clientName).slice(0, 60) : null, clientVersion ? String(clientVersion).slice(0, 30) : null]);
    try { await logAsync(db, { actor, action: 'legal.accept', entity: 'legal', entityId: `${kind}@${version}`, meta: { userId, kind, version, client: clientName ? `${clientName} ${clientVersion ?? ''}`.trim() : null }, ip }); } catch { /* a failed note must not fail the action */ }
    return { accepted: true, already: false };
  }

  /** Middleware: 428 `LEGAL_ACCEPTANCE_REQUIRED` until the signed-in person accepted the required documents. */
  function requireAcceptance() {
    return async (req, res, next) => {
      try {
        if (!req.user) return next();
        const s = await status(req.user.id, localeOf(req));
        if (s.upToDate) return next();
        res.status(428).json({ error: 'LEGAL_ACCEPTANCE_REQUIRED', pending: s.pending });
      } catch (e) { next(e); }
    };
  }

  function mount({ app, requireAuth, basePath = '/api' }) {
    if (api) describe(api, basePath);
    const ip = (req) => req.ip ?? null;
    const header = (req, n) => req.get?.(n) ?? req.headers?.[n.toLowerCase()] ?? null;

    app.get(`${basePath}/legal`, async (req, res, next) => {
      try { const l = localeOf(req); res.json({ documents: await Promise.all(KINDS.map(async (k) => brief(await document(k, l)))) }); } catch (e) { next(e); }
    });
    app.get(`${basePath}/legal/:kind`, async (req, res, next) => {
      try {
        const d = await document(req.params.kind, localeOf(req));
        if (!d) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
        res.json({ ...brief(d), body: d.body, platformBody: d.platformBody });
      } catch (e) { next(e); }
    });
    app.get(`${basePath}/me/legal`, requireAuth(), async (req, res, next) => {
      try { res.json(await status(req.user.id, localeOf(req))); } catch (e) { next(e); }
    });
    app.post(`${basePath}/me/legal/accept`, requireAuth(), validateBody(AcceptSchema), async (req, res, next) => {
      try {
        res.json(await accept(req.user.id, { ...req.body, ip: ip(req), clientName: header(req, 'X-Client-Name'), clientVersion: header(req, 'X-Client-Version'), actor: req.user.username }));
      } catch (e) {
        if (e?.code === 'VERSION_CHANGED') return res.status(409).json({ error: e.code, current: e.current });
        if (e?.code === 'UNKNOWN_DOCUMENT') return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
        next(e);
      }
    });

    app.get(`${basePath}/about`, (req, res) => {
      res.json({
        app: { name: appName || null, version: appVersion || null },
        core: { name: 'DAS-Forge', version: coreVersion, license: 'MIT', repository: CORE_IDENTITY.repoUrl },
        legal: required, componentsUrl: dependencySources.length ? `${basePath}/about/components` : null,
      });
    });
    app.get(`${basePath}/branding`, async (req, res, next) => {
      try {
        const b = await getCompanyBrandingAsync(db);
        const light = b.logoFile ?? b.logoFileDark;
        const dark = b.logoFileDark ?? b.logoFile;
        const accent = (hex) => (hex ? { color: hex, text: readableOn(hex) } : null);
        const body = {
          name: b.name ?? (appName || null), supportEmail: b.supportEmail ?? null,
          accent: { light: accent(b.accent), dark: accent(b.accentDark) },
          logo: { light: logoBase && light ? `${logoBase}/light` : null, dark: logoBase && dark ? `${logoBase}/dark` : null },
          version: b.updatedAt ?? null,
        };
        if (conditionalGet(req, res, body)) return;
        res.set('Cache-Control', 'no-cache');
        res.json(body);
      } catch (e) { next(e); }
    });
    app.get(`${basePath}/about/components`, (req, res) => {
      const seen = new Set();
      const rows = [];
      for (const src of dependencySources) { try { rows.push(...readDependencies(src)); } catch { /* unreadable package.json: skip */ } }
      res.json({ components: rows.filter((r) => (seen.has(r.name) ? false : seen.add(r.name))).sort((x, y) => x.name.localeCompare(y.name)).map((r) => ({ name: r.name, version: r.installed ?? null, license: r.license ?? null })) });
    });

    app.get(`${basePath}/me/account`, requireAuth(), async (req, res, next) => {
      try {
        const u = await a.get('SELECT id, username, email, role, totp_enabled, must_change_password, created_at FROM users WHERE id = ?', [req.user.id]);
        if (!u) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
        res.json({ id: Number(u.id), username: u.username, email: u.email ?? null, role: u.role, totpEnabled: Boolean(u.totp_enabled), mustChangePassword: Boolean(u.must_change_password), createdAt: u.created_at ?? null, signedInWith: req.authMethod === 'bearer' ? 'device' : 'session' });
      } catch (e) { next(e); }
    });

    if (deviceTokens) {
      app.get(`${basePath}/me/devices`, requireAuth(), async (req, res, next) => {
        try {
          const list = await deviceTokens.listTokens(req.user.id);
          res.json({ devices: list.filter((d) => d.revokedAt == null).map((d) => ({ ...d, current: req.deviceToken?.id === d.id })) });
        } catch (e) { next(e); }
      });
      app.delete(`${basePath}/me/devices/:id`, requireAuth(), async (req, res, next) => {
        try {
          const id = Number(req.params.id);
          if (!Number.isInteger(id) || id < 1) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
          const n = await deviceTokens.revoke({ id, userId: req.user.id, actor: req.user.username, ip: ip(req) });
          if (!n) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
          res.status(204).end();
        } catch (e) { next(e); }
      });
    }
  }

  return { ready: init, document, status, accept, requireAcceptance, mount, required: [...required] };
}

const AcceptSchema = z.object({ kind: z.string().min(1).max(30), version: z.string().min(1).max(40) }).strict();
const Err = (d) => ({ description: d, schema: z.object({ error: z.string() }) });
function describe(api, b) {
  const tags = ['client'];
  const doc = z.object({ kind: z.string(), version: z.string(), title: z.string(), required: z.boolean(), custom: z.boolean(), updatedAt: z.string().nullable(), url: z.string() });
  api.route({ method: 'get', path: `${b}/legal`, tags, auth: 'public', summary: 'The legal documents with their versions', responses: { 200: { description: 'Documents', schema: z.object({ documents: z.array(doc) }) } } });
  api.route({ method: 'get', path: `${b}/legal/:kind`, tags, auth: 'public', summary: 'One legal document with its text', responses: { 200: { description: 'Document', schema: doc.extend({ body: z.string(), platformBody: z.string().nullable() }) }, 404: Err('No such document') } });
  api.route({ method: 'get', path: `${b}/me/legal`, tags, auth: 'either', summary: 'What the person has to accept and what they accepted', responses: { 200: { description: 'State', schema: z.object({ upToDate: z.boolean(), pending: z.array(z.object({ kind: z.string(), version: z.string(), title: z.string() })), accepted: z.array(z.object({ kind: z.string(), version: z.string(), acceptedAt: z.number() })) }) } } });
  api.route({ method: 'post', path: `${b}/me/legal/accept`, tags, auth: 'either', summary: 'Accept the current version of a document', body: AcceptSchema, responses: { 200: { description: 'Recorded', schema: z.object({ accepted: z.boolean(), already: z.boolean() }) }, 409: Err('The document changed: read it again') } });
  api.route({ method: 'get', path: `${b}/about`, tags, auth: 'public', summary: 'The application, the core and the licence', responses: { 200: { description: 'About', schema: z.object({ app: z.object({ name: z.string().nullable(), version: z.string().nullable() }), core: z.object({ name: z.string(), version: z.string(), license: z.string(), repository: z.string() }), legal: z.array(z.string()), componentsUrl: z.string().nullable() }) } } });
  api.route({ method: 'get', path: `${b}/branding`, tags, auth: 'public', summary: 'The company\'s name, accent colours, support address and logos', responses: { 200: { description: 'Branding', schema: z.object({ name: z.string().nullable(), supportEmail: z.string().nullable(), accent: z.object({ light: z.object({ color: z.string(), text: z.string() }).nullable(), dark: z.object({ color: z.string(), text: z.string() }).nullable() }), logo: z.object({ light: z.string().nullable(), dark: z.string().nullable() }), version: z.string().nullable() }) }, 304: { description: 'Not modified', schema: z.object({}) } } });
  api.route({ method: 'get', path: `${b}/about/components`, tags, auth: 'public', summary: 'Components and their licences', responses: { 200: { description: 'Components', schema: z.object({ components: z.array(z.object({ name: z.string(), version: z.string().nullable(), license: z.string().nullable() })) }) } } });
  api.route({ method: 'get', path: `${b}/me/account`, tags, auth: 'either', summary: 'The signed-in person\'s account', responses: { 200: { description: 'Account', schema: z.object({ id: z.number(), username: z.string(), email: z.string().nullable(), role: z.string(), totpEnabled: z.boolean(), mustChangePassword: z.boolean(), createdAt: z.string().nullable(), signedInWith: z.enum(['session', 'device']) }) } } });
  api.route({ method: 'get', path: `${b}/me/devices`, tags, auth: 'either', summary: 'The person\'s own devices', responses: { 200: { description: 'Devices', schema: z.object({ devices: z.array(z.object({ id: z.number(), name: z.string().nullable(), platform: z.string().nullable(), current: z.boolean() }).passthrough()) }) } } });
  api.route({ method: 'delete', path: `${b}/me/devices/:id`, tags, auth: 'either', summary: 'Sign one of the person\'s devices out', responses: { 204: { description: 'Revoked' }, 404: Err('No such device') } });
}
