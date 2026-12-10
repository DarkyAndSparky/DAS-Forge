import { flagInt, flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';

/**
 * `app devices list [--user name] [--limit n] [--json]` and `app devices revoke <id>`: the console twin of the admin
 * section "Устройства". Tokens themselves are never shown (only a hash is stored).
 * @param {Record<string, any>} opts.devices - deviceTokens.createDeviceTokens() instance
 */
const traffic = (d) => `${((d.usedBytes ?? 0) / 1048576).toFixed(1)} MB${d.quotaBytes == null ? '' : ` of ${(d.quotaBytes / 1048576).toFixed(0)} MB`}`;
const idArg = (positionals, usage) => {
  const id = Number(positionals[0]);
  if (!Number.isInteger(id) || id < 1) { console.error(`Usage: ${usage}`); return null; } // eslint-disable-line no-console
  return id;
};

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
      for (const d of shown) say(`#${d.id}  ${d.username ?? d.userId}  ${d.name ?? '-'}  ${d.platform ?? '-'}  ${d.method}  ${d.status}  ${traffic(d)}  last used ${d.lastUsedAt ? new Date(d.lastUsedAt).toISOString() : 'never'}`);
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

  cli.command('devices freeze', {
    description: 'Freeze a device: it is refused, but its record and history stay (app devices freeze <id>)',
    async handler({ positionals }) {
      const id = idArg(positionals, 'devices freeze <id>');
      if (id == null) return EXIT.USAGE;
      const ok = await devices.freeze(id, { actor: 'cli' });
      say(ok ? `Device #${id} frozen.` : `No active, unfrozen device #${id}.`);
      return ok ? 0 : EXIT.CHECK_FAILED;
    },
  });

  cli.command('devices unfreeze', {
    description: 'Lift the freeze of a device (app devices unfreeze <id>)',
    async handler({ positionals }) {
      const id = idArg(positionals, 'devices unfreeze <id>');
      if (id == null) return EXIT.USAGE;
      const ok = await devices.unfreeze(id, { actor: 'cli' });
      say(ok ? `Device #${id} unfrozen.` : `Device #${id} is not frozen.`);
      return ok ? 0 : EXIT.CHECK_FAILED;
    },
  });

  cli.command('devices limits', {
    description: 'Change the limits of a device (app devices limits <id> [--extend-days n] [--quota-gb n|none] [--reset-usage])',
    async handler({ positionals, flags }) {
      const id = idArg(positionals, 'devices limits <id> [--extend-days n] [--quota-gb n|none] [--reset-usage]');
      if (id == null) return EXIT.USAGE;
      const patch = { actor: 'cli', resetUsage: flags['reset-usage'] === true };
      const days = flagInt(flags, 'extend-days', { min: 1, max: 3650 });
      if (days != null) patch.extendMs = days * 86400_000;
      const gb = flagString(flags, 'quota-gb');
      if (gb != null) {
        if (gb === 'none') patch.quotaBytes = null;
        else { const g = Number(gb.replace(',', '.')); if (!Number.isFinite(g) || g <= 0) { console.error('--quota-gb is a positive number or "none"'); return EXIT.USAGE; } patch.quotaBytes = Math.round(g * 1073741824); } // eslint-disable-line no-console
      }
      const ok = await devices.setLimits(id, patch);
      say(ok ? `Device #${id} updated.` : `No active device #${id}.`);
      return ok ? 0 : EXIT.CHECK_FAILED;
    },
  });
}
