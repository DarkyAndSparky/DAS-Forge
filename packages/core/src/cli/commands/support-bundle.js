import path from 'node:path';
import { statSync } from 'node:fs';
import { buildSupportBundle, writeSupportBundle } from '../../health/support-bundle.js';
import { EXIT } from '../exit-codes.js';

/**
 * `app support-bundle [--out file.zip] [--json]`: one archive for a bug report (environment, diagnostics, settings
 * without secrets, migrations, log tail). `collect` is supplied by the application, because only it knows its settings,
 * its migrations directory and its log files.
 * @param {Record<string, any>} cli
 * @param {object} opts
 * @param {string} opts.version
 * @param {() => Promise<Record<string, string | object>> | Record<string, string | object>} [opts.collect]
 * @param {(event: object) => unknown} [opts.auditLog]
 */
export function registerSupportBundleCommand(cli, { version, collect, auditLog = null }) {
  cli.command('support-bundle', {
    description: 'Write one archive with diagnostics for a bug report (no data, no secrets)',
    async handler({ flags }) {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
      const out = path.resolve(typeof flags.out === 'string' && flags.out ? flags.out : `support-bundle-${stamp}.zip`);
      const { entries, files, problems } = await buildSupportBundle({ version, collect });
      try {
        await writeSupportBundle(out, entries);
      } catch (err) {
        console.error(err?.code === 'EEXIST' ? `${out} already exists: choose another name with --out` : `cannot write ${out}: ${err?.message ?? err}`);
        return EXIT.FAILURE;
      }
      await auditLog?.({ actor: 'cli', action: 'admin.support_bundle.create', entity: 'support-bundle', meta: { via: 'cli', files: files.length, problems: problems.length } });
      const bytes = statSync(out).size;
      if (flags.json) console.log(JSON.stringify({ file: out, bytes, files, problems }, null, 2));
      else {
        console.log(`${out}  (${bytes} bytes, ${files.length + 2} files)`);
        for (const p of problems) console.log(`! ${p}`);
        console.log('The archive has no database, passwords or keys, and credentials in text are blanked. Look inside before you send it.');
      }
      return 0;
    },
  });
}
