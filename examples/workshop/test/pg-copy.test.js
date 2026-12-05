import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { database, auth, audit, cli } from '@das-forge/core';
import { seedAssetsIfEmpty, createAsset, listAssets } from '../src/records.js';
import { openTestDb, pgConfigured } from '../../../packages/db-postgres/test/support/pg-test-db.js';

/** Moving the workshop's data from SQLite to PostgreSQL (the `db copy` path): same migrations on both, rows, audit chain, identities. */
const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

describe.skipIf(!pgConfigured)('workshop data: SQLite -> PostgreSQL', () => {
  let target;
  afterAll(async () => { await Promise.race([target?.close?.(), new Promise((r) => setTimeout(r, 3000))]); });

  it('copies assets, users and the audit chain; ids continue; the chain still verifies', async () => {
    const src = database.createSqliteAdapter({ file: ':memory:' });
    await cli.runMigrationsAsync(src, migrationsDir, { skipBackup: true });
    await seedAssetsIfEmpty(src);
    await createAsset(src, { name: 'Копия', org: 'Мастерская' });
    auth.ensureAuthTables(src);
    auth.createUser(src, { username: 'ann', passwordHash: 'h', role: 'admin' });
    for (let i = 0; i < 4; i += 1) audit.log(src, { actor: 'ann', action: 'asset.create', meta: { n: i } });
    expect(audit.verifyChain(src).ok).toBe(true);
    const before = (await listAssets(src)).length;

    target = await openTestDb();
    await cli.runMigrationsAsync(target, migrationsDir, { skipBackup: true });
    await auth.ensureAuthTablesAsync(target);
    await audit.ensureAuditTableAsync(target);
    const report = await database.copyDatabaseAsync(src, target, { skip: ['_migrations', 'schema_migrations'] });
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);

    expect((await listAssets(target)).length).toBe(before);
    expect(Number((await target.get('SELECT COUNT(*) AS n FROM users')).n)).toBe(1);
    expect((await audit.verifyChainAsync(target)).ok).toBe(true);
    const next = await createAsset(target, { name: 'После копии', org: 'Мастерская' });
    expect(next.id).toBeGreaterThan(before);
  });
});
