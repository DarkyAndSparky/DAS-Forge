// Where the client keeps what it must not leak: the device token. The rest (server address, last look of the server) is not secret and
// stays in localStorage. In the desktop application the token goes to the system store through two small Rust commands
// (src-tauri/src/lib.rs): Windows Credential Manager, macOS Keychain, the Secret Service on Linux.
// The interface is the one `createClient` expects (`get`/`set`/`clear`, synchronous): reads come from memory, writes to the store are queued in order.

const SECRET_KEY = 'session';
const SECRET_FIELDS = ['token', 'expiresAt'];

/**
 * @param {{ invoke: (cmd: string, args?: object) => Promise<any>, storage: { get(): any, set(v: any): void, clear(): void } }} o
 *   `storage` is the plain backend for the non-secret part.
 * @returns {Promise<{ get(): any, set(v: any): void, clear(): void, flush(): Promise<void> } | null>} null when the system store is not available (then the caller falls back)
 */
export async function secureStorage({ invoke, storage }) {
  let secret;
  try {
    const raw = await invoke('secret_get', { key: SECRET_KEY });
    secret = raw ? JSON.parse(raw) : null;
  } catch {
    return null; // not supported here (for example on Android) or the store is locked: the caller decides what to do
  }
  let plain = storage.get() ?? {};
  let queue = Promise.resolve();
  const enqueue = (fn) => { queue = queue.then(fn).catch(() => { /* a failed write is retried by the next change; the token stays valid in memory */ }); return queue; };
  // the value is taken now, not when the queued write runs: later changes get their own write
  const writeSecret = () => { const snap = secret; return enqueue(() => (snap ? invoke('secret_set', { key: SECRET_KEY, value: JSON.stringify(snap) }) : invoke('secret_delete', { key: SECRET_KEY }))); };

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
    /** Waits for the queued writes to the system store (used by tests and before the window closes). */
    flush: () => queue,
  };
}
