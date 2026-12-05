import { EXIT } from '../exit-codes.js';
import { checkForUpdate, updatePlan } from '../../updates/index.js';
import { safeFetch } from '../../http/safe-fetch.js';
import { resolveCliLang } from '../help.js';

const say = (s = '') => console.log(s); // eslint-disable-line no-console

/**
 * `app update check [--fail] [--json]` and `app update plan [--json]`: is there a newer release, and the commands to move to it.
 * Nothing is installed by these commands (see `updates/index.js` for why): `plan` prints what to run, in order.
 *
 * @param {any} cli
 * @param {object} o
 * @param {string} [o.name='@das-forge/core'] - the package to watch (an application passes its own name and a `github` source)
 * @param {string} o.version - the installed version of that package
 * @param {import('../../updates/index.js').UpdateSource} [o.source]
 * @param {string} [o.cli='npm run cli --'] - how the application's command line is started, for the printed commands
 * @param {Function} [o.fetchFn]
 */
export function registerUpdateCommands(cli, { name = '@das-forge/core', version, source = { type: 'npm' }, cli: cliPrefix = 'npm run cli --', fetchFn = safeFetch }) {
  const look = () => checkForUpdate({ name, current: version, source, fetchFn });

  cli.command('update check', {
    description: 'Is there a newer release (app update check [--fail] [--json])',
    booleanFlags: ['fail'],
    async handler({ flags }) {
      const r = await look();
      if (flags.json) say(JSON.stringify(r));
      else if (r.status === 'unknown') say(`${name} ${r.current}: not checked (${r.error})`);
      else if (r.status === 'available') say(`${name} ${r.current}: a newer release ${r.latest} (${r.kind}) is available\n${r.url}\nSteps: update plan`);
      else say(`${name} ${r.current}: ${r.status === 'ahead' ? `newer than the published ${r.latest}` : 'the latest release'}`);
      if (r.status === 'unknown') return EXIT.FAILURE;
      return flags.fail && r.status === 'available' ? EXIT.CHECK_FAILED : EXIT.OK;
    },
  });

  cli.command('update plan', {
    description: 'The commands to move to the newer release, in order (app update plan [--json])',
    async handler({ flags }) {
      const r = await look();
      const steps = updatePlan(r, { cli: cliPrefix, lang: resolveCliLang(flags) === 'en' ? 'en' : 'ru' });
      if (flags.json) say(JSON.stringify({ ...r, steps }));
      else if (r.status === 'unknown') say(`${name} ${r.current}: not checked (${r.error})`);
      else if (!steps.length) say(`${name} ${r.current}: nothing to update`);
      else {
        say(`${name}: ${r.current} -> ${r.latest} (${r.kind})`);
        steps.forEach((s, i) => say(`\n${i + 1}. ${s.title}${s.command ? `\n   ${s.command}` : ''}${s.note ? `\n   ${s.note}` : ''}`));
      }
      return r.status === 'unknown' ? EXIT.FAILURE : EXIT.OK;
    },
  });
}
