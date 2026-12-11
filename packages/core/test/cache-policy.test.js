import { describe, it, expect, afterEach } from 'vitest';
import http from 'node:http';
import express from 'express';
import { cachePolicy } from '../src/http/cache-policy.js';

let server;
afterEach(() => new Promise((resolve) => (server ? server.close(resolve) : resolve())));
async function get(path, opts) {
  const app = express();
  app.use(cachePolicy(opts));
  app.get('/api', (_q, r) => r.json({ a: 1 }));
  app.get('/own', (_q, r) => r.set('Cache-Control', 'private, max-age=60').send('x'));
  app.get('/head', (_q, r) => { r.writeHead(200, { 'cache-control': 'public, max-age=5' }); r.end('x'); });
  app.get('/app.3f9a1c7e.js', (_q, r) => r.type('js').send('1'));
  app.get('/gone.3f9a1c7e.js', (_q, r) => r.status(404).send('no'));
  app.post('/app.3f9a1c7e.js', (_q, r) => r.send('p'));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path }, (res) => { res.resume(); res.on('end', () => resolve(res.headers['cache-control'])); }).on('error', reject);
  });
}

describe('cachePolicy', () => {
  it('no-store by default, also for errors', async () => {
    expect(await get('/api')).toBe('no-store');
    expect(await get('/nothing')).toBe('no-store');
  });
  it('hashed files are immutable, but only when found', async () => {
    expect(await get('/app.3f9a1c7e.js')).toBe('public, max-age=31536000, immutable');
    expect(await get('/gone.3f9a1c7e.js')).toBe('no-store');
  });
  it('a header set by the handler wins (setHeader and writeHead)', async () => {
    expect(await get('/own')).toBe('private, max-age=60');
    expect(await get('/head')).toBe('public, max-age=5');
  });
  it('options change the defaults', async () => {
    expect(await get('/api', { fallback: 'private, no-cache' })).toBe('private, no-cache');
  });
});
