import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import express from 'express';
import { createSqliteAdapter } from '../src/database/index.js';
import { mountProbes } from '../src/health/index.js';

let server;
afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve())));
async function boot(opts) {
  const app = express();
  mountProbes(app, opts);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return (path) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(b), headers: res.headers }));
    }).on('error', reject);
  });
}

describe('probes /livez and /readyz', () => {
  it('alive and ready with a working database', async () => {
    const get = await boot({ db: createSqliteAdapter({ file: ':memory:' }) });
    expect(await get('/livez')).toMatchObject({ status: 200, body: { status: 'alive' } });
    expect(await get('/readyz')).toMatchObject({ status: 200, body: { status: 'ready' } });
  });
  it('shutting down: not ready (with Retry-After) but still alive', async () => {
    const get = await boot({ isShuttingDown: () => true });
    expect(await get('/livez')).toMatchObject({ status: 200 });
    const r = await get('/readyz');
    expect(r).toMatchObject({ status: 503, body: { status: 'shutting_down' } });
    expect(r.headers['retry-after']).toBe('5');
  });
  it('a broken or slow database and a failing extra check make it not ready; liveness is unaffected', async () => {
    const broken = { dialect: 'postgres', get: async () => { throw new Error('down'); }, all: async () => [], run: async () => ({}), exec: async () => {}, transaction: async (f) => f() };
    let get = await boot({ db: broken });
    expect((await get('/readyz')).status).toBe(503);
    expect((await get('/livez')).status).toBe(200);
    await new Promise((r) => server.close(r));
    const slow = { ...broken, get: () => new Promise(() => {}) };
    get = await boot({ db: slow, timeoutMs: 50 });
    expect((await get('/readyz')).status).toBe(503);
    await new Promise((r) => server.close(r));
    get = await boot({ checks: [() => false] });
    expect((await get('/readyz')).status).toBe(503);
    await new Promise((r) => server.close(r));
    get = await boot({ checks: [() => { throw new Error('x'); }] });
    expect((await get('/readyz')).status).toBe(503);
  });
  it('reports nothing but the status', async () => {
    const get = await boot({});
    expect(Object.keys((await get('/readyz')).body)).toEqual(['status']);
  });
});
