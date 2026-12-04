// One process of the workshop cluster for test/cluster.pg.test.js: the real application (createApp) over a shared PostgreSQL
// database, on its own port, taking part in the leadership. Prints JSON lines; "stop" on stdin ends it, kill -9 simulates a crash.
import nodeHttp from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { auth, config, branding, modules, scheduler } from '@das-forge/core';
import { createApp } from '../../src/server.js';
import { openTestDb } from '../../../../packages/db-postgres/test/support/pg-test-db.js';

const name = process.argv[2] ?? 'node';
const here = path.dirname(fileURLToPath(import.meta.url));
const say = (o) => process.stdout.write(`${JSON.stringify({ node: name, ...o })}\n`);

const appConfig = config.validateConfig({
  appName: 'cluster-pg', env: 'test',
  server: { host: '127.0.0.1', port: 3000, trustProxy: true, https: { mode: 'reverse-proxy' } },
  security: { rateLimit: { windowMs: 60_000, max: 100_000 }, loginRateLimit: { windowMs: 60_000, max: 100_000 } },
  auth: { sessionSecret: 'cluster-test-session-secret-0123456789' }, // the same on every process: a session signed by one is valid on all
});
const db = await openTestDb({ clean: false });
const authProvider = auth.createAuthProvider({ db, argon2Options: appConfig.auth.argon2 });
const { app } = createApp({
  appConfig, db, authProvider, runBackupJob: async () => [],
  vendorIdentity: branding.defineVendorIdentity({ name: 'cluster', assetsDir: path.resolve(here, '../../assets/brand') }),
  moduleRegistry: modules.createModuleRegistry(),
  sessionStore: auth.createSessionStoreAsync({ db, ttlMs: appConfig.auth.sessionTtlMs }),
  uploadsDir: mkdtempSync(path.join(os.tmpdir(), 'workshop-cluster-')),
  migrationsDir: null,
});
const server = nodeHttp.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const lead = scheduler.createLeadership({ db, retryMs: 100, onGain: () => say({ leader: true }), onLose: () => say({ leader: false }) });
await lead.start();
say({ ready: true, pid: process.pid, port: server.address().port });
process.stdin.on('data', async (d) => {
  if (String(d).trim() === 'stop') { await lead.stop(); server.closeAllConnections?.(); server.close(); await db.close(); process.exit(0); }
});
