import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createAdmin } from '../src/admin/index.js';
import { buildIntegrations } from '../src/integrations/registry.js';
import { createMemoryTokenStore } from '../src/integrations/bitrix24-oauth.js';
import { query } from '../src/audit/index.js';

const admin = { id: 1, username: 'root', permissions: ['admin.access'] };
const targets = [
  { id: 'onec', type: 'onec-odata', url: 'https://1c.example/odata', user: 'u', password: 'env:ONEC_PW' },
  { id: 'b24', type: 'bitrix24-oauth', portal: 'https://p.bitrix24.ru', clientId: 'local.1', clientSecret: 'env:B24_SECRET', tokenKey: 'env:B24_KEY' },
];

function call(chain, req) {
  return new Promise((resolve) => {
    req.on ??= function () { return this; };
    req.get ??= (h) => (h.toLowerCase() === 'host' ? 'srv.example:9002' : undefined);
    req.protocol ??= 'https'; req.query ??= {};
    const res = { code: 200, body: '', headers: {}, locals: {}, set(k, v) { this.headers[k] = v; return this; }, type() { return this; }, status(c) { this.code = c; return this; } };
    res.send = (b) => { res.body = b; resolve(res); return res; };
    res.end = () => resolve(res);
    res.redirect = (c, loc) => { res.location = loc; resolve(res); return res; };
    let i = 0;
    const next = () => { const h = chain[i++]; if (h) Promise.resolve(h(req, res, next)).catch((e) => { res.body = String(e?.stack ?? e); resolve(res); }); };
    next();
  });
}

function build() {
  const db = createSqliteAdapter({ file: ':memory:' });
  ensureAuthTables(db);
  const store = createMemoryTokenStore();
  const exchanged = [];
  const factories = { 'onec-odata': () => ({ describe: () => ({ url: 'https://1c.example/odata' }), ping: async () => ({ entitySets: 7 }) }) };
  const reg = buildIntegrations({ integrations: { targets } }, { env: { ONEC_PW: 'secret-pw', B24_SECRET: 's3cret', B24_KEY: 'k'.repeat(32) }, factories, tokenStore: store });
  // the real OAuth session, with the code exchange replaced so no network is needed
  const session = reg.oauth.session('b24');
  session.exchangeCode = async (code) => { if (code === 'bad') throw new Error('invalid_grant'); exchanged.push(code); await store.save('b24', { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000, refreshedAt: Date.now(), domain: 'p.bitrix24.ru', scope: 'crm', endpoint: 'https://p.bitrix24.ru/rest/' }); };
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
  createAdmin({ db, integrations: reg }).mount(app, { requireAuth: () => (r, s, n) => n(), requirePermission: () => (r, s, n) => n() });
  return { db, reg, routes, exchanged };
}

describe('admin: Integrations (D6)', () => {
  it('lists the systems with no secret in the page, only where it comes from', async () => {
    const { routes } = build();
    const r = await call(routes['GET /admin/integrations'], { user: admin });
    expect(r.body).toContain('onec'); expect(r.body).toContain('https://1c.example/odata');
    expect(r.body).toContain('env:ONEC_PW'); expect(r.body).toContain('не проверялась');
    expect(r.body).not.toContain('secret-pw'); expect(r.body).not.toContain('s3cret');
    expect(r.body).toContain('не авторизовано');
    expect(r.body).toContain('https://srv.example:9002/admin/integrations/callback'); // the return address to give to the portal
    expect(r.body).toContain('/admin/integrations/b24/authorize');
    expect(r.body).not.toContain('/admin/integrations/onec/authorize'); // only OAuth has the button
  });

  it('"Check the connection" runs the test, keeps the result and shows failures with the step', async () => {
    const { routes, db } = build();
    const ok = await call(routes['POST /admin/integrations/:id/test'], { user: admin, params: { id: 'onec' } });
    expect(ok.location).toBe('/admin/integrations?msg=ok&e=CHECK');
    let page = await call(routes['GET /admin/integrations'], { user: admin });
    expect(page.body).toContain('связь есть');
    await call(routes['POST /admin/integrations/:id/test'], { user: admin, params: { id: 'b24' } }); // not authorized yet -> a failing step
    page = await call(routes['GET /admin/integrations'], { user: admin });
    expect(page.body).toContain('ошибка'); expect(page.body).toContain('authorized');
    expect((await call(routes['POST /admin/integrations/:id/test'], { user: admin, params: { id: 'nope' } })).location).toBe('/admin/integrations?msg=bad&e=UNKNOWN');
    expect(query(db, { action: 'admin.integration.test' }).length).toBe(2);
  });

  it('authorize: sends the administrator to the portal with a one-time state, then the callback exchanges the code', async () => {
    const { routes, exchanged, db } = build();
    const go = await call(routes['POST /admin/integrations/:id/authorize'], { user: admin, params: { id: 'b24' } });
    const url = new URL(go.location);
    expect(url.origin).toBe('https://p.bitrix24.ru');
    expect(url.searchParams.get('redirect_uri')).toBe('https://srv.example:9002/admin/integrations/callback');
    const state = url.searchParams.get('state');
    expect(state).toMatch(/^[0-9a-f]{32}$/);

    // a foreign administrator, a wrong state and a missing code are all refused
    expect((await call(routes['GET /admin/integrations/callback'], { user: { ...admin, username: 'eve' }, query: { code: 'c1', state } })).location).toBe('/admin/integrations?msg=bad&e=STATE');
    expect((await call(routes['GET /admin/integrations/callback'], { user: admin, query: { code: 'c1', state: 'f'.repeat(32) } })).location).toBe('/admin/integrations?msg=bad&e=STATE');
    expect(exchanged).toEqual([]);

    const done = await call(routes['GET /admin/integrations/callback'], { user: admin, query: { code: 'c1', state } });
    expect(done.location).toBe('/admin/integrations?msg=ok&e=AUTH');
    expect(exchanged).toEqual(['c1']);
    // the state works once
    expect((await call(routes['GET /admin/integrations/callback'], { user: admin, query: { code: 'c2', state } })).location).toBe('/admin/integrations?msg=bad&e=STATE');
    const page = await call(routes['GET /admin/integrations'], { user: admin });
    expect(page.body).toContain('авторизовано'); expect(page.body).toContain('179');
    expect(query(db, { action: 'admin.integration.authorize' }).length).toBe(1);
  });

  it('a portal that refuses the code, or sends none, gives a clear message and no tokens', async () => {
    const { routes } = build();
    const take = async () => new URL((await call(routes['POST /admin/integrations/:id/authorize'], { user: admin, params: { id: 'b24' } })).location).searchParams.get('state');
    expect((await call(routes['GET /admin/integrations/callback'], { user: admin, query: { code: 'bad', state: await take() } })).location).toBe('/admin/integrations?msg=bad&e=FAILED');
    expect((await call(routes['GET /admin/integrations/callback'], { user: admin, query: { state: await take() } })).location).toBe('/admin/integrations?msg=bad&e=NOCODE');
    expect((await call(routes['POST /admin/integrations/:id/authorize'], { user: admin, params: { id: 'zzz' } })).location).toBe('/admin/integrations?msg=bad&e=UNKNOWN');
  });

  it('the English page and the navigation entry exist; no section without the option', async () => {
    const { routes } = build();
    const en = await call(routes['GET /admin/integrations'], { user: admin, headers: { 'accept-language': 'en' }, query: { lang: 'en' } });
    expect(en.body.length).toBeGreaterThan(100);
    const db = createSqliteAdapter({ file: ':memory:' }); ensureAuthTables(db);
    const r2 = {}; createAdmin({ db }).mount({ get: (p, ...h) => { r2[`GET ${p}`] = h; }, post: (p, ...h) => { r2[`POST ${p}`] = h; } }, { requireAuth: () => (a, b, n) => n(), requirePermission: () => (a, b, n) => n() });
    expect(r2['GET /admin/integrations']).toBeUndefined();
  });

  it('the registry keeps the last check per integration', async () => {
    const { reg } = build();
    expect(reg.lastResult('onec')).toBeNull();
    await reg.test('onec');
    expect(reg.lastResult('onec')).toMatchObject({ ok: true });
    expect(typeof reg.lastResult('onec').at).toBe('number');
  });
});
