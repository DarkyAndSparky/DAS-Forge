#!/usr/bin/env node
/**
 * Runs the tests in a clean Linux container, from any shell (PowerShell, cmd, bash):
 *
 *   npm run docker:test              all tests (npm test)
 *   npm run docker:test -- --core    only the core package (npm run test:core)
 *   npm run docker:test -- --image node:current-bookworm-slim
 *   npm run docker:test -- --postgres   the db-postgres tests against a throwaway PostgreSQL container
 *   npm run docker:test -- --mariadb    the db-mariadb tests (including the live ones) against a throwaway MariaDB container
 *
 * The working tree is mounted read-only and copied into the container without node_modules, so native
 * packages (argon2, sharp) are built again for Linux and the Windows ones stay untouched.
 * The command line is built by `buildDockerArgs`, which the test checks; nothing here needs a shell.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_IMAGE = 'node:26-bookworm-slim';

export const PG_IMAGE = 'postgres:17-alpine';
export const PG_NAME = 'das-forge-test-pg';
export const PG_NET = 'das-forge-test-net';
export const MARIA_IMAGE = 'mariadb:11';
export const MARIA_NAME = 'das-forge-test-maria';
export const MARIA_URL = `mariadb://root:dastest@${MARIA_NAME}:3306/dastest`;
export const PG_URL = `postgres://postgres:dastest@${PG_NAME}:5432/dastest`;

/** The container script: copy the tree without node_modules, install, run the tests. */
export function containerScript({ core = false, postgres = false, mariadb = false } = {}) {
  return [
    'mkdir /app',
    'tar --exclude=node_modules -C /src -cf - . | tar -C /app -xf -',
    'cd /app',
    'npm install',
    ...(mariadb ? ['npm install mariadb --no-save', 'npm test --workspace @das-forge/db-mariadb'] : postgres ? ['npm install pg --no-save', 'npm test --workspace @das-forge/db-postgres'] : [core ? 'npm run test:core' : 'npm test']),
  ].join(' && ');
}

/** Docker calls for the PostgreSQL run, in order (each is the arguments after `docker`). */
export function buildPostgresPlan({ cwd, image = DEFAULT_IMAGE, pgImage = PG_IMAGE, tty = false } = {}) {
  if (!cwd) throw new TypeError('buildPostgresPlan: cwd is required');
  return {
    network: ['network', 'create', PG_NET],
    start: ['run', '-d', '--rm', '--name', PG_NAME, '--network', PG_NET, '-e', 'POSTGRES_PASSWORD=dastest', '-e', 'POSTGRES_DB=dastest', pgImage],
    ready: ['exec', PG_NAME, 'pg_isready', '-U', 'postgres', '-d', 'dastest'],
    test: ['run', '--rm', ...(tty ? ['-it'] : []), '--network', PG_NET, '-e', `DAS_TEST_POSTGRES_URL=${PG_URL}`, '-v', `${cwd}:/src:ro`, image, 'bash', '-c', containerScript({ postgres: true })],
    stop: ['rm', '-f', PG_NAME],
    dropNetwork: ['network', 'rm', PG_NET],
  };
}

/** The same for MariaDB: a throwaway server next to the test container (the live test runs because DAS_TEST_MARIADB_URL is set). */
export function buildMariadbPlan({ cwd, image = DEFAULT_IMAGE, mariaImage = MARIA_IMAGE, tty = false } = {}) {
  if (!cwd) throw new TypeError('buildMariadbPlan: cwd is required');
  return {
    network: ['network', 'create', PG_NET],
    start: ['run', '-d', '--rm', '--name', MARIA_NAME, '--network', PG_NET, '-e', 'MARIADB_ROOT_PASSWORD=dastest', '-e', 'MARIADB_DATABASE=dastest', mariaImage],
    ready: ['exec', MARIA_NAME, 'mariadb-admin', 'ping', '-h', '127.0.0.1', '-uroot', '-pdastest'],
    test: ['run', '--rm', ...(tty ? ['-it'] : []), '--network', PG_NET, '-e', `DAS_TEST_MARIADB_URL=${MARIA_URL}`, '-v', `${cwd}:/src:ro`, image, 'bash', '-c', containerScript({ mariadb: true })],
    stop: ['rm', '-f', MARIA_NAME],
    dropNetwork: ['network', 'rm', PG_NET],
  };
}

/** `docker pull` arguments; a failed pull (a flaky network: "TLS handshake timeout") is retried by the caller. */
export function buildPullArgs(image) {
  if (!image) throw new TypeError('buildPullArgs: image is required');
  return ['pull', image];
}

/** `docker run …` arguments (without the leading `docker`). */
export function buildDockerArgs({ cwd, image = DEFAULT_IMAGE, core = false, tty = false } = {}) {
  if (!cwd) throw new TypeError('buildDockerArgs: cwd is required');
  return ['run', '--rm', ...(tty ? ['-it'] : []), '-v', `${cwd}:/src:ro`, image, 'bash', '-c', containerScript({ core })];
}

export function parseArgs(argv) {
  const out = { core: false, postgres: false, mariadb: false, image: DEFAULT_IMAGE };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--core') out.core = true;
    else if (argv[i] === '--postgres') out.postgres = true;
    else if (argv[i] === '--mariadb') out.mariadb = true;
    else if (argv[i] === '--image' && argv[i + 1]) out.image = argv[++i];
    else throw new Error(`unknown argument "${argv[i]}" (use --core, --postgres, --mariadb, --image <name>)`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const tty = Boolean(process.stdin.isTTY);
  const docker = (args, stdio = 'inherit') => spawnSync('docker', args, { stdio });
  const fail = (r) => {
    console.error(r.error.code === 'ENOENT' ? 'docker was not found: install Docker Desktop and start it.' : r.error.message);
    process.exit(1);
  };
  // fetch the images first, with retries: the one-shot `docker run` gives up at the first network hiccup
  const ensureImage = (image) => {
    if (docker(['image', 'inspect', image], 'ignore').status === 0) return true;
    for (let i = 1; i <= 4; i++) {
      console.log(`pulling ${image} (attempt ${i} of 4)`);
      const r = docker(buildPullArgs(image));
      if (r.error) fail(r);
      if (r.status === 0) return true;
      spawnSync(process.execPath, ['-e', `setTimeout(()=>{},${5000 * i})`]);
    }
    console.error(`could not download ${image}: check the internet connection / VPN and that Docker Desktop is signed in.`);
    return false;
  };
  if (!ensureImage(opts.image) || (opts.postgres && !ensureImage(PG_IMAGE)) || (opts.mariadb && !ensureImage(MARIA_IMAGE))) process.exit(1);
  if (!opts.postgres && !opts.mariadb) {
    const r = docker(buildDockerArgs({ cwd: root, ...opts, tty }));
    if (r.error) fail(r);
    process.exit(r.status ?? 1);
  }
  const plan = (opts.mariadb ? buildMariadbPlan : buildPostgresPlan)({ cwd: root, image: opts.image, tty });
  docker(plan.stop, 'ignore'); docker(plan.dropNetwork, 'ignore'); // leftovers of an interrupted run
  let code = 1;
  try {
    let r = docker(plan.network); if (r.error) fail(r);
    if (r.status !== 0) process.exit(1);
    r = docker(plan.start); if (r.status !== 0) process.exit(1);
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      ready = docker(plan.ready, 'ignore').status === 0;
      if (!ready) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},1000)']);
    }
    if (!ready) console.error('The database did not become ready in 60 seconds.');
    else if (opts.mariadb) { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},2000)']); code = docker(plan.test).status ?? 1; } else code = docker(plan.test).status ?? 1;
  } finally {
    docker(plan.stop, 'ignore'); docker(plan.dropNetwork, 'ignore');
  }
  process.exit(code);
}
