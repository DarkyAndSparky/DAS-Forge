import { describe, it, expect } from 'vitest';
import { analyze, readBaseline } from '../../../scripts/code-hygiene.mjs';

/** Dead code and duplicates may not grow (scripts/code-hygiene.mjs; `node scripts/code-hygiene.mjs` lists the findings). */
describe('code hygiene', () => {
  const found = analyze();
  const base = readBaseline();
  it('orphan exports do not grow', () => {
    expect(found.orphans.length, `new orphan exports - use them, drop them or make them private:\n${found.orphans.join('\n')}`).toBeLessThanOrEqual(base.orphanExports);
  });
  it('duplicated code does not grow', () => {
    expect(found.duplicatedLines).toBeLessThanOrEqual(base.duplicatedLines);
  });
  it('the baseline is not stale: lower it when the numbers fall', () => {
    expect(base.orphanExports - found.orphans.length, 'run: node scripts/code-hygiene.mjs --update').toBeLessThan(1);
    expect(base.duplicatedLines - found.duplicatedLines, 'run: node scripts/code-hygiene.mjs --update').toBeLessThan(1);
  });
});
