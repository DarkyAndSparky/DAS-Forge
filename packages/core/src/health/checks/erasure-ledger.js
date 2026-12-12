import { accessSync, constants, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Doctor check for the erasure ledger (audit A2.4): the file must be writable, and it must not sit inside a
 * folder that backups are restored into - a restore would bring back an old ledger together with the old database.
 * @param {object} o
 * @param {string|null|undefined} o.ledgerFile - the ledger file (null when the database is in memory)
 * @param {string[]} [o.backupDirs] - folders that hold the backups
 */
export function erasureLedgerChecks({ ledgerFile, backupDirs = [] }) {
  if (!ledgerFile) return [{ name: 'Erasure ledger', status: 'ok', message: 'not used (in-memory database)' }];
  const dir = path.dirname(path.resolve(ledgerFile));
  try {
    accessSync(existsSync(ledgerFile) ? ledgerFile : dir, constants.W_OK);
  } catch {
    return [{ name: 'Erasure ledger', status: 'fail', message: `the erasure ledger is not writable: ${ledgerFile} - an erase would stay partial` }];
  }
  const root = path.resolve(ledgerFile);
  const inside = backupDirs.find((b) => { const rel = path.relative(path.resolve(b), root); return rel && !rel.startsWith('..') && !path.isAbsolute(rel); });
  if (inside) return [{ name: 'Erasure ledger', status: 'warn', message: `the erasure ledger lies inside a backup folder (${inside}): a restore would bring back an old ledger - keep it outside` }];
  return [{ name: 'Erasure ledger', status: 'ok', message: 'writable, outside the backup folders' }];
}
