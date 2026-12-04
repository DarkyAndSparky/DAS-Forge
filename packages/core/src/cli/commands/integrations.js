import { flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';

/**
 * `app integrations list [--json]`, `app integrations test [--id x] [--json]`: connection check of 1С / Bitrix24.
 * @param {{command: Function, [k: string]: any}} cli
 * @param {{integrations: {oauth: any, list: () => Array<Record<string, any>>, test: (id: string) => Promise<{ok: boolean, steps: Array}>}}} opts
 */
export function registerIntegrationsCommands(cli, { integrations }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  cli.command('integrations list', {
    description: 'External systems from integrations.targets (app integrations list [--json])',
    async handler({ flags }) {
      const rows = integrations.list();
      if (flags.json) say(JSON.stringify(rows, null, 2));
      else if (rows.length === 0) say('no integrations: add them to integrations.targets');
      else for (const r of rows) say(`${r.id} (${r.type}): ${r.where}; secret from ${r.secretFrom}`);
      return 0;
    },
  });
  // Bitrix24 OAuth (a local application): a person allows the application once, the tokens are then renewed by themselves.
  cli.command('integrations oauth-url', {
    description: 'Address to open in a browser to let the Bitrix24 application in (app integrations oauth-url --id x [--redirect-uri url] [--state s])',
    handler({ flags }) {
      const id = flagString(flags, 'id');
      if (!id) { say('give --id of a bitrix24-oauth integration'); return EXIT.USAGE; }
      say(integrations.oauth.authorizeUrl(id, { redirectUri: flagString(flags, 'redirect-uri'), state: flagString(flags, 'state') }));
      say('Open it signed in as a portal administrator, allow the application; the browser then goes to the redirect address with ?code=... (valid 30 seconds): pass it to "integrations oauth-code".');
      return 0;
    },
  });
  cli.command('integrations oauth-code', {
    description: 'Exchange the code from the redirect for tokens, once (app integrations oauth-code --id x --code <code>); or --refresh-token <t> to start from a token obtained elsewhere',
    async handler({ flags }) {
      const id = flagString(flags, 'id'); const code = flagString(flags, 'code'); const refresh = flagString(flags, 'refresh-token');
      if (!id || (!code && !refresh)) { say('give --id and --code (or --refresh-token)'); return EXIT.USAGE; }
      const session = integrations.oauth.session(id);
      try { if (code) await session.exchangeCode(code); else await session.seed({ refreshToken: refresh }); } catch (err) { say(`FAILED: ${err.message}`); return EXIT.CHECK_FAILED; }
      const st = await session.status();
      say(`OK: authorized (${st.domain ?? 'portal'}); the refresh token is renewed on every use and lives 180 days without use`);
      return 0;
    },
  });
  cli.command('integrations oauth-status', {
    description: 'Is the Bitrix24 application authorized and how long the refresh token lasts (app integrations oauth-status --id x [--json])',
    async handler({ flags }) {
      const id = flagString(flags, 'id');
      if (!id) { say('give --id of a bitrix24-oauth integration'); return EXIT.USAGE; }
      const st = await integrations.oauth.session(id).status();
      if (flags.json) say(JSON.stringify(st, null, 2));
      else say(st.authorized ? `authorized: ${st.domain ?? 'portal'}, scope ${st.scope ?? '?'}, refresh token valid for ${st.refreshDaysLeft} more days` : 'not authorized yet (app integrations oauth-url)');
      return st.authorized && st.refreshDaysLeft > 14 ? 0 : EXIT.CHECK_FAILED;
    },
  });
  cli.command('integrations test', {
    description: 'Check a connection: client setup, then a read call (app integrations test [--id x] [--json])',
    async handler({ flags }) {
      const only = flagString(flags, 'id');
      const ids = only ? [only] : integrations.list().map((r) => r.id);
      if (ids.length === 0) { say('no integrations to check: add them to integrations.targets'); return EXIT.CHECK_FAILED; }
      const results = [];
      for (const id of ids) {
        let r; try { r = await integrations.test(id); } catch (err) { r = { ok: false, steps: [{ name: 'prepare', ok: false, ms: 0, error: String(err?.message ?? err).slice(0, 300) }] }; }
        results.push({ id, ...r });
      }
      if (flags.json) say(JSON.stringify(results, null, 2));
      else for (const r of results) { say(`${r.ok ? '✓' : '✗'} ${r.id}`); for (const s of r.steps) say(`    ${s.ok ? 'ok  ' : 'FAIL'} ${s.name} (${s.ms} ms)${s.error ? `: ${s.error}` : s.detail ? `: ${s.detail}` : ''}`); }
      return results.every((r) => r.ok) ? 0 : EXIT.CHECK_FAILED;
    },
  });
}
