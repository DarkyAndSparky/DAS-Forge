import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createOnecHttp } from '../src/integrations/onec-http.js';
import { createHttpClient, IntegrationError } from '../src/integrations/http-client.js';
import { IntegrationSchema } from '../src/config/schema.js';
import { buildIntegrations } from '../src/integrations/registry.js';

const BASE = 'https://1c.example.ru/base/hs/das';
const reply = (status, json, text) => ({ status, headers: new Headers(), text: text ?? (json === undefined ? '' : JSON.stringify(json)), json });
function fake(...answers) {
  const calls = [];
  return { calls, http: { request: async (method, url, opts) => { calls.push({ method, url, ...opts }); const a = answers.shift(); if (a instanceof Error) throw a; return a ?? reply(200, { ok: true }); } } };
}
const make = (f, o = {}) => createOnecHttp({ baseUrl: BASE, user: 'svc', password: 'p@ss:word', http: f.http, ...o });

describe('1С own HTTP service client (D3)', () => {
  it('builds addresses under /hs/<root>, sends Basic auth and never lets a path climb out', async () => {
    const f = fake(reply(200, { a: 1 }), reply(200, {}));
    const c = make(f);
    expect(await c.get('items/42', { q: 'a b', skip: undefined })).toEqual({ a: 1 });
    expect(f.calls[0].url).toBe(`${BASE}/items/42?q=a%20b`);
    expect(f.calls[0].headers.authorization).toBe(`Basic ${Buffer.from('svc:p@ss:word').toString('base64')}`);
    await expect(c.get('../secret')).rejects.toMatchObject({ code: 'BAD_PATH' });
    await expect(c.get('a/../b')).rejects.toMatchObject({ code: 'BAD_PATH' });
  });
  it('needs the /hs/<root> address of a published HTTP service and refuses plain http to a foreign host', () => {
    expect(() => createOnecHttp({ baseUrl: 'https://1c.example.ru/base/odata/standard.odata', user: 'u', password: 'p' })).toThrow(/hs/);
    expect(() => createOnecHttp({ baseUrl: 'http://1c.example.ru/base/hs/das', user: 'u', password: 'p' })).toThrow(IntegrationError);
    expect(() => createOnecHttp({ baseUrl: 'http://1c.lan/base/hs/das', user: 'u', password: 'p', allowHttpHosts: ['1c.lan'] })).not.toThrow();
  });
  it('sends JSON; a write is repeated only when it carries an idempotency key', async () => {
    const f = fake(reply(200, { id: 1 }), reply(200, { id: 2 }));
    const c = make(f);
    await c.post('docs', { n: 1 });
    await c.post('docs', { n: 2 }, { idempotencyKey: 'order-2026-0001' });
    expect(f.calls[0].body).toBe('{"n":1}');
    expect(f.calls[0].headers['content-type']).toContain('application/json');
    expect(f.calls[0].retry).toBe(false);
    expect(f.calls[0].headers['idempotency-key']).toBeUndefined();
    expect(f.calls[1].retry).toBe(true);
    expect(f.calls[1].headers['idempotency-key']).toBe('order-2026-0001');
    await expect(c.post('docs', {}, { idempotencyKey: 'short' })).rejects.toMatchObject({ code: 'BAD_KEY' });
    await expect(c.post('docs', {}, { idempotencyKey: 'bad key with spaces!' })).rejects.toMatchObject({ code: 'BAD_KEY' });
  });
  it('turns errors into clear ones: the text of the service, and a hint for 401 and 404', async () => {
    const f = fake(reply(422, { error: 'Номенклатура не найдена' }), reply(401, undefined, 'Unauthorized'), reply(404, undefined, '<html>not found</html>'), reply(409, { message: 'уже есть' }), reply(500, undefined, 'Internal'));
    const c = make(f);
    await expect(c.post('docs', {})).rejects.toMatchObject({ code: 'REJECTED', status: 422, message: expect.stringContaining('Номенклатура не найдена') });
    await expect(c.get('x')).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: expect.stringContaining('user and password') });
    await expect(c.get('x')).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining('published') });
    await expect(c.put('x', {})).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(c.delete('x')).rejects.toMatchObject({ code: 'HTTP_500' });
  });
  it('never puts the password into a message', async () => {
    const f = fake(reply(401, undefined, 'bad p@ss:word'));
    const c = make(f);
    const err = await c.get('ping').catch((e) => e);
    expect(String(err.message)).not.toContain('p@ss:word');
    expect(JSON.stringify(c.describe())).not.toContain('p@ss');
  });
  it('ping asks GET /ping and reports configuration, version and platform', async () => {
    const f = fake(reply(200, { ok: true, configuration: 'Бухгалтерия предприятия', version: '3.0.150.20', platform: '8.3.25.1374' }));
    expect(await make(f).ping()).toMatchObject({ ok: true, configuration: 'Бухгалтерия предприятия', version: '3.0.150.20', platform: '8.3.25.1374' });
    expect(f.calls[0].url).toBe(`${BASE}/ping`);
  });
  it('really repeats a safe request on a 503 through the shared HTTP layer, and does not repeat a plain POST', async () => {
    let n = 0;
    const fetch = async () => { n += 1; return n === 1 ? new Response('busy', { status: 503 }) : new Response('{"ok":true}', { status: 200 }); };
    const http = createHttpClient({ fetch, sleep: async () => {}, random: () => 0, what: 'onec-http' });
    const c = createOnecHttp({ baseUrl: BASE, user: 'u', password: 'p', http });
    expect(await c.get('ping')).toEqual({ ok: true });
    expect(n).toBe(2);
    n = 0;
    await expect(c.post('docs', {})).rejects.toMatchObject({ status: 503 });
    expect(n).toBe(1);
  });
  it('is in the configuration schema and the registry (type onec-http)', async () => {
    const t = { id: 'one', type: 'onec-http', url: BASE, user: 'svc', password: 'env:ONEC_PASS' };
    expect(IntegrationSchema.safeParse(t).success).toBe(true);
    expect(IntegrationSchema.safeParse({ ...t, password: 'plain' }).success).toBe(false);
    const reg = buildIntegrations({ integrations: { targets: [t] } }, { env: { ONEC_PASS: 'x' }, factories: { 'onec-http': () => ({ ping: async () => ({ ok: true, configuration: 'УТ', version: '11.5' }), describe: () => ({}) }) } });
    expect(reg.list()[0]).toMatchObject({ id: 'one', type: 'onec-http', where: BASE });
    const res = await reg.test('one');
    expect(JSON.stringify(res)).toContain('HTTP service answers, configuration УТ 11.5');
  });
  it('the ready-made 1С module has every piece the client relies on', () => {
    const bsl = readFileSync(new URL('../../../docs/templates/onec-http-service.bsl', import.meta.url), 'utf8');
    for (const part of ['Функция Ping(Запрос)', 'Функция Echo(Запрос)', 'Idempotency-Key', 'ЗапросыDAS', 'ОтветОшибка', '"error"', 'configuration', 'platform', 'НЕ ПРОВЕРЕН']) expect(bsl, part).toContain(part);
    expect((bsl.match(/^Функция /gm) ?? []).length).toBe((bsl.match(/^КонецФункции/gm) ?? []).length);
    expect((bsl.match(/\bПопытка\b/g) ?? []).length).toBe((bsl.match(/\bКонецПопытки\b/g) ?? []).length);
  });
});
