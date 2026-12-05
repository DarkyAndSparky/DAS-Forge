import path from 'node:path';
import { flagString, flagInt } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { createSupervisor, supervisorRequest } from '../../ops/supervisor.js';

/** Health URL of this machine from the server settings: http behind a proxy, else https on the listen port. */
export function defaultHealthUrl(appConfig) {
  const s = appConfig?.server ?? {};
  const host = !s.host || s.host === '0.0.0.0' || s.host === '::' ? '127.0.0.1' : s.host;
  const proto = s.https?.mode === 'reverse-proxy' ? 'http' : 'https';
  return `${proto}://${host.includes(':') ? `[${host}]` : host}:${s.port ?? 3000}/health`;
}

/**
 * `app supervise` runs the application under a supervisor (restart on crash and on hang, control socket). It is what the
 * service file starts. `app supervisor status|restart|stop|start` talk to the running supervisor (console twin of the admin buttons).
 *
 * @param {{command: Function, [k: string]: any}} cli
 * @param {{appConfig?: Record<string, any>, entry?: string, dir?: string}} [opts] entry: file the child runs (default src/server.js); dir: control directory
 */
export function registerSupervisorCommands(cli, { appConfig = {}, entry = 'src/server.js', dir = path.join('data', 'supervisor') } = {}) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  const dirOf = (flags) => flagString(flags, 'dir') ?? dir;

  cli.command('supervise', {
    description: 'Run the application under a supervisor: restart when it dies or hangs (app supervise [--entry file] [--dir d] [--health-url url] [--no-health] [--web-stop])',
    async handler({ flags }) {
      const healthUrl = flags['no-health'] ? null : (flagString(flags, 'health-url') ?? defaultHealthUrl(appConfig));
      const sup = createSupervisor({
        command: [process.execPath, flagString(flags, 'entry') ?? entry], dir: dirOf(flags), healthUrl,
        allowWebStop: Boolean(flags['web-stop']),
        healthFailures: flagInt(flags, 'health-failures') ?? 4, healthIntervalMs: (flagInt(flags, 'health-interval') ?? 15) * 1000,
        log: (e) => say(JSON.stringify({ ts: new Date().toISOString(), source: 'supervisor', ...e })),
      });
      const down = async () => { await sup.shutdown(); process.exit(0); };
      process.on('SIGTERM', down); process.on('SIGINT', down);
      await sup.run();
      await new Promise(() => {}); // lives until the service stops it
      return 0;
    },
  });

  for (const [cmd, text] of [['status', 'Show the state of the application and of its health checks'], ['restart', 'Restart the application (the supervisor must be running)'], ['stop', 'Stop the application; it stays stopped until "supervisor start"'], ['start', 'Start the application after a stop or after a "failed" state']]) {
    cli.command(`supervisor ${cmd}`, {
      description: `${text} (app supervisor ${cmd} [--dir d] [--json])`,
      async handler({ flags }) {
        let st;
        try { st = await supervisorRequest(dirOf(flags), cmd); } catch (err) { console.error(String(err.message)); return EXIT.CHECK_FAILED; } // eslint-disable-line no-console
        if (flags.json) say(JSON.stringify(st, null, 2));
        else {
          say(`state: ${st.state}${st.pid ? `, pid ${st.pid}` : ''}, uptime ${Math.round(st.uptimeMs / 1000)} s, restarts ${st.restarts}`);
          if (st.health.at) say(`health: ${st.health.ok ? 'ok' : `FAILING (${st.health.failures} in a row)`} at ${st.health.at}`);
          if (st.lastExit) say(`last exit: ${st.lastExit.reason}, code ${st.lastExit.code ?? '-'}, signal ${st.lastExit.signal ?? '-'} at ${st.lastExit.at}`);
          if (st.state === 'failed') say('PROBLEM: too many restarts in a short time; fix the cause, then run "supervisor start"');
        }
        return st.state === 'failed' ? EXIT.CHECK_FAILED : 0;
      },
    });
  }
}
