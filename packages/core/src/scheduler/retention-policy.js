/**
 * Thinning retention for backups (idea: Duplicati's "retention policy", e.g. `1W:1D,4W:1W,12M:1M`).
 *
 * The text is a list of `within:every` rules. Reading `1W:1D,4W:1W,12M:1M`: copies up to a week old are kept one per day, up to
 * four weeks old one per week, up to twelve months old one per month; older copies are removed. `U` as the span keeps that
 * density for ever (`1M:1D,U:1M` - a daily copy for a month, then one per month with no end). Units: `D` day, `W` 7 days,
 * `M` 30 days, `Y` 365 days. Inside a window the OLDEST copy of each slot is kept: it is the same copy on every run, so a
 * copy that was kept never disappears later in favour of a newer one.
 *
 * The newest `minKeep` copies are always kept, whatever the rules say (a job that did not run for a month must not delete
 * everything). The simple `retentionDays` setting remains for those who do not need thinning.
 */

const DAY = 86_400_000;
const UNIT = { D: DAY, W: 7 * DAY, M: 30 * DAY, Y: 365 * DAY };

export class RetentionPolicyError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'RetentionPolicyError';
  }
}

/**
 * @param {string} text - e.g. `1W:1D,4W:1W,12M:1M`
 * @returns {Array<{ withinMs: number, everyMs: number, text: string }>} rules, the shortest window first
 */
export function parseRetentionPolicy(text) {
  if (typeof text !== 'string' || text.trim() === '') throw new RetentionPolicyError('the retention policy is empty');
  const rules = [];
  for (const raw of text.split(',')) {
    const m = /^\s*(U|\d+[DWMY])\s*:\s*(\d+[DWMY])\s*$/i.exec(raw);
    if (!m) throw new RetentionPolicyError(`"${raw.trim()}" is not "span:interval" (for example 1W:1D; U as the span means for ever)`);
    const span = (s) => (/^U$/i.test(s) ? Infinity : Number.parseInt(s, 10) * UNIT[s.slice(-1).toUpperCase()]);
    const withinMs = span(m[1]);
    const everyMs = span(m[2]);
    if (!(everyMs > 0)) throw new RetentionPolicyError(`"${raw.trim()}": the interval must be above zero`);
    if (withinMs < everyMs) throw new RetentionPolicyError(`"${raw.trim()}": the span is shorter than the interval`);
    rules.push({ withinMs, everyMs, text: raw.trim().toUpperCase() });
  }
  rules.sort((a, b) => a.withinMs - b.withinMs);
  for (let i = 1; i < rules.length; i += 1) {
    if (rules[i].withinMs === rules[i - 1].withinMs) throw new RetentionPolicyError(`two rules for the same span: ${rules[i].text}`);
    if (rules[i].everyMs < rules[i - 1].everyMs) throw new RetentionPolicyError(`${rules[i].text}: older copies cannot be kept more densely than newer ones (${rules[i - 1].text})`);
  }
  if (rules.filter((r) => r.withinMs === Infinity).length > 1) throw new RetentionPolicyError('only one rule may have U as the span');
  return rules;
}

/**
 * Which of `files` ({time, ...}) the policy removes.
 * @template {{ time: number }} F
 * @param {F[]} files
 * @param {ReturnType<typeof parseRetentionPolicy>} policy
 * @param {{ minKeep?: number, now?: number }} [o]
 * @returns {F[]}
 */
export function selectExpiredByPolicy(files, policy, { minKeep = 1, now = Date.now() } = {}) {
  const sorted = [...files].sort((a, b) => b.time - a.time); // newest first
  /** @type {Map<string, F>} slot -> the oldest copy seen in it */
  const slots = new Map();
  const expired = [];
  for (const f of sorted.slice(minKeep)) {
    const age = Math.max(0, now - f.time);
    const ruleIndex = policy.findIndex((r) => age <= r.withinMs);
    if (ruleIndex === -1) { expired.push(f); continue; } // older than every window
    const key = `${ruleIndex}:${Math.floor(f.time / policy[ruleIndex].everyMs)}`;
    const held = slots.get(key);
    if (!held) { slots.set(key, f); continue; }
    // the oldest of the slot stays; walking newest-first, the one found later is older
    expired.push(held);
    slots.set(key, f);
  }
  return expired;
}
