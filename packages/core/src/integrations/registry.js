import { resolveEnvRef } from '../logs/sinks.js';
import { createOnecOData } from './onec-odata.js';
import { createOnecHttp } from './onec-http.js';
import { createBitrix24 } from './bitrix24.js';
import { createBitrix24OAuth, createDbTokenStore, bitrix24AuthorizeUrl } from './bitrix24-oauth.js';
import { IntegrationError } from './http-client.js';
import { integrationHost } from '../security/allowlist.js';

/**
 * Builds clients from `config.integrations.targets`. Clients are created on first use (a missing env variable breaks only
 * that integration, not the start of the app). `describe()` never contains a secret.
 *
 * @param {Record<string, any>} config
 * @param {{env?: Record<string, string|undefined>, factories?: Record<string, Function>, allowed?: {integrations?: Array<{id: string, type: string, host: string}>}|null, db?: object|null, tokenStore?: {load: Function, save: Function}|null}} [o]
 *   `factories` lets tests inject clients; `allowed` (the verified allow-list manifest) pins every integration to its approved type and host
 */
export function buildIntegrations(config, { env = process.env, factories = {}, allowed = null, db = null, tokenStore = null } = {}) {
  const targets = config.integrations?.targets ?? [];
  const cache = new Map();
  const make = {
    'onec-odata': (t) => createOnecOData({ baseUrl: t.url, user: t.user, password: resolveEnvRef(t.password, env), allowHttpHosts: t.allowHttpHosts, timeoutMs: t.timeoutMs, pageSize: t.pageSize }),
    'onec-http': (t) => createOnecHttp({ baseUrl: t.url, user: t.user, password: resolveEnvRef(t.password, env), allowHttpHosts: t.allowHttpHosts, timeoutMs: t.timeoutMs }),
    'bitrix24-webhook': (t) => createBitrix24({ webhookUrl: resolveEnvRef(t.url, env), allowHttpHosts: t.allowHttpHosts, bucket: t.bucket }),
    'bitrix24-oauth': (t) => createBitrix24({ oauth: oauthOf(t), allowHttpHosts: t.allowHttpHosts, bucket: t.bucket }),
    ...factories,
  };
  const sessions = new Map();
  /** The OAuth session of an integration (one per id): its tokens are kept sealed in the database. */
  function oauthOf(t) {
    if (!sessions.has(t.id)) {
      const store = tokenStore ?? (db ? createDbTokenStore({ db, encryptionKey: resolveEnvRef(t.tokenKey, env) }) : null);
      if (!store) throw new IntegrationError('NO_STORE', `integration "${t.id}": OAuth keeps its tokens in the database, but no database was given`);
      sessions.set(t.id, createBitrix24OAuth({ id: t.id, clientId: t.clientId, clientSecret: resolveEnvRef(t.clientSecret, env), store, oauthServer: t.oauthServer, allowHttpHosts: t.allowHttpHosts }));
    }
    return sessions.get(t.id);
  }
  /** For the CLI and the admin page: authorize (address to open, code exchange), status. */
  const oauth = {
    session(id) { const t = find(id); if (t.type !== 'bitrix24-oauth') throw new IntegrationError('NOT_OAUTH', `integration "${id}" is not a bitrix24-oauth one`); return oauthOf(t); },
    authorizeUrl(id, { redirectUri, state } = /** @type {{redirectUri?: string, state?: string}} */ ({})) { const t = find(id); return bitrix24AuthorizeUrl({ portal: t.portal, clientId: t.clientId, redirectUri, state }); },
  };
  const find = (id) => { const t = targets.find((x) => x.id === id); if (!t) throw new IntegrationError('UNKNOWN_INTEGRATION', `integration "${id}" is not in integrations.targets`); return t; };

  /** The client for an id (created once). */
  function get(id) {
    if (!cache.has(id)) {
      const t = find(id);
      if (allowed) { // pinned: the host comes from the signed manifest, not from the (changeable) configuration
        const a = (allowed.integrations ?? []).find((x) => x.id === id);
        const host = integrationHost(t, env);
        if (!a || a.type !== t.type || a.host !== host) throw new IntegrationError('NOT_ALLOWED', `integration "${id}" is not allowed by the allow-list manifest (type or host differs); sign a new manifest if the change is intended`);
      }
      cache.set(id, make[t.type](t));
    }
    return cache.get(id);
  }
  /** Rows for lists: id, type, where (no secrets). */
  function list() {
    return targets.map((t) => ({ id: t.id, type: t.type, where: t.type.startsWith('onec-') ? t.url : t.type === 'bitrix24-oauth' ? t.portal : 'webhook URL from ' + t.url, secretFrom: t.type === 'onec-odata' ? t.password : t.type === 'bitrix24-oauth' ? t.clientSecret : t.url }));
  }
  /** Connection check with named steps, like `storage test`. */
  const last = new Map();
  /** The newest `test()` result of an integration (kept in memory): `{ at, ok, steps }` or null. For the admin page. */
  const lastResult = (id) => last.get(id) ?? null;
  async function test(id) {
    const result = await check(id);
    last.set(id, { at: Date.now(), ...result });
    return result;
  }
  async function check(id) {
    const t = find(id); const steps = []; const run = async (name, fn) => { const t0 = Date.now(); try { const detail = await fn(); steps.push({ name, ok: true, ms: Date.now() - t0, detail }); return true; } catch (e) { steps.push({ name, ok: false, ms: Date.now() - t0, error: String(e?.message ?? e).slice(0, 300) }); return false; } };
    let client;
    if (!await run('prepare', () => { client = get(id); return client.describe().url; })) return { ok: false, steps };
    if (t.type === 'bitrix24-oauth') {
      if (!await run('authorized', async () => { const st = await oauthOf(t).status(); if (!st.authorized) throw new IntegrationError('NOT_AUTHORIZED', `no tokens yet: open the address from "app integrations oauth-url ${id}", allow the application, then "app integrations oauth-code ${id} --code <code>"`); return `${st.domain ?? 'portal'}, refresh token valid for ${st.refreshDaysLeft} more days`; })) return { ok: false, steps };
    }
    if (t.type === 'onec-http') await run('service', async () => { const r = await client.ping(); return `HTTP service answers${r.configuration ? `, configuration ${r.configuration}` : ''}${r.version ? ` ${r.version}` : ''}`; });
    else if (t.type === 'onec-odata') await run('metadata', async () => `${(await client.ping()).entitySets} entity sets`);
    else await run('profile', async () => { const r = await client.call('profile'); return `user ${r.result?.ID ?? '?'}`; });
    return { ok: steps.every((s) => s.ok), steps };
  }
  return { get, list, test, lastResult, oauth };
}
