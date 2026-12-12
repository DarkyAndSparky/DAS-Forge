import { describe, it, expect } from 'vitest';
import { parseCreateIndex } from '../src/index.js';

describe('parseCreateIndex', () => {
  it('splits the parts and ignores a trailing semicolon and spaces', () => {
    expect(parseCreateIndex('CREATE UNIQUE INDEX IF NOT EXISTS ix ON t (a, lower(b), c) ; ')).toMatchObject({ table: 't', columns: ['a', 'lower(b)', 'c'] });
    expect(parseCreateIndex('SELECT 1')).toBeNull();
  });
  it('does not blow up on a hostile tail (ReDoS)', () => {
    const t = Date.now();
    expect(parseCreateIndex(`CREATE INDEX i ON t (${')'.repeat(50_000)}${' '.repeat(50_000)}x`)).toBeNull();
    expect(Date.now() - t).toBeLessThan(500);
  });
});
