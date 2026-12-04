import { describe, it, expect } from 'vitest';
import { secureStorage } from '../../../templates/client/ui/storage.js';
import { localStorageBackend } from '../../../templates/client/ui/api.js';

// The device token must reach the system store and never stay in localStorage; the rest of the state is plain.
const fakeLocalStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), dump: () => [...m.values()].join('|') }; };
const fakeStore = (seed) => {
  const m = new Map(seed ? [['session', seed]] : []);
  const calls = [];
  const invoke = async (cmd, args) => {
    calls.push(cmd);
    if (cmd === 'secret_get') return m.get(args.key) ?? null;
    if (cmd === 'secret_set') { m.set(args.key, args.value); return null; }
    if (cmd === 'secret_delete') { m.delete(args.key); return null; }
    throw new Error('unknown command');
  };
  return { invoke, m, calls };
};

describe('client template: where the device token is kept', () => {
  it('sends the token to the system store and only the rest to localStorage', async () => {
    const ls = fakeLocalStorage(); const store = fakeStore();
    const s = await secureStorage({ invoke: store.invoke, storage: localStorageBackend(ls) });
    s.set({ server: 'https://forge.example.com', token: 'dft_secret', expiresAt: 123, branding: { name: 'ACME' } });
    await s.flush();
    expect(ls.dump()).not.toContain('dft_secret');
    expect(ls.dump()).toContain('forge.example.com');
    expect(JSON.parse(store.m.get('session'))).toEqual({ token: 'dft_secret', expiresAt: 123 });
    expect(s.get()).toEqual({ server: 'https://forge.example.com', branding: { name: 'ACME' }, token: 'dft_secret', expiresAt: 123 });
  });

  it('reads the token back after a restart, and forgets it on sign-out while the server address stays', async () => {
    const ls = fakeLocalStorage(); const store = fakeStore();
    const first = await secureStorage({ invoke: store.invoke, storage: localStorageBackend(ls) });
    first.set({ server: 'https://s', token: 't1', expiresAt: 5 });
    await first.flush();
    const second = await secureStorage({ invoke: store.invoke, storage: localStorageBackend(ls) });
    expect(second.get()).toMatchObject({ server: 'https://s', token: 't1', expiresAt: 5 });
    second.set({ server: 'https://s' }); // what createClient does on sign-out
    await second.flush();
    expect(store.m.has('session')).toBe(false);
    expect(second.get()).toEqual({ server: 'https://s' });
  });

  it('moves a token left in localStorage by an older build into the system store and wipes the copy', async () => {
    const ls = fakeLocalStorage(); const store = fakeStore();
    localStorageBackend(ls).set({ server: 'https://s', token: 'old-token', expiresAt: 9 });
    const s = await secureStorage({ invoke: store.invoke, storage: localStorageBackend(ls) });
    await s.flush();
    expect(ls.dump()).not.toContain('old-token');
    expect(JSON.parse(store.m.get('session')).token).toBe('old-token');
    expect(s.get().token).toBe('old-token');
  });

  it('does not write the store again when only the plain part changed, and keeps the order of writes', async () => {
    const ls = fakeLocalStorage(); const store = fakeStore();
    const s = await secureStorage({ invoke: store.invoke, storage: localStorageBackend(ls) });
    s.set({ server: 'a', token: 't', expiresAt: 1 });
    s.set({ server: 'b', token: 't', expiresAt: 1 });
    s.set({ server: 'b' });
    await s.flush();
    expect(store.calls.filter((c) => c !== 'secret_get')).toEqual(['secret_set', 'secret_delete']);
  });

  it('answers null when the system store is not there (a phone), so the caller falls back', async () => {
    const invoke = async () => { throw new Error('unsupported'); };
    expect(await secureStorage({ invoke, storage: localStorageBackend(fakeLocalStorage()) })).toBeNull();
  });

  it('a failing write does not throw into the application', async () => {
    const ls = fakeLocalStorage();
    let fail = false;
    const invoke = async (cmd) => { if (cmd === 'secret_get') return null; if (fail) throw new Error('locked'); return null; };
    const s = await secureStorage({ invoke, storage: localStorageBackend(ls) });
    fail = true;
    expect(() => s.set({ token: 'x', expiresAt: 1 })).not.toThrow();
    await expect(s.flush()).resolves.toBeUndefined();
    expect(s.get().token).toBe('x'); // still valid in memory for this run
  });
});
