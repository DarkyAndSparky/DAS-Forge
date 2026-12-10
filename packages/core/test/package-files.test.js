import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

describe('what the npm package contains', () => {
  it('publishes src, the brand assets read by CORE_IDENTITY, and the licence', () => {
    for (const f of ['src', 'assets', 'LICENSE']) expect(pkg.files, f).toContain(f);
  });
  it('does not publish tests or anything outside the list', () => {
    expect(pkg.files).not.toContain('test');
    const dirs = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    // a folder next to src that the code needs must be listed; test/ and node_modules are the only ones that are not
    for (const d of dirs) if (!['test', 'node_modules'].includes(d)) expect(pkg.files, `folder ${d}`).toContain(d);
  });
});
