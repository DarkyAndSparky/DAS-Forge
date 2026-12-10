import { createHttpClient, assertBaseUrl, safeUrl } from '@das-forge/core/integrations';
import { EsignError } from './errors.js';

const pick = (obj, path) => String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const str = (v) => (v == null || v === '' ? undefined : String(v));

/**
 * SIGEX (Kazakhstan, https://sigex.kz/support/developers/api-auth/). The service issues the challenge (`POST /api/auth` with `{}` ->
 * `{nonce}`), the user signs it with NCALayer (CMS, DER in base64 or PEM), the service checks the signature, the certificate chain and
 * the nonce, and in "external" mode (always used here: no cookie, no profile in SIGEX) returns the certificate data: `userId` (the
 * IIN), `businessId` (the BIN, only for an organisation certificate), `subject`, `ca`, validity in milliseconds, key usages.
 * Not checked on a live service. The nonce is issued by SIGEX and is not bound to your site: see the README ("relay risk").
 * @param {{ baseUrl?: string, allowHttpHosts?: string[], timeoutMs?: number, http?: { request: Function } }} [o]
 */
export function createSigexVerifier(o = {}) {
  const base = assertBaseUrl(o.baseUrl ?? 'https://sigex.kz', { allowHttpHosts: o.allowHttpHosts, what: 'sigex' });
  const url = `${base.origin}/api/auth`;
  const http = o.http ?? createHttpClient({ what: 'sigex', timeoutMs: o.timeoutMs ?? 20_000, retries: 0 });
  const call = async (body) => {
    const res = await http.request('POST', url, { headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), retry: false });
    if (res.status !== 200 || !res.json || res.json.message) {
      throw new EsignError('VERIFY_FAILED', `sigex: ${res.json?.message ?? `HTTP ${res.status}`}${res.json?.requestID ? ` (requestID ${res.json.requestID})` : ''}`);
    }
    return res.json;
  };
  return {
    scheme: 'sigex',
    describe: () => ({ type: 'sigex', url: safeUrl(url) }),
    async begin() { const j = await call({}); if (typeof j.nonce !== 'string') throw new EsignError('NO_NONCE', 'sigex: no nonce in the answer'); return j.nonce; },
    async verify({ nonce, signature }) {
      const j = await call({ nonce, signature, external: true });
      const cn = (j.subjectStructure ?? []).flat().find((a) => a?.oid === '2.5.4.3' || a?.name === 'CN');
      return {
        subjectId: str(j.userId), orgId: str(j.businessId), kind: j.businessId ? 'org' : 'person',
        name: str(cn?.value), email: str(j.email), issuer: str(j.ca),
        validFrom: Number.isFinite(j.certificateValidFrom) ? j.certificateValidFrom : undefined,
        validUntil: Number.isFinite(j.certificateValidUntil) ? j.certificateValidUntil : undefined,
        revocationChecked: undefined, extKeyUsages: Array.isArray(j.extKeyUsages) ? j.extKeyUsages : [], policyIds: Array.isArray(j.policyIds) ? j.policyIds : [],
      };
    },
  };
}

/**
 * Any verifier you run yourself (a small service around CryptoPro, bee2cmd, an e-imzo backend ...): `POST <url>` with
 * `{nonce, signature}` -> JSON with the certificate data; `map` says where each field is (dotted paths).
 * Contract: HTTP 200 only when the signature, the chain and the revocation status are good; anything else is a refusal.
 * @param {{ scheme: string, url: string, headers?: Record<string, string>, map?: Record<string, string>, allowHttpHosts?: string[], timeoutMs?: number, http?: { request: Function } }} o
 */
export function createHttpVerifier(o) {
  if (!o?.scheme || !o?.url) throw new TypeError('createHttpVerifier: scheme and url are required');
  const u = assertBaseUrl(o.url, { allowHttpHosts: o.allowHttpHosts, what: `esign ${o.scheme}` });
  const map = { subjectId: 'subjectId', orgId: 'orgId', name: 'name', email: 'email', issuer: 'issuer', validFrom: 'validFrom', validUntil: 'validUntil', extKeyUsages: 'extKeyUsages', kind: 'kind', revocationChecked: 'revocationChecked', ...o.map };
  const http = o.http ?? createHttpClient({ what: `esign ${o.scheme}`, timeoutMs: o.timeoutMs ?? 20_000, retries: 0 });
  return {
    scheme: o.scheme,
    describe: () => ({ type: 'http-verifier', url: safeUrl(u.href) }),
    async verify({ nonce, signature }) {
      const res = await http.request('POST', u.href, { headers: { 'content-type': 'application/json', accept: 'application/json', ...o.headers }, body: JSON.stringify({ nonce, signature }), retry: false });
      if (res.status !== 200 || !res.json) throw new EsignError('VERIFY_FAILED', `${o.scheme}: ${res.json?.message ?? res.json?.error ?? `HTTP ${res.status}`}`);
      const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined);
      const ku = pick(res.json, map.extKeyUsages);
      return {
        subjectId: str(pick(res.json, map.subjectId)), orgId: str(pick(res.json, map.orgId)), kind: str(pick(res.json, map.kind)),
        name: str(pick(res.json, map.name)), email: str(pick(res.json, map.email)), issuer: str(pick(res.json, map.issuer)),
        validFrom: num(pick(res.json, map.validFrom)), validUntil: num(pick(res.json, map.validUntil)), revocationChecked: pick(res.json, map.revocationChecked) === true, extKeyUsages: Array.isArray(ku) ? ku : [],
      };
    },
  };
}

const EIMZO_STATUS = { '-1': 'the certificate status could not be checked (often no VPN to e-imzo, see the e-imzo manual 2.2.9)', '-5': 'the signing time is outside the allowed window: check the clock of the user\'s computer', '-10': 'the signature is not valid', '-11': 'the certificate is not valid', '-12': 'the certificate was not valid at the time of signing', '-20': 'the challenge is unknown or expired', '-24': 'the certificate policy is not allowed', '-25': 'the certificate of the authority is not allowed' };

/**
 * E-IMZO (Uzbekistan). Needs the E-IMZO-SERVER (Java, from the developer NIC; it talks to the e-imzo VPN, reachable from Uzbekistan only;
 * a contract is required). `GET /frontend/challenge` -> `{challenge, ttl, status}`; the user signs it with the E-IMZO program
 * (`create_pkcs7`) and `POST /backend/auth` (the PKCS#7 in base64 as the body, headers `Host` = your site, `X-Real-IP` = the user) returns
 * `{status, subjectCertificateInfo: {serialNumber, subjectName, validFrom, validTo}}`. Status 1 includes the certificate status check (OCSP over the VPN).
 * `/backend/*` must be reachable by your server only. Written from the E-IMZO manual (github.com/qo0p/e-imzo-doc), not run against a real server.
 * Owner id: PINFL (`1.2.860.3.16.1.2`), else `UID` (the individual's tax id); `orgId`: the company's tax id (`1.2.860.3.16.1.1`).
 * The server's answer has no issuer and its dates have no time zone, so `issuer` is empty and the dates are given only with `utcOffsetMinutes`.
 * @param {{ baseUrl: string, host?: string, allowHttpHosts?: string[], utcOffsetMinutes?: number, timeoutMs?: number, http?: { request: Function } }} o
 */
export function createEimzoVerifier(o) {
  if (!o?.baseUrl) throw new TypeError('createEimzoVerifier: baseUrl (the address of E-IMZO-SERVER) is required');
  const base = assertBaseUrl(o.baseUrl, { allowHttpHosts: o.allowHttpHosts ?? ['localhost', '127.0.0.1', '::1'], what: 'e-imzo' });
  const http = o.http ?? createHttpClient({ what: 'e-imzo', timeoutMs: o.timeoutMs ?? 20_000, retries: 0 });
  const when = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(String(s ?? '')); if (!m || o.utcOffsetMinutes == null) return undefined; return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - o.utcOffsetMinutes * 60_000; };
  return {
    scheme: 'eimzo',
    describe: () => ({ type: 'e-imzo', url: safeUrl(base.origin) }),
    async begin() {
      const res = await http.request('GET', `${base.origin}/frontend/challenge`, { headers: { accept: 'application/json' }, retry: false });
      if (res.status !== 200 || res.json?.status !== 1 || typeof res.json.challenge !== 'string') throw new EsignError('NO_NONCE', `e-imzo: ${res.json?.message || `HTTP ${res.status}`}`);
      return res.json.challenge;
    },
    async verify({ signature, meta }) {
      const host = o.host ?? meta?.host; if (!host) throw new EsignError('VERIFY_FAILED', 'e-imzo: the site host name is not known (give `host`)');
      const headers = { 'content-type': 'text/plain', accept: 'application/json', host };
      if (meta?.ip) headers['x-real-ip'] = meta.ip;
      const res = await http.request('POST', `${base.origin}/backend/auth`, { headers, body: String(signature), retry: false });
      const j = res.json;
      if (res.status !== 200 || !j || j.status !== 1) throw new EsignError('VERIFY_FAILED', `e-imzo: ${EIMZO_STATUS[String(j?.status)] ?? j?.message ?? `HTTP ${res.status}`}`.slice(0, 200));
      const c = j.subjectCertificateInfo ?? {}; const n = c.subjectName ?? {};
      const orgId = str(n['1.2.860.3.16.1.1']);
      return { subjectId: str(n['1.2.860.3.16.1.2']) ?? str(n.UID), orgId, kind: orgId ? 'org' : 'person', name: str(n.CN), issuer: undefined, validFrom: when(c.validFrom), validUntil: when(c.validTo), extKeyUsages: [], revocationChecked: true };
    },
  };
}
