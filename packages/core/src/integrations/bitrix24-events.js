import { timingSafeEqual } from 'node:crypto';
import { isUnsafeKey } from '../util/unsafe-key.js';

/**
 * Receiver of Bitrix24 outgoing webhooks and application event handlers (D8).
 *
 * What Bitrix24 does (apidocs.bitrix24.com, "Outbound webhook", "Security in handlers"): it queues the event and sends one
 * `POST` with `application/x-www-form-urlencoded` to your public address (https, not a self-signed certificate, not localhost).
 * The fields: `event`, `event_handler_id`, `data[...]` (for CRM only the ID: `data[FIELDS][ID]`), `ts`, `auth[domain]`,
 * `auth[member_id]`, `auth[application_token]`. There are NO retries: when the handler is down or slow, the event is lost
 * (the way to not lose events are offline events, `event.offline.get`, which the app can poll with `createBitrix24`).
 *
 * What this does: answers 200 at once (the queue server slows down for slow handlers) and then calls `onEvent`; compares the
 * application token in constant time (403 when it is wrong, nothing is processed); keeps the token out of every message;
 * refuses everything but POST, bodies over 64 KB and nested keys that could pollute prototypes; drops a repeated event
 * (same event, time and data) for five minutes.
 *
 * @param {{
 *   tokens: string | string[] | ((memberId: string|undefined) => string | string[] | null | undefined),
 *   domains?: string[],
 *   onEvent: (e: {event: string, data: Record<string, any>, ts: number|null, domain: string|null, memberId: string|null, handlerId: string|null}) => unknown,
 *   onReject?: (why: string, info: {ip?: string, domain?: string|null}) => void,
 *   onError?: (err: unknown) => void,
 *   maxBodyBytes?: number, dedupeMs?: number, now?: () => number,
 * }} o
 */
export function createBitrix24EventReceiver(o) {
  if (typeof o?.onEvent !== 'function') throw new TypeError('createBitrix24EventReceiver: onEvent is required');
  if (o.tokens == null || o.tokens === '' || (Array.isArray(o.tokens) && !o.tokens.length)) throw new TypeError('createBitrix24EventReceiver: tokens is required (the application token from the webhook settings)');
  const maxBody = o.maxBodyBytes ?? 65_536;
  const dedupeMs = o.dedupeMs ?? 300_000;
  const now = o.now ?? Date.now;
  const domains = o.domains?.map((d) => d.toLowerCase()) ?? null;
  const seen = new Map();
  const reject = (why, info) => { try { o.onReject?.(why, info); } catch { /* the hook must not break the answer */ } };

  const tokensFor = (memberId) => {
    const t = typeof o.tokens === 'function' ? o.tokens(memberId) : o.tokens;
    return (Array.isArray(t) ? t : [t]).filter((x) => typeof x === 'string' && x.length > 0);
  };
  const same = (given, want) => { const a = Buffer.from(String(given ?? '')); const b = Buffer.from(want); return a.length === b.length && timingSafeEqual(a, b); };

  /** @param {import('node:http').IncomingMessage & {body?: any}} req @param {import('node:http').ServerResponse} res */
  async function handle(req, res) {
    const ip = req.socket?.remoteAddress;
    const send = (code, body) => { if (res.headersSent) return; res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
    if (req.method !== 'POST') { res.setHeader?.('allow', 'POST'); return send(405, { ok: false }); }
    let fields;
    try { fields = await readFields(req, maxBody); } catch (err) { reject(err.code ?? 'bad-body', { ip }); return send(err.code === 'too-large' ? 413 : 400, { ok: false }); }
    const auth = isObject(fields.auth) ? fields.auth : {};
    const memberId = typeof auth.member_id === 'string' ? auth.member_id : undefined;
    const domain = typeof auth.domain === 'string' ? auth.domain.toLowerCase() : null;
    const given = typeof auth.application_token === 'string' ? auth.application_token : '';
    // every candidate token is compared (no early exit on the first match), so the time does not tell which one was close
    let ok = false;
    for (const t of tokensFor(memberId)) if (same(given, t)) ok = true;
    if (!ok) { reject('bad-token', { ip, domain }); return send(403, { ok: false }); }
    if (domains && !(domain && domains.includes(domain))) { reject('bad-domain', { ip, domain }); return send(403, { ok: false }); }
    if (typeof fields.event !== 'string' || !/^[A-Za-z0-9_.]{1,100}$/.test(fields.event)) { reject('bad-event', { ip, domain }); return send(400, { ok: false }); }

    const ts = Number.isFinite(Number(fields.ts)) ? Number(fields.ts) : null;
    const data = isObject(fields.data) ? fields.data : {};
    const key = `${fields.event}|${ts ?? ''}|${JSON.stringify(data)}`;
    const t0 = now();
    for (const [k, at] of seen) if (t0 - at > dedupeMs) seen.delete(k);
    if (seen.has(key)) return send(200, { ok: true, duplicate: true });
    seen.set(key, t0);

    send(200, { ok: true }); // first the answer, then the work
    try {
      await o.onEvent({ event: fields.event, data, ts, domain, memberId: memberId ?? null, handlerId: typeof fields.event_handler_id === 'string' ? fields.event_handler_id : null });
    } catch (err) { try { o.onError?.(err); } catch { /* ignore */ } }
  }
  return { handle, middleware: (req, res, next) => handle(req, res).catch((e) => next?.(e)) };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `a[b][c]=1&a[b][d]=2` -> `{a: {b: {c: '1', d: '2'}}}`; `x[0]=1&x[1]=2` stays an object with keys "0", "1". Unsafe keys and deep nesting are refused. */
export function parseNestedForm(text) {
  const out = Object.create(null);
  for (const [name, value] of new URLSearchParams(text)) {
    const parts = name.match(/^([^[\]]+)((?:\[[^[\]]*\])*)$/);
    if (!parts) throw Object.assign(new Error('bad field name'), { code: 'bad-body' });
    const path = [parts[1], ...[...parts[2].matchAll(/\[([^[\]]*)\]/g)].map((m) => m[1])];
    if (path.length > 6 || path.some(isUnsafeKey)) throw Object.assign(new Error('unsafe field name'), { code: 'bad-body' });
    let cur = out;
    path.forEach((p, i) => {
      if (i === path.length - 1) cur[p] = value;
      else { if (!isObject(cur[p])) cur[p] = Object.create(null); cur = cur[p]; }
    });
  }
  return out;
}

/** The body parsed by the application (an object) is used as it is; otherwise the raw form is read with a size limit. */
async function readFields(req, limit) {
  if (isObject(req.body) && Object.keys(req.body).length) return req.body;
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('body too large'), { code: 'too-large' });
    chunks.push(c);
  }
  return parseNestedForm(Buffer.concat(chunks).toString('utf8'));
}
