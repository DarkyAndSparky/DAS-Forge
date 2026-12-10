import { timingSafeEqual, createHash } from 'node:crypto';

/**
 * Zabbix endpoint (`/zabbix`): the same gauges Prometheus reads, as one flat JSON document that a Zabbix "HTTP agent" item
 * fetches once, and dependent items pick apart with JSONPath (`$.items.mail_queue_pending`). It needs no extra package.
 * Closed like `/metrics`: 404 unless the request comes from an allowed address or carries the bearer token.
 *
 *   GET /zabbix                    -> {schema, generatedAt, version, uptimeSeconds, items: {name: number|null}}
 *   GET /zabbix?discovery=<name>   -> {data: [{"{#KEY}": "..."}]}   (low-level discovery for lists such as queues)
 */
const SAFE_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const sha = (s) => createHash('sha256').update(String(s)).digest();
const sameToken = (a, b) => timingSafeEqual(sha(a), sha(b));

/** @param {{version?: string|null, now?: () => number}} [o] */
export function createZabbixEndpoint({ version = null, now = () => Date.now() } = {}) {
  const gauges = new Map();
  const discoveries = new Map();
  const startedAt = now();

  /** Same shape as `createPrometheusMetrics().addGauge`, so `registerCoreGauges` can fill both. */
  function addGauge({ name, collect }) {
    if (!SAFE_NAME.test(name)) throw new TypeError(`bad item name: ${name}`);
    gauges.set(name, collect);
  }

  /**
   * A list for Zabbix low-level discovery. `collect` returns an array of strings (or of objects with a `key`).
   * @param {string} name
   * @param {() => Array<string|{key: string}>|Promise<Array<string|{key: string}>>} collect
   */
  function addDiscovery(name, collect) {
    if (!SAFE_NAME.test(name)) throw new TypeError(`bad discovery name: ${name}`);
    discoveries.set(name, collect);
  }

  /** Every item, read now. A failing source gives `null` (Zabbix shows "no data") instead of breaking the document. */
  async function snapshot() {
    const items = {};
    for (const [name, collect] of gauges) {
      try {
        const v = await collect();
        items[name] = typeof v === 'number' && Number.isFinite(v) ? v : null;
      } catch { items[name] = null; }
    }
    return items;
  }

  /**
   * @param {object} [o]
   * @param {string} [o.token] - bearer token; with none set only `allowIps` can read
   * @param {string[]} [o.allowIps] - addresses allowed without a token (default: this machine)
   */
  function handler({ token, allowIps = LOOPBACK } = {}) {
    const allowed = new Set(allowIps);
    return async (req, res) => {
      const auth = String(req.headers?.authorization ?? '');
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const okToken = Boolean(token) && bearer !== '' && sameToken(bearer, token);
      const okIp = allowed.has(req.socket?.remoteAddress ?? req.ip);
      if (!okToken && !okIp) return res.status(404).end();
      res.set('Cache-Control', 'no-store');
      try {
        const wanted = req.query?.discovery;
        if (wanted !== undefined) {
          const collect = discoveries.get(String(wanted));
          if (!collect) return res.status(404).json({ error: 'unknown discovery' });
          const list = await collect();
          return res.status(200).json({ data: list.map((k) => ({ '{#KEY}': typeof k === 'string' ? k : k.key })) });
        }
        return res.status(200).json({
          schema: 1,
          generatedAt: new Date(now()).toISOString(),
          version,
          uptimeSeconds: Math.round((now() - startedAt) / 1000),
          items: await snapshot(),
        });
      } catch {
        return res.status(500).end();
      }
    };
  }

  return { addGauge, addDiscovery, snapshot, handler };
}

/** One `addGauge` that feeds several targets (Prometheus and Zabbix): `registerCoreGauges(combineGauges(prom, zbx), …)`. */
export function combineGauges(...targets) {
  const live = targets.filter(Boolean);
  return { addGauge: (g) => { for (const t of live) t.addGauge(g); } };
}
