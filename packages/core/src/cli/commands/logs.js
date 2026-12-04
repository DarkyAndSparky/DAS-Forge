import path from 'node:path';
import { flagInt } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { LogLimitsError } from '../../logs/limits-store.js';

/**
 * `app logs status [--json]` and `app logs test [--json]`: the console twin of the admin section "Логи" (where the log lines go, how
 * many were delivered, and a test line sent into every sink).
 * @param {() => object|null} opts.logDestination - returns a logs.createLogDestination() instance (or null when no sinks are configured)
 * @param {(event: object) => unknown} [opts.auditLog]
 */
export function registerLogsCommands(cli, { logDestination, auditLog = null }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console

  cli.command('logs status', {
    description: 'Where log lines go and delivery counters (app logs status [--json])',
    async handler({ flags }) {
      const d = logDestination();
      if (!d) { say(flags.json ? '[]' : 'no log sinks in logging.sinks: lines go to the console of the process only'); return 0; }
      const info = d.describe(); const stats = d.stats();
      try {
        if (flags.json) say(JSON.stringify({ sinks: info, stats }, null, 2));
        else info.forEach((s, i) => say(`${s.type}  ${s.target}  streams: ${s.streams?.join(',') ?? 'all'}  min level: ${s.minLevel ?? 'any'}  ${JSON.stringify(stats[i] ?? {})}`));
      } finally { await d.close?.(); }
      return 0;
    },
  });

  cli.command('logs test', {
    description: 'Send a test line into every log sink and wait for delivery (app logs test [--json])',
    async handler({ flags }) {
      const d = logDestination();
      if (!d) { console.error('no log sinks in logging.sinks'); return EXIT.CHECK_FAILED; } // eslint-disable-line no-console
      let results;
      try { results = await d.test(); } finally { await d.close?.(); }
      await auditLog?.({ actor: 'cli', action: 'admin.logs.test', entity: 'logs', meta: { via: 'cli', sinks: results.length, failed: results.filter((r) => !r.ok).length }, result: results.every((r) => r.ok) ? 'success' : 'failure' });
      if (flags.json) say(JSON.stringify(results, null, 2));
      else for (const r of results) say(`${r.ok ? '✓' : '✗'} ${r.type ?? ''} ${r.target ?? ''}${r.error ? `: ${r.error}` : ''}`);
      return results.every((r) => r.ok) ? 0 : EXIT.CHECK_FAILED;
    },
  });

  // Limits of the file sinks: the same three actions as the admin section "Логи" (show, change, restore). They are stored in the
  // database and picked up by a running server within half a minute.
  const fileOf = (d, arg) => d.describe().find((x) => x.file && x.file.path === path.resolve(String(arg ?? '')));

  cli.command('logs limits', {
    description: 'Limits of the file logs: size, depth, age - from the configuration and as changed (app logs limits [--json])',
    async handler({ flags }) {
      const d = logDestination();
      if (!d?.limits) { say('no file log sinks with adjustable limits'); return 0; }
      try {
        const over = await d.limits.all();
        const rows = d.describe().filter((x) => x.file).map((x) => ({ file: x.file.path, configured: { maxBytes: x.file.maxBytes, keep: x.file.keep, rotateDays: x.file.rotateDays, maxAgeDays: x.file.maxAgeDays }, changed: over[x.file.path] ?? null, effective: { ...x.file, ...(over[x.file.path] ?? {}), path: undefined } }));
        if (flags.json) say(JSON.stringify(rows, null, 2));
        else for (const r of rows) { const e = r.effective; say(`${r.file}\n  size ${Math.round(e.maxBytes / 1048576)} MB, keep ${e.keep}, replace every ${e.rotateDays} d, delete older than ${e.maxAgeDays} d  [${r.changed ? 'changed in the admin/console' : 'from the configuration'}]  (0 = off)`); }
      } finally { await d.close?.(); }
      return 0;
    },
  });

  cli.command('logs limits-set', {
    description: 'Change the limits of one file log (app logs limits-set <file> [--max-mb n] [--keep n] [--rotate-days n] [--max-age-days n])',
    async handler({ positionals, flags }) {
      const d = logDestination();
      if (!d?.limits) { console.error('no file log sinks with adjustable limits'); return EXIT.CHECK_FAILED; } // eslint-disable-line no-console
      try {
        const target = fileOf(d, positionals[0]);
        if (!target) { console.error('Usage: logs limits-set <file as in logging.sinks> [--max-mb n] [--keep n] [--rotate-days n] [--max-age-days n]'); return EXIT.USAGE; } // eslint-disable-line no-console
        const mb = flagInt(flags, 'max-mb', { min: 0 });
        const input = { maxBytes: mb === undefined ? undefined : mb * 1048576, keep: flagInt(flags, 'keep', { min: 0 }), rotateDays: flagInt(flags, 'rotate-days', { min: 0 }), maxAgeDays: flagInt(flags, 'max-age-days', { min: 0 }) };
        const before = (await d.limits.all())[target.file.path] ?? null;
        let after;
        try { after = await d.limits.set(target.file.path, input); } catch (err) { if (!(err instanceof LogLimitsError)) throw err; console.error(`Refused: ${err.message}`); return EXIT.USAGE; } // eslint-disable-line no-console
        await auditLog?.({ actor: 'cli', action: 'admin.logs.limits', entity: 'logs', entityId: target.file.path, meta: { via: 'cli', file: target.file.path, before, after } });
        say(`Saved for ${target.file.path}: ${JSON.stringify(after)}`);
      } finally { await d.close?.(); }
      return 0;
    },
  });

  cli.command('logs limits-reset', {
    description: 'Return one file log to the limits of the configuration file (app logs limits-reset <file>)',
    async handler({ positionals }) {
      const d = logDestination();
      if (!d?.limits) { console.error('no file log sinks with adjustable limits'); return EXIT.CHECK_FAILED; } // eslint-disable-line no-console
      try {
        const target = fileOf(d, positionals[0]);
        if (!target) { console.error('Usage: logs limits-reset <file as in logging.sinks>'); return EXIT.USAGE; } // eslint-disable-line no-console
        const had = await d.limits.reset(target.file.path);
        if (had) await auditLog?.({ actor: 'cli', action: 'admin.logs.limits.reset', entity: 'logs', entityId: target.file.path, meta: { via: 'cli', file: target.file.path } });
        say(had ? `Restored ${target.file.path} to the configuration.` : 'Nothing was changed for this file.');
      } finally { await d.close?.(); }
      return 0;
    },
  });
}
