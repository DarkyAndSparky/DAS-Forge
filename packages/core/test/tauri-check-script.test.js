import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Windows PowerShell 5.1 reads a script without a BOM as the ANSI code page (the Russian text breaks), and the project's scripts use CRLF.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const scripts = ['release-check.ps1', 'docker-test.ps1', 'pg-tests.ps1', 'pg-cluster.ps1', 'stands.ps1', 'build-linux.ps1', 'tauri-check.ps1', 'demo-server.ps1'];

describe('PowerShell scripts', () => {
  for (const name of scripts) {
    it(`${name}: UTF-8 with BOM, CRLF line ends, balanced brackets`, () => {
      const b = readFileSync(path.join(root, 'scripts', name));
      expect([...b.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = b.toString('utf8');
      expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
      const code = text.replace(/<#[\s\S]*?#>/g, '').replace(/@'[\s\S]*?\n'@/g, '').replace(/'(?:[^'\n]|'')*'/g, "''").replace(/"(?:[^"\n`]|`.)*"/g, '""').replace(/#.*$/gm, '');
      // `"$name: text"` is read by PowerShell as a variable in a drive (like $env:PATH) and the script does not even parse: write ${name}:
      expect(text.match(/\$(?!script:|env:|global:|using:)[A-Za-z_]\w*:/g) ?? [], `a variable followed by a colon in ${name}`).toEqual([]);
      for (const [o, c] of [['(', ')'], ['{', '}'], ['[', ']']]) expect(code.split(o).length, `${o}${c} in ${name}`).toBe(code.split(c).length);
    });
  }
  it('tauri-check.ps1 mentions every switch its help promises', () => {
    const t = readFileSync(path.join(root, 'scripts', 'tauri-check.ps1'), 'utf8');
    for (const s of ['Install', 'Bundle', 'DebugBuild', 'NoRun', 'SkipBuild', 'Clean', 'Android', 'Server', 'InsecureDev', 'CleanAfter']) expect(t).toMatch(new RegExp(`\\$${s}\\b`));
  });
});

describe('client template dev switch', () => {
  it('is off in the template, and the build script is the only thing that turns it on', () => {
    const dev = readFileSync(path.join(root, 'templates', 'client', 'ui', 'dev.js'), 'utf8');
    expect(dev).toContain('__DAS_INSECURE_DEV__ = false');
    expect(readFileSync(path.join(root, 'templates', 'client', 'src-tauri', 'Cargo.toml'), 'utf8')).not.toContain('dangerous-settings');
    expect(readFileSync(path.join(root, 'templates', 'client', 'ui', 'index.html'), 'utf8')).toContain('src="dev.js"');
    expect(readFileSync(path.join(root, 'scripts', 'tauri-check.ps1'), 'utf8')).toContain('dangerous-settings');
  });
});

describe('git settings for the scripts', () => {
  it('keeps .ps1 files in CRLF on checkout and ignores build output', () => {
    expect(readFileSync(path.join(root, '.gitattributes'), 'utf8')).toMatch(/^\*\.ps1 text eol=crlf$/m);
    const ignore = readFileSync(path.join(root, '.gitignore'), 'utf8');
    for (const line of ['node_modules/', 'target/', 'logs/', 'data/']) expect(ignore).toContain(line);
  });
});
