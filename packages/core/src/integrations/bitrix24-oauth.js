import { createHttpClient, assertBaseUrl, IntegrationError } from './http-client.js';
import { sealSecret, openSecret } from '../auth/secret-box.js';
import { asyncDb } from '../database/async.js';

/**
 * Bitrix24 OAuth 2.0 for a "local application" (cloud and box). Source: apidocs.bitrix24.com, settings/oauth (read 2026-12-01).
 *  - authorize: `https://<portal>/oauth/authorize/?client_id=..&response_type=code&redirect_uri=..&state=..` -> a one-time `code` (lives 30 s)
 *  - tokens:    GET `https://oauth.bitrix.info/oauth/token/` with grant_type=authorization_code|refresh_token, client_id, client_secret,
 *               code | refresh_token. Answer: access_token (1 hour), refresh_token (180 days; a new one with every refresh - keep it),
 *               expires_in, client_endpoint (the REST base of the portal), domain, member_id, scope, user_id.
 *  - REST calls: `<client_endpoint><method>.json` with the token in the `auth` parameter. HTTP 401 `expired_token` -> refresh and repeat once.
 * `client_secret` goes ONLY to the authorization server. NOT CHECKED on a live portal: the authorization server of an isolated box
 * (apidocs: "Application Authorization in Isolated Bitrix24 Box") - pass `oauthServer` for that case.
 */

const REFRESH_LIFETIME_MS = 180 * 24 * 3600 * 1000;
const EARLY_MS = 60_000; // refresh a minute before the access token ends

/** Tokens in memory: tests and one-shot scripts (nothing survives the process). */
export function createMemoryTokenStore() {
  const m = new Map();
  return { async load(id) { return m.get(id) ?? null; }, async save(id, tokens) { m.set(id, { ...tokens }); }, async remove(id) { m.delete(id); } };
}

/**
 * Tokens in the application database, sealed with AES-256-GCM (`encryptionKey`, at least 16 characters, `env:` in the config), bound to
 * the integration id: a row copied under another id does not open. Table `integration_tokens` is created on first use.
 * @param {{db: object, encryptionKey: string}} o
 */
export function createDbTokenStore({ db, encryptionKey }) {
  if (!encryptionKey || String(encryptionKey).length < 16) throw new IntegrationError('NO_KEY', 'bitrix24 oauth: the token encryption key must be at least 16 characters');
  const adb = asyncDb(db);
  let ready = null;
  const ensure = () => (ready ??= adb.exec('CREATE TABLE IF NOT EXISTS integration_tokens (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at BIGINT NOT NULL)'));
  return {
    async load(id) {
      await ensure();
      const row = await adb.get('SELECT payload FROM integration_tokens WHERE id = ?', [id]);
      if (!row) return null;
      return JSON.parse(openSecret(row.payload, encryptionKey, { id }));
    },
    async save(id, tokens) {
      await ensure();
      const payload = sealSecret(JSON.stringify(tokens), encryptionKey, { id });
      const upd = await adb.run('UPDATE integration_tokens SET payload = ?, updated_at = ? WHERE id = ?', [payload, Date.now(), id]);
      if (!upd.changes) await adb.run('INSERT INTO integration_tokens (id, payload, updated_at) VALUES (?, ?, ?)', [id, payload, Date.now()]);
    },
    async remove(id) { await ensure(); await adb.run('DELETE FROM integration_tokens WHERE id = ?', [id]); },
  };
}

/** The address a person opens once, in a browser, to let the application in (the answer carries `code`). */
export function bitrix24AuthorizeUrl({ portal, clientId, redirectUri, state }) {
  const u = assertBaseUrl(portal, { what: 'bitrix24 oauth' });
  const q = new URLSearchParams({ client_id: clientId, response_type: 'code' });
  if (redirectUri) q.set('redirect_uri', redirectUri);
  if (state) q.set('state', state);
  return `${u.origin}/oauth/authorize/?${q}`;
}

/**
 * @param {object} o
 * @param {string} o.id - integration id (the key in the token store)
 * @param {string} o.clientId
 * @param {string} o.clientSecret
 * @param {{load: Function, save: Function}} o.store
 * @param {string} [o.oauthServer] - default https://oauth.bitrix.info
 * @param {string[]} [o.allowHttpHosts]
 * @param {() => number} [o.now]
 * @param {{request: Function}} [o.http]
 */
export function createBitrix24OAuth({ id, clientId, clientSecret, store, oauthServer = 'https://oauth.bitrix.info', allowHttpHosts = [], now = Date.now, http } = /** @type {any} */ ({})) {
  if (!id || !clientId || !clientSecret || !store) throw new IntegrationError('BAD_CONFIG', 'bitrix24 oauth: id, clientId, clientSecret and store are required');
  const server = assertBaseUrl(oauthServer, { allowHttpHosts, what: 'bitrix24 oauth server' });
  const client = http ?? createHttpClient({ what: 'bitrix24 oauth', retries: 2 });
  let inflight = null;

  async function token(params) {
    const q = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params });
    const res = await client.request('GET', `${server.origin}/oauth/token/?${q}`);
    const j = res.json;
    if (res.status >= 400 || j?.error || !j?.access_token) {
      const code = j?.error ?? `HTTP_${res.status}`;
      // the answer is never put into the message with the request: it carries no secret, the request does
      throw new IntegrationError(String(code), `bitrix24 oauth: ${j?.error_description ?? `the authorization server answered ${res.status}`}${code === 'invalid_grant' ? ' (the refresh token is no longer valid: authorize the application again)' : ''}`, { status: res.status });
    }
    return j;
  }
  function pack(j, previous) {
    const t = now();
    return {
      accessToken: j.access_token,
      refreshToken: j.refresh_token ?? previous?.refreshToken,
      expiresAt: j.expires ? Number(j.expires) * 1000 : t + Number(j.expires_in ?? 3600) * 1000,
      refreshedAt: t,
      endpoint: String(j.client_endpoint ?? previous?.endpoint ?? '').replace(/\/?$/, '/'),
      domain: j.domain ?? previous?.domain,
      memberId: j.member_id ?? previous?.memberId,
      scope: j.scope ?? previous?.scope,
      userId: j.user_id ?? previous?.userId,
    };
  }

  /** Once, after a person allowed the application: the `code` from the redirect -> the first pair of tokens. */
  async function exchangeCode(code) {
    const t = pack(await token({ grant_type: 'authorization_code', code }));
    await store.save(id, t);
    return t;
  }
  /** Tokens obtained elsewhere (the application settings, a previous system): the refresh token is enough, the access one is renewed at once. */
  async function seed({ refreshToken, endpoint }) {
    const t = { accessToken: '', refreshToken, expiresAt: 0, refreshedAt: now(), endpoint: endpoint ? String(endpoint).replace(/\/?$/, '/') : '' };
    await store.save(id, t);
    return refresh();
  }
  /** One refresh at a time even when many calls find the token expired together. */
  function refresh() {
    inflight ??= (async () => {
      const cur = await store.load(id);
      if (!cur?.refreshToken) throw new IntegrationError('NOT_AUTHORIZED', `bitrix24 oauth "${id}": no tokens yet; authorize the application (app integrations oauth-url ${id}) and pass the code`);
      const t = pack(await token({ grant_type: 'refresh_token', refresh_token: cur.refreshToken }), cur);
      await store.save(id, t);
      return t;
    })().finally(() => { inflight = null; });
    return inflight;
  }
  /** What a REST call needs: the portal's REST base and a live access token. */
  async function access() {
    let t = await store.load(id);
    if (!t) throw new IntegrationError('NOT_AUTHORIZED', `bitrix24 oauth "${id}": no tokens yet; authorize the application (app integrations oauth-url ${id}) and pass the code`);
    if (!t.accessToken || t.expiresAt - EARLY_MS <= now()) t = await refresh();
    return { endpoint: t.endpoint, token: t.accessToken };
  }
  /** For the admin page and `doctor`: no secrets. */
  async function status() {
    const t = await store.load(id);
    if (!t) return { authorized: false };
    const refreshExpiresAt = (t.refreshedAt ?? 0) + REFRESH_LIFETIME_MS;
    return { authorized: true, domain: t.domain ?? null, scope: t.scope ?? null, accessExpiresAt: t.expiresAt, refreshExpiresAt, refreshDaysLeft: Math.floor((refreshExpiresAt - now()) / 86_400_000) };
  }
  return { exchangeCode, seed, refresh, access, status };
}
