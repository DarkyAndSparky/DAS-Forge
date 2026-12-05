import { describe, it, expect, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import nodeHttp from 'node:http';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { database, auth, cli } from '@das-forge/core';
import { seedAssetsIfEmpty } from '../src/records.js';
import { openTestDb, pgConfigured } from '../../../packages/db-postgres/test/support/pg-test-db.js';

/**
 * The workshop as a cluster: three real application processes over ONE PostgreSQL database. A session issued by one is valid
 * on the others (sessions live in the database), data written through one is read through another, exactly one process
 * leads (the background jobs), and when the leader is killed (kill -9) another takes over.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../migrations');

function call(port, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const h = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...headers };
    if (payload !== undefined) { h['content-length'] = Buffer.byteLength(payload); h['content-type'] = 'application/json'; }
    const req = nodeHttp.request({ host: '127.0.0.1', port, method, path: url, headers: h }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => { let json; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function startNode(name) {
  const child = spawn(process.execPath, [path.join(here, 'support/cluster-node.mjs'), name], { env: process.env, stdio: ['pipe', 'pipe', 'inherit'] });
  const node = { name, child, events: [], port: 0, leader: false };
  const ready = new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on('line', (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      node.events.push(m);
      if (m.leader !== undefined) node.leader = m.leader;
      if (m.ready) { node.port = m.port; resolve(node); }
    });
    child.on('exit', () => reject(new Error(`${name} exited before it was ready`)));
  });
  node.ready = ready;
  return node;
}

const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

describe.skipIf(!pgConfigured)('workshop cluster on PostgreSQL', () => {
  const nodes = [];
  afterAll(() => { for (const n of nodes) n.child.kill('SIGKILL'); });

  it('shares sessions and data, has one leader, and fails over when the leader is killed', async () => {
    const db = await openTestDb();
    await cli.runMigrationsAsync(db, migrationsDir, { skipBackup: true });
    await seedAssetsIfEmpty(db);
    const a = database.asyncDb(db);
    await auth.ensureAuthTablesAsync(a);
    const { createAuthProvider } = auth;
    const provider = createAuthProvider({ db });
    await auth.createUserAsync(a, { username: 'root', passwordHash: await provider.hashPassword('admin-password-1'), role: 'admin' });
    await db.close();

    for (const n of ['n1', 'n2', 'n3']) nodes.push(startNode(n));
    await Promise.all(nodes.map((n) => n.ready));
    const [n1, n2, n3] = nodes;

    // exactly one leader
    expect(await until(() => nodes.filter((n) => n.leader).length === 1)).toBe(true);
    await new Promise((r) => setTimeout(r, 400));
    expect(nodes.filter((n) => n.leader).length).toBe(1);

    // a session from n1 works on n2 and n3
    const login = await call(n1.port, { method: 'POST', url: '/login', body: { username: 'root', password: 'admin-password-1' } });
    expect(login.status, login.text.slice(0, 200)).toBe(200);
    const cookie = [].concat(login.headers['set-cookie'] ?? []).find((c) => c.startsWith('das_session=')).split(';')[0];
    for (const n of [n2, n3]) expect((await call(n.port, { url: '/assets', headers: { cookie } })).status).toBe(200);

    // data written through n2 is read through n3
    const made = await call(n2.port, { method: 'POST', url: '/assets', headers: { cookie }, body: { name: 'Из кластера', org: 'Мастерская' } });
    expect([200, 201]).toContain(made.status);
    const seen = await call(n3.port, { url: `/assets/${made.json.id}`, headers: { cookie } });
    expect(seen.json.name).toBe('Из кластера');

    // kill -9 the leader: another node takes over, the survivors keep serving the same session
    const leader = nodes.find((n) => n.leader);
    leader.child.kill('SIGKILL');
    const survivors = nodes.filter((n) => n !== leader);
    expect(await until(() => survivors.filter((n) => n.leader).length === 1, 15000)).toBe(true);
    for (const n of survivors) expect((await call(n.port, { url: '/assets', headers: { cookie } })).status).toBe(200);
  }, 60000);
});
