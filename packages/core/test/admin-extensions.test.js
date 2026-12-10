import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { ensureAuthTables } from '../src/auth/schema.js';
import { createAdmin } from '../src/admin/index.js';

describe('admin extensions', () => {
  it('mounts the routes of an extension and puts it into the navigation', () => {
    const db = createSqliteAdapter({ file: ':memory:' }); ensureAuthTables(db);
    const routes = {}; const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
    let seen = null;
    const admin = createAdmin({ db, extensions: [{ id: 'x', nav: { path: '/x', label: { ru: 'Иксы', en: 'Xs' } }, mount: (ctx) => { seen = ctx; ctx.app.get(`${ctx.basePath}/x`, ...ctx.guard, () => {}); } }] });
    admin.mount(app, { requireAuth: () => (r, s, n) => n(), requirePermission: () => (r, s, n) => n() });
    expect(seen.basePath).toBe('/admin');
    expect(routes['GET /admin/x'].length).toBeGreaterThan(1); // the guard comes first
  });
});
