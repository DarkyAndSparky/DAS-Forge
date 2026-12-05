import { flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { renderServiceFile } from '../../ops/service-files.js';

/**
 * `app service print --kind systemd|nssm [--name x] [--workdir dir] [--node path] [--entry file] [--user u]`:
 * prints a ready file that makes the operating system restart the application when it dies. Prints only; changes nothing.
 * @param {{command: Function, [k: string]: any}} cli
 * @param {{defaultName?: string, defaultEntry?: string}} [opts]
 */
export function registerServiceCommands(cli, { defaultName = 'das-app', defaultEntry = 'src/server.js' } = {}) {
  cli.command('service print', {
    description: 'Print a ready service file (systemd or NSSM) that restarts the app when it dies',
    async handler({ flags }) {
      const kind = flagString(flags, 'kind');
      if (kind !== 'systemd' && kind !== 'nssm') { console.error('--kind systemd|nssm is required'); return EXIT.USAGE; } // eslint-disable-line no-console
      try {
        console.log(renderServiceFile({ // eslint-disable-line no-console
          kind, name: flagString(flags, 'name') ?? defaultName, workdir: flagString(flags, 'workdir') ?? process.cwd(),
          node: flagString(flags, 'node') ?? process.execPath, entry: flagString(flags, 'entry') ?? defaultEntry, user: flagString(flags, 'user') ?? null,
        }));
      } catch (err) { console.error(String(err.message)); return EXIT.USAGE; } // eslint-disable-line no-console
      return 0;
    },
  });
}
