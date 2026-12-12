import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { defineEntity, field } from '../src/entities/index.js';
import { exportUserData } from '../src/privacy/export.js';
import { createClient, ClientError } from '../../../templates/client/ui/api.js';

describe('audit 0.1.549 findings', () => {
  it('the client never sends the token to an address other than its server', async () => {
    const sent = [];
    const mem = { v: { server: 'https://forge.example.com', token: 'secret' } };
    const c = createClient({ storage: { get: () => mem.v, set: (x) => { mem.v = x; } }, fetch: async (u) => { sent.push(u); return { ok: true, status: 200, text: async () => '{}', headers: { get: () => null } }; }, clientVersion: '0.1.0', platform: 'linux' });
    for (const bad of ['https://attacker.example/collect', '//attacker.example/x', 'api/x', '/\\attacker.example']) {
      await expect(c.request('GET', bad)).rejects.toBeInstanceOf(ClientError);
    }
    expect(sent).toEqual([]);
    await c.request('GET', '/api/ok');
    expect(sent).toEqual(['https://forge.example.com/api/ok']);
  });

  it('a personal-data export that lost a part says so', async () => {
    const db = createSqliteAdapter({ file: ':memory:' }); // no sessions table: that part fails
    const r = await exportUserData({
      db, userId: 1, findUserByIdFn: () => ({ id: 1, username: 'u', email: null, role: 'user', createdAt: 'x' }),
      moduleRegistry: { getDataSubjectHandlers: () => [] },
    });
    expect(r.complete).toBe(false);
    expect(r.incomplete).toContain('core.sessions');
    db.close();
  });

  it('entity features that do nothing cannot be switched on', () => {
    const def = (features) => defineEntity({ name: 'x', table: 'xs', label: { ru: ['а', 'б'], en: ['a', 'b'] }, permissions: { read: 'x.r', create: 'x.w', update: 'x.w', delete: 'x.d' }, fields: { t: field.text() }, features });
    for (const k of ['audit', 'history', 'attachments']) expect(() => def({ [k]: true })).toThrow(/not implemented yet/);
    expect(def({}).features.audit).toBe(false);
  });
});
