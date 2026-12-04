import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import { createUser } from '../src/auth/users.js';
import { createManagedUser, setUserDisabled } from '../src/auth/user-admin.js';
import { destroyUserSessions } from '../src/auth/sessions.js';
import { createDeviceTokens } from '../src/device-tokens/index.js';

// The synchronous paths (disable, reset, role change) must sign the person's desktop and phone clients out too, as the async ones do.
async function setup() {
  const db = createSqliteAdapter({ file: ':memory:' });
  const admin = createManagedUser(db, { username: 'root', role: 'admin', passwordHash: 'h' });
  const user = createUser(db, { username: 'alice', passwordHash: 'h' });
  const tokens = createDeviceTokens({ db, audit: false });
  const { token } = await tokens.issueToken({ userId: user.id, name: 'phone' });
  return { db, admin, user, tokens, token };
}

describe('device tokens and the synchronous revocation paths', () => {
  it('destroyUserSessions revokes the live device tokens of that user', async () => {
    const { db, user, tokens, token } = await setup();
    expect(await tokens.verifyToken(token)).toBeTruthy();
    destroyUserSessions(db, user.id);
    expect(await tokens.verifyToken(token)).toBeNull();
  });
  it('setUserDisabled(true) signs the devices out', async () => {
    const { db, user, tokens, token } = await setup();
    setUserDisabled(db, user.id, true);
    expect(await tokens.verifyToken(token)).toBeNull();
  });
  it('sparing the caller\'s own session leaves the tokens, and devices:false does too', async () => {
    const { db, user, tokens, token } = await setup();
    destroyUserSessions(db, user.id, { exceptSessionId: 'own' });
    destroyUserSessions(db, user.id, { devices: false });
    expect(await tokens.verifyToken(token)).toBeTruthy();
  });
  it('works where the device-token table does not exist', () => {
    const db = createSqliteAdapter({ file: ':memory:' });
    const u = createUser(db, { username: 'bob', passwordHash: 'h' });
    expect(destroyUserSessions(db, u.id)).toBe(0);
  });
});
