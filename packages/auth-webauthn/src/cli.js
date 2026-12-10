import { EXIT } from '@das-forge/core/cli';

/** Console twin of the administration section: `app webauthn list [--json]`, `app webauthn remove <id>`. */
export function registerWebauthnCommands(cli, { webauthn }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  cli.command('webauthn list', {
    description: 'Security keys of all users (app webauthn list [--json])',
    async handler({ flags }) {
      const { rows, total } = await webauthn.listAll({ limit: 1000 });
      if (flags.json) { say(JSON.stringify({ total, keys: rows }, null, 2)); return 0; }
      if (rows.length === 0) { say('no keys'); return 0; }
      for (const k of rows) say(`${k.id}  ${k.username ?? k.userId}  ${k.name ?? '-'}  ${k.blocked ? 'blocked' : 'active'}  last used ${k.lastUsedAt ? new Date(k.lastUsedAt).toISOString() : 'never'}`);
      if (total > rows.length) say(`(showing ${rows.length} of ${total})`);
      return 0;
    },
  });
  cli.command('webauthn remove', {
    description: 'Remove a key (app webauthn remove <id>)',
    async handler({ positionals }) {
      const id = positionals[0]; if (!id) { console.error('Usage: webauthn remove <id>'); return EXIT.USAGE; } // eslint-disable-line no-console
      const ok = await webauthn.adminRemove(String(id), { actor: 'cli' }); say(ok ? `Key ${id} removed.` : `No such key ${id}.`); return ok ? 0 : 1;
    },
  });
}
