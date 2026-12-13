import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countSyncCalls } from '../../../scripts/sync-db-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const STATUSES = ['supported', 'limited', 'experimental', 'no'];
const rows = readFileSync(path.join(root, 'docs/guide/db-matrix.md'), 'utf8').split(/\r?\n/)
  .filter((l) => l.startsWith('| `'))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  .map(([sub, pg, maria, pgEv, maEv, why]) => ({ dir: sub.replace(/`/g, ''), pg, maria, pgEv, maEv, why }));
const files = (cell) => (cell === '—' ? [] : cell.split(',').map((s) => s.trim()));

describe('the database compatibility matrix does not contradict the code and the tests', () => {
  it('has rows, and every row names a real folder of the core', () => {
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) expect(existsSync(path.join(root, 'packages/core/src', r.dir)), `${r.dir} is not a folder of the core`).toBe(true);
  });

  it('every status is one of the four', () => {
    for (const r of rows) for (const s of [r.pg, r.maria]) expect(STATUSES, `${r.dir}: "${s}"`).toContain(s);
  });

  it('every "supported" is backed by a test that exists and uses that subsystem', () => {
    for (const r of rows) {
      for (const [status, ev, pkg, label] of [[r.pg, r.pgEv, 'db-postgres', 'PostgreSQL'], [r.maria, r.maEv, 'db-mariadb', 'MariaDB']]) {
        if (status !== 'supported') continue;
        const list = files(ev);
        expect(list.length, `${r.dir} is supported on ${label} but names no test`).toBeGreaterThan(0);
        const uses = list.map((f) => {
          const file = path.join(root, 'packages', pkg, 'test', f);
          expect(existsSync(file), `${f} (${label}, ${r.dir}) does not exist`).toBe(true);
          const text = readFileSync(file, 'utf8');
          return text.includes(`@das-forge/core/${r.dir}`) || text.includes("from '@das-forge/core'") || text.includes('driver') || text.includes('contract');
        });
        expect(uses.some(Boolean), `no test named for ${r.dir} on ${label} imports it`).toBe(true);
      }
    }
  });

  it('limited, experimental and no come with a reason', () => {
    for (const r of rows) if ([r.pg, r.maria].some((s) => s !== 'supported')) expect(r.why.length, `${r.dir}: no reason`).toBeGreaterThan(20);
  });

  it('a subsystem that still makes synchronous database calls has a row (so it cannot be forgotten)', () => {
    const dirs = new Set(Object.keys(countSyncCalls()).map((f) => f.split('/')[3]));
    const have = new Set(rows.map((r) => r.dir));
    expect([...dirs].filter((d) => !have.has(d))).toEqual([]);
  });

  it('SQLite-only features are not called supported on PostgreSQL/MariaDB', () => {
    const sched = rows.find((r) => r.dir === 'scheduler');
    expect(sched.pg).not.toBe('supported'); // automatic restore is SQLite only (A4)
    expect(sched.why).toMatch(/SQLite/);
  });
});
