import { describe, it, expect } from 'vitest';
import express from 'express';
import { z } from 'zod';
import { createApiDescription, listRoutes, clientVersionGate, apiMetaHandler } from '../src/http/api-description.js';
import { mountDeviceRoutes } from '../src/device-tokens/routes.js';

describe('API description', () => {
  it('builds OpenAPI 3.1 from the route descriptions, with Zod schemas as JSON Schema', () => {
    const api = createApiDescription({ title: 'T', version: '1.2.0', servers: ['https://x'] });
    api.route({ method: 'post', path: '/things/:id/rename', summary: 'Rename', auth: 'bearer', body: z.strictObject({ name: z.string().max(5), flag: z.boolean().default(true) }), query: { dry: { description: 'no write' } }, responses: { 200: { description: 'OK', schema: z.object({ ok: z.boolean() }) } } });
    const d = api.document();
    expect(d.openapi).toBe('3.1.0');
    expect(d.info.version).toBe('1.2.0');
    const op = d.paths['/things/{id}/rename'].post;
    expect(op.parameters.map((p) => `${p.in}:${p.name}`)).toEqual(['path:id', 'query:dry']);
    expect(op.requestBody.content['application/json'].schema).toMatchObject({ type: 'object', additionalProperties: false, properties: { name: { type: 'string', maxLength: 5 } } });
    expect(op.requestBody.content['application/json'].schema.$schema).toBeUndefined();
    expect(op.security).toEqual([{ deviceToken: [] }]);
  });
  it('refuses a twice-described route and a wrong method', () => {
    const api = createApiDescription({ title: 'T', version: '1.0.0' });
    api.route({ method: 'get', path: '/a', summary: 's' });
    expect(() => api.route({ method: 'get', path: '/a', summary: 's' })).toThrow(/twice/);
    expect(() => api.route({ method: 'fetch', path: '/a', summary: 's' })).toThrow();
  });
  it('drift: the device routes describe themselves and match the real ones exactly; a new route shows as undocumented', () => {
    const app = express();
    const api = createApiDescription({ title: 'T', version: '1.0.0' });
    mountDeviceRoutes({ app, deviceTokens: {}, requireAuth: () => (_r, _s, n) => n(), api });
    expect(api.drift(app)).toEqual({ undocumented: [], stale: [] });
    app.get('/new-thing', (_r, res) => res.end());
    expect(api.drift(app).undocumented).toEqual(['GET /new-thing']);
    expect(api.drift(app, { ignore: [/new-thing/] }).undocumented).toEqual([]);
    expect(listRoutes(app)).toContain('POST /device/start');
  });
});

describe('minimum client version', () => {
  const run = (mw, headers, path = '/x') => { const res = { h: {}, code: 200, body: null, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } }; let passed = false; mw({ headers, path }, res, () => { passed = true; }); return { res, passed }; };
  const gate = clientVersionGate({ apiVersion: '2.0.0', minimum: { desktop: '1.4.0' } });
  it('lets through a browser, a new enough client and unknown client names; always names the API version', () => {
    expect(run(gate, {}).passed).toBe(true);
    expect(run(gate, {}).res.h['X-API-Version']).toBe('2.0.0');
    expect(run(gate, { 'x-client-name': 'desktop', 'x-client-version': '1.4.0' }).passed).toBe(true);
    expect(run(gate, { 'x-client-name': 'desktop', 'x-client-version': '2.0.1-beta.1' }).passed).toBe(true);
    expect(run(gate, { 'x-client-name': 'other', 'x-client-version': '0.0.1' }).passed).toBe(true);
  });
  it('answers 426 to an old client with the minimum, 400 to garbage; exempt paths always pass', () => {
    const old = run(gate, { 'x-client-name': 'Desktop', 'x-client-version': '1.3.9' });
    expect(old.passed).toBe(false);
    expect(old.res.code).toBe(426);
    expect(old.res.body).toEqual({ error: 'CLIENT_TOO_OLD', minVersion: '1.4.0', clientVersion: '1.3.9' });
    expect(old.res.h['X-Min-Client-Version']).toBe('1.4.0');
    expect(run(gate, { 'x-client-name': 'desktop', 'x-client-version': 'banana' }).res.code).toBe(400);
    expect(run(gate, { 'x-client-name': 'desktop', 'x-client-version': '0.1.0' }, '/api/meta').passed).toBe(true);
  });
  it('the meta answer lists the versions', () => {
    let body; apiMetaHandler({ apiVersion: '2.0.0', serverVersion: '0.1.428', minimum: { desktop: '1.4.0' } })({}, { json: (b) => { body = b; } });
    expect(body).toEqual({ apiVersion: '2.0.0', serverVersion: '0.1.428', minClientVersions: { desktop: '1.4.0' } });
  });
});
