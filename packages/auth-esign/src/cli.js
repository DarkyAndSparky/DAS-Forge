import { EXIT } from '@das-forge/core/cli';

/**
 * Console twin of the administration section: `app esign list [--json]`, `app esign block|unblock|remove <id>`.
 * @param {any} cli @param {{ esign: ReturnType<typeof import('./index.js').createEsignAuth> }} o
 */
export function registerEsignCommands(cli, { esign }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  const need = (positionals, usage) => { const id = positionals[0]; if (!id) { console.error(`Usage: ${usage}`); return null; } return String(id); }; // eslint-disable-line no-console
  cli.command('esign list', {
    description: 'Certificates linked to accounts (app esign list [--json])',
    async handler({ flags }) {
      const { rows, total } = await esign.listAll({ limit: 1000 });
      if (flags.json) { say(JSON.stringify({ total, bindings: rows }, null, 2)); return 0; }
      if (rows.length === 0) { say('no certificates linked'); return 0; }
      for (const b of rows) say(`${b.id}  ${b.username ?? b.userId}  ${b.name ?? '-'}  ${b.issuer ?? '-'}  ${b.blocked ? 'blocked' : 'active'}  last used ${b.lastUsedAt ? new Date(b.lastUsedAt).toISOString() : 'never'}`);
      if (total > rows.length) say(`(showing ${rows.length} of ${total})`);
      return 0;
    },
  });
  /** @type {Array<{ name: string, done: string, run: (id: string) => Promise<boolean> }>} */
  const actions = [
    { name: 'block', done: 'blocked', run: (id) => esign.adminBlock(id, true, { actor: 'cli' }) },
    { name: 'unblock', done: 'unblocked', run: (id) => esign.adminBlock(id, false, { actor: 'cli' }) },
    { name: 'remove', done: 'unlinked', run: (id) => esign.adminRemove(id, { actor: 'cli' }) },
  ];
  for (const { name, done, run } of actions) {
    cli.command(`esign ${name}`, {
      description: `${name[0].toUpperCase()}${name.slice(1)} a linked certificate (app esign ${name} <id>)`,
      async handler({ positionals }) {
        const id = need(positionals, `esign ${name} <id>`); if (!id) return EXIT.USAGE;
        const ok = await run(id); say(ok ? `Certificate ${id} ${done}.` : `No such certificate ${id}.`); return ok ? 0 : 1;
      },
    });
  }
}
