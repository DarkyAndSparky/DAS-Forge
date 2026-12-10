/**
 * Doctor checks for `integrations.targets` (1С, Bitrix24) — D7. Reads configuration, the environment and (for OAuth) the stored
 * tokens; it makes NO call to the other system (that is `app integrations test`, which has side effects on rate limits and logs).
 *
 *  - the secrets named as `env:NAME` are set;
 *  - the address is HTTPS (a password or a token in the clear on the network otherwise);
 *  - a Bitrix24 OAuth application is authorized, and its refresh token (180 days without use) is not about to end.
 */
import { createBitrix24OAuth, createDbTokenStore } from '../../integrations/bitrix24-oauth.js';

const REFRESH_WARN_DAYS = 14;
const envName = (v) => (typeof v === 'string' && v.startsWith('env:') ? v.slice(4) : null);
const isSet = (env, v) => { const n = envName(v); return n == null || (env[n] !== undefined && env[n] !== ''); };
const isHttp = (u) => typeof u === 'string' && /^http:\/\//i.test(u);

/**
 * @param {object} o
 * @param {Record<string, any>} [o.appConfig]
 * @param {Record<string, string|undefined>} [o.env]
 * @param {object|null} [o.db] database for the OAuth tokens
 * @param {() => number} [o.now]
 * @returns {Promise<Array<{name: string, status: 'ok'|'warn'|'fail', message: string}>>}
 */
export async function integrationChecks({ appConfig = {}, env = process.env, db = null, now = Date.now } = {}) {
  const out = [];
  for (const t of appConfig?.integrations?.targets ?? []) {
    const name = (what) => `Integration ${t.id}: ${what}`;
    const secrets = t.type.startsWith('onec-') ? [t.password] : t.type === 'bitrix24-oauth' ? [t.clientSecret, t.tokenKey] : [t.url];
    const missing = secrets.map(envName).filter((n) => n && !isSet(env, `env:${n}`));
    out.push(missing.length === 0
      ? { name: name('secrets'), status: 'ok', message: 'the environment variables are set' }
      : { name: name('secrets'), status: 'fail', message: `environment variable ${missing.join(', ')} is not set: the integration cannot connect (set it for the service, then restart)` });

    const addresses = t.type.startsWith('onec-') ? [t.url] : t.type === 'bitrix24-oauth' ? [t.portal, t.oauthServer] : [envName(t.url) ? env[envName(t.url)] : t.url];
    const plain = addresses.filter(isHttp);
    if (plain.length > 0) out.push({ name: name('transport'), status: 'warn', message: `${plain.length > 1 ? 'addresses use' : 'the address uses'} plain http (${t.allowHttpHosts?.length ? 'allowed by allowHttpHosts' : 'only a local address works'}): ${t.type === 'onec-odata' ? 'the password' : 'the token'} travels unencrypted, use https` });
    else out.push({ name: name('transport'), status: 'ok', message: 'the address uses https' });

    if (t.type === 'bitrix24-oauth') {
      if (!db || missing.length > 0) { out.push({ name: name('authorization'), status: 'warn', message: db ? 'cannot be checked until the secrets are set' : 'cannot be checked here: no database given' }); continue; }
      try {
        const store = createDbTokenStore({ db, encryptionKey: env[envName(t.tokenKey)] });
        const st = await createBitrix24OAuth({ id: t.id, clientId: t.clientId, clientSecret: env[envName(t.clientSecret)], store, oauthServer: t.oauthServer, allowHttpHosts: t.allowHttpHosts, now }).status();
        if (!st.authorized) out.push({ name: name('authorization'), status: 'warn', message: `the application is not authorized yet: "app integrations oauth-url --id ${t.id}", or the «Authorize» button in the administration panel` });
        else if (st.refreshDaysLeft <= REFRESH_WARN_DAYS) out.push({ name: name('authorization'), status: st.refreshDaysLeft <= 0 ? 'fail' : 'warn', message: st.refreshDaysLeft <= 0 ? 'the refresh token has run out: authorize the application again' : `the refresh token ends in ${st.refreshDaysLeft} days unless the integration is used (every use renews it): authorize again or run a call` });
        else out.push({ name: name('authorization'), status: 'ok', message: `${st.domain ?? 'portal'}, refresh token valid for ${st.refreshDaysLeft} more days` });
      } catch (err) {
        out.push({ name: name('authorization'), status: 'warn', message: `cannot read the stored tokens: ${String(err?.message ?? err).slice(0, 160)}` });
      }
    }
  }
  return out;
}
