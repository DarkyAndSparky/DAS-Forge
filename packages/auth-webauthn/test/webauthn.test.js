import { randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '@das-forge/core/database';
import { webauthnAdminExtension, registerWebauthnCommands, createWebAuthn, verifyAssertion, WebAuthnError, cborDecode, parseAuthData, b64u } from '../src/index.js';

import { RP, ORIGIN, softKey } from './helpers/soft-key.js';
const setup = (o = {}) => { const db = createSqliteAdapter({ file: ':memory:' }); const events = []; return { db, events, wa: createWebAuthn({ db, rpId: RP, origins: [ORIGIN], audit: (e, i) => events.push([e, i.code ?? '']), ...o }) }; };
const user = { id: 7, name: 'ann' };
const code = async (p) => { try { await p; return 'no error'; } catch (e) { return e instanceof WebAuthnError ? e.code : `other: ${e.message}`; } };
const register = async (wa, k, u = user) => { const r = await wa.registrationOptions(u); await wa.finishRegistration(u, r.challengeId, k.create(r.options.challenge), { name: 'key' }); };
const login = async (wa, k, o = {}, u = user) => { const r = await wa.authenticationOptions(u); return wa.finishAuthentication(u, r.challengeId, k.get(r.options.challenge, o)); };

describe('WebAuthn: own implementation', () => {
  for (const kind of ['ES256', 'EdDSA', 'RS256']) {
    it(`registers and signs in with a ${kind} key`, async () => {
      const { wa } = setup(); const k = softKey(kind); await register(wa, k);
      expect((await login(wa, k)).counter).toBe(1);
      expect((await login(wa, k)).counter).toBe(2);
    });
  }
  it('refuses a wrong challenge, origin, type, rpId, a signature that is not ours', async () => {
    const { wa } = setup(); const k = softKey(); await register(wa, k);
    const attempt = async (o, resp) => { const r = await wa.authenticationOptions(user); return code(wa.finishAuthentication(user, r.challengeId, resp ? resp(r.options.challenge) : k.get(r.options.challenge, o))); };
    expect(await attempt({}, () => k.get(b64u(randomBytes(32))))).toBe('BAD_CHALLENGE');
    expect(await attempt({ origin: 'https://evil.example' })).toBe('BAD_ORIGIN');
    expect(await attempt({ type: 'webauthn.create' })).toBe('BAD_TYPE');
    expect(await attempt({ rpId: 'other.example' })).toBe('BAD_RP_ID');
    expect(await attempt({ badSig: true })).toBe('BAD_SIGNATURE');
    expect(await attempt({ crossOrigin: true })).toBe('CROSS_ORIGIN');
    expect(await attempt({ flags: 0 })).toBe('NO_PRESENCE');
    expect(await attempt({ flags: 0x01 })).toBe('NO_VERIFICATION'); // registered with UV, now without
    expect(await attempt({ flags: 0x01 | 0x04 | 0x10 })).toBe('BAD_FLAGS'); // BS without BE
    expect(await attempt({ flags: 0x01 | 0x04 | 0x08 })).toBe('BE_CHANGED');
    expect((await login(wa, k)).counter).toBeGreaterThan(0); // after all that the real key still works
  });
  it('a challenge is single-use and expires', async () => {
    let t = 1_000; const { wa } = setup({ now: () => t }); const k = softKey(); await register(wa, k);
    const r = await wa.authenticationOptions(user); const resp = k.get(r.options.challenge);
    await wa.finishAuthentication(user, r.challengeId, resp);
    expect(await code(wa.finishAuthentication(user, r.challengeId, resp))).toBe('CHALLENGE_EXPIRED');
    const r2 = await wa.authenticationOptions(user); t += 121_000;
    expect(await code(wa.finishAuthentication(user, r2.challengeId, k.get(r2.options.challenge)))).toBe('CHALLENGE_EXPIRED');
  });
  it("a challenge of one user does not work for another, and nobody else's key is accepted", async () => {
    const { wa } = setup(); const k = softKey(); await register(wa, k);
    const other = { id: 8, name: 'bob' }; const k2 = softKey(); await register(wa, k2, other);
    const r = await wa.authenticationOptions(other);
    expect(await code(wa.finishAuthentication(user, r.challengeId, k.get(r.options.challenge)))).toBe('CHALLENGE_EXPIRED');
    const r3 = await wa.authenticationOptions(other);
    expect(await code(wa.finishAuthentication(other, r3.challengeId, k.get(r3.options.challenge)))).toBe('UNKNOWN_KEY');
  });
  it('a counter that goes back blocks the key (a clone) and is audited', async () => {
    const { wa, events } = setup(); const k = softKey('ES256', { counter: 5 }); await register(wa, k);
    expect((await login(wa, k)).counter).toBe(6);
    expect(await code(login(wa, k, { counter: 3, keepCounter: true }))).toBe('COUNTER_ROLLBACK');
    expect(await code(login(wa, k))).toBe('NO_KEYS'); // a blocked key is no longer offered
    expect(events.some(([e]) => e === 'webauthn.cloned')).toBe(true);
  });
  it('a key without a counter (always 0) is accepted', async () => {
    const { wa } = setup(); const k = softKey(); await register(wa, k);
    expect((await login(wa, k, { counter: 0 })).counter).toBe(0);
    expect((await login(wa, k, { counter: 0 })).counter).toBe(0);
  });
  it('registration: other attestation formats, a wrong type, origin and rpId, a second registration, the limit', async () => {
    const { wa } = setup({ maxKeysPerUser: 2 });
    const reg = async (mut, k = softKey()) => { const r = await wa.registrationOptions(user); return code(wa.finishRegistration(user, r.challengeId, k.create(r.options.challenge, mut))); };
    expect(await reg({ fmt: 'packed' })).toBe('ATTESTATION_FORMAT');
    expect(await reg({ type: 'webauthn.get' })).toBe('BAD_TYPE');
    expect(await reg({ origin: 'https://evil.example' })).toBe('BAD_ORIGIN');
    expect(await reg({ rpId: 'other.example' })).toBe('BAD_RP_ID');
    expect(await reg({ flags: 0x40 })).toBe('NO_PRESENCE');
    const k = softKey(); await register(wa, k);
    const r = await wa.registrationOptions(user);
    expect(await code(wa.finishRegistration(user, r.challengeId, k.create(r.options.challenge)))).toBe('ALREADY_REGISTERED');
    await register(wa, softKey());
    expect(await code(wa.registrationOptions(user))).toBe('TOO_MANY_KEYS');
  });
  it('lists, renames, removes; offers only own keys; removing the last key leaves no keys to offer', async () => {
    const { wa } = setup(); const k = softKey(); await register(wa, k);
    expect((await wa.list(user.id))[0].name).toBe('key');
    expect(await wa.rename(user.id, k.id, 'YubiKey')).toBe(true);
    expect((await wa.authenticationOptions(user)).options.allowCredentials.map((c) => c.id)).toEqual([k.id]);
    expect(await wa.remove(8, k.id)).toBe(false);
    expect(await wa.remove(user.id, k.id)).toBe(true);
    expect(await code(wa.authenticationOptions(user))).toBe('NO_KEYS');
  });
  it('requireUserVerification: a key without PIN is refused at registration', async () => {
    const { wa } = setup({ requireUserVerification: true });
    const r = await wa.registrationOptions(user);
    expect(await code(wa.finishRegistration(user, r.challengeId, softKey('ES256', { uv: false }).create(r.options.challenge)))).toBe('NO_VERIFICATION');
  });
  it('rejects bad settings', () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    expect(() => createWebAuthn({ db, rpId: RP, origins: [`${ORIGIN}/`] })).toThrow(/slash/);
    expect(() => createWebAuthn({ db, rpId: RP, origins: [] })).toThrow(/required/);
    for (const bad of ['invalid domain.com', '-invaliddomain.com', 'a..b', '']) expect(() => createWebAuthn({ db, rpId: bad, origins: [ORIGIN] })).toThrow();
  });
  it('the user id must fit the 64 bytes a browser accepts', async () => {
    const { wa } = setup();
    expect(await code(wa.registrationOptions({ id: 'x'.repeat(65), name: 'n' }))).toBe('BAD_USER_ID');
    expect(await code(wa.registrationOptions({ id: '', name: 'n' }))).toBe('BAD_USER_ID');
  });
});

describe('WebAuthn: parsing is strict', () => {
  it('cbor: truncated, too deep, duplicate keys', () => {
    expect(() => cborDecode(Buffer.from([0x42, 1]))).toThrow(/truncated/);
    expect(() => cborDecode(Buffer.from(Array(20).fill(0x81).concat([0])))).toThrow(/deep/);
    expect(() => cborDecode(Buffer.from([0xa2, 1, 1, 1, 2]))).toThrow(/duplicate/);
  });
  it('authenticator data: short, extra bytes, bad credential id length', () => {
    expect(() => parseAuthData(Buffer.alloc(36))).toThrow(/37/);
    expect(() => parseAuthData(Buffer.alloc(38))).toThrow(/extra/);
    const ad = Buffer.concat([Buffer.alloc(32), Buffer.from([0x41]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, 0])]);
    expect(() => parseAuthData(ad)).toThrow(/1\.\.1023/);
  });
  it('verifyAssertion refuses non-base64url input and non-credentials', () => {
    expect(() => verifyAssertion({ response: null, challenge: Buffer.alloc(1), rpId: RP, origins: [ORIGIN], credential: { publicKey: '', counter: 0 } })).toThrow(/public-key/);
    expect(() => verifyAssertion({ response: { id: 'x', type: 'public-key', response: { clientDataJSON: '***' } }, challenge: Buffer.alloc(1), rpId: RP, origins: [ORIGIN], credential: { publicKey: '', counter: 0 } })).toThrow(/base64url/);
  });
});

// A real answer of a real key, recorded by SimpleWebAuthn (MIT), packages/server/src/authentication/verifyAuthenticationResponse.test.ts
describe('WebAuthn: a real recorded answer (known-answer test)', () => {
  it('verifies the ES256 sign-in recorded by SimpleWebAuthn', () => {
    const cdB64 = 'eyJjaGFsbGVuZ2UiOiJkRzkwWVd4c2VWVnVhWEYxWlZaaGJIVmxSWFpsY25sVWFXMWwiLCJjbGllbnRFeHRlbnNpb25zIjp7fSwiaGFzaEFsZ29yaXRobSI6IlNIQS0yNTYiLCJvcmlnaW4iOiJodHRwczovL2Rldi5kb250bmVlZGEucHciLCJ0eXBlIjoid2ViYXV0aG4uZ2V0In0=';
    const cd = JSON.parse(Buffer.from(cdB64, 'base64').toString());
    expect(cd.origin).toBe('https://dev.dontneeda.pw');
    const res = verifyAssertion({
      response: { id: 'KEbWNCc7NgaYnUyrNeFGX9_3Y-8oJ3KwzjnaiD1d1LVTxR7v3CaKfCz2Vy_g_MHSh7yJ8yL0Pxg6jo_o0hYiew', type: 'public-key', response: {
        authenticatorData: 'PdxHEOnAiLIp26idVjIguzn3Ipr_RlsKZWsa-5qK-KABAAAAkA',
        clientDataJSON: Buffer.from(cdB64, 'base64').toString('base64url'),
        signature: 'MEUCIQDYXBOpCWSWq2Ll4558GJKD2RoWg958lvJSB_GdeokxogIgWuEVQ7ee6AswQY0OsuQ6y8Ks6jhd45bDx92wjXKs900' } },
      challenge: Buffer.from(cd.challenge, 'base64url'), rpId: 'dev.dontneeda.pw', origins: ['https://dev.dontneeda.pw'],
      credential: { publicKey: 'pQECAyYgASFYIIheFp-u6GvFT2LNGovf3ZrT0iFVBsA_76rRysxRG9A1Ilgg8WGeA6hPmnab0HAViUYVRkwTNcN77QBf_RR0dv3lIvQ', counter: 143 },
    });
    expect(res.counter).toBe(144);
  });
});

describe('administration and console', () => {
  const run = (routes, key, req) => new Promise((resolve) => {
    const res = { body: '', send(b) { res.body = b; resolve(res); }, redirect(c, l) { res.location = l; resolve(res); } };
    routes[key]({ query: {}, params: {}, ...req }, res, (e) => { res.body = String(e); resolve(res); });
  });
  it('lists keys, removes one with the actor in the audit; the console does the same', async () => {
    const { wa, events } = setup(); const k = softKey(); await register(wa, k);
    const [key] = await wa.list(user.id);
    const routes = {}; const app = { get: (p, ...h) => { routes[`GET ${p}`] = h.at(-1); }, post: (p, ...h) => { routes[`POST ${p}`] = h.at(-1); } };
    const ext = webauthnAdminExtension({ webauthn: wa });
    ext.mount({ app, guard: [], page: async (req, res, o) => res.send(o.bodyHtml), basePath: '/admin', localeOf: () => 'en', stepUp: [] });
    expect((await run(routes, 'GET /admin/webauthn', {})).body).toContain('adm-table');
    const cmds = {}; registerWebauthnCommands({ command: (n, o) => { cmds[n] = o.handler; } }, { webauthn: wa });
    const orig = console.log; const out = []; console.log = (s) => out.push(s);
    try { expect(await cmds['webauthn list']({ flags: {}, positionals: [] })).toBe(0); } finally { console.log = orig; }
    expect(out[0]).toContain(key.id);
    expect((await run(routes, 'POST /admin/webauthn/:id/remove', { params: { id: key.id }, user: { username: 'root' } })).location).toBe('/admin/webauthn?msg=ok');
    expect((await run(routes, 'POST /admin/webauthn/:id/remove', { params: { id: key.id } })).location).toBe('/admin/webauthn?msg=bad');
    expect(await wa.count(user.id)).toBe(0);
    expect(events.some(([e]) => e === 'webauthn.admin.remove')).toBe(true);
  });
});
