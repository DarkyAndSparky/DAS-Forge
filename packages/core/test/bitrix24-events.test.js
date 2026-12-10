import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import { createBitrix24EventReceiver, parseNestedForm } from '../src/integrations/bitrix24-events.js';
import { IntegrationSchema } from '../src/config/schema.js';

const TOKEN = 'secret-app-token-123';
const form = (o) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const body = (extra = {}) => form({ event: 'ONCRMDEALUPDATE', event_handler_id: '7', 'data[FIELDS][ID]': '662', ts: '1765000000', 'auth[domain]': 'portal.bitrix24.ru', 'auth[member_id]': 'abc123', 'auth[application_token]': TOKEN, ...extra });
function call(receiver, { method = 'POST', text = body(), req: extraReq = {} } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(text)]), { method, socket: { remoteAddress: '203.0.113.5' } }, extraReq);
  const res = { statusCode: 0, headers: {}, headersSent: false, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.headersSent = true; this.body = b; } };
  return receiver.handle(req, res).then(() => res);
}

describe('Bitrix24 outgoing webhook receiver (D8)', () => {
  it('reads the nested form the way Bitrix24 sends it', () => {
    const f = parseNestedForm('event=X&data[FIELDS][ID]=5&auth[application_token]=t&list[0]=a&list[1]=b');
    expect(f.data.FIELDS.ID).toBe('5');
    expect(f.auth.application_token).toBe('t');
    expect(f.list).toEqual({ 0: 'a', 1: 'b' });
  });
  it('refuses prototype keys and too deep nesting', () => {
    expect(() => parseNestedForm('a[__proto__][x]=1')).toThrow();
    expect(() => parseNestedForm('constructor[prototype]=1')).toThrow();
    expect(() => parseNestedForm('a[b][c][d][e][f][g]=1')).toThrow();
    expect(({}).x).toBeUndefined();
  });
  it('answers 200 and hands the event over when the token is right', async () => {
    const got = [];
    const r = createBitrix24EventReceiver({ tokens: TOKEN, onEvent: (e) => { got.push(e); } });
    const res = await call(r);
    expect(res.statusCode).toBe(200);
    expect(got).toEqual([{ event: 'ONCRMDEALUPDATE', data: { FIELDS: { ID: '662' } }, ts: 1765000000, domain: 'portal.bitrix24.ru', memberId: 'abc123', handlerId: '7' }]);
  });
  it('403 and nothing processed on a wrong or missing token; the token never appears in the answer or the reject hook', async () => {
    const got = []; const rejected = [];
    const r = createBitrix24EventReceiver({ tokens: TOKEN, onEvent: (e) => got.push(e), onReject: (why, info) => rejected.push({ why, info }) });
    for (const t of ['wrong', '', TOKEN + 'x']) {
      const res = await call(r, { text: body({ 'auth[application_token]': t }) });
      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain(TOKEN);
    }
    const none = await call(r, { text: form({ event: 'ONCRMDEALUPDATE' }) });
    expect(none.statusCode).toBe(403);
    expect(got).toEqual([]);
    expect(rejected.map((x) => x.why)).toEqual(['bad-token', 'bad-token', 'bad-token', 'bad-token']);
    expect(JSON.stringify(rejected)).not.toContain(TOKEN);
  });
  it('a token per portal (member_id) and several tokens while one is being replaced', async () => {
    const got = [];
    const r = createBitrix24EventReceiver({ tokens: (m) => (m === 'abc123' ? ['old', 'new'] : null), onEvent: (e) => got.push(e.event) });
    expect((await call(r, { text: body({ 'auth[application_token]': 'new' }) })).statusCode).toBe(200);
    expect((await call(r, { text: body({ 'auth[application_token]': 'old', ts: '1765000001' }) })).statusCode).toBe(200);
    expect((await call(r, { text: body({ 'auth[member_id]': 'other' }) })).statusCode).toBe(403);
    expect(got).toHaveLength(2);
  });
  it('can pin the portal address', async () => {
    const r = createBitrix24EventReceiver({ tokens: TOKEN, domains: ['other.bitrix24.ru'], onEvent: () => {} });
    expect((await call(r)).statusCode).toBe(403);
  });
  it('only POST, a bounded body, a sane event name', async () => {
    const r = createBitrix24EventReceiver({ tokens: TOKEN, maxBodyBytes: 100, onEvent: () => {} });
    expect((await call(r, { method: 'GET' })).statusCode).toBe(405);
    expect((await call(r, { text: body() })).statusCode).toBe(413);
    const r2 = createBitrix24EventReceiver({ tokens: TOKEN, onEvent: () => {} });
    expect((await call(r2, { text: body({ event: '<script>' }) })).statusCode).toBe(400);
    expect((await call(r2, { text: 'a[__proto__]=1' })).statusCode).toBe(400);
  });
  it('a repeated event is answered but handled once; a failing handler does not change the answer', async () => {
    let n = 0; const errors = [];
    const r = createBitrix24EventReceiver({ tokens: TOKEN, onEvent: () => { n += 1; throw new Error('boom'); }, onError: (e) => errors.push(String(e.message)) });
    expect((await call(r)).statusCode).toBe(200);
    const again = await call(r);
    expect(again.statusCode).toBe(200);
    expect(JSON.parse(again.body).duplicate).toBe(true);
    expect(n).toBe(1);
    expect(errors).toEqual(['boom']);
  });
  it('uses a body the application has already parsed', async () => {
    const got = [];
    const r = createBitrix24EventReceiver({ tokens: TOKEN, onEvent: (e) => got.push(e.event) });
    const res = await call(r, { text: '', req: { body: { event: 'ONTASKADD', auth: { application_token: TOKEN }, data: { FIELDS_AFTER: { ID: '1' } } } } });
    expect(res.statusCode).toBe(200);
    expect(got).toEqual(['ONTASKADD']);
  });
  it('refuses to be built without a token or a handler', () => {
    expect(() => createBitrix24EventReceiver({ tokens: '', onEvent: () => {} })).toThrow(/tokens/);
    expect(() => createBitrix24EventReceiver({ tokens: TOKEN })).toThrow(/onEvent/);
  });
  it('the event token is a settable, secret-by-reference option of both Bitrix24 integrations', () => {
    const hook = { id: 'b24', type: 'bitrix24-webhook', url: 'env:B24_URL' };
    const oauth = { id: 'b24o', type: 'bitrix24-oauth', portal: 'https://p.bitrix24.ru', clientId: 'x', clientSecret: 'env:S', tokenKey: 'env:K' };
    for (const t of [hook, oauth]) {
      expect(IntegrationSchema.safeParse({ ...t, eventToken: 'env:B24_EVENT_TOKEN' }).success).toBe(true);
      expect(IntegrationSchema.safeParse({ ...t, eventToken: 'plain-secret' }).success).toBe(false);
      expect(IntegrationSchema.safeParse(t).success).toBe(true);
    }
  });
});
