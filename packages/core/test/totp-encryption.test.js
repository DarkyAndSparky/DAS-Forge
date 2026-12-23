import { describe, it, expect } from 'vitest';
import { asyncDb } from '../src/database/async.js';
import { database, auth } from '../src/index.js';

const KEY = 'unit-test-encryption-key-0123456789';

function setup() {
  const db = database.createSqliteAdapter({ file: ':memory:' });
  auth.ensureAuthTables?.(db);
  const userId = auth.createUser(db, { username: 'u', passwordHash: 'x', role: 'operator' }).id ?? 1;
  return { db, userId };
}

// Changes the first character of the ciphertext part. (Not the last one: the last base64 character carries unused bits, so some changes of it leave the bytes the same.)
const tamper = (sealed) => { const [a, b, c, ...rest] = sealed.split(':'); return [a, b, (c[0] === 'A' ? 'B' : 'A') + c.slice(1), ...rest].join(':'); };

describe('TOTP secrets encrypted at rest (A10)', () => {
  it('seal/open round-trips and rejects wrong key / tampering', () => {
    const sealed = auth.sealSecret('JBSWY3DPEHPK3PXP', KEY);
    expect(auth.isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(auth.openSecret(sealed, KEY)).toBe('JBSWY3DPEHPK3PXP');
    expect(() => auth.openSecret(sealed, KEY + 'x')).toThrow(/decrypt/);
    expect(() => auth.openSecret(tamper(sealed), KEY)).toThrow();
    expect(() => auth.openSecret(sealed)).toThrow(/no encryptionKey/);
  });

  it('plaintext passes through when no key; sealSecret is idempotent', () => {
    expect(auth.sealSecret('abc')).toBe('abc');
    expect(auth.openSecret('abc', KEY)).toBe('abc');
    const s = auth.sealSecret('abc', KEY);
    expect(auth.sealSecret(s, KEY)).toBe(s);
  });

  it('enrollment stores ciphertext and login still works', async () => {
    const { db, userId } = setup();
    const r = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u', encryptionKey: KEY });
    const stored = db.get(`SELECT secret FROM totp_credentials WHERE authenticator_id = ?`, [r.authenticatorId]).secret;
    expect(auth.isSealed(stored)).toBe(true);
    const code = auth.generateTotp(r.secret);
    expect(await auth.verifyTotpEnrollmentAsync(asyncDb(db), r.authenticatorId, code, { userId, encryptionKey: KEY })).toBe(true);
    expect(await auth.verifyTotpLoginAsync(asyncDb(db), userId, code, { encryptionKey: KEY })).toBe(r.authenticatorId);
  });

  it('sealExistingTotpSecrets migrates legacy plaintext rows', async () => {
    const { db, userId } = setup();
    const r = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u' });
    expect(auth.sealExistingTotpSecrets(db, KEY)).toBe(1);
    expect(auth.sealExistingTotpSecrets(db, KEY)).toBe(0);
    const code = auth.generateTotp(r.secret);
    expect(await auth.verifyTotpEnrollmentAsync(asyncDb(db), r.authenticatorId, code, { userId, encryptionKey: KEY })).toBe(true);
  });
});

import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('bootstrap credentials file (A16)', () => {
  it('writes owner-only file, refuses to overwrite', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'boot-')), 'sub', 'first-run-admin.txt');
    auth.writeBootstrapCredentials(f, { username: 'admin', tempPassword: 'pw123' });
    expect(readFileSync(f, 'utf8')).toContain('temp password: pw123');
    if (process.platform !== 'win32') expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(() => auth.writeBootstrapCredentials(f, { username: 'a', tempPassword: 'b' })).toThrow();
  });
});

describe('TOTP secret bound to its row (audit R-03)', () => {
  it('v2 opens only for the row it was sealed for', () => {
    const sealed = auth.sealSecret('JBSWY3DPEHPK3PXP', KEY, { id: 7 });
    expect(sealed.startsWith('enc:v3:')).toBe(true);
    expect(auth.isBoundSecret(sealed)).toBe(true);
    expect(auth.openSecret(sealed, KEY, { id: 7 })).toBe('JBSWY3DPEHPK3PXP');
    expect(auth.openSecret(sealed, KEY, { id: '7' })).toBe('JBSWY3DPEHPK3PXP');
    expect(() => auth.openSecret(sealed, KEY, { id: 8 })).toThrow(/decrypt/);
    expect(() => auth.openSecret(sealed, KEY)).toThrow(/row it belongs to/);
  });

  it('a secret copied to another user\'s authenticator no longer logs that user in', async () => {
    const { db, userId } = setup();
    const other = auth.createUser(db, { username: 'v', passwordHash: 'x', role: 'operator' }).id;
    const a = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u', encryptionKey: KEY });
    const b = await auth.startTotpEnrollmentAsync(asyncDb(db), other, { accountName: 'v', encryptionKey: KEY });
    const code = auth.generateTotp(a.secret);
    expect(await auth.verifyTotpEnrollmentAsync(asyncDb(db), a.authenticatorId, code, { userId, encryptionKey: KEY })).toBe(true);
    // the database writer copies user u's ciphertext onto user v's row
    const stolen = db.get('SELECT secret FROM totp_credentials WHERE authenticator_id = ?', [a.authenticatorId]).secret;
    db.run('UPDATE totp_credentials SET secret = ? WHERE authenticator_id = ?', [stolen, b.authenticatorId]);
    db.run("UPDATE authenticators SET status = 'active' WHERE id = ?", [b.authenticatorId]);
    expect(await auth.verifyTotpLoginAsync(asyncDb(db), other, code, { encryptionKey: KEY })).toBeFalsy();
  });

  it('sealExistingTotpSecrets brings v1 and plaintext rows to v2 and then changes nothing', async () => {
    const { db, userId } = setup();
    const r = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u' }); // plaintext
    const r2 = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u2' });
    db.run('UPDATE totp_credentials SET secret = ? WHERE authenticator_id = ?', [auth.sealSecret(r2.secret, KEY), r2.authenticatorId]); // v1
    expect(auth.sealExistingTotpSecrets(db, KEY)).toBe(2);
    for (const id of [r.authenticatorId, r2.authenticatorId]) expect(db.get('SELECT secret FROM totp_credentials WHERE authenticator_id = ?', [id]).secret.startsWith('enc:v3:')).toBe(true);
    expect(auth.sealExistingTotpSecrets(db, KEY)).toBe(0);
    const code = auth.generateTotp(r.secret);
    expect(await auth.verifyTotpEnrollmentAsync(asyncDb(db), r.authenticatorId, code, { userId, encryptionKey: KEY })).toBe(true);
  });
});

describe('TOTP secret carries the id of its key', () => {
  const OLD = 'an older key of sixteen+ chars';
  it('the id is stable, short, public and different for another key', () => {
    expect(auth.keyIdOf(KEY)).toMatch(/^[0-9a-f]{8}$/);
    expect(auth.keyIdOf(KEY)).toBe(auth.keyIdOf(KEY));
    expect(auth.keyIdOf(KEY)).not.toBe(auth.keyIdOf(OLD));
    const sealed = auth.sealSecret('JBSWY3DPEHPK3PXP', KEY, { id: 1 });
    expect(auth.sealedKeyId(sealed)).toBe(auth.keyIdOf(KEY));
    expect(auth.isCurrentSecret(sealed)).toBe(true);
    expect(auth.sealedKeyId(auth.sealSecret('x', KEY))).toBeNull(); // v1, no row: no key id
  });
  it('after a rotation the matching key is used, and a dropped key is named in the error', () => {
    const sealedOld = auth.sealSecret('JBSWY3DPEHPK3PXP', OLD, { id: 3 });
    expect(auth.openSecret(sealedOld, [KEY, OLD], { id: 3 })).toBe('JBSWY3DPEHPK3PXP');
    let err;
    try { auth.openSecret(sealedOld, [KEY], { id: 3 }); } catch (e) { err = e; }
    expect(err.code).toBe('SECRET_KEY_UNKNOWN');
    expect(err.keyId).toBe(auth.keyIdOf(OLD));
    expect(err.message).toContain(auth.keyIdOf(OLD));
    expect(() => auth.openSecret(sealedOld, [OLD], { id: 4 })).toThrow(/decrypt/); // still bound to its row
  });
  it('a value forged with a wrong key id does not open', () => {
    const sealed = auth.sealSecret('JBSWY3DPEHPK3PXP', KEY, { id: 5 });
    const forged = sealed.replace(auth.sealedKeyId(sealed), auth.keyIdOf(OLD));
    expect(() => auth.openSecret(forged, [KEY, OLD], { id: 5 })).toThrow(/another key|decrypt/);
  });
  it('re-sealing brings values of an older key to the current key', async () => {
    const { db, userId } = setup();
    const r = await auth.startTotpEnrollmentAsync(asyncDb(db), userId, { accountName: 'u' });
    db.run('UPDATE totp_credentials SET secret = ? WHERE authenticator_id = ?', [auth.sealSecret(r.secret, OLD, { id: r.authenticatorId }), r.authenticatorId]);
    expect(auth.sealExistingTotpSecrets(db, [KEY, OLD])).toBe(1);
    const row = db.get('SELECT secret FROM totp_credentials WHERE authenticator_id = ?', [r.authenticatorId]);
    expect(auth.sealedKeyId(row.secret)).toBe(auth.keyIdOf(KEY));
    expect(auth.sealExistingTotpSecrets(db, [KEY, OLD])).toBe(0);
  });
});
