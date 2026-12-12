import { describe, it, expect } from 'vitest';
import { eraseUserData } from '../src/privacy/erase.js';

const base = (handlers, over = {}) => ({
  db: {}, userId: 1,
  findUserByIdFn: () => ({ id: 1, username: 'u' }),
  anonymizeUserFn: () => true, deleteUserFn: () => true,
  moduleRegistry: { getDataSubjectHandlers: () => handlers },
  ...over,
});
const bad = (moduleId, extra = {}) => ({ moduleId, erase: async () => { throw new Error('boom'); }, ...extra });

describe('erase state', () => {
  it('completed when every part succeeds', async () => {
    const r = await eraseUserData(base([{ moduleId: 'a', erase: async () => {} }]));
    expect(r.state).toBe('completed');
  });
  it('a failed handler is required by default: partial, audit says partial', async () => {
    const logged = [];
    const r = await eraseUserData(base([bad('a')], { auditLogFn: (_d, e) => logged.push(e) }));
    expect(r.state).toBe('partial');
    expect(r.missing).toEqual(['a']);
    expect(logged[0].result).toBe('partial');
  });
  it('an optional handler failing does not block completion', async () => {
    const r = await eraseUserData(base([bad('a', { required: false })]));
    expect(r.state).toBe('completed');
    expect(r.optionalFailed).toEqual(['a']);
  });
  it('failed when the account stays', async () => {
    const r = await eraseUserData(base([], { anonymizeUserFn: () => false }));
    expect(r.state).toBe('failed');
  });
});

describe('erase operations register and resume', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createErasureOperations } = await import('../src/privacy/erase-operations.js');
  const mk = () => {
    const raw = new DatabaseSync(':memory:');
    return {
      get: (s, p = []) => raw.prepare(s).get(...p), all: (s, p = []) => raw.prepare(s).all(...p),
      run: (s, p = []) => raw.prepare(s).run(...p), exec: (s) => raw.exec(s),
      transaction: (fn) => fn, dialect: 'sqlite', close: () => raw.close(),
    };
  };
  it('records the state and resumes only the missing parts', async () => {
    const db = mk();
    const operations = createErasureOperations(db);
    let aCalls = 0; let bFail = true;
    const handlers = [
      { moduleId: 'a', erase: async () => { aCalls++; } },
      { moduleId: 'b', erase: async () => { if (bFail) throw new Error('down'); } },
    ];
    const r1 = await eraseUserData(base(handlers, { db, operations }));
    expect(r1.state).toBe('partial');
    const listed = await operations.list({ unfinished: true });
    expect(listed.length).toBe(1);
    expect(listed[0].details.parts['module:b']).toMatch(/^error/);
    bFail = false;
    const r2 = await eraseUserData(base(handlers, { db, operations, resumeId: r1.operationId, findUserByIdFn: () => null }));
    expect(r2.state).toBe('completed');
    expect(aCalls).toBe(1); // a was not run again
    expect((await operations.get(r1.operationId)).state).toBe('completed');
    expect((await operations.list({ unfinished: true })).length).toBe(0);
    await expect(eraseUserData(base(handlers, { db, operations, resumeId: r1.operationId }))).rejects.toThrow(/already completed/);
  });
});

describe('privacy erase CLI: status and resume', () => {
  it('status lists unfinished, resume finishes', async () => {
    const { registerPrivacyCommands } = await import('../src/cli/commands/privacy.js');
    const cmds = {};
    const cli = { command: (n, c) => { cmds[n] = c; } };
    const rows = [{ id: 7, state: 'partial', mode: 'anonymize', userId: 3, username: 'u', startedAt: '2026-12-12T10:00:00Z', details: { parts: { 'module:a': 'error: x', account: 'ok' } } }];
    let resumed = null;
    registerPrivacyCommands(cli, {
      findUserByUsernameFn: () => null,
      eraseUserDataFn: async (o) => { resumed = o; return { operationId: 7, state: 'completed', missing: [] }; },
      erasureOperations: { list: async ({ unfinished }) => (unfinished ? rows : rows) },
    });
    expect(await cmds['privacy erase status'].handler({ flags: {} })).toBe(2);
    expect(await cmds['privacy erase'].handler({ flags: { resume: '7' } })).toBe(0);
    expect(resumed.resumeId).toBe(7);
  });
});
