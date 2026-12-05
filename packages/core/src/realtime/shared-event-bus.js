import { randomUUID } from 'node:crypto';
import { createEventBus } from './event-bus.js';

const PG_CHANNEL = 'das_events';
const MAX_PAYLOAD = 7500; // PostgreSQL refuses a NOTIFY payload of 8000 bytes or more

/**
 * The event bus for several processes on one PostgreSQL database: `publish` reaches the subscribers of THIS process at once
 * and, through NOTIFY, the subscribers of every other process (a separate administration process sees what the web
 * process publishes). Without PostgreSQL it is the plain in-process bus. Same interface as `createEventBus`, plus `start()`
 * and `stop()` (the listening connection).
 *
 * A message over ~7.5 KB is not sent to the other processes (NOTIFY limit) and `log` says so: publish a small event
 * ("record 5 changed") and let the receiver read the details.
 *
 * @param {object} [o]
 * @param {{dialect?: string, pool?: {connect: Function, query: Function}}} [o.db]
 * @param {(m: string) => void} [o.log]
 * @param {number} [o.retryMs] - pause before listening again after the connection broke
 */
export function createSharedEventBus({ db, log = () => {}, retryMs = 5000 } = {}) {
  const local = createEventBus();
  const origin = randomUUID();
  const postgres = db?.dialect === 'postgres' && typeof db.pool?.connect === 'function';
  let client = null;
  let stopped = true;
  let timer = null;

  function publish(channel, event) {
    const n = local.publish(channel, event);
    if (postgres) {
      const payload = JSON.stringify({ o: origin, c: channel, e: event });
      if (Buffer.byteLength(payload) > MAX_PAYLOAD) log(`event on "${channel}" is too big for other processes (${Buffer.byteLength(payload)} bytes)`);
      else db.pool.query('SELECT pg_notify($1, $2)', [PG_CHANNEL, payload]).catch((e) => log(`notify failed: ${e.message}`));
    }
    return n;
  }

  function onNotification(msg) {
    if (msg?.channel !== PG_CHANNEL) return;
    let m;
    try { m = JSON.parse(msg.payload); } catch { return; }
    if (!m || m.o === origin || typeof m.c !== 'string') return;
    local.publish(m.c, m.e);
  }

  async function listen() {
    if (stopped) return;
    try {
      const c = await db.pool.connect();
      c.on('notification', onNotification);
      const again = () => { if (client === c) { client = null; if (!stopped) timer = setTimeout(listen, retryMs); } };
      c.on('error', (e) => { log(`listen connection: ${e.message}`); again(); });
      c.on('end', again);
      await c.query(`LISTEN ${PG_CHANNEL}`);
      client = c;
    } catch (e) { log(`listen failed: ${e.message}`); if (!stopped) timer = setTimeout(listen, retryMs); }
  }

  return {
    subscribe: local.subscribe,
    unsubscribe: local.unsubscribe,
    subscriberCount: local.subscriberCount,
    publish,
    /** Starts listening for the other processes' events (no-op without PostgreSQL). */
    async start() { stopped = false; if (postgres) await listen(); },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      const c = client; client = null;
      if (c) { try { await c.query(`UNLISTEN ${PG_CHANNEL}`); } catch { /* closing */ } try { c.release?.(); } catch { /* gone */ } }
    },
  };
}
