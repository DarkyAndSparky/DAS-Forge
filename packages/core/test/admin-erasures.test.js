import { describe, it, expect } from 'vitest';
import express from 'express';
import { mountErasuresSection } from '../src/admin/sections-erasures.js';

const call = async (app, method, path) => {
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method, redirect: 'manual' });
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  } finally { srv.close(); }
};

describe('admin: data erasures section', () => {
  const rows = [{ id: 4, userId: 9, username: 'ivan', mode: 'anonymize', state: 'partial', startedAt: '2026-12-12T10:00:00Z', details: { parts: { 'module:a': 'error: <boom>', account: 'ok' } } }];
  const mk = (resume) => {
    const app = express();
    mountErasuresSection({
      app, guard: [], basePath: '/admin', localeOf: () => 'ru',
      page: async (_req, res, { bodyHtml }) => res.send(bodyHtml),
      erasures: { operations: { list: async ({ unfinished }) => (unfinished ? rows : rows) }, resume },
    });
    return app;
  };
  it('lists unfinished erasures with the missing part escaped and a resume button', async () => {
    const r = await call(mk(async () => ({})), 'GET', '/admin/erasures');
    expect(r.status).toBe(200);
    expect(r.text).toContain('ivan');
    expect(r.text).toContain('module:a (error: &lt;boom&gt;)'.replace('error: ', ''));
    expect(r.text).toContain('/admin/erasures/4/resume');
  });
  it('resume redirects with ok when completed, still when not, bad for an unknown id', async () => {
    expect((await call(mk(async () => ({ state: 'completed' })), 'POST', '/admin/erasures/4/resume')).location).toContain('msg=ok');
    expect((await call(mk(async () => ({ state: 'partial' })), 'POST', '/admin/erasures/4/resume')).location).toContain('msg=still');
    expect((await call(mk(async () => { throw new Error('No erasure operation with id 4'); }), 'POST', '/admin/erasures/4/resume')).location).toContain('msg=bad');
  });
});
