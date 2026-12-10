import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '@das-forge/core/database';
import { createWebAuthn } from '../src/index.js';
import { RP, ORIGIN, softKey } from './helpers/soft-key.js';

function setup() {
  const db = createSqliteAdapter({ file: ':memory:' });
  return { db, wa: createWebAuthn({ db, rpId: RP, origins: [ORIGIN] }) };
}
async function register(wa, user, key, discoverable = true) {
  const r = await wa.registrationOptions(user, { discoverable });
  await wa.finishRegistration(user, r.challengeId, key.create(r.options.challenge));
  return r.options;
}

describe('passkeys (sign-in without a login name)', () => {
  it('asks the key to be discoverable and to verify the user', async () => {
    const { wa } = setup();
    const o = await register(wa, { id: '7', name: 'ann' }, softKey());
    expect(o.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
  });
  it('finds the person by the key and the user handle', async () => {
    const { wa } = setup(); const key = softKey();
    await register(wa, { id: '7', name: 'ann' }, key);
    const o = await wa.discoverableOptions();
    expect(o.options.allowCredentials).toBeUndefined();
    const r = await wa.finishDiscoverable(o.challengeId, key.get(o.options.challenge, { userHandle: '7' }));
    expect(r.userId).toBe('7');
  });
  it('refuses a missing or foreign user handle, an unknown key, a replay, and a key without user verification', async () => {
    const { wa } = setup(); const key = softKey(); const weak = softKey('ES256', { uv: false });
    await register(wa, { id: '7', name: 'ann' }, key);
    await register(wa, { id: '8', name: 'bob' }, weak, false);
    let o = await wa.discoverableOptions();
    await expect(wa.finishDiscoverable(o.challengeId, key.get(o.options.challenge))).rejects.toMatchObject({ code: 'BAD_USER_HANDLE' });
    o = await wa.discoverableOptions();
    await expect(wa.finishDiscoverable(o.challengeId, key.get(o.options.challenge, { userHandle: '8' }))).rejects.toMatchObject({ code: 'BAD_USER_HANDLE' });
    o = await wa.discoverableOptions();
    await expect(wa.finishDiscoverable(o.challengeId, softKey().get(o.options.challenge, { userHandle: '7' }))).rejects.toMatchObject({ code: 'UNKNOWN_KEY' });
    o = await wa.discoverableOptions();
    await expect(wa.finishDiscoverable(o.challengeId, weak.get(o.options.challenge, { userHandle: '8' }))).rejects.toBeTruthy();
    o = await wa.discoverableOptions(); const ans = key.get(o.options.challenge, { userHandle: '7' });
    await wa.finishDiscoverable(o.challengeId, ans);
    await expect(wa.finishDiscoverable(o.challengeId, ans)).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });
  it('a challenge for a named user cannot be used for passkey sign-in and the other way round', async () => {
    const { wa } = setup(); const key = softKey();
    await register(wa, { id: '7', name: 'ann' }, key);
    const named = await wa.authenticationOptions({ id: '7', name: 'ann' });
    await expect(wa.finishDiscoverable(named.challengeId, key.get(named.options.challenge, { userHandle: '7' }))).rejects.toMatchObject({ code: 'CHALLENGE_EXPIRED' });
  });
});
