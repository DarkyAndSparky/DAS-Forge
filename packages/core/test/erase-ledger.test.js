import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eraseUserData } from '../src/privacy/erase.js';
import { createErasureLedger } from '../src/privacy/ledger.js';

const base = (over = {}) => ({
  db: {}, userId: 1,
  findUserByIdFn: () => ({ id: 1, username: 'ivan' }),
  anonymizeUserFn: () => true, deleteUserFn: () => true,
  moduleRegistry: { getDataSubjectHandlers: () => [] },
  ...over,
});

describe('erasure ledger reliability', () => {
  it('writes durably: no temp file left, owner-only mode, no login in clear', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'led-'));
    const file = path.join(dir, 'e.jsonl');
    createErasureLedger(file).record({ userId: 1, username: 'ivan', mode: 'anonymize' });
    expect(readdirSync(dir)).toEqual(['e.jsonl']);
    expect(readFileSync(file, 'utf8')).not.toContain('ivan');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0);
    expect(createErasureLedger(file).entries().length).toBe(1);
  });
  it('a ledger that cannot be written makes the erase partial, not completed', async () => {
    const ledger = { record: () => { throw new Error('disk full'); } };
    const r = await eraseUserData(base({ erasureLedger: ledger }));
    expect(r.state).toBe('partial');
    expect(r.missing).toEqual(['ledger']);
  });
  it('resume retries the ledger and completes', async () => {
    let fail = true; let recorded = 0;
    const ledger = { record: () => { if (fail) throw new Error('x'); recorded++; } };
    const rows = new Map(); let n = 0;
    const operations = {
      begin: async (o) => { rows.set(++n, { id: n, ...o, state: 'pending', details: {} }); return n; },
      update: async (id, { state, details }) => { Object.assign(rows.get(id), { state, details: JSON.parse(JSON.stringify(details)) }); },
      get: async (id) => rows.get(id),
    };
    const r1 = await eraseUserData(base({ erasureLedger: ledger, operations }));
    expect(r1.state).toBe('partial');
    fail = false;
    const r2 = await eraseUserData(base({ erasureLedger: ledger, operations, resumeId: r1.operationId, findUserByIdFn: () => null }));
    expect(r2.state).toBe('completed');
    expect(recorded).toBe(1);
  });
  it('restore of an old copy + reapply erases the person again', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'led-'));
    const ledger = createErasureLedger(path.join(dir, 'e.jsonl'));
    await eraseUserData(base({ erasureLedger: ledger }));
    const erased = [];
    const res = await ledger.reapply({ db: {}, findUserByIdFn: () => ({ id: 1, username: 'ivan' }), erase: async (o) => { erased.push(o); } });
    expect(res.reapplied).toEqual([1]);
    expect(erased[0].mode).toBe('anonymize');
  });
});
