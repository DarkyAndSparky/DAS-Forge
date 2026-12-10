/**
 * "Check the connection" for a storage target: connect, write a small file, list it, read it back, compare, delete it.
 * Run by the administrator on demand; every step is reported, so a failure says WHERE it stopped (the share is not mounted,
 * the host key changed, the password is wrong, no write permission, the file came back different).
 */
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createRemoteTarget } from '../scheduler/backup-remote.js';

const CHECK_SUBDIR = 'check';
const isCheckFile = (n) => /^das-check-[0-9a-f]{16}\.txt$/.test(n);

/**
 * @param {Record<string, any>} destination - the full description of the place (`registry.destinationsOf([id])[0]`)
 * @param {{createTarget?: Function, localCheckPath?: string|null, now?: () => number}} [o]
 * @returns {Promise<{ok: boolean, steps: Array<{name: string, ok: boolean, ms: number, error?: string}>}>}
 */
export async function testStorageTarget(destination, { createTarget = createRemoteTarget, localCheckPath = null, now = Date.now } = {}) {
  const steps = [];
  const run = async (name, fn) => {
    const t0 = now();
    try { await fn(); steps.push({ name, ok: true, ms: now() - t0 }); return true; } catch (err) { steps.push({ name, ok: false, ms: now() - t0, error: String(err?.message ?? err).slice(0, 300) }); return false; }
  };
  const work = mkdtempSync(join(tmpdir(), 'das-check-'));
  let target = null;
  const name = `das-check-${randomBytes(8).toString('hex')}.txt`;
  const body = `das-forge storage check ${new Date().toISOString()}\n`;
  try {
    const file = join(work, name);
    writeFileSync(file, body, { mode: 0o600 });
    if (!(await run('connect', async () => { target = createTarget(destination, { subdir: CHECK_SUBDIR, filter: isCheckFile, localCheckPath }); await target.preflight(); }))) return { ok: false, steps };
    if (!(await run('write', () => target.put(file, name)))) return { ok: false, steps };
    await run('list', async () => { if (!(await target.list()).some((f) => f.name === name)) throw new Error('the file is not in the listing'); });
    await run('read', async () => {
      const back = join(work, 'back.txt');
      await target.fetch(name, back);
      if (readFileSync(back, 'utf8') !== body) throw new Error('the file came back different');
    });
    await run('delete', () => target.remove(name));
  } finally {
    try { await target?.close(); } catch { /* closed */ }
    rmSync(work, { recursive: true, force: true });
  }
  return { ok: steps.every((s) => s.ok), steps };
}

/** What the admin "Storage" page needs, in one object. */
export function createStorageAdmin({ registry, offsite = null, localCheckPath = null, createTarget = createRemoteTarget }) {
  return {
    /** Fresh each call: the registry is cheap and a reload may have changed the configuration. */
    registry: typeof registry === 'function' ? registry : () => registry,
    offsite,
    async test(id) {
      const reg = typeof registry === 'function' ? registry() : registry;
      const dest = reg.destinationsOf([id])[0];
      if (!dest) return { ok: false, steps: [{ name: 'find', ok: false, ms: 0, error: `no place "${id}"` }] };
      return testStorageTarget(dest, { createTarget, localCheckPath });
    },
  };
}
