import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '@das-forge/core/database';
import { esignAdminExtension, registerEsignCommands, createEsignHandlers, createEsignAuth, createSigexVerifier, createHttpVerifier, createEimzoVerifier, EsignError } from '../src/index.js';

const T0 = 1_800_000_000_000;
const person = { subjectId: 'IIN123456789012', name: 'ИВАНОВ ИВАН', issuer: 'НУЦ РК', validFrom: T0 - 1000, validUntil: T0 + 1e9, extKeyUsages: ['1.3.6.1.5.5.7.3.2'] };
const fake = (identity = person) => ({ scheme: 'fake', verify: async ({ signature }) => { if (signature === 'bad') throw new Error('bad signature'); return identity; } });
const mk = (extra = {}, v = fake()) => { let t = T0; const a = createEsignAuth({ db: createSqliteAdapter({ file: ':memory:' }), verifier: v, now: () => t, ...extra }); return { a, tick: (ms) => { t += ms; } }; };
const code = async (p) => { try { await p; } catch (e) { return e.code; } return 'OK'; };

describe('esign frame', () => {
  it('full flow: begin, verify, bind, login', async () => {
    const { a } = mk();
    const c = await a.begin(); expect(c.nonce.length).toBeGreaterThan(20);
    const id = await a.verify(c.challengeId, 'sig');
    const bid = await a.bind('u1', id);
    expect(bid).toBe('fake:IIN123456789012');
    const c2 = await a.begin(); const r = await a.login(await a.verify(c2.challengeId, 'sig'));
    expect(r.userId).toBe('u1');
    expect((await a.list('u1'))[0].lastUsedAt).toBe(T0);
  });
  it('challenge is one-time and expires', async () => {
    const { a, tick } = mk();
    const c = await a.begin(); await a.verify(c.challengeId, 'sig');
    expect(await code(a.verify(c.challengeId, 'sig'))).toBe('CHALLENGE_EXPIRED');
    const c2 = await a.begin(); tick(121_000);
    expect(await code(a.verify(c2.challengeId, 'sig'))).toBe('CHALLENGE_EXPIRED');
  });
  it('a bad signature uses the challenge up and is audited', async () => {
    const ev = []; const { a } = mk({ audit: (e) => ev.push(e) });
    const c = await a.begin();
    expect(await code(a.verify(c.challengeId, 'bad'))).toBe('VERIFY_FAILED');
    expect(await code(a.verify(c.challengeId, 'sig'))).toBe('CHALLENGE_EXPIRED');
    expect(ev).toContain('esign.failed');
  });
  it('validity and key usage and kind', async () => {
    expect(await code(mk({}, fake({ ...person, validUntil: T0 - 1 })).a.login(({ ...person, validUntil: T0 - 1 })))).toBe('EXPIRED');
    expect(await code(mk().a.login({ ...person, validFrom: T0 + 5 }))).toBe('NOT_YET_VALID');
    expect(await code(mk({ requireKeyUsage: ['9.9.9'] }).a.login(person))).toBe('KEY_USAGE');
    expect(await code(mk({ allowKinds: ['person'] }).a.login({ ...person, orgId: 'BIN1' }))).toBe('KIND_NOT_ALLOWED');
    expect(await code(mk().a.login({}))).toBe('NO_SUBJECT');
  });
  it('unknown, blocked, double bind, limit, unbind', async () => {
    const { a } = mk({ maxBindingsPerUser: 2 });
    expect(await code(a.login(person))).toBe('NOT_LINKED');
    const bid = await a.bind('u1', person);
    expect(await code(a.bind('u2', person))).toBe('ALREADY_BOUND');
    await a.bind('u1', { ...person, subjectId: 'B' });
    expect(await code(a.bind('u1', { ...person, subjectId: 'C' }))).toBe('TOO_MANY');
    await a.block('u1', bid);
    expect(await code(a.login(person))).toBe('BLOCKED');
    expect(await a.unbind('u2', bid)).toBe(false);
    expect(await a.unbind('u1', bid)).toBe(true);
  });
  it('an organisation certificate is a different binding from a person', async () => {
    const { a } = mk();
    expect(await a.bind('u1', { ...person, orgId: 'BIN9' })).toBe('fake:BIN9:IIN123456789012');
    expect(await a.bind('u2', person)).toBe('fake:IIN123456789012');
  });
  it('rejects oversized signature and a bad setup', async () => {
    const { a } = mk(); const c = await a.begin();
    expect(await code(a.verify(c.challengeId, 'x'.repeat(200_001)))).toBe('BAD_SIGNATURE');
    expect(() => createEsignAuth({ db: 1 })).toThrow(/required/);
  });
});

const fakeHttp = (fn) => ({ request: async (m, u, o) => fn(m, u, JSON.parse(o.body), o) });
describe('hardening', () => {
  it('own challenge names the site; context binds it to one client', async () => {
    const { a } = mk({ origin: 'https://app.example.by' });
    const c = await a.begin({ context: 's1' });
    expect(c.nonce.startsWith('das-forge-esign:v1:https://app.example.by:')).toBe(true);
    expect(await code(a.verify(c.challengeId, 'sig', { context: 's2' }))).toBe('CHALLENGE_EXPIRED');
    const c2 = await a.begin({ context: 's1' });
    expect((await a.verify(c2.challengeId, 'sig', { context: 's1' })).subjectId).toBe(person.subjectId);
  });
  it('a flood of challenges is stopped', async () => {
    const { a } = mk({ maxLiveChallenges: 3 });
    await a.begin(); await a.begin(); await a.begin();
    expect(await code(a.begin())).toBe('BUSY');
  });
  it('issuer list, revocation requirement, odd identifiers', async () => {
    expect(await code(mk({ allowIssuers: ['Другой'] }).a.login(person))).toBe('ISSUER_NOT_ALLOWED');
    expect(await code(mk({ requireRevocationChecked: true }).a.login(person))).toBe('REVOCATION_UNKNOWN');
    const ok = mk({ requireRevocationChecked: true }).a; await ok.bind('u', { ...person, revocationChecked: true });
    expect(await code(mk().a.login({ ...person, subjectId: 'a:b' }))).toBe('BAD_SUBJECT');
    expect(await code(mk().a.login({ ...person, subjectId: 'x'.repeat(65) }))).toBe('BAD_SUBJECT');
  });
  it('two binds at once: one wins, the other is refused', async () => {
    const { a } = mk();
    const r = await Promise.all([code(a.bind('u1', person)), code(a.bind('u2', person))]);
    expect(r.filter((x) => x === 'OK').length).toBe(1);
    expect(r).toContain('ALREADY_BOUND');
  });
});

describe('SIGEX connector', () => {
  it('nonce, then external verify, maps the certificate', async () => {
    const calls = [];
    const http = fakeHttp((m, u, b) => { calls.push([u, b]); return b.signature ? { status: 200, json: { userId: 'IIN1', businessId: 'BIN1', ca: 'НУЦ', subjectStructure: [[{ oid: '2.5.4.3', value: 'ИВАНОВ' }]], certificateValidFrom: T0 - 1, certificateValidUntil: T0 + 1, extKeyUsages: ['x'] } } : { status: 200, json: { nonce: 'N1' } }; });
    const { a } = mk({}, createSigexVerifier({ http }));
    const c = await a.begin(); expect(c.nonce).toBe('N1');
    const id = await a.verify(c.challengeId, 'CMS');
    expect(calls[1]).toEqual(['https://sigex.kz/api/auth', { nonce: 'N1', signature: 'CMS', external: true }]);
    expect(id).toMatchObject({ subjectId: 'IIN1', orgId: 'BIN1', kind: 'org', name: 'ИВАНОВ', issuer: 'НУЦ' });
  });
  it('error answer is a refusal; http base is refused', async () => {
    const v = createSigexVerifier({ http: fakeHttp(() => ({ status: 400, json: { message: 'nonce expired', requestID: 'r1' } })) });
    await expect(v.verify({ nonce: 'n', signature: 's' })).rejects.toThrow(/nonce expired.*r1/);
    expect(() => createSigexVerifier({ baseUrl: 'http://evil.example' })).toThrow();
  });
});
describe('HTTP verifier', () => {
  it('maps fields by path and refuses non-200', async () => {
    const v = createHttpVerifier({ scheme: 'by', url: 'https://verify.example.by/check', map: { subjectId: 'cert.id', name: 'cert.cn', validUntil: 'cert.to' }, http: fakeHttp((m, u, b) => (b.signature === 's' ? { status: 200, json: { cert: { id: '1234567A001PB1', cn: 'X', to: '1900000000000' } } } : { status: 422, json: { error: 'revoked' } })) });
    expect(await v.verify({ nonce: 'n', signature: 's' })).toMatchObject({ subjectId: '1234567A001PB1', name: 'X', validUntil: 1900000000000 });
    await expect(v.verify({ nonce: 'n', signature: 'z' })).rejects.toThrow(/revoked/);
    expect(new EsignError('A', 'b').code).toBe('A');
  });
});

describe('browser handlers', () => {
  const res = () => { const r = { code: 0, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
  const req = (body = {}, session = {}) => ({ body, session, sessionID: 'S1', params: {} });
  const setup = (user = { id: 'u1' }) => { const { a } = mk(); const est = []; const h = createEsignHandlers({ esign: a, getUser: async () => user, establishSession: async (r, x) => { est.push(x); } }); return { a, h, est }; };
  it('bind while signed in, then sign in; the cause of a refusal is not spelled out', async () => {
    const { h, est } = setup();
    let r = res(); const q = req({}, { userId: 'u1' }); await h.begin(q, r); expect(r.code).toBe(200);
    let r2 = res(); await h.bind(req({ challengeId: r.body.challengeId, signature: 's' }, { userId: 'u1' }), r2); expect(r2.code).toBe(200);
    r = res(); await h.begin(req(), r);
    r2 = res(); await h.login(req({ challengeId: r.body.challengeId, signature: 's' }), r2);
    expect(r2.code).toBe(200); expect(est[0]).toMatchObject({ userId: 'u1' });
    r = res(); await h.begin(req(), r); r2 = res(); await h.login(req({ challengeId: r.body.challengeId, signature: 'bad' }), r2);
    expect(r2.code).toBe(401); expect(r2.body.error).toBe('LOGIN_FAILED');
  });
  it('a challenge from another session does not work; a disabled user cannot sign in; bind needs a session', async () => {
    const { h, a } = setup(null);
    let r = res(); await h.begin(req(), r);
    let r2 = res(); await h.login({ ...req({ challengeId: r.body.challengeId, signature: 's' }), sessionID: 'OTHER' }, r2); expect(r2.code).toBe(401);
    await a.bind('u1', person);
    r = res(); await h.begin(req(), r); r2 = res(); await h.login(req({ challengeId: r.body.challengeId, signature: 's' }), r2); expect(r2.code).toBe(401);
    r2 = res(); await h.bind(req({}), r2); expect(r2.code).toBe(401);
  });
});

describe('second step', () => {
  it('off by default; on: a user with a factor gets a pending session, one without signs in', async () => {
    const mkh = (o) => { const { a } = mk(); const est = []; return { a, est, h: createEsignHandlers({ esign: a, getUser: async () => ({ id: 'u1' }), establishSession: async (r, x) => { est.push(x); }, ...o }) }; };
    const run = async ({ a, h }) => { await a.bind('u1', person); const r = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; await h.begin({ session: {}, sessionID: 'S', body: {} }, r); const r2 = { ...r, body: null }; r2.status = r.status; r2.json = r.json; const out = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; await h.login({ session: {}, sessionID: 'S', body: { challengeId: r.body.challengeId, signature: 's' } }, out); return out; };
    const off = mkh({ requireSecondFactor: false, hasSecondFactor: async () => true }); expect((await run(off)).body.mfaRequired).toBeUndefined(); expect(off.est[0].userId).toBe('u1');
    const on = mkh({ requireSecondFactor: true, hasSecondFactor: async () => true }); expect((await run(on)).body.mfaRequired).toBe(true); expect(on.est[0]).toMatchObject({ data: { mfaPending: true, pendingUserId: 'u1' } });
    const none = mkh({ requireSecondFactor: true, hasSecondFactor: async () => false }); expect((await run(none)).body.mfaRequired).toBeUndefined(); expect(none.est[0].userId).toBe('u1');
  });
});

describe('administration and console', () => {
  const run = async (routes, key, req) => new Promise((resolve) => {
    const res = { body: '', send(b) { res.body = b; resolve(res); }, redirect(c, l) { res.location = l; resolve(res); } };
    routes[key]({ query: {}, params: {}, body: {}, on() { return this; }, ...req }, res, (e) => { res.body = String(e); resolve(res); });
  });
  it('lists, blocks, unblocks and unlinks; every action is audited with the actor', async () => {
    const ev = []; const { a } = mk({ audit: (e, i) => ev.push([e, i.actor ?? '']) });
    const id = await a.bind('u1', { ...person, name: 'ИВАНОВ <b>' });
    const routes = {}; const app = { get: (p, ...h) => { routes[`GET ${p}`] = h.at(-1); }, post: (p, ...h) => { routes[`POST ${p}`] = h.at(-1); } };
    const ext = esignAdminExtension({ esign: a });
    ext.mount({ app, guard: [], page: async (req, res, o) => res.send(o.bodyHtml), basePath: '/admin', localeOf: () => 'ru', stepUp: [] });
    const list = await run(routes, 'GET /admin/esign', {});
    expect(list.body).toContain('IIN123456789012'); expect(list.body).toContain('&lt;b&gt;'); expect(list.body).not.toContain('<b>');
    const q = { params: { id }, user: { username: 'root' } };
    expect((await run(routes, 'POST /admin/esign/:id/block', q)).location).toBe('/admin/esign?msg=ok');
    expect(await code(a.login(person))).toBe('BLOCKED');
    await run(routes, 'POST /admin/esign/:id/unblock', q); expect(await code(a.login(person))).toBe('OK');
    expect((await run(routes, 'POST /admin/esign/:id/remove', q)).location).toBe('/admin/esign?msg=ok');
    expect((await run(routes, 'POST /admin/esign/:id/remove', q)).location).toBe('/admin/esign?msg=bad');
    expect(ev.filter(([e]) => e.startsWith('esign.admin')).map(([e, w]) => `${e}:${w}`)).toEqual(['esign.admin.block:root', 'esign.admin.unblock:root', 'esign.admin.remove:root']);
    expect(ext.nav.label.ru).toBe('Вход по ЭЦП');
  });
  it('the console does the same', async () => {
    const { a } = mk(); const id = await a.bind('u1', person);
    const cmds = {}; registerEsignCommands({ command: (n, o) => { cmds[n] = o.handler; } }, { esign: a });
    const out = []; const orig = console.log; console.log = (s) => out.push(s);
    try {
      expect(await cmds['esign list']({ flags: {}, positionals: [] })).toBe(0);
      expect(await cmds['esign block']({ flags: {}, positionals: [id] })).toBe(0);
      expect(await cmds['esign remove']({ flags: {}, positionals: ['nope'] })).toBe(1);
    } finally { console.log = orig; }
    expect(out[0]).toContain(id); expect(await code(a.login(person))).toBe('BLOCKED');
  });
});

describe('E-IMZO connector', () => {
  const ok = { status: 200, json: { status: 1, message: '', subjectCertificateInfo: { serialNumber: '218711a92', subjectName: { '1.2.860.3.16.1.2': '30000000000000', UID: '400000000', CN: 'IVANOV IVAN' }, validFrom: '2026-01-01 10:00:00', validTo: '2030-01-01 10:00:00' } } };
  it('challenge, then auth with the site host and the user address; maps PINFL, tax ids and revocation', async () => {
    const calls = [];
    const http = { request: async (m, u, o) => { calls.push([m, u, o.headers, o.body]); return m === 'GET' ? { status: 200, json: { challenge: 'C1', ttl: 120, status: 1, message: '' } } : ok; } };
    const { a } = mk({ requireRevocationChecked: true }, createEimzoVerifier({ baseUrl: 'http://127.0.0.1:8080', host: 'example.uz', utcOffsetMinutes: 300, http }));
    const c = await a.begin(); expect(c.nonce).toBe('C1');
    const id = await a.verify(c.challengeId, 'MIAGCSqG', { meta: { host: 'evil.example', ip: '1.2.3.4' } });
    expect(calls[1][1]).toBe('http://127.0.0.1:8080/backend/auth'); expect(calls[1][2].host).toBe('example.uz'); expect(calls[1][2]['x-real-ip']).toBe('1.2.3.4'); expect(calls[1][3]).toBe('MIAGCSqG');
    expect(id).toMatchObject({ subjectId: '30000000000000', kind: 'person', name: 'IVANOV IVAN', revocationChecked: true, validFrom: Date.UTC(2026, 0, 1, 5, 0, 0) });
  });
  it('a company certificate; the status codes become readable refusals; no host is refused; a plain remote http address is refused', async () => {
    const co = { status: 200, json: { status: 1, subjectCertificateInfo: { subjectName: { '1.2.860.3.16.1.2': '3', '1.2.860.3.16.1.1': '200000000', CN: 'X' } } } };
    expect(await createEimzoVerifier({ baseUrl: 'http://localhost:8080', host: 'a.uz', http: { request: async () => co } }).verify({ nonce: 'n', signature: 's' })).toMatchObject({ orgId: '200000000', kind: 'org', validFrom: undefined });
    const bad = (j) => createEimzoVerifier({ baseUrl: 'http://localhost:8080', host: 'a.uz', http: { request: async () => ({ status: 200, json: j }) } });
    await expect(bad({ status: -20 }).verify({ nonce: 'n', signature: 's' })).rejects.toThrow(/unknown or expired/);
    await expect(bad({ status: -1 }).verify({ nonce: 'n', signature: 's' })).rejects.toThrow(/could not be checked/);
    await expect(createEimzoVerifier({ baseUrl: 'http://localhost:8080', http: { request: async () => ok } }).verify({ nonce: 'n', signature: 's' })).rejects.toThrow(/host name/);
    expect(() => createEimzoVerifier({ baseUrl: 'http://evil.example' })).toThrow();
  });
});
