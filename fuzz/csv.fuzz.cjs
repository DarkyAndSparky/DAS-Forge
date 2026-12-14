'use strict';
// Fuzz target for the CSV reader (Jazzer.js, run by .github/workflows/fuzz.yml; by hand: npx --package @jazzer.js/core@4.0.0 jazzer fuzz/csv.fuzz.cjs -i packages/core/src/csv).
// Random bytes go into parseCsv; the rule is the same as in the property tests: the reader either returns rows or throws
// a CsvError, never anything else (no TypeError, no hang, no crash). What it reads is written back and read again.
// The module is ESM and this file is CommonJS (what Jazzer.js loads), so the module is loaded with import(): from the repository,
// or, in the ClusterFuzzLite image, from the copy next to this file (.clusterfuzzlite/build.sh).
let mod;

module.exports.fuzz = async function fuzz(data) {
  mod ??= await import('./csv.mjs').catch(() => import('../packages/core/src/csv/index.js'));
  const { parseCsv, writeCsv, CsvError } = mod;
  const accept = (e) => { if (!(e instanceof CsvError)) throw e; };

  let parsed;
  try { parsed = parseCsv(data); } catch (e) { accept(e); return; }
  if (!Array.isArray(parsed.rows) || !parsed.rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string'))) {
    throw new Error('parseCsv returned something that is not an array of string rows');
  }
  for (const delimiter of [',', ';', '\t']) {
    try { parseCsv(writeCsv(parsed.rows, { delimiter }), { delimiter, unescapeFormulae: true }); } catch (e) { accept(e); }
  }
};
