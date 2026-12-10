import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createOpensslCmsVerifier, parseBelarusCertificate, extensionText } from '../src/index.js';

const fx = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const NONCE = 'das-forge-esign:v1:https://app.example.by:1:abc';
const b64 = (n) => readFileSync(fx(n)).toString('base64');

describe('Belarus certificate reading (real bign certificates, no OpenSSL needed)', () => {
  it('person: the personal number is the identifier', () => {
    const r = parseBelarusCertificate(new X509Certificate(readFileSync(fx('person.cert.pem'))));
    expect(r).toMatchObject({ subjectId: 'PNOBY-786545091A4PB5', kind: 'person', name: 'Test Person' });
    expect(r.orgId).toBeUndefined();
  });
  it('legal entity: the attribute has its own OID and the UNP is an extension', () => {
    const x = new X509Certificate(readFileSync(fx('org.cert.pem')));
    expect(extensionText(x.raw, '1.2.112.1.2.1.1.1.1.2')).toBe('190000001');
    expect(extensionText(x.raw, '1.2.3.4')).toBeUndefined();
    expect(extensionText(Buffer.from([0x30, 0x05, 1, 2]), '1.2.3.4')).toBeUndefined();
    expect(parseBelarusCertificate(x)).toMatchObject({ subjectId: 'PNOBY-786545091A4PB5', orgId: '190000001', kind: 'org' });
  });
});

describe('OpenSSL connector, arguments and refusals (OpenSSL replaced by a stub)', () => {
  const stub = (fn) => (bin, args, opt, cb) => { try { cb(null, fn(args, opt) ?? '', ''); } catch (e) { cb(Object.assign(new Error('exit 1'), { stderr: e.message }), '', e.message); } };
  const signer = readFileSync(fx('person.cert.pem'));
  it('trusts only the given roots, writes no shell, cleans up, and fills the identity', async () => {
    let seen;
    const v = createOpensslCmsVerifier({ caFile: '/etc/roots.pem', crlFiles: ['/etc/a.crl'], execFile: stub((args, opt) => { seen = { args, opt }; writeFileSync(args[args.indexOf('-signer') + 1], signer); }) });
    const id = await v.verify({ nonce: NONCE, signature: b64('person.sig.der') });
    expect(seen.args).toContain('-no-CApath'); expect(seen.args).toContain('-no-CAstore'); expect(seen.args).toContain('-crl_check_all');
    expect(seen.args[seen.args.indexOf('-CAfile') + 1]).toBe('/etc/roots.pem');
    expect(seen.opt.env.HOME).toBeUndefined();
    expect(id).toMatchObject({ subjectId: 'PNOBY-786545091A4PB5', revocationChecked: true });
    expect(id.validUntil).toBeGreaterThan(Date.now());
  });
  it('no list of revoked certificates: the answer says revocation was not checked', async () => {
    const v = createOpensslCmsVerifier({ caFile: 'r', execFile: stub((args) => { writeFileSync(args[args.indexOf('-signer') + 1], signer); }) });
    expect((await v.verify({ nonce: NONCE, signature: b64('person.sig.der') })).revocationChecked).toBe(false);
  });
  it('refusals: OpenSSL error, tiny or huge signature, missing roots', async () => {
    const v = createOpensslCmsVerifier({ caFile: 'r', execFile: stub(() => { throw new Error('80FB:error:1700006D:CMS routines:CMS_verify:content verify error:x.c:457:'); }) });
    await expect(v.verify({ nonce: NONCE, signature: b64('person.sig.der') })).rejects.toThrow(/content verify error/);
    await expect(v.verify({ nonce: NONCE, signature: 'AAAA' })).rejects.toThrow(/impossible size/);
    await expect(v.verify({ nonce: NONCE, signature: 'A'.repeat(300_000) })).rejects.toThrow(/impossible size/);
    expect(() => createOpensslCmsVerifier({})).toThrow(/caFile/);
  });
});

// A real check needs OpenSSL with the Belarusian algorithms (bee2evp). Point DAS_ESIGN_OPENSSL_CONF to an openssl.cnf that loads it
// (and set LD_LIBRARY_PATH if needed); without it these tests are skipped.
const live = process.env.DAS_ESIGN_OPENSSL_CONF ? describe : describe.skip;
live('OpenSSL connector on real Belarusian signatures (bign, belt-hash)', () => {
  const mk = (ca) => createOpensslCmsVerifier({ caFile: fx(ca), env: { OPENSSL_CONF: process.env.DAS_ESIGN_OPENSSL_CONF } });
  it('a good signature of a person and of a legal entity', async () => {
    expect(await mk('person.cert.pem').verify({ nonce: NONCE, signature: b64('person.sig.der') })).toMatchObject({ subjectId: 'PNOBY-786545091A4PB5', kind: 'person', revocationChecked: false });
    expect(await mk('org.cert.pem').verify({ nonce: NONCE, signature: b64('org.sig.der') })).toMatchObject({ orgId: '190000001', kind: 'org' });
  });
  it('a changed challenge, an untrusted signer and garbage are refused', async () => {
    await expect(mk('person.cert.pem').verify({ nonce: `${NONCE}x`, signature: b64('person.sig.der') })).rejects.toThrow(/openssl/);
    await expect(mk('org.cert.pem').verify({ nonce: NONCE, signature: b64('person.sig.der') })).rejects.toThrow(/openssl/);
    await expect(mk('person.cert.pem').verify({ nonce: NONCE, signature: Buffer.alloc(200, 7).toString('base64') })).rejects.toThrow(/openssl/);
  });
});
