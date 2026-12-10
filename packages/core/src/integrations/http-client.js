import { backoffDelay } from '../util/backoff.js';

/**
 * Shared HTTP layer for the integrations (1С, Bitrix24, ...): built on the global `fetch`, no packages.
 *
 * - timeout per request; retries with exponential backoff + jitter for network errors, 429, 502, 503, 504 (GET always;
 *   other methods only when `retryUnsafe` is set, because a repeated POST can create a second record);
 * - `Retry-After` is honoured (seconds or a date), capped by `maxDelayMs`;
 * - plain http is refused except for loopback and for hosts listed in `allowHttpHosts` (an internal 1С server often has no TLS);
 * - secrets never appear in errors: the URL in a message is shown without credentials and without the query string.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const RETRY_STATUS = new Set([429, 502, 503, 504]);

export class IntegrationError extends Error {
  /** @param {string} code @param {string} message @param {Record<string, any>} [extra] */
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'IntegrationError';
    this.code = code;
    Object.assign(this, extra);
  }
}

/** URL without user:password and without query/hash, safe for messages and logs. */
export function safeUrl(raw) {
  try { const u = new URL(raw); return `${u.protocol}//${u.host}${u.pathname.replace(/\/rest\/(\d+)\/[^/]+/, '/rest/$1/***')}`; } catch { return '[bad url]'; }
}

export function assertBaseUrl(raw, { allowHttpHosts = [], what = 'integration' } = {}) {
  let u;
  try { u = new URL(raw); } catch { throw new IntegrationError('BAD_URL', `${what}: "${String(raw).slice(0, 60)}" is not a valid URL`); }
  if (u.protocol === 'http:' && !LOOPBACK.has(u.hostname) && !allowHttpHosts.includes(u.hostname)) {
    throw new IntegrationError('PLAIN_HTTP', `${what}: plain http to ${u.hostname} is refused; use https or list the host in allowHttpHosts (only for a trusted internal network)`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new IntegrationError('BAD_URL', `${what}: only http(s) is supported`);
  return u;
}

function retryAfterMs(h) {
  const v = h?.get?.('retry-after'); if (!v) return null;
  const s = Number(v); if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const t = Date.parse(v); return Number.isFinite(t) ? Math.max(0, t - Date.now()) : null;
}

/**
 * @param {{ timeoutMs?: number, retries?: number, baseDelayMs?: number, maxDelayMs?: number, retryUnsafe?: boolean,
 *   fetch?: typeof fetch, sleep?: (ms:number)=>Promise<void>, random?: ()=>number, what?: string }} [o]
 */
export function createHttpClient(o = {}) {
  const { timeoutMs = 30_000, retries = 3, baseDelayMs = 500, maxDelayMs = 30_000, retryUnsafe = false, what = 'http' } = o;
  const doFetch = o.fetch ?? globalThis.fetch;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = o.random ?? Math.random;

  /**
   * @param {string} method @param {string} url @param {{headers?: Record<string, string>, body?: string, retry?: boolean}} [opts]
   * @returns {Promise<{status:number, headers:Headers, text:string, json:any}>}
   */
  async function request(method, url, { headers = {}, body, retry } = {}) {
    const mayRetry = retry ?? (method === 'GET' || method === 'HEAD' || retryUnsafe);
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res;
      try {
        res = await doFetch(url, { method, headers, body, signal: ctl.signal });
        const text = await res.text();
        clearTimeout(timer);
        if (RETRY_STATUS.has(res.status) && mayRetry && attempt <= retries) {
          await sleep(Math.min(maxDelayMs, retryAfterMs(res.headers) ?? backoffDelay(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs, random })));
          continue;
        }
        let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
        return { status: res.status, headers: res.headers, text, json };
      } catch (e) {
        clearTimeout(timer);
        if (e instanceof IntegrationError) throw e;
        if (mayRetry && attempt <= retries) { await sleep(backoffDelay(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs, random })); continue; }
        const timedOut = e?.name === 'AbortError';
        throw new IntegrationError(timedOut ? 'TIMEOUT' : 'NETWORK', `${what}: ${timedOut ? `no answer within ${timeoutMs} ms` : `connection failed (${e?.cause?.code ?? e?.message ?? 'error'})`} - ${safeUrl(url)}`);
      }
    }
  }
  return { request };
}
