import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SKIP = new Set(['node_modules', '.git']);
function svgs(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) svgs(path.join(dir, e.name), out); }
    else if (e.name.endsWith('.svg')) out.push(path.join(dir, e.name));
  }
  return out;
}

describe('SVG files of the repository', () => {
  it('have no "--" inside a comment (invalid XML: GitHub and browsers refuse to draw the picture)', () => {
    const bad = [];
    for (const f of svgs(root)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<!--([\s\S]*?)-->/g)) if (m[1].includes('--') || m[1].endsWith('-')) bad.push(path.relative(root, f));
    }
    expect(bad).toEqual([]);
  });
});
