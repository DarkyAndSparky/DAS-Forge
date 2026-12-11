import { checkHealthAsync } from './check.js';

/**
 * Probes for Docker, Kubernetes and load balancers (the names of the Kubernetes convention):
 *
 *   `GET /livez`   - "the process is alive and the event loop answers": always 200 `{status:'alive'}`. A failing liveness probe makes the orchestrator
 *                    RESTART the process, so it checks nothing outside the process (not the database) and stays 200 while the process drains on shutdown.
 *   `GET /readyz`  - "send me traffic": 200 `{status:'ready'}`, or 503 when the process is shutting down (`{status:'shutting_down'}`, with `Retry-After`),
 *                    the database does not answer within `timeoutMs` (`{status:'not_ready'}`), or one of the extra `checks` fails.
 *
 * Only the status is reported (no version, no details): the probes are public. `/health` (see `healthHandler`) stays as it was.
 *
 * @param {import('express').Express} app
 * @param {object} [opts]
 * @param {Record<string, any>} [opts.db] - sync or async database; omit for an application without one
 * @param {() => boolean} [opts.isShuttingDown] - `registerGracefulShutdown().isShuttingDown`
 * @param {Array<() => (boolean | Promise<boolean>)>} [opts.checks] - more readiness conditions (a queue connected, a cache warmed); a throw counts as false
 * @param {number} [opts.timeoutMs=2000] - how long the database may take
 * @param {string} [opts.livePath='/livez']
 * @param {string} [opts.readyPath='/readyz']
 */
export function mountProbes(app, { db, isShuttingDown, checks = [], timeoutMs = 2000, livePath = '/livez', readyPath = '/readyz' } = {}) {
  app.get(livePath, (_req, res) => { res.status(200).json({ status: 'alive' }); });
  app.get(readyPath, async (_req, res) => {
    if (isShuttingDown?.()) { res.set('Retry-After', '5'); return res.status(503).json({ status: 'shutting_down' }); }
    try {
      const timer = { id: /** @type {any} */ (null) };
      const slow = new Promise((resolve) => { timer.id = setTimeout(() => resolve(false), timeoutMs); timer.id.unref?.(); });
      const dbOk = db ? Promise.race([checkHealthAsync(db).then((r) => r.database === 'ok'), slow]) : Promise.resolve(true);
      const extra = Promise.all(checks.map(async (c) => { try { return Boolean(await c()); } catch { return false; } }));
      const [d, e] = await Promise.all([dbOk, extra]);
      clearTimeout(timer.id);
      if (d && e.every(Boolean)) return res.status(200).json({ status: 'ready' });
    } catch { /* falls through: not ready */ }
    return res.status(503).json({ status: 'not_ready' });
  });
}
