import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { createHttpClient, createBitrix24, createOnecOData, buildFilter, literal, encodeParams, IntegrationError, createBitrix24OAuth, createMemoryTokenStore, createDbTokenStore, bitrix24AuthorizeUrl } from '../src/integrations/index.js';

const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c).toString())); });
const listen = (h) => new Promise((r) => { const s = http.createServer(h); s.listen(0, '127.0.0.1', () => r({ s, url: `http://127.0.0.1:${s.address().port}` })); });
const fast = { sleep: async () => {}, random: () => 0 };

describe('http client', () => {
  it('retries 503 with Retry-After for GET, not for POST', async () => {
    let n = 0; const { s, url } = await listen((q, r) => { n++; if (n < 3) { r.writeHead(503, { 'retry-after': '0' }); r.end('x'); } else r.end('{"ok":1}'); });
    const c = createHttpClient({ ...fast });
    expect((await c.request('GET', url)).json).toEqual({ ok: 1 }); expect(n).toBe(3);
    n = 0; expect((await c.request('POST', url)).status).toBe(503); expect(n).toBe(1);
    s.close();
  });
  it('refuses plain http to a foreign host, hides secrets', () => {
    expect(() => createBitrix24({ webhookUrl: 'http://b24.example.com/rest/1/abc/' })).toThrow(/plain http/);
    expect(() => createBitrix24({ webhookUrl: 'https://b24.example.com/nope' })).toThrow(/webhook URL/);
    expect(createBitrix24({ webhookUrl: 'https://b24.example.com/rest/1/SECRETCODE/' }).describe().url).not.toContain('SECRETCODE');
  });
  it('timeout gives TIMEOUT', async () => {
    const { s, url } = await listen(() => {});
    await expect(createHttpClient({ timeoutMs: 50, retries: 0 }).request('GET', url)).rejects.toMatchObject({ code: 'TIMEOUT' });
    s.closeAllConnections(); s.close();
  });
});

describe('bitrix24', () => {
  it('encodes PHP-style params', () => expect(encodeParams({ filter: { '>=ID': 5 }, select: ['ID', 'TITLE'] })).toBe('filter[%3E%3DID]=5&select[0]=ID&select[1]=TITLE'));
  let srv; const log = [];
  beforeAll(async () => {
    srv = await listen(async (q, r) => {
      const b = await body(q); log.push({ path: q.url, b });
      r.setHeader('content-type', 'application/json');
      if (q.url.endsWith('/batch.json')) { const cmd = JSON.parse(b).cmd; const result = {}; const result_error = {}; for (const k of Object.keys(cmd)) { if (k === 'bad') result_error[k] = { error: 'ERR', error_description: 'nope' }; else result[k] = 1; } return r.end(JSON.stringify({ result: { result, result_error } })); }
      if (q.url.includes('crm.deal.list')) { const start = Number(new URLSearchParams(b).get('start')); return r.end(JSON.stringify(start === 0 ? { result: [{ ID: 1 }, { ID: 2 }], next: 2 } : { result: [{ ID: 3 }] })); }
      if (q.url.includes('limited')) { r.statusCode = 429; return r.end(JSON.stringify({ error: 'OPERATION_TIME_LIMIT' })); }
      r.statusCode = 401; r.end(JSON.stringify({ error: 'expired_token', error_description: 'x' }));
    });
  });
  afterAll(() => srv.s.close());
  const mk = () => createBitrix24({ webhookUrl: `${srv.url}/rest/1/code/`, ...fast });
  it('pages a list through next', async () => { const ids = []; for await (const d of mk().list('crm.deal.list')) ids.push(d.ID); expect(ids).toEqual([1, 2, 3]); });
  it('batch: chunks of 50, partial errors reported', async () => {
    const b = mk(); const cmds = Array.from({ length: 120 }, (_, i) => ({ key: `k${i}`, method: 'crm.deal.get', params: { id: i } }));
    expect(Object.keys(await b.batchAll(cmds))).toHaveLength(120);
    await expect(b.batch(cmds)).rejects.toMatchObject({ code: 'BATCH_TOO_LARGE' });
    await expect(b.batch([{ key: 'bad', method: 'x' }])).rejects.toMatchObject({ code: 'ERR' });
    const r = await b.batch([{ key: 'bad', method: 'x' }, { key: 'ok', method: 'y' }], { collect: true });
    expect(r.errors.bad.error).toBe('ERR'); expect(r.result.ok).toBe(1);
    await expect(b.batch([{ key: 'n', method: 'batch' }])).rejects.toMatchObject({ code: 'BATCH_NESTED' });
  });
  it('maps limit and auth errors', async () => {
    await expect(mk().call('limited')).rejects.toMatchObject({ code: 'OPERATION_TIME_LIMIT', retryable: true });
    await expect(mk().call('other')).rejects.toMatchObject({ code: 'expired_token' });
  });
  it('leaky bucket delays when the threshold is exceeded', async () => {
    let t = 0; const waits = []; const b = createBitrix24({ webhookUrl: `${srv.url}/rest/1/code/`, bucket: { threshold: 2, drainPerSec: 2 }, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; } });
    for (let i = 0; i < 3; i++) await b.call('crm.deal.list').catch(() => {});
    expect(waits.length).toBeGreaterThan(0);
  });
});

describe('1С OData', () => {
  it('literals and filter escaping', () => {
    expect(literal("O'Brien")).toBe("'O''Brien'");
    expect(literal(new Date('2026-11-30T10:20:30Z'))).toBe("datetime'2026-11-30T10:20:30'");
    expect(buildFilter([{ field: 'Description', op: 'startswith', value: 'Лист' }, { field: 'Code', value: "1'2" }])).toBe("startswith(Description,'Лист') and Code eq '1''2'");
    expect(() => buildFilter([{ field: 'a eq 1 or b', value: 1 }])).toThrow(IntegrationError);
    expect(() => literal({ guid: 'x' })).toThrow();
  });
  let srv; const seen = []; const G = '11111111-2222-3333-4444-555555555555';
  beforeAll(async () => {
    srv = await listen(async (q, r) => {
      const b = await body(q); seen.push({ m: q.method, u: decodeURIComponent(q.url), b, a: q.headers.authorization });
      if (q.headers.authorization !== 'Basic ' + Buffer.from('svc:pw').toString('base64')) { r.statusCode = 401; return r.end(''); }
      if (q.url.startsWith('/base/$metadata')) { r.setHeader('content-type', 'application/xml'); return r.end('<Schema><EntitySet Name="Catalog_Номенклатура"/><EntitySet Name="Document_Поступление"/></Schema>'); }
      r.setHeader('content-type', 'application/json');
      if (q.method === 'GET' && q.url.includes('Catalog_X')) { const skip = Number(new URL(q.url, 'http://x').searchParams.get('$skip')); return r.end(JSON.stringify({ value: skip === 0 ? [{ n: 1 }, { n: 2 }] : [{ n: 3 }] })); }
      if (q.url.includes('Document_Fail')) { r.statusCode = 500; return r.end(JSON.stringify({ 'odata.error': { code: '1', message: { value: 'Нельзя провести' } } })); }
      r.end(JSON.stringify({ Ref_Key: G }));
    });
  });
  afterAll(() => srv.s.close());
  const mk = (password = 'pw') => createOnecOData({ baseUrl: `${srv.url}/base`, user: 'svc', password, pageSize: 2, retries: 0 });
  it('ping reads entity sets from $metadata', async () => { expect(await mk().entitySets()).toEqual(['Catalog_Номенклатура', 'Document_Поступление']); expect((await mk().ping()).entitySets).toBe(2); });
  it('wrong password gives UNAUTHORIZED with a hint', async () => { await expect(mk('bad').ping()).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: expect.stringContaining('УдаленныйДоступOData') }); });
  it('iterates pages', async () => { const a = []; for await (const x of mk().iterate('Catalog_X')) a.push(x.n); expect(a).toEqual([1, 2, 3]); });
  it('writes: create/update/post/unpost/delete use the right verbs and urls', async () => {
    seen.length = 0; const o = mk();
    await o.create('Catalog_X', { Description: 'a' }); await o.update('Catalog_X', G, { Description: 'b' }); await o.post('Document_Y', G, { operational: true }); await o.unpost('Document_Y', G); await o.remove('Catalog_X', G);
    expect(seen.map((s) => `${s.m} ${s.u.split('?')[0]}`)).toEqual(['POST /base/Catalog_X', `PATCH /base/Catalog_X(guid'${G}')`, `POST /base/Document_Y(guid'${G}')/Post`, `POST /base/Document_Y(guid'${G}')/Unpost`, `DELETE /base/Catalog_X(guid'${G}')`]);
    expect(seen[2].u).toContain('PostingModeOperational=true&$format=json');
  });
  it('business error is reported with 1С text; bad entity names are refused', async () => {
    await expect(mk().post('Document_Fail', G)).rejects.toThrow(/Нельзя провести/);
    await expect(mk().select('Catalog_X?$x=1')).rejects.toMatchObject({ code: 'BAD_ENTITY' });
  });
});

import { buildIntegrations } from '../src/integrations/index.js';
import { ApplicationConfigSchema, IntegrationsConfigSchema } from '../src/config/schema.js';
import { registerIntegrationsCommands } from '../src/cli/commands/integrations.js';

describe('integrations registry and config', () => {
  const cfg = IntegrationsConfigSchema.parse({ targets: [
    { id: 'onec', type: 'onec-odata', url: 'http://127.0.0.1:1/base', user: 'svc', password: 'env:ONEC_PW' },
    { id: 'b24', type: 'bitrix24-webhook', url: 'env:B24_HOOK', bucket: null },
  ] });
  it('schema refuses a literal secret and duplicate ids', () => {
    expect(() => IntegrationsConfigSchema.parse({ targets: [{ id: 'a', type: 'onec-odata', url: 'https://x/y', user: 'u', password: 'plain' }] })).toThrow();
    expect(() => IntegrationsConfigSchema.parse({ targets: [{ id: 'a', type: 'bitrix24-webhook', url: 'env:A' }, { id: 'a', type: 'bitrix24-webhook', url: 'env:B' }] })).toThrow(/duplicate/);
  });
  it('list hides secrets; missing env breaks only that integration', async () => {
    const reg = buildIntegrations({ integrations: cfg }, { env: { ONEC_PW: 'pw' } });
    expect(JSON.stringify(reg.list())).not.toContain('"pw"');
    const t = await reg.test('b24'); expect(t.ok).toBe(false); expect(t.steps[0].error).toContain('B24_HOOK');
    await expect(reg.test('nope')).rejects.toMatchObject({ code: 'UNKNOWN_INTEGRATION' });
  });
  it('test runs a real read against fakes', async () => {
    const { s, url } = await listen((q, r) => { r.setHeader('content-type', 'application/json'); if (q.url.includes('profile')) return r.end('{"result":{"ID":"7"}}'); r.setHeader('content-type', 'application/xml'); r.end('<EntitySet Name="Catalog_A"/>'); });
    const reg = buildIntegrations({ integrations: IntegrationsConfigSchema.parse({ targets: [
      { id: 'onec', type: 'onec-odata', url: `${url}/base`, user: 'svc', password: 'env:P' },
      { id: 'b24', type: 'bitrix24-webhook', url: 'env:H', bucket: null } ] }) }, { env: { P: 'pw', H: `${url}/rest/7/code/` } });
    expect((await reg.test('onec')).ok).toBe(true); expect((await reg.test('b24')).steps[1].detail).toBe('user 7');
    s.close();
  });
  it('default application config has no integrations; CLI lists and tests', async () => {
    expect(IntegrationsConfigSchema.parse({}).targets).toEqual([]);
    const cmds = {}; const out = []; const orig = console.log; console.log = (x) => out.push(x);
    registerIntegrationsCommands({ command: (n, d) => { cmds[n] = d; } }, { integrations: { list: () => [{ id: 'a', type: 'onec-odata', where: 'w', secretFrom: 'env:P' }], test: async () => ({ ok: false, steps: [{ name: 'prepare', ok: false, ms: 1, error: 'boom' }] }) } });
    expect(await cmds['integrations list'].handler({ flags: {} })).toBe(0);
    expect(await cmds['integrations test'].handler({ flags: {} })).toBe(3);
    console.log = orig; expect(out.join('\n')).toContain('boom');
    expect(ApplicationConfigSchema.shape.integrations).toBeDefined();
  });
});

describe('bitrix24 oauth', () => {
  /** A fake authorization server and a fake portal in one object: counts what was asked. */
  function fake() {
    const st = { tokenCalls: [], rest: [], n: 0, expireNext: false };
    const http = {
      async request(method, url, { body } = {}) {
        const u = new URL(url);
        if (u.pathname === '/oauth/token/') {
          st.tokenCalls.push(Object.fromEntries(u.searchParams));
          const g = u.searchParams.get('grant_type');
          if (g === 'refresh_token' && u.searchParams.get('refresh_token') === 'dead') return { status: 400, json: { error: 'invalid_grant', error_description: 'bad' } };
          st.n += 1;
          return { status: 200, json: { access_token: `A${st.n}`, refresh_token: `R${st.n}`, expires_in: 3600, client_endpoint: 'https://portal.example/rest/', domain: 'portal.example', member_id: 'm1', scope: 'crm,task', user_id: 1 } };
        }
        st.rest.push({ url, body });
        const auth = new URLSearchParams(body).get('auth') ?? JSON.parse(body || '{}').auth;
        if (st.expireNext) { st.expireNext = false; return { status: 401, json: { error: 'expired_token' } }; }
        return { status: 200, json: { result: { ok: true, auth } } };
      },
    };
    return { st, http };
  }
  const make = async (now = () => 1_000_000) => {
    const f = fake(); const store = createMemoryTokenStore();
    const oauth = createBitrix24OAuth({ id: 'b24', clientId: 'local.1', clientSecret: 'SECRET', store, http: f.http, now });
    return { ...f, store, oauth };
  };

  it('code -> tokens; the call goes to client_endpoint with the token in auth; the secret goes only to the authorization server', async () => {
    const { st, http, oauth } = await make();
    await oauth.exchangeCode('CODE');
    expect(st.tokenCalls[0]).toMatchObject({ grant_type: 'authorization_code', code: 'CODE', client_secret: 'SECRET' });
    const b24 = createBitrix24({ oauth, http, bucket: null });
    const r = await b24.call('crm.deal.list', { select: ['ID'] });
    expect(r.result.auth).toBe('A1');
    expect(st.rest[0].url).toBe('https://portal.example/rest/crm.deal.list.json');
    expect(st.rest[0].body).not.toContain('SECRET');
    expect(b24.describe().type).toBe('bitrix24-oauth');
  });

  it('refreshes before the access token ends and keeps the new refresh token', async () => {
    let t = 1_000_000;
    const { st, oauth, store } = await make(() => t);
    await oauth.exchangeCode('CODE');
    t += 3600_000 - 30_000; // 30 s left: inside the one-minute margin
    expect((await oauth.access()).token).toBe('A2');
    expect(st.tokenCalls[1]).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'R1' });
    expect((await store.load('b24')).refreshToken).toBe('R2');
  });

  it('many calls at once cause one refresh', async () => {
    let t = 1_000_000;
    const { st, oauth } = await make(() => t);
    await oauth.exchangeCode('CODE');
    t += 4000_000;
    await Promise.all([oauth.access(), oauth.access(), oauth.access()]);
    expect(st.tokenCalls.filter((c) => c.grant_type === 'refresh_token')).toHaveLength(1);
  });

  it('an expired_token answer: refresh once and repeat the call', async () => {
    const f = fake(); const oauth = createBitrix24OAuth({ id: 'b', clientId: 'c', clientSecret: 's', store: createMemoryTokenStore(), http: f.http });
    await oauth.exchangeCode('c');
    const b24 = createBitrix24({ oauth, http: f.http, bucket: null });
    f.st.expireNext = true;
    const r = await b24.call('profile');
    expect(r.result.auth).toBe('A2');
    expect(f.st.rest).toHaveLength(2);
  });

  it('a dead refresh token says to authorize again; no tokens says how to start', async () => {
    const { oauth, store } = await make();
    await expect(oauth.access()).rejects.toMatchObject({ code: 'NOT_AUTHORIZED' });
    await store.save('b24', { accessToken: '', refreshToken: 'dead', expiresAt: 0, refreshedAt: 0, endpoint: 'https://portal.example/rest/' });
    await expect(oauth.refresh()).rejects.toThrow(/authorize the application again/);
  });

  it('status counts the days left of the refresh token', async () => {
    let t = 1_000_000;
    const { oauth } = await make(() => t);
    expect(await oauth.status()).toEqual({ authorized: false });
    await oauth.exchangeCode('CODE');
    t += 100 * 86_400_000;
    expect((await oauth.status()).refreshDaysLeft).toBe(80);
  });

  it('the database store seals the tokens, binds them to the id and survives a second instance', async () => {
    const { createSqliteAdapter } = await import('../src/database/sqlite-adapter.js');
    const db = createSqliteAdapter({ file: ':memory:' });
    const key = 'k'.repeat(32);
    const a = createDbTokenStore({ db, encryptionKey: key });
    await a.save('one', { accessToken: 'PLAINTOKEN', refreshToken: 'R', expiresAt: 1 });
    expect(JSON.stringify(db.all('SELECT * FROM integration_tokens'))).not.toContain('PLAINTOKEN');
    expect((await createDbTokenStore({ db, encryptionKey: key }).load('one')).accessToken).toBe('PLAINTOKEN');
    await a.save('one', { accessToken: 'NEW', refreshToken: 'R2', expiresAt: 2 });
    expect((await a.load('one')).accessToken).toBe('NEW');
    db.run("INSERT INTO integration_tokens (id, payload, updated_at) VALUES ('two', (SELECT payload FROM integration_tokens WHERE id = 'one'), 1)");
    await expect(a.load('two')).rejects.toThrow(); // copied under another id: does not open
    expect(() => createDbTokenStore({ db, encryptionKey: 'short' })).toThrow(/16 characters/);
  });

  it('the authorize address points at the portal', () => {
    expect(bitrix24AuthorizeUrl({ portal: 'https://portal.example', clientId: 'local.1', state: 's' })).toBe('https://portal.example/oauth/authorize/?client_id=local.1&response_type=code&state=s');
  });
});
