// Where the client keeps what it must not leak: the device token. The rest (server address, last look of the server) is not secret and
// stays in localStorage. In the desktop application the token goes to the system store through two small Rust commands
// (src-tauri/src/lib.rs): Windows Credential Manager, macOS Keychain, the Secret Service on Linux.
// The interface is the one `createClient` expects (`get`/`set`/`clear`, synchronous): reads come from memory, writes to the store are queued in order.
// `flush()` waits for the queued writes and REJECTS with a StorageError when one of them failed (nothing is swallowed): sign-out and
// closing the window use it, and `onError` tells the interface the moment a write or a delete fails.
//
// Three modes (`chooseStorage`):
//   secure             the token is in the system store (Windows Credential Manager, macOS Keychain, Secret Service);
//   insecure-fallback  the system store is not available and the person agreed: the token is kept in localStorage (readable by anyone with this profile);
//   not-persistent     the system store is not available and there was no agreement (the default): the token lives in memory only, the next start asks to sign in again.

const SECRET_KEY = 'session';
const SECRET_FIELDS = ['token', 'expiresAt'];

/** A failed read/write/delete in the store. `op` is 'write' or 'delete'; `cause` is what the store said. */
export class StorageError extends Error {
  /** @param {string} op @param {unknown} cause */
  constructor(op, cause) { super(`storage ${op} failed`); this.name = 'StorageError'; this.op = op; this.cause = cause; }
}

const withoutSecret = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !SECRET_FIELDS.includes(k)));
const secretOf = (o) => (typeof o?.token === 'string' && o.token.length > 0 ? Object.fromEntries(SECRET_FIELDS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) : null);

/**
 * @param {{ invoke: (cmd: string, args?: object) => Promise<any>, storage: { get(): any, set(v: any): void, clear(): void }, onError?: (e: StorageError) => void }} o
 *   `storage` is the plain backend for the non-secret part.
 * @returns {Promise<{ get(): any, set(v: any): void, clear(): void, flush(): Promise<void> } | null>} null when the system store is not available (then the caller falls back)
 */
export async function secureStorage({ invoke, storage, onError }) {
  let secret;
  try {
    const raw = await invoke('secret_get', { key: SECRET_KEY });
    secret = raw ? JSON.parse(raw) : null;
  } catch {
    return null; // not supported here (for example on Android) or the store is locked: the caller decides what to do
  }
  let plain = storage.get() ?? {};
  let queue = Promise.resolve();
  /** @type {StorageError[]} */
  let failures = [];
  // A failed write is reported (onError) and kept until flush() raises it; the next successful write makes the store consistent again, so it clears the list.
  const enqueue = (op, fn) => {
    queue = queue.then(async () => { await fn(); failures = []; }).catch((e) => { const err = new StorageError(op, e); failures.push(err); try { onError?.(err); } catch { /* the listener must not break the queue */ } });
    return queue;
  };
  // the value is taken now, not when the queued write runs: later changes get their own write
  const writeSecret = () => { const snap = secret; return snap ? enqueue('write', () => invoke('secret_set', { key: SECRET_KEY, value: JSON.stringify(snap) })) : enqueue('delete', () => invoke('secret_delete', { key: SECRET_KEY })); };

  // an older build kept the token in localStorage: move it into the system store and wipe the copy
  if (plain.token) {
    secret = { token: plain.token, expiresAt: plain.expiresAt };
    plain = Object.fromEntries(Object.entries(plain).filter(([k]) => !SECRET_FIELDS.includes(k)));
    storage.set(plain);
    writeSecret();
  }

  return {
    get() { return { ...plain, ...(secret ?? {}) }; },
    set(v) {
      const next = { ...(v ?? {}) };
      const has = typeof next.token === 'string' && next.token.length > 0;
      const nextSecret = has ? Object.fromEntries(SECRET_FIELDS.filter((k) => next[k] !== undefined).map((k) => [k, next[k]])) : null;
      for (const k of SECRET_FIELDS) delete next[k];
      plain = next;
      storage.set(plain);
      if (JSON.stringify(nextSecret) !== JSON.stringify(secret)) { secret = nextSecret; writeSecret(); }
    },
    clear() { plain = {}; storage.clear(); if (secret) { secret = null; writeSecret(); } },
    /** Waits for the queued writes to the system store (sign-out, before the window closes). Rejects with the StorageError of a failed write or delete. */
    async flush() { await queue; if (failures.length) { const e = failures[0]; failures = []; throw e; } },
  };
}

/** Plain backend that only keeps what the person may keep: no token, no expiry (an older build wrote them here; they are wiped). The secret part lives in memory. */
function memoryTokenStorage(plain) {
  let p = withoutSecret(plain.get());
  if (JSON.stringify(p) !== JSON.stringify(plain.get() ?? {})) plain.set(p); // wipe the token an older build left in localStorage
  let secret = null;
  return {
    get() { return { ...p, ...(secret ?? {}) }; },
    set(v) { secret = secretOf(v); p = withoutSecret(v); plain.set(p); },
    clear() { p = {}; secret = null; plain.clear(); },
    async flush() { /* nothing is written anywhere */ },
  };
}

/** The old behaviour: everything, token included, in the plain backend. Only with the person's agreement. */
const plainTokenStorage = (plain) => ({
  get: () => plain.get(), set: (v) => plain.set(v), clear: () => plain.clear(), async flush() { /* localStorage writes are synchronous */ },
});

/**
 * Picks where the token lives and reports the mode.
 * @param {{ invoke?: (cmd: string, args?: object) => Promise<any>, plain: { get(): any, set(v: any): void, clear(): void }, allowInsecure?: boolean, onError?: (e: StorageError) => void }} o
 *   `invoke` is Tauri's (absent in a plain browser); `allowInsecure` is the person's saved agreement to keep the token in localStorage.
 * @returns {Promise<{ mode: 'secure' | 'insecure-fallback' | 'not-persistent', storage: { get(): any, set(v: any): void, clear(): void, flush(): Promise<void> }, allowInsecure(): void }>}
 */
export async function chooseStorage({ invoke, plain, allowInsecure = false, onError }) {
  let mode = 'not-persistent';
  let cur;
  const secure = invoke ? await secureStorage({ invoke, storage: plain, onError }) : null;
  if (secure) { mode = 'secure'; cur = secure; }
  else if (allowInsecure) { mode = 'insecure-fallback'; cur = plainTokenStorage(plain); }
  else cur = memoryTokenStorage(plain);
  return {
    get mode() { return mode; },
    storage: { get: () => cur.get(), set: (v) => cur.set(v), clear: () => cur.clear(), flush: () => cur.flush() },
    /** The person agreed to keep the token in localStorage: the current sign-in is saved there and kept from now on. */
    allowInsecure() {
      if (mode !== 'not-persistent') return;
      const now = cur.get();
      cur = plainTokenStorage(plain);
      mode = 'insecure-fallback';
      if (now) plain.set(now);
    },
  };
}
