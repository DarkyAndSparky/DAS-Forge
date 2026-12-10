import { flagInt, flagString } from '../arg-parser.js';
import { EXIT } from '../exit-codes.js';
import { diffChanges } from '../../audit/changes.js';
import { PasswordPolicyError } from '../../auth/password-policy-store.js';

const KEYS = ['minLength', 'adminMinLength', 'requireClasses', 'maxAgeDays', 'historyCount'];

/**
 * `app password-policy show [--json]`, `app password-policy set [--profile nist|fstec] [--min-length n] [--admin-min-length n]
 * [--require-classes 0-4] [--max-age-days n] [--history-count n]`, `app password-policy reset`: the console twin of the admin section
 * "Парольная политика" (same rules, same audit records). A running server applies a saved policy at once (the rules live in the database).
 * @param {Record<string, any>} opts.passwordPolicy - auth.createPasswordPolicy() result
 * @param {(event: object) => unknown} [opts.auditLog]
 */
export function registerPasswordPolicyCommands(cli, { passwordPolicy, auditLog = null }) {
  const say = (s) => console.log(s); // eslint-disable-line no-console
  const show = (r) => say(`profile: ${r.profile}\nminLength: ${r.minLength}\nadminMinLength: ${r.adminMinLength}\nrequireClasses: ${r.requireClasses}\nmaxAgeDays: ${r.maxAgeDays} (0 = no expiry)\nhistoryCount: ${r.historyCount}`);
  const audit = async (action, meta) => { if (auditLog) await auditLog({ actor: 'cli', action, entity: 'password_policy', meta }); };

  cli.command('password-policy show', {
    description: 'Current password rules (app password-policy show [--json])',
    async handler({ flags }) {
      const r = await passwordPolicy.get();
      if (flags.json) say(JSON.stringify(r, null, 2)); else show(r);
      return 0;
    },
  });

  cli.command('password-policy set', {
    description: 'Change the password rules (app password-policy set [--profile nist|fstec] [--min-length n] ...)',
    async handler({ flags }) {
      const input = {
        profile: flagString(flags, 'profile'),
        minLength: flagInt(flags, 'min-length', { min: 0 }),
        adminMinLength: flagInt(flags, 'admin-min-length', { min: 0 }),
        requireClasses: flagInt(flags, 'require-classes', { min: 0 }),
        maxAgeDays: flagInt(flags, 'max-age-days', { min: 0 }),
        historyCount: flagInt(flags, 'history-count', { min: 0 }),
      };
      if (Object.values(input).every((v) => v === undefined)) { console.error('Usage: password-policy set [--profile nist|fstec] [--min-length n] [--admin-min-length n] [--require-classes 0-4] [--max-age-days n] [--history-count n]'); return EXIT.USAGE; } // eslint-disable-line no-console
      const before = await passwordPolicy.get();
      try {
        const after = await passwordPolicy.set(input);
        await audit('admin.passwordpolicy.set', { via: 'cli', changes: diffChanges(before, after, { fields: KEYS }) });
        show(after);
        return 0;
      } catch (err) {
        if (!(err instanceof PasswordPolicyError)) throw err;
        console.error(`Refused: ${err.code}`); // eslint-disable-line no-console
        return EXIT.USAGE;
      }
    },
  });

  cli.command('password-policy reset', {
    description: 'Back to the rules from the configuration (app password-policy reset)',
    async handler() {
      const after = await passwordPolicy.reset();
      await audit('admin.passwordpolicy.reset', { via: 'cli' });
      show(after);
      return 0;
    },
  });
}
