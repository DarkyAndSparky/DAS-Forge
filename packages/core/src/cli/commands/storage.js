import { flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';

/**
 * `app storage status [--json]` and `app storage test [--target id] [--json]`: the console twin of the admin page
 * "Хранилища" (same registry, same connection check). Secrets are never printed.
 *
 * @param {Record<string, any>} cli
 * @param {{storage: {registry: () => object, offsite?: object, test: (id: string) => Promise<{ok: boolean, steps: Array}>}}} opts
 */
export function registerStorageCommands(cli, { storage }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console

  cli.command('storage status', {
    description: 'Where copies, logs and the audit trail go, and whether a copy exists off this host (app storage status [--json])',
    async handler({ flags }) {
      const reg = storage.registry();
      let offsite = null;
      if (storage.offsite) { try { offsite = await storage.offsite.status(); } catch (err) { offsite = { error: String(err?.message ?? err) }; } }
      if (flags.json) {
        say(JSON.stringify({ flows: reg.flows, targets: reg.targets, logSinks: reg.logSinks, issues: reg.issues, offsite }, null, 2));
      } else {
        say('Flows:');
        for (const f of reg.flows) say(`  ${f.stream}: ${f.places.join(', ') || '-'} [${f.offHost ? 'another host' : 'this host'}]${f.note ? ` (${f.note})` : ''}`);
        say('Places:');
        for (const t of reg.targets) say(`  ${t.id} (${t.type}, ${t.remote ? 'another host' : 'this host'}): ${t.where}; used by: ${t.usedBy.join(', ') || 'nobody'}`);
        if (offsite?.targets) for (const t of offsite.targets) say(`  audit -> ${t.id}: up to #${t.lastId}, ${t.behind} behind, last ok ${t.lastOkAt ?? 'never'}${t.lastError ? `, last error: ${t.lastError}` : ''}`);
        for (const i of reg.issues) say(`PROBLEM: ${i}`);
      }
      return reg.issues.length > 0 ? EXIT.CHECK_FAILED : 0;
    },
  });

  cli.command('storage test', {
    description: 'Check a place: connect, write a test file, read it back, delete it (app storage test [--target id] [--json])',
    async handler({ flags }) {
      const reg = storage.registry();
      const only = flagString(flags, 'target');
      const ids = only ? [only] : reg.targets.filter((t) => t.remote).map((t) => t.id);
      if (ids.length === 0) { say('no places to check: add them to storage.targets'); return EXIT.CHECK_FAILED; }
      const results = [];
      for (const id of ids) {
        let r; try { r = await storage.test(id); } catch (err) { r = { ok: false, steps: [{ name: 'connect', ok: false, ms: 0, error: String(err?.message ?? err).slice(0, 300) }] }; }
        results.push({ id, ...r });
      }
      if (flags.json) say(JSON.stringify(results, null, 2));
      else {
        for (const r of results) {
          say(`${r.ok ? '✓' : '✗'} ${r.id}`);
          for (const s of r.steps) say(`    ${s.ok ? 'ok  ' : 'FAIL'} ${s.name} (${s.ms} ms)${s.error ? `: ${s.error}` : ''}`);
        }
      }
      return results.every((r) => r.ok) ? 0 : EXIT.CHECK_FAILED;
    },
  });
}
