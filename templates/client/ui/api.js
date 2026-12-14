// The client's whole conversation with a server built on @das-forge/core. No DOM, no Tauri: `fetch` and `storage` are passed in,
// so the same file runs in the webview, in a browser and in the tests (examples/workshop/test/client-template.test.js).

export class ClientError extends Error {
  constructor(status, body) {
    super(body?.error ?? `HTTP ${status}`);
    this.status = status;
    this.code = body?.error ?? null;
    this.body = body ?? null;
  }
}

/** Bearer tokens travel to this server: HTTPS only, plain HTTP just for the machine itself (local development). */
export function isSecureServer(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

/** `dasforge://pair?s=<server>&c=<code>` -> `{ server, code }`, or null. */
export function parsePairingUri(text) {
  try {
    const u = new URL(String(text).trim());
    if (u.protocol !== 'dasforge:' || u.hostname !== 'pair') return null;
    const server = u.searchParams.get('s'); const code = u.searchParams.get('c');
    return server && code && isSecureServer(server) ? { server, code } : null;
  } catch { return null; }
}

const KEY = 'das.client.v1';

/** @param {{ fetch: Function, storage: { get(): any, set(v: any): void, clear(): void }, clientName?: string, clientVersion: string, platform?: string }} o */
export function createClient({ fetch: doFetch, storage, clientName = 'das-client', clientVersion, platform = 'desktop' }) {
  let state = storage.get() ?? {}; // { server, token, expiresAt }
  const forget = () => { state = { server: state.server, branding: state.branding }; storage.set(state); }; // sign out, remember the server
  const save = (patch) => { state = { ...state, ...patch }; storage.set(state); };

  async function call(method, path, { body, auth = true, server = state.server, headers: more = {} } = {}) {
    if (!server) throw new ClientError(0, { error: 'NO_SERVER' });
    // The path is a path on the server, never an address: an absolute or protocol-relative one would replace the server in `new URL(path, server)` and the Bearer token would go there.
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) throw new ClientError(0, { error: 'BAD_PATH' });
    const target = new URL(path, server);
    if (target.origin !== new URL(server).origin) throw new ClientError(0, { error: 'BAD_PATH' });
    const headers = { 'x-client-name': clientName, 'x-client-version': clientVersion, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    Object.assign(headers, more);
    if (auth && state.token) headers.authorization = `Bearer ${state.token}`;
    const r = await doFetch(target.href, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 304) return { notModified: true };
    const text = r.status === 204 ? '' : await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (r.status === 401 && auth && state.token && (json?.error === 'INVALID_TOKEN' || json?.error === 'UNAUTHENTICATED')) forget(); // only a dead token; a wrong password is also a 401 // the token no longer works
    if (!r.ok) throw new ClientError(r.status, json);
    return json;
  }

  const sleepDefault = (ms) => new Promise((r) => setTimeout(r, ms));
  return {
    get server() { return state.server ?? null; },
    get signedIn() { return Boolean(state.token); },
    setServer(url) {
      if (!isSecureServer(url)) throw new Error('the server address must start with https:// (http:// only for localhost)');
      save({ server: new URL(url).origin });
    },

    /** The look of the server (company name, accents, logos): public. The last answer is kept, so the screens look right offline. */
    async branding() { const b = await call('GET', '/api/branding', { auth: false }); save({ branding: b }); return b; },
    get cachedBranding() { return state.branding ?? null; },
    /** A logo of the server as a Blob (or null). `path` comes from `branding().logo`. */
    async logoBlob(path) {
      if (!path || !state.server) return null;
      const r = await doFetch(new URL(path, state.server).href, { method: 'GET', headers: { 'x-client-name': clientName, 'x-client-version': clientVersion } });
      return r.ok ? r.blob() : null;
    },

    /** Any call to the server with the device token (for the application's own routes). */
    request: (method, path, body, headers) => call(method, path, { body, headers }),

    // --- offline work: snapshot + change feed (core/sync) and ETag ---
    /**
     * Every record of an entity, page by page. `head` is where to continue with `syncChanges`.
     * With `onPage(items)` each page is handed over (and awaited) as it arrives and nothing is collected: `items` stays empty and `count` says how many came.
     */
    async syncSnapshot(entity, { limit = 200, onPage = null } = {}) {
      const items = []; let cursor = null; let head = null; let count = 0;
      do {
        const page = await call('GET', `/api/sync/snapshot/${encodeURIComponent(entity)}?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        count += page.items.length;
        if (onPage) await onPage(page.items); else items.push(...page.items);
        head ??= page.head; cursor = page.nextCursor;
      } while (cursor);
      return { items, head, count };
    },
    /** The changes after `since` (all pages). Throws `CURSOR_EXPIRED` (410): start again with `syncSnapshot`. With `onPage(changes)` the pages are handed over as they arrive (nothing is collected; a throw stops, the stored cursor stays where it was). @returns {{ changes: object[], next: number, count: number }} */
    async syncChanges(since, { entity, limit = 200, onPage = null } = {}) {
      const changes = []; let next = since; let more = true; let count = 0;
      while (more) {
        const r = await call('GET', `/api/sync/changes?since=${next}&limit=${limit}${entity ? `&entity=${encodeURIComponent(entity)}` : ''}`);
        count += r.changes.length;
        if (onPage) await onPage(r.changes); else changes.push(...r.changes);
        next = r.next; more = r.hasMore;
      }
      return { changes, next, count };
    },
    /** GET with `If-None-Match`: `{ notModified: true }` when the copy is current. */
    getRecord: (path, etag) => call('GET', path, { headers: etag ? { 'if-none-match': etag } : {} }),
    /** An edit made offline: `If-Match` refuses it (412) when the record changed meanwhile; `Idempotency-Key` makes a retry safe. */
    updateRecord: (path, body, etag, idempotencyKey) => call('PATCH', path, { body, headers: { 'if-match': etag, ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) } }),

    meta: () => call('GET', '/api/meta', { auth: false }),
    about: () => call('GET', '/api/about', { auth: false }),
    components: () => call('GET', '/api/about/components', { auth: false }),
    legalDocuments: (lang) => call('GET', `/api/legal${lang ? `?lang=${lang}` : ''}`, { auth: false }),
    legalDocument: (kind, lang) => call('GET', `/api/legal/${encodeURIComponent(kind)}${lang ? `?lang=${lang}` : ''}`, { auth: false }),

    /** Sign in by approval on another device: shows `userCode`, then waits. `onCode(userCode)` is called once; resolves when approved. */
    async signInByApproval({ name, onCode, signal, sleep = sleepDefault }) {
      const st = await call('POST', '/device/start', { body: { name, platform }, auth: false });
      onCode?.(st.userCode);
      for (;;) {
        if (signal?.aborted) throw new ClientError(0, { error: 'ABORTED' });
        await sleep(st.pollIntervalMs ?? 2000);
        const p = await call('POST', '/device/poll', { body: { requestId: st.requestId, deviceSecret: st.deviceSecret }, auth: false });
        if (p.status === 'approved') { save({ token: p.token, expiresAt: p.expiresAt }); return true; }
        if (p.status !== 'pending') throw new ClientError(0, { error: p.status.toUpperCase() }); // denied | expired | unknown
      }
    },
    /** Sign in with a code from an administrator's QR (`dasforge://pair?...` text, or a bare code when the server is set). */
    async signInWithPairing(text, { name } = {}) {
      const parsed = parsePairingUri(text);
      const server = parsed ? new URL(parsed.server).origin : state.server;
      const code = parsed ? parsed.code : String(text).trim();
      const r = await call('POST', '/device/redeem', { body: { code, name: name || 'Устройство', platform }, auth: false, server });
      save({ server, token: r.token, expiresAt: r.expiresAt });
      return true;
    },

    me: () => call('GET', '/device/me'),
    account: () => call('GET', '/api/me/account'),
    legalStatus: (lang) => call('GET', `/api/me/legal${lang ? `?lang=${lang}` : ''}`),
    acceptLegal: (kind, version) => call('POST', '/api/me/legal/accept', { body: { kind, version } }),
    devices: async () => (await call('GET', '/api/me/devices')).devices,
    revokeDevice: (id) => call('DELETE', `/api/me/devices/${Number(id)}`),
    // The second factor. From a device the password is asked again for every change (`currentPassword`).
    totpList: () => call('GET', '/totp/authenticators'),
    totpEnrollStart: (currentPassword, name = null) => call('POST', '/totp/enroll/start', { body: { name, currentPassword } }),
    totpEnrollVerify: (authenticatorId, code, currentPassword) => call('POST', '/totp/enroll/verify', { body: { authenticatorId, code, currentPassword } }),
    totpRemove: (id, currentPassword) => call('POST', `/totp/authenticators/${Number(id)}/remove`, { body: { currentPassword } }),
    recoveryCodes: async (currentPassword, count = 8) => (await call('POST', '/recovery-codes/generate', { body: { count, currentPassword } })).codes,
    changePassword: (currentPassword, newPassword) => call('POST', '/password/change', { body: { currentPassword, newPassword } }),
    async signOut() {
      try { await call('POST', '/device/logout'); } catch { /* the token may be gone already */ }
      forget();
      await storage.flush?.(); // a failed deletion of the token is raised, not swallowed
    },
  };
}

export const localStorageBackend = (ls = globalThis.localStorage) => ({
  get() { try { return JSON.parse(ls.getItem(KEY) ?? 'null'); } catch { return null; } },
  set(v) { try { ls.setItem(KEY, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  clear() { try { ls.removeItem(KEY); } catch { /* ignore */ } },
});
