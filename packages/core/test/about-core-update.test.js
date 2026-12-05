import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import nodeHttp from 'node:http';
import { createSqliteAdapter } from '../src/database/index.js';
import { mountAboutSection } from '../src/admin/sections-ops.js';

/** "About": the check button also asks about the core itself and shows the update steps (console twin: `update check/plan`). */
describe('admin About: core update', () => {
  let server;
  afterEach(() => new Promise((r) => (server ? server.close(r) : r())));

  async function start(latest, { fail = false } = {}) {
    const app = express();
    const fetchFn = async (url) => {
      if (fail) throw new Error('offline');
      if (String(url).includes('das-forge')) return { ok: true, status: 200, json: async () => ({ 'dist-tags': { latest } }) };
      return { ok: true, status: 200, json: async () => ({ version: '1.0.0' }) };
    };
    mountAboutSection({
      app, db: createSqliteAdapter({ file: ':memory:' }), guard: [], basePath: '/admin', localeOf: () => 'ru',
      page: async (req, res, { bodyHtml }) => res.send(bodyHtml),
      about: { appName: 'T', appVersion: '1', coreVersion: '0.1.476', coreDependencies: false, fetchFn, cliPrefix: 'node bin/app.js' },
    });
    server = nodeHttp.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const post = () => fetch(`http://127.0.0.1:${port}/admin/about/check`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
    const page = async () => (await fetch(`http://127.0.0.1:${port}/admin/about`)).text();
    return { post, page };
  }

  it('shows nothing before the first check, then the steps when a newer core exists', async () => {
    const { post, page } = await start('0.2.0');
    expect(await page()).not.toContain('npm install @das-forge/core');
    expect((await post()).status).toBe(303);
    const html = await page();
    expect(html).toContain('0.1.476');
    expect(html).toContain('0.2.0');
    expect(html).toContain('npm install @das-forge/core@0.2.0');
    expect(html).toContain('node bin/app.js backup run');
  });

  it('says the latest is installed, and says so plainly when the registry is not reachable', async () => {
    const a = await start('0.1.476');
    await a.post();
    expect(await a.page()).toContain('Установлена последняя версия ядра');
    await new Promise((r) => server.close(r)); server = null;
    const b = await start('0.2.0', { fail: true });
    await b.post();
    expect(await b.page()).toContain('Не удалось проверить');
  });
});
