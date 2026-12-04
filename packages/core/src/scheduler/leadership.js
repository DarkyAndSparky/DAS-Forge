import { acquireFileLock } from './file-lock.js';

/**
 * "Only one instance runs the periodic jobs" when several processes share one database (a web process, a separate
 * administration process, a standby). PostgreSQL: a session-level advisory lock on its own connection - the server
 * drops the lock the moment that connection dies, so a crashed leader is replaced without any clean-up. SQLite (one
 * host): a lock file that a dead process cannot keep. Standbys retry every `retryMs`.
 *
 * @param {object} o
 * @param {{dialect?: string, pool?: {connect: Function}}} [o.db] - the database; PostgreSQL gives a pool
 * @param {string} [o.name] - what is being led (the lock key); every instance of one application uses the same name
 * @param {string|null} [o.lockFile] - file lock for the non-PostgreSQL case
 * @param {number} [o.retryMs]
 * @param {() => void} [o.onGain] - this instance became the leader
 * @param {() => void} [o.onLose] - it stopped being the leader (connection lost)
 * @param {(m: string) => void} [o.log]
 */
export function createLeadership({ db, name = 'das-forge-scheduler', lockFile = null, retryMs = 10_000, onGain = () => {}, onLose = () => {}, log = () => {} } = {}) {
  const postgres = db?.dialect === 'postgres' && typeof db.pool?.connect === 'function';
  let leader = false;
  let client = null;
  let release = null;
  let timer = null;
  let stopped = true;

  const lose = (why) => {
    if (!leader) return;
    leader = false;
    log(`leadership lost: ${why}`);
    try { onLose(); } catch (e) { log(`onLose failed: ${e.message}`); }
  };
  const gain = () => {
    leader = true;
    log('leadership gained');
    try { onGain(); } catch (e) { log(`onGain failed: ${e.message}`); }
  };

  async function tryPostgres() {
    let c;
    try {
      c = await db.pool.connect();
      const r = await c.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [name]);
      if (!r.rows?.[0]?.ok) { c.release?.(); return; }
    } catch (e) { log(`leadership check failed: ${e.message}`); try { c?.release?.(true); } catch { /* gone */ } return; }
    client = c;
    c.on?.('error', (e) => { client = null; lose(e.message); });
    c.on?.('end', () => { client = null; lose('connection closed'); });
    gain();
  }

  function tryFile() {
    if (!lockFile) { gain(); return; } // nothing to coordinate with: the only instance leads
    const r = acquireFileLock(lockFile, { staleMs: Infinity, takeOverSelf: true });
    if (!r) return;
    release = r;
    gain();
  }

  async function tick() {
    if (stopped || leader) return;
    if (postgres) await tryPostgres(); else tryFile();
    if (!stopped && !leader) timer = setTimeout(tick, retryMs).unref?.() ?? timer;
  }

  return {
    isLeader: () => leader,
    /** Starts trying; resolves after the first attempt, so the caller knows whether it leads right away. */
    async start() { stopped = false; await tick(); return leader; },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      const was = leader;
      leader = false;
      if (client) { try { await client.query('SELECT pg_advisory_unlock_all()'); } catch { /* closing anyway */ } try { client.release?.(); } catch { /* gone */ } client = null; }
      if (release) { release(); release = null; }
      if (was) try { onLose(); } catch { /* stopping */ }
    },
  };
}
