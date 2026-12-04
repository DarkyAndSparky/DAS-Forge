import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The pages carry `script-src 'self' 'nonce-…'`: an attribute such as onsubmit="…" is blocked by the browser
// (the e2e test of 0.1.436 caught it on the administration pages). Confirmation goes through data-confirm (ui/modal.js).
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = (dir) => readdirSync(dir).flatMap((n) => { const p = path.join(dir, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });

describe('no inline event handlers in the pages the core serves', () => {
  it('finds no on<event>="..." attribute in the markup of the sources', () => {
    const bad = [];
    for (const f of files(src)) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => { if (/<[a-z][^>]*\son(submit|click|change|input|load|error|focus|blur|keydown|keyup|mouseover)\s*=\s*["'`]/i.test(line)) bad.push(`${path.relative(src, f)}:${i + 1}`); });
    }
    expect(bad).toEqual([]);
  });
});
