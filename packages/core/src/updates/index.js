/**
 * Is there a newer release of the core (or of an application) and how to move to it.
 *
 * `checkForUpdate` asks the npm registry (`/<package>/latest`) or the GitHub Releases of a repository (`/releases/latest`),
 * compares with `semver` (no hand-written version comparison) and answers: current, available, ahead (a newer build than the
 * published one, normal for development builds) or unknown (the source was not reachable; the reason is in `error`).
 * It only READS: nothing is installed by itself. An update that replaced code on its own would be the first thing an attacker
 * who takes over the registry account would use; here the person runs the commands of `updatePlan` after reading the CHANGELOG.
 *
 * `updatePlan` turns the answer into the ordered commands: read the changes, make a backup, install, migrate, check, restart,
 * and how to go back. `updateChecks` is the same answer in the shape of a `doctor` check.
 */
import { trimTrailingSlashes } from '../util/trim-slashes.js';
import semver from 'semver';
import { safeFetch } from '../http/safe-fetch.js';
import { assertOutboundUrl } from '../http/outbound.js';
import { fetchErrorText } from '../health/checks/dependencies.js';

const NPM = 'https://registry.npmjs.org';
const GITHUB_API = 'https://api.github.com';

/**
 * @typedef {{type: 'npm', registry?: string} | {type: 'github', repo: string, api?: string}} UpdateSource
 * @typedef {{name: string, current: string, latest: string|null, status: 'current'|'available'|'ahead'|'unknown', kind: 'major'|'minor'|'patch'|null, url: string|null, source: string, error?: string}} UpdateResult
 */

/** The page with the release notes of `version`, for people (not fetched). */
export function releaseNotesUrl({ name, version, source }) {
  if (source?.type === 'github') return `https://github.com/${source.repo}/releases/tag/v${version}`;
  return `https://www.npmjs.com/package/${name}/v/${version}`;
}

/** major | minor | patch (a prerelease step counts as the release it leads to). */
function kindOf(from, to) {
  const map = { major: 'major', premajor: 'major', minor: 'minor', preminor: 'minor', patch: 'patch', prepatch: 'patch', prerelease: 'patch' };
  return /** @type {'major'|'minor'|'patch'} */ (map[semver.diff(from, to) ?? 'patch'] ?? 'patch');
}

function cleanVersion(raw) {
  const v = String(raw ?? '').trim().replace(/^v/, '');
  return semver.valid(v);
}

/**
 * @param {object} o
 * @param {string} o.name - package name (`@das-forge/core`) or the application's own name
 * @param {string} o.current - the installed version
 * @param {UpdateSource} [o.source] - default: the npm registry
 * @param {boolean} [o.includePrerelease=false] - offer a prerelease as "latest" (the default offers only stable releases)
 * @param {Function} [o.fetchFn] - default `safeFetch` (the address the connection really goes to is checked)
 * @param {number} [o.timeoutMs=10000]
 * @returns {Promise<UpdateResult>}
 */
export async function checkForUpdate({ name, current, source = { type: 'npm' }, includePrerelease = false, fetchFn = safeFetch, timeoutMs = 10_000 } = /** @type {any} */ ({})) {
  const cur = cleanVersion(current);
  /** @type {UpdateResult} */
  const base = { name, current: cur ?? String(current ?? ''), latest: null, status: 'unknown', kind: null, url: null, source: source.type };
  if (!name || !cur) return { ...base, error: 'the installed version is not a valid semver' };
  try {
    let latest;
    if (source.type === 'github') {
      if (!/^[\w.-]+\/[\w.-]+$/.test(source.repo ?? '')) throw new Error('github source needs repo as "owner/name"');
      const api = source.api ?? GITHUB_API;
      assertOutboundUrl(api, { label: 'update source', protocols: ['https:', 'http:'] });
      const res = await fetchFn(`${api}/repos/${source.repo}/releases/latest`, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/vnd.github+json', 'user-agent': 'das-forge-update-check' } });
      if (res.status === 404) throw new Error('no published release yet (or the repository is private)');
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      latest = cleanVersion((await res.json())?.tag_name);
    } else {
      const registry = trimTrailingSlashes(source.registry ?? NPM);
      assertOutboundUrl(registry, { label: 'registry', protocols: ['https:', 'http:'] });
      const res = await fetchFn(`${registry}/${name.replaceAll('/', '%2F')}`, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/vnd.npm.install-v1+json, application/json' } });
      if (res.status === 404) throw new Error('the package is not published yet');
      if (!res.ok) throw new Error(`the registry answered ${res.status}`);
      const doc = await res.json();
      const tags = doc?.['dist-tags'] ?? {};
      latest = cleanVersion(tags.latest);
      if (includePrerelease) {
        const all = Object.keys(doc?.versions ?? {}).filter((v) => semver.valid(v)).sort(semver.rcompare);
        if (all[0] && (!latest || semver.gt(all[0], latest))) latest = all[0];
      }
    }
    if (!latest) throw new Error('the source did not state a valid version');
    const url = releaseNotesUrl({ name, version: latest, source });
    if (semver.gt(latest, cur)) return { ...base, latest, status: 'available', kind: kindOf(cur, latest), url };
    return { ...base, latest, status: semver.eq(latest, cur) ? 'current' : 'ahead', url };
  } catch (err) {
    return { ...base, error: fetchErrorText(err) };
  }
}

/**
 * The commands to move to `result.latest`, in order, with how to go back. Nothing here is executed.
 * @param {UpdateResult} result
 * @param {object} [o]
 * @param {string} [o.cli='npm run cli --'] - how the application's command line is started (`node bin/app.js` for the workshop)
 * @param {'ru'|'en'} [o.lang='ru']
 * @returns {{title: string, command: string|null, note?: string}[]}
 */
export function updatePlan(result, { cli = 'npm run cli --', lang = 'ru' } = {}) {
  if (result.status !== 'available' || !result.latest) return [];
  const t = lang === 'en' ? EN : RU;
  const major = result.kind === 'major';
  return [
    { title: t.read, command: null, note: `${result.url ?? ''}${major ? ` ${t.majorNote}` : ''}`.trim() },
    { title: t.backup, command: `${cli} backup run`, note: t.backupNote },
    { title: t.install, command: `npm install ${result.name}@${result.latest}`, note: t.installNote },
    { title: t.migrate, command: `${cli} migrate` },
    { title: t.doctor, command: `${cli} doctor`, note: t.doctorNote },
    { title: t.restart, command: `${cli} supervisor restart`, note: t.restartNote },
    { title: t.rollback, command: `npm install ${result.name}@${result.current}`, note: t.rollbackNote },
  ];
}

const RU = {
  read: 'Прочитать, что изменилось', majorNote: 'Это крупная версия: в списке изменений ищите «ломающие».',
  backup: 'Сделать резервную копию', backupNote: 'Перед любым обновлением; копию можно проверить командой backup verify.',
  install: 'Поставить новую версию', installNote: 'Меняет package.json и package-lock.json: закоммитьте их вместе с результатом проверок.',
  migrate: 'Применить миграции базы',
  doctor: 'Проверить установку', doctorNote: 'Код выхода 3 — есть замечания: до перезапуска их надо разобрать.',
  restart: 'Перезапустить приложение', restartNote: 'Если приложение запущено не под надсмотрщиком — перезапустите службу как обычно.',
  rollback: 'Если что-то не так: вернуться', rollbackNote: 'Поставить прежнюю версию и восстановить копию (backup restore, только при остановленном приложении), если миграции уже применены.',
};
const EN = {
  read: 'Read what changed', majorNote: 'This is a major version: look for "breaking" in the change list.',
  backup: 'Make a backup', backupNote: 'Before any update; the copy can be checked with backup verify.',
  install: 'Install the new version', installNote: 'Changes package.json and package-lock.json: commit them together with the check results.',
  migrate: 'Apply the database migrations',
  doctor: 'Check the installation', doctorNote: 'Exit code 3 means findings: resolve them before the restart.',
  restart: 'Restart the application', restartNote: 'If the application does not run under the supervisor, restart the service as usual.',
  rollback: 'If something is wrong: go back', rollbackNote: 'Install the previous version and restore the backup (backup restore, only while the application is stopped) if the migrations were already applied.',
};

/**
 * The answer as `doctor` checks: warning when a newer release exists, ok otherwise, "not checked" without a network.
 * @param {{name: string, current: string, source?: UpdateSource, includePrerelease?: boolean, fetchFn?: Function, timeoutMs?: number, logger?: any}} o - the options of `checkForUpdate`, plus `logger`
 */
export async function updateChecks({ logger = null, ...options }) {
  const label = `Updates: ${options.name ?? 'package'}`;
  const r = await checkForUpdate(options);
  if (r.status === 'unknown') {
    logger?.warn?.(`update check failed: ${r.error}`);
    return [{ name: label, status: 'warn', message: `not checked: ${r.error}` }];
  }
  if (r.status === 'available') {
    return [{ name: label, status: 'warn', message: `${r.current} is behind ${r.latest} (${r.kind}); see ${r.url}. Plan: "update plan"` }];
  }
  return [{ name: label, status: 'ok', message: r.status === 'ahead' ? `${r.current} is newer than the published ${r.latest} (a development build)` : `${r.current} is the latest release` }];
}
