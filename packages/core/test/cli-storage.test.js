import { describe, it, expect } from 'vitest';
import { createCli } from '../src/cli/cli.js';
import { registerStorageCommands } from '../src/cli/commands/storage.js';
import { buildStorageRegistry } from '../src/storage/registry.js';
import { createStorageAdmin } from '../src/storage/check.js';

async function run(cli, argv) {
  const logs = []; const l = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  let code; try { code = await cli.run(argv); } finally { console.log = l; }
  return { code, out: logs.join('\n') };
}
const cfg = (targets) => ({ backup: { targets: ['l'] }, storage: { targets }, audit: { offsite: { enabled: false, targets: [] } }, logging: { sinks: [] } });
const L = { id: 'l', type: 'local', path: '/x/backups' };
const S = { id: 's', type: 'sftp', config: { host: 'h', username: 'u', privateKey: 'env:SECRET_KEY' } };
function setup(targets, test) {
  const registry = buildStorageRegistry(cfg(targets));
  const storage = { ...createStorageAdmin({ registry }), ...(test ? { test } : {}) };
  const cli = createCli({ name: 'app' });
  registerStorageCommands(cli, { storage });
  return cli;
}

describe('storage commands', () => {
  it('status lists flows and places, never secrets, and JSON works', async () => {
    const cli = setup([L, S]);
    const r = await run(cli, ['storage', 'status']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('backup: l [this host]');
    expect(r.out).not.toContain('SECRET_KEY');
    const j = await run(cli, ['storage', 'status', '--json']);
    expect(JSON.parse(j.out).targets).toHaveLength(2);
    expect(j.out).not.toContain('SECRET_KEY');
  });
  it('status exits non-zero when the registry has problems', async () => {
    const r = await run(setup([S]), ['storage', 'status']);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('PROBLEM');
  });
  it('test runs the check on remote places or one chosen place', async () => {
    const seen = [];
    const cli = setup([L, S], async (id) => { seen.push(id); return { ok: id === 's', steps: [{ name: 'connect', ok: id === 's', ms: 3, error: id === 's' ? undefined : 'no' }] }; });
    const all = await run(cli, ['storage', 'test']);
    expect(seen).toEqual(['s']);
    expect(all.code).toBe(0);
    const one = await run(cli, ['storage', 'test', '--target', 'l']);
    expect(one.code).not.toBe(0);
    expect(one.out).toContain('FAIL connect');
  });
});
