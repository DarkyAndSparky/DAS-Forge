// Property tests (fast-check) for the CSV module: random inputs, the property must hold for all of them.
// fast-check is a dev dependency of the repository (static import on purpose: the OpenSSF Scorecard "Fuzzing" check looks for it).
import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseCsv, writeCsv, escapeFormula, unescapeFormula, isFormulaText, CsvError } from '../src/csv/index.js';

// FC_RUNS=5000 for more runs, FC_SEED=<seed> to repeat a found case (see docs/guide/11-development.md).
const opts = (runs) => ({ numRuns: Number(process.env.FC_RUNS) || runs, ...(process.env.FC_SEED ? { seed: Number(process.env.FC_SEED) } : {}) });

describe('csv: properties', () => {
  it('the formula escape and its undo agree for any text', () => {
    fc.assert(fc.property(fc.string(), (s) => {
      expect(unescapeFormula(escapeFormula(s))).toBe(s);
    }), opts(500));
  });

  it('an escaped text is never a formula', () => {
    fc.assert(fc.property(fc.string(), (s) => {
      expect(isFormulaText(escapeFormula(s))).toBe(false);
    }), opts(500));
  });

  it('reading arbitrary text either succeeds or fails with a CsvError, never with anything else', () => {
    fc.assert(fc.property(fc.string({ maxLength: 400 }), (text) => {
      try { parseCsv(text); } catch (e) { expect(e).toBeInstanceOf(CsvError); }
    }), opts(500));
  });

  it('what is written can be read back with the same number of rows', () => {
    // non-empty cells: a line with nothing in it is an empty line, and an empty line is skipped when reading
    const cell = fc.string({ minLength: 1, maxLength: 12 }).filter((s) => !/[\u0000-\u001f\u007f]/.test(s));
    fc.assert(fc.property(fc.array(fc.array(cell, { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 6 }), (rows) => {
      const text = writeCsv(rows, { eol: '\n' });
      const back = parseCsv(text, { delimiter: ',' });
      const got = Array.isArray(back) ? back : back.rows;
      expect(got.length).toBe(rows.length);
    }), opts(200));
  });
});
