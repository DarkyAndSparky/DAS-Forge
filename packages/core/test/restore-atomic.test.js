import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSqliteAdapter } from '../src/database/index.js';
import { createBackupJob } from '../src/scheduler/backup-job.js';
import { restoreBackup } from '../src/scheduler/backup-ops.js';

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-'));
  const dbf = path.join(root, 'app.db');
  const up = path.join(root, 'uploads');
  fs.mkdirSync(up);
  fs.writeFileSync(path.join(up, 'f.txt'), 'old');
  let db = createSqliteAdapter({ file: dbf });
  db.exec('CREATE TABLE t (x)');
  db.run("INSERT INTO t VALUES ('old')");
  const [r] = await createBackupJob({ db, destinations: [{ id: 'l', type: 'local', path: path.join(root, 'bk') }], retentionDays: 1, minKeep: 1, uploadsDir: up })();
  // the live state moves on after the backup: this is what must survive a failed restore
  db.run("INSERT INTO t VALUES ('live')");
  fs.writeFileSync(path.join(up, 'f.txt'), 'live');
  db.close();
  return { root, dbf, up, backup: r.backupPath };
}
const state = (dbf, up) => {
  const db = createSqliteAdapter({ file: dbf });
  const rows = db.all('SELECT x FROM t ORDER BY rowid').map((r) => r.x);
  db.close();
  return { rows, file: fs.readFileSync(path.join(up, 'f.txt'), 'utf8') };
};

describe('restore is one consistent operation (audit A3)', () => {
  it('success: database and files both come from the backup, status ok', async () => {
    const { dbf, up, backup } = await setup();
    const res = await restoreBackup({ dbFilePath: dbf, backupFilePath: backup, createAdapterFn: createSqliteAdapter, uploadsDir: up });
    expect(res.status).toBe('ok');
    res.db.close();
    expect(state(dbf, up)).toEqual({ rows: ['old'], file: 'old' });
  });

  for (const [step, status] of [['stage-uploads', 'unchanged'], ['swap-uploads', 'rolled-back'], ['health-check', 'rolled-back']]) {
    it(`failure at ${step}: everything stays as before (${status}), no leftovers`, async () => {
      const { root, dbf, up, backup } = await setup();
      const res = await restoreBackup({
        dbFilePath: dbf, backupFilePath: backup, createAdapterFn: createSqliteAdapter, uploadsDir: up,
        inject: (s) => { if (s === step) throw new Error('injected'); },
      });
      expect(res.ok).toBe(false);
      expect(res.status).toBe(status);
      // never "new database, old files" or the other way round
      expect(state(dbf, up)).toEqual({ rows: ['old', 'live'], file: 'live' });
      expect(fs.readdirSync(root).filter((n) => n.endsWith('.restore-tmp') || n.endsWith('.rollback-tmp'))).toEqual([]);
    });
  }
});
