import path from 'node:path';
import { createSqliteAdapter } from './sqlite-adapter.js';

/**
 * The database the config asks for (`database.driver`): the SQLite adapter, or the PostgreSQL driver of
 * `@das-forge/db-postgres`. SQLite stays synchronous (`db.get(...)`), PostgreSQL is asynchronous: wrap either with `asyncDb(db)`
 * to write code that works with both.
 *
 * @param {Record<string, any>} dbConfig - `config.database`
 * @param {object} [o]
 * @param {string} [o.rootDir=process.cwd()] - the SQLite file path is relative to this
 * @param {Record<string, any>} [o.env=process.env] - where `database.url` (`env:NAME`) is read from
 * @param {() => Promise<object>} [o.importDriver] - loads the PostgreSQL driver module (tests; default: `import('@das-forge/db-postgres')`)
 */
export async function createDatabase(dbConfig, { rootDir = process.cwd(), env = process.env, importDriver } = {}) {
  const driver = dbConfig?.driver ?? 'node:sqlite';
  if (driver === 'node:sqlite') {
    return createSqliteAdapter({
      file: path.resolve(rootDir, dbConfig?.file ?? 'data/app.db'),
      walMode: dbConfig?.walMode ?? true,
      normalizeValues: dbConfig?.normalizeValues ?? false,
    });
  }
  if (driver !== 'postgres' && driver !== 'mariadb') throw new Error(`database.driver "${driver}" is not supported`);
  const maria = driver === 'mariadb';
  const ref = String(dbConfig.url ?? '');
  const name = /^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(ref)?.[1];
  if (!name) throw new Error('database.url must be an env:NAME reference when database.driver is "postgres" or "mariadb"');
  const connectionString = env[name];
  if (!connectionString) throw new Error(`database.url: the environment variable ${name} is not set`);
  let mod;
  try {
    mod = await (importDriver ? importDriver() : import(maria ? '@das-forge/db-mariadb' : '@das-forge/db-postgres'));
  } catch (cause) {
    if (maria) throw new Error('database.driver "mariadb" needs the package @das-forge/db-mariadb (run "npm install @das-forge/db-mariadb mariadb"; the MariaDB server itself: https://mariadb.org/download/)', { cause });
    throw new Error('database.driver "postgres" needs the package @das-forge/db-postgres (run "npm install @das-forge/db-postgres pg"; the PostgreSQL server itself: https://www.postgresql.org/download/)', { cause });
  }
  if (maria) return mod.createMariadbDatabase({ connectionString, max: dbConfig.poolSize ?? 10, ssl: dbConfig.ssl ? { rejectUnauthorized: true } : undefined, queryTimeoutMs: dbConfig.statementTimeoutMs });
  return mod.createPostgresDatabase({
    connectionString,
    max: dbConfig.poolSize ?? 10,
    ssl: dbConfig.ssl ? { rejectUnauthorized: true } : undefined,
    statementTimeoutMs: dbConfig.statementTimeoutMs,
  });
}
