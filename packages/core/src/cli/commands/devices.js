import { flagInt, flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';

/**
 * `app devices list [--user name] [--limit n] [--json]` and `app devices revoke <id>`: the console twin of the admin
 * section "Устройства". Tokens themselves are never shown (only a hash is stored).
 * @param {object} opts.devices - deviceTokens.createDeviceTokens() instance
 */
export function registerDeviceCommands(cli, { devices }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console

  cli.command('devices list', {
    description: 'Devices signed in by token: who, which, status (app devices list [--user name] [--limit n] [--json])',
    async handler({ flags }) {
      const limit = flagInt(flags, 'limit', { min: 1, max: 1000 }) ?? 100;
      const user = flagString(flags, 'user');
      const { rows, total } = await devices.listAll({ limit, offset: 0 });
      const shown = user ? rows.filter((d) => d.username === user) : rows;
      if (flags.json) { say(JSON.stringify({ total, devices: shown }, null, 2)); return 0; }
      if (shown.length === 0) { say('no devices'); return 0; }
      for (const d of shown) say(`#${d.id}  ${d.username ?? d.userId}  ${d.name ?? '-'}  ${d.platform ?? '-'}  ${d.method}  ${d.status}  last used ${d.lastUsedAt ? new Date(d.lastUsedAt).toISOString() : 'never'}`);
      if (total > rows.length) say(`(showing ${rows.length} of ${total}; raise --limit)`);
      return 0;
    },
  });

  cli.command('devices revoke', {
    description: 'Revoke one device token now (app devices revoke <id>)',
    async handler({ positionals }) {
      const id = Number(positionals[0]);
      if (!Number.isInteger(id) || id < 1) { console.error('Usage: devices revoke <id>'); return EXIT.USAGE; } // eslint-disable-line no-console
      const n = await devices.revoke({ id, actor: 'cli', ip: null });
      say(n ? `Device #${id} revoked.` : `No active device #${id}.`);
      return n ? 0 : EXIT.CHECK_FAILED;
    },
  });
}
