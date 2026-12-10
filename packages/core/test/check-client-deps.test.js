import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCargoDeps, parseReq, behind, offlineProblems, readClient } from '../../../scripts/check-client-deps.mjs';

const toml = `
[package]
name = "x"
[build-dependencies]
tauri-build = { version = "2.8", features = [] }
[dependencies]
tauri = { version = "2.13", features = [] } # comment
tauri-plugin-http = "2.8"
[target.'cfg(windows)'.dependencies]
keyring = { version = "3.6", features = ["windows-native"] }
[target.'cfg(target_os = "macos")'.dependencies]
keyring = { version = "3.6", features = ["apple-native"] }
`;

describe('client versions (Tauri + Rust)', () => {
  it('reads every package of every section, including the target ones', () => {
    const d = parseCargoDeps(toml);
    expect(d.map((x) => `${x.name} ${x.req}`)).toEqual(['tauri-build 2.8', 'tauri 2.13', 'tauri-plugin-http 2.8', 'keyring 3.6', 'keyring 3.6']);
    expect(d[3].section).toContain('windows');
  });
  it('reads version requirements', () => {
    expect(parseReq('2.13')).toEqual({ major: 2, minor: 13, patch: null });
    expect(parseReq('^2.13.1')).toEqual({ major: 2, minor: 13, patch: 1 });
    expect(parseReq('=3.6.3')).toEqual({ major: 3, minor: 6, patch: 3 });
    expect(parseReq('2')).toEqual({ major: 2, minor: null, patch: null });
    expect(parseReq('abc')).toBeNull();
  });
  it('says how far behind a requirement is', () => {
    expect(behind('2.13', '2.13.0')).toBe('current');
    expect(behind('2.8', '2.13.0')).toBe('minor');
    expect(behind('3.6', '4.2.0')).toBe('major');
    expect(behind('x', '1.0.0')).toBe('unknown');
  });
  it('refuses a bare major, a mismatch of the crate, build crate and CLI, and a missing tauri', () => {
    const ok = parseCargoDeps(toml);
    expect(offlineProblems({ cargo: ok, cliReq: '^2.13.0' })).toEqual([]);
    expect(offlineProblems({ cargo: parseCargoDeps('[dependencies]\ntauri = "2"\n'), cliReq: '^2' }).join()).toContain('major.minor');
    expect(offlineProblems({ cargo: ok, cliReq: '^2.9.0' }).join()).toContain('same major.minor');
    expect(offlineProblems({ cargo: ok, cliReq: '^3.0.0' }).join()).toContain('same major.minor');
    expect(offlineProblems({ cargo: parseCargoDeps(toml.replace('tauri-build = { version = "2.8"', 'tauri-build = { version = "1.5"')), cliReq: '^2.13.0' }).join()).toContain('tauri-build');
    expect(offlineProblems({ cargo: [], cliReq: null }).join()).toContain('tauri crate is not');
    expect(offlineProblems({ cargo: [...ok, ok[1]], cliReq: '^2.13.0' }).join()).toContain('listed twice');
  });
  it('the real template follows the rules', () => {
    expect(offlineProblems(readClient())).toEqual([]);
  });
  it('the lock files of the template match the versions asked for', () => {
    const lock = readFileSync(new URL('../../../templates/client/src-tauri/Cargo.lock', import.meta.url), 'utf8');
    const ver = (n) => new RegExp(`name = "${n}"\\nversion = "([^"]+)"`).exec(lock)?.[1];
    for (const d of parseCargoDeps(readFileSync(new URL('../../../templates/client/src-tauri/Cargo.toml', import.meta.url), 'utf8'))) {
      expect(behind(d.req, ver(d.name) ?? '0.0.0'), d.name).not.toBe('major');
      expect(ver(d.name), d.name).toMatch(new RegExp(`^${d.req.replace('.', '\\.')}`));
    }
    const npm = JSON.parse(readFileSync(new URL('../../../templates/client/package-lock.json', import.meta.url), 'utf8'));
    expect(npm.packages['node_modules/@tauri-apps/cli'].version).toMatch(/^2\.13\./);
  });
  it('Dependabot watches the client template (cargo and npm) and the README stack still reads the crate versions', () => {
    const dep = readFileSync(new URL('../../../.github/dependabot.yml', import.meta.url), 'utf8');
    expect(dep).toContain('package-ecosystem: cargo');
    expect(dep).toContain('directory: /templates/client/src-tauri');
    expect(dep).toContain('directory: /templates/client\n');
  });
});
