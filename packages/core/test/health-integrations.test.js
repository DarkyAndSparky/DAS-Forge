import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { createDbTokenStore } from '../src/integrations/bitrix24-oauth.js';
import { integrationChecks } from '../src/health/checks/integrations.js';
import { localizeName, localizeMessage } from '../src/health/localize.js';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const cfg = (targets) => ({ integrations: { targets } });
const onec = { id: 'onec', type: 'onec-odata', url: 'https://1c.example/odata', user: 'u', password: 'env:ONEC_PW' };
const oauth = { id: 'b24', type: 'bitrix24-oauth', portal: 'https://p.bitrix24.ru', clientId: 'local.1', clientSecret: 'env:B24_SECRET', tokenKey: 'env:B24_KEY' };
const env = { ONEC_PW: 'pw', B24_SECRET: 's', B24_KEY: 'k'.repeat(32) };
const by = (list, name) => list.find((c) => c.name === name);

describe('doctor: integrations (D7)', () => {
  it('no integrations, no checks', async () => {
    expect(await integrationChecks({ appConfig: {}, env })).toEqual([]);
  });

  it('a healthy 1С over https is ok; names carry the id', async () => {
    const r = await integrationChecks({ appConfig: cfg([onec]), env });
    expect(r).toEqual([
      { name: 'Integration onec: secrets', status: 'ok', message: 'the environment variables are set' },
      { name: 'Integration onec: transport', status: 'ok', message: 'the address uses https' },
    ]);
  });

  it('a missing secret is a failure that names the variable (and not its value)', async () => {
    const r = await integrationChecks({ appConfig: cfg([onec]), env: {} });
    expect(by(r, 'Integration onec: secrets')).toMatchObject({ status: 'fail' });
    expect(by(r, 'Integration onec: secrets').message).toContain('ONEC_PW');
  });

  it('plain http is a warning for 1С, OAuth portal and webhook alike', async () => {
    const r = await integrationChecks({ appConfig: cfg([
      { ...onec, url: 'http://10.0.0.5/odata', allowHttpHosts: ['10.0.0.5'] },
      { id: 'hook', type: 'bitrix24-webhook', url: 'env:B24_HOOK' },
    ]), env: { ...env, B24_HOOK: 'http://10.0.0.9/rest/1/abc/' } });
    expect(by(r, 'Integration onec: transport')).toMatchObject({ status: 'warn' });
    expect(by(r, 'Integration onec: transport').message).toContain('allowed by allowHttpHosts');
    expect(by(r, 'Integration hook: transport')).toMatchObject({ status: 'warn' });
    expect(by(r, 'Integration hook: secrets').status).toBe('ok');
  });

  describe('Bitrix24 OAuth authorization', () => {
    const seed = async (db, refreshedAt) => {
      await createDbTokenStore({ db, encryptionKey: env.B24_KEY }).save('b24', { accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 3600_000, refreshedAt, domain: 'p.bitrix24.ru', scope: 'crm', endpoint: 'https://p.bitrix24.ru/rest/' });
    };
    const run = (db, e = env) => integrationChecks({ appConfig: cfg([oauth]), env: e, db, now: () => NOW });

    it('not authorized yet: warns and says what to do', async () => {
      const r = by(await run(createSqliteAdapter({ file: ':memory:' })), 'Integration b24: authorization');
      expect(r.status).toBe('warn');
      expect(r.message).toContain('integrations oauth-url --id b24');
    });
    it('authorized and fresh: ok with the days left', async () => {
      const db = createSqliteAdapter({ file: ':memory:' }); await seed(db, NOW - 10 * DAY);
      const r = by(await run(db), 'Integration b24: authorization');
      expect(r.status).toBe('ok'); expect(r.message).toContain('170 more days');
    });
    it('the refresh token is about to end: warn; already ended: fail', async () => {
      const db = createSqliteAdapter({ file: ':memory:' }); await seed(db, NOW - 170 * DAY);
      expect(by(await run(db), 'Integration b24: authorization')).toMatchObject({ status: 'warn' });
      const db2 = createSqliteAdapter({ file: ':memory:' }); await seed(db2, NOW - 200 * DAY);
      expect(by(await run(db2), 'Integration b24: authorization')).toMatchObject({ status: 'fail' });
    });
    it('without a database or without the key it says so instead of guessing', async () => {
      expect(by(await run(null), 'Integration b24: authorization').message).toContain('no database');
      const r = await run(createSqliteAdapter({ file: ':memory:' }), { ...env, B24_KEY: '' });
      expect(by(r, 'Integration b24: secrets').status).toBe('fail');
      expect(by(r, 'Integration b24: authorization').message).toContain('until the secrets are set');
    });
    it('tokens sealed with another key are reported, not thrown', async () => {
      const db = createSqliteAdapter({ file: ':memory:' }); await seed(db, NOW - DAY);
      const r = by(await run(db, { ...env, B24_KEY: 'x'.repeat(32) }), 'Integration b24: authorization');
      expect(r.status).toBe('warn'); expect(r.message).toContain('cannot read the stored tokens');
    });
  });

  it('every message and name has a Russian rule', async () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    await createDbTokenStore({ db, encryptionKey: env.B24_KEY }).save('b24', { accessToken: 'a', refreshToken: 'r', expiresAt: NOW, refreshedAt: NOW - 10 * DAY, domain: 'p', scope: 'crm', endpoint: 'https://p/rest/' });
    const all = [
      ...await integrationChecks({ appConfig: cfg([{ ...onec, url: 'http://x/odata' }, oauth, { id: 'h', type: 'bitrix24-webhook', url: 'env:H' }]), env: { ...env, H: 'http://h/' }, db, now: () => NOW }),
      ...await integrationChecks({ appConfig: cfg([onec, oauth]), env: {}, db: null }),
      ...await integrationChecks({ appConfig: cfg([oauth]), env, db: createSqliteAdapter({ file: ':memory:' }), now: () => NOW }),
    ];
    for (const c of all) {
      expect(localizeName(c.name, 'ru'), c.name).not.toBe(c.name);
      expect(localizeMessage(c.message, 'ru'), c.message).not.toBe(c.message);
    }
  });
});
