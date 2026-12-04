import { describe, it, expect } from 'vitest';
import express from 'express';
import { createRateLimiter, createDbRateStore } from '@das-forge/core/http';
import { openTestDb, pgConfigured } from './support/pg-test-db.js';

async function call(app, path = '/x') {
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try { return await fetch(`http://127.0.0.1:${server.address().port}${path}`); } finally { server.close(); }
}
const mk = (db, name) => {
  const app = express();
  app.use(createRateLimiter({ windowMs: 60_000, max: 3, keyFn: () => 'k', store: createDbRateStore({ db, table: name }) }));
  app.get('/x', (_q, r) => r.json({ ok: true }));
  return app;
};

describe.skipIf(!pgConfigured)('createDbRateStore on PostgreSQL', () => {
  it('two processes share one budget', async () => {
    const db = await openTestDb();
    try {
      const a = mk(db, 'rl_test'); const b = mk(db, 'rl_test');
      const codes = [];
      for (const app of [a, b, a, b, a]) codes.push((await call(app)).status);
      expect(codes).toEqual([200, 200, 200, 429, 429]);
    } finally { await db.close?.(); }
  });
});
