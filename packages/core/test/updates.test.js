import { describe, it, expect } from 'vitest';
import { createCli } from '../src/cli/cli.js';
import { registerUpdateCommands } from '../src/cli/commands/update.js';
import { checkForUpdate, updatePlan, updateChecks, releaseNotesUrl } from '../src/updates/index.js';

const npmDoc = (latest, extra = {}) => ({ 'dist-tags': { latest }, versions: { [latest]: {}, ...extra } });
const fetchJson = (body, status = 200) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('checkForUpdate (npm registry)', () => {
  it('reports a newer release with its kind and the notes page', async () => {
    const r = await checkForUpdate({ name: '@das-forge/core', current: '0.1.476', fetchFn: fetchJson(npmDoc('0.2.0')) });
    expect(r).toMatchObject({ status: 'available', latest: '0.2.0', kind: 'minor', source: 'npm' });
    expect(r.url).toBe('https://www.npmjs.com/package/@das-forge/core/v/0.2.0');
    expect((await checkForUpdate({ name: 'x', current: '1.2.3', fetchFn: fetchJson(npmDoc('2.0.0')) })).kind).toBe('major');
    expect((await checkForUpdate({ name: 'x', current: '1.2.3', fetchFn: fetchJson(npmDoc('1.2.9')) })).kind).toBe('patch');
  });

  it('knows the current and an ahead (development) build', async () => {
    expect((await checkForUpdate({ name: 'x', current: '0.1.0', fetchFn: fetchJson(npmDoc('0.1.0')) })).status).toBe('current');
    expect((await checkForUpdate({ name: 'x', current: '0.1.476', fetchFn: fetchJson(npmDoc('0.1.0')) })).status).toBe('ahead');
  });

  it('offers a prerelease only when asked', async () => {
    const doc = npmDoc('1.0.0', { '1.1.0-rc.1': {} });
    expect((await checkForUpdate({ name: 'x', current: '1.0.0', fetchFn: fetchJson(doc) })).status).toBe('current');
    const r = await checkForUpdate({ name: 'x', current: '1.0.0', includePrerelease: true, fetchFn: fetchJson(doc) });
    expect(r).toMatchObject({ status: 'available', latest: '1.1.0-rc.1', kind: 'minor' });
  });

  it('answers "unknown" with the reason instead of throwing', async () => {
    expect(await checkForUpdate({ name: 'x', current: '1.0.0', fetchFn: fetchJson({}, 404) })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/not published/) });
    expect(await checkForUpdate({ name: 'x', current: '1.0.0', fetchFn: fetchJson({}, 503) })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/503/) });
    expect(await checkForUpdate({ name: 'x', current: '1.0.0', fetchFn: async () => { throw new Error('boom'); } })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/boom/) });
    expect(await checkForUpdate({ name: 'x', current: 'not-a-version', fetchFn: fetchJson(npmDoc('1.0.0')) })).toMatchObject({ status: 'unknown' });
    expect(await checkForUpdate({ name: 'x', current: '1.0.0', fetchFn: fetchJson({ 'dist-tags': { latest: 'junk' } }) })).toMatchObject({ status: 'unknown' });
  });

  it('refuses a registry address that is not allowed (an internal address)', async () => {
    const r = await checkForUpdate({ name: 'x', current: '1.0.0', source: { type: 'npm', registry: 'http://169.254.169.254' }, fetchFn: fetchJson(npmDoc('2.0.0')) });
    expect(r.status).toBe('unknown');
  });
});

describe('checkForUpdate (GitHub Releases)', () => {
  const gh = { type: 'github', repo: 'acme/procure-it' };
  it('reads tag_name, strips the leading v', async () => {
    let asked;
    const r = await checkForUpdate({ name: 'procure-it', current: '1.4.0', source: gh, fetchFn: async (url) => { asked = String(url); return { ok: true, status: 200, json: async () => ({ tag_name: 'v1.5.0' }) }; } });
    expect(asked).toBe('https://api.github.com/repos/acme/procure-it/releases/latest');
    expect(r).toMatchObject({ status: 'available', latest: '1.5.0', url: 'https://github.com/acme/procure-it/releases/tag/v1.5.0', source: 'github' });
  });
  it('says plainly when there is no release yet, and rejects a malformed repository', async () => {
    expect((await checkForUpdate({ name: 'p', current: '1.0.0', source: gh, fetchFn: fetchJson({}, 404) })).error).toMatch(/no published release/);
    expect((await checkForUpdate({ name: 'p', current: '1.0.0', source: { type: 'github', repo: 'x' }, fetchFn: fetchJson({}) })).error).toMatch(/owner\/name/);
  });
});

describe('updatePlan', () => {
  const available = { name: '@das-forge/core', current: '0.1.476', latest: '0.2.0', status: 'available', kind: 'minor', url: 'https://example/notes', source: 'npm' };
  it('lists the steps in order, ending with how to go back', () => {
    const steps = updatePlan(available, { cli: 'node bin/app.js' });
    expect(steps.map((s) => s.command)).toEqual([null, 'node bin/app.js backup run', 'npm install @das-forge/core@0.2.0', 'node bin/app.js migrate', 'node bin/app.js doctor', 'node bin/app.js supervisor restart', 'npm install @das-forge/core@0.1.476']);
    expect(steps[0].note).toContain('https://example/notes');
  });
  it('warns on a major version, speaks English on request, and is empty when there is nothing to do', () => {
    expect(updatePlan({ ...available, kind: 'major' })[0].note).toMatch(/ломающие/);
    expect(updatePlan(available, { lang: 'en' })[0].title).toBe('Read what changed');
    expect(updatePlan({ ...available, status: 'current' })).toEqual([]);
  });
  it('knows the notes page of both sources', () => {
    expect(releaseNotesUrl({ name: 'a/b', version: '1.0.0', source: { type: 'github', repo: 'a/b' } })).toBe('https://github.com/a/b/releases/tag/v1.0.0');
  });
});

describe('updateChecks (doctor)', () => {
  it('warns about a newer release, is ok when current or ahead, and only warns when not reachable', async () => {
    const warn = [];
    const logger = { warn: (m) => warn.push(m) };
    const one = async (current, fetchFn) => (await updateChecks({ name: '@das-forge/core', current, fetchFn, logger }))[0];
    expect(await one('0.1.0', fetchJson(npmDoc('0.2.0')))).toMatchObject({ status: 'warn', message: expect.stringContaining('0.2.0') });
    expect(await one('0.2.0', fetchJson(npmDoc('0.2.0')))).toMatchObject({ status: 'ok' });
    expect(await one('0.3.0', fetchJson(npmDoc('0.2.0')))).toMatchObject({ status: 'ok', message: expect.stringContaining('development build') });
    expect(await one('0.1.0', async () => { throw new Error('offline'); })).toMatchObject({ status: 'warn', message: expect.stringContaining('not checked') });
    expect(warn.length).toBe(1);
  });
});

describe('app update …', () => {
  function run(argv, o) {
    const logs = [];
    const orig = [console.log, console.error];
    console.log = (...a) => logs.push(a.join(' '));
    console.error = (...a) => logs.push(a.join(' '));
    const cli = createCli({ name: 'app' });
    registerUpdateCommands(cli, o);
    return cli.run(argv).then((code) => ({ code, out: logs.join('\n') })).finally(() => { [console.log, console.error] = orig; });
  }
  const newer = { version: '0.1.0', cli: 'node bin/app.js', fetchFn: fetchJson(npmDoc('0.2.0')) };

  it('check: prints, exits 0; --fail turns "a newer release exists" into 3', async () => {
    const a = await run(['update', 'check'], newer);
    expect(a.code).toBe(0);
    expect(a.out).toContain('0.2.0');
    expect((await run(['update', 'check', '--fail'], newer)).code).toBe(3);
    expect((await run(['update', 'check', '--fail'], { ...newer, version: '0.2.0' })).code).toBe(0);
    expect(JSON.parse((await run(['update', 'check', '--json'], newer)).out)).toMatchObject({ status: 'available', latest: '0.2.0' });
  });
  it('check/plan: exit 1 when the source cannot be reached', async () => {
    const down = { ...newer, fetchFn: async () => { throw new Error('offline'); } };
    expect((await run(['update', 'check'], down)).code).toBe(1);
    expect((await run(['update', 'plan'], down)).code).toBe(1);
  });
  it('plan: prints the numbered commands', async () => {
    const r = await run(['update', 'plan'], newer);
    expect(r.code).toBe(0);
    expect(r.out).toContain('npm install @das-forge/core@0.2.0');
    expect(r.out).toContain('node bin/app.js backup run');
    expect((await run(['update', 'plan'], { ...newer, version: '0.2.0' })).out).toContain('nothing to update');
  });
});
