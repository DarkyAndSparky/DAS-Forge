import { describe, it, expect } from 'vitest';
import { createZabbixEndpoint, combineGauges } from '../src/observability/zabbix.js';

function call(handler, { auth, ip = '10.0.0.5', query = {} } = {}) {
  const out = { status: 200, body: undefined, headers: {} };
  const res = {
    set: (k, v) => { out.headers[k] = v; return res; },
    status: (c) => { out.status = c; return res; },
    json: (b) => { out.body = b; return res; },
    end: () => res,
  };
  return handler({ headers: auth ? { authorization: auth } : {}, socket: { remoteAddress: ip }, query }, res).then(() => out);
}

describe('Zabbix endpoint', () => {
  const make = () => {
    const z = createZabbixEndpoint({ version: '1.2.3', now: () => 1_000_000 });
    z.addGauge({ name: 'mail_queue_pending', help: 'x', collect: () => 4 });
    z.addGauge({ name: 'broken', help: 'x', collect: () => { throw new Error('boom'); } });
    z.addGauge({ name: 'unknown', help: 'x', collect: () => null });
    z.addDiscovery('queues', () => ['mail', { key: 'sync' }]);
    return z;
  };

  it('is closed (404) without token or allowed address', async () => {
    const r = await call(make().handler({ token: 'a'.repeat(16) }));
    expect(r.status).toBe(404);
  });

  it('answers a bearer token with flat items; failing and empty sources become null', async () => {
    const t = 'a'.repeat(16);
    const r = await call(make().handler({ token: t }), { auth: `Bearer ${t}` });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ schema: 1, version: '1.2.3', items: { mail_queue_pending: 4, broken: null, unknown: null } });
    expect(r.headers['Cache-Control']).toBe('no-store');
  });

  it('lets the local machine read without a token', async () => {
    const r = await call(make().handler(), { ip: '127.0.0.1' });
    expect(r.status).toBe(200);
  });

  it('serves low-level discovery and 404 for an unknown list', async () => {
    const h = make().handler();
    const ok = await call(h, { ip: '::1', query: { discovery: 'queues' } });
    expect(ok.body).toEqual({ data: [{ '{#KEY}': 'mail' }, { '{#KEY}': 'sync' }] });
    expect((await call(h, { ip: '::1', query: { discovery: 'nope' } })).status).toBe(404);
  });

  it('rejects an unsafe item name', () => {
    expect(() => createZabbixEndpoint().addGauge({ name: 'bad name', collect: () => 1 })).toThrow(TypeError);
  });

  it('combineGauges feeds every target and skips null ones', () => {
    const seen = [];
    combineGauges({ addGauge: (g) => seen.push(['a', g.name]) }, null, { addGauge: (g) => seen.push(['b', g.name]) }).addGauge({ name: 'x' });
    expect(seen).toEqual([['a', 'x'], ['b', 'x']]);
  });
});
