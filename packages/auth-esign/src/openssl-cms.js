import { execFile as nodeExecFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EsignError } from './errors.js';

/* ---- a tiny DER reader: only to find one certificate extension by its OID (no cryptography here) ---- */
function tlv(buf, pos, end) {
  if (pos + 2 > end) return null;
  const tag = buf[pos]; let len = buf[pos + 1]; let p = pos + 2;
  if (len & 0x80) { const n = len & 0x7f; if (n < 1 || n > 4 || p + n > end) return null; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[p++]; }
  if (p + len > end) return null;
  return { tag, start: p, end: p + len };
}
function oidDer(oid) {
  const a = oid.split('.').map(Number); const out = [a[0] * 40 + a[1]];
  for (const n of a.slice(2)) { const s = [n & 0x7f]; let v = Math.floor(n / 128); while (v > 0) { s.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); } out.push(...s); }
  return Buffer.from(out);
}
/** The text value of an extension whose content is one DER string (e.g. the UNP, tax payer number), or undefined. */
export function extensionText(der, oid) {
  const want = oidDer(oid);
  const cert = tlv(der, 0, der.length); if (!cert || cert.tag !== 0x30) return undefined;
  const tbs = tlv(der, cert.start, cert.end); if (!tbs || tbs.tag !== 0x30) return undefined;
  let p = tbs.start;
  while (p < tbs.end) {
    const t = tlv(der, p, tbs.end); if (!t) return undefined;
    if (t.tag === 0xa3) {
      const seq = tlv(der, t.start, t.end); if (!seq) return undefined;
      let q = seq.start;
      while (q < seq.end) {
        const ext = tlv(der, q, seq.end); if (!ext) return undefined;
        const id = tlv(der, ext.start, ext.end);
        if (id && id.tag === 0x06 && der.subarray(id.start, id.end).equals(want)) {
          let r = id.end; let v = tlv(der, r, ext.end);
          if (v && v.tag === 0x01) { r = v.end; v = tlv(der, r, ext.end); }
          if (!v || v.tag !== 0x04) return undefined;
          const inner = tlv(der, v.start, v.end);
          return inner ? der.subarray(inner.start, inner.end).toString('utf8') : undefined;
        }
        q = ext.end;
      }
    }
    p = t.end;
  }
  return undefined;
}

const dn = (s) => Object.fromEntries(String(s).split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));

/**
 * Belarus (STB 34.101.78, BPKI): the owner's number is in the subject attribute `serialNumber` as `PNOBY-...` (personal number), `PASBY-...`
 * (passport) or `IDCBY-...` (the token's own number); in the certificate of a legal entity this attribute has the OID 1.2.112.1.2.1.1.1.1.1
 * and the payer number (UNP) is the extension 1.2.112.1.2.1.1.1.1.2. Other countries: give your own `parseCertificate` to the verifier.
 * @param {X509Certificate} x
 */
export function parseBelarusCertificate(x) {
  const s = dn(x.subject); const iss = dn(x.issuer);
  const unp = extensionText(x.raw, '1.2.112.1.2.1.1.1.1.2');
  const subjectId = s['1.2.112.1.2.1.1.1.1.1'] ?? s.serialNumber;
  return { subjectId, orgId: unp ?? s.organizationIdentifier, kind: unp ? 'org' : 'person', name: s.CN, email: undefined, issuer: iss.CN ?? iss.O };
}

const quiet = (s) => String(s ?? '').split('\n').find((l) => /error|fail/i.test(l))?.replace(/^[0-9A-Fa-f]{8,}:error:[0-9A-Fa-f]+:/, '').slice(0, 160) ?? 'verification failed';

/**
 * Checks a detached CMS signature (CAdES-BES-like, what NTClientSoftware's `/sign_kta_cms` and CryptoPro/NCALayer produce) with an EXTERNAL
 * `openssl cms -verify`. The algorithms come from the engine or provider that OpenSSL loads (Belarus: bee2evp on OpenSSL 3.x; Russia:
 * gost-engine on OpenSSL 3.x). OpenSSL 4 has no engines, a provider is then needed (Belarus: bee2prv). Not independently reviewed.
 *
 * Trust: ONLY the certificates in `caFile` (the system store is switched off). Revocation: only when `crlFiles` are given (`-crl_check_all`);
 * fetching and refreshing the lists is on you (OCSP is not used). `revocationChecked` is true only then.
 * The program runs without a shell, in a private temporary folder, with a time limit and a minimal environment.
 * @param {{ scheme?: string, caFile: string, crlFiles?: string[], openssl?: string, env?: Record<string, string>, purpose?: string, timeoutMs?: number,
 *   parseCertificate?: (x: X509Certificate) => any, execFile?: Function }} o
 */
export function createOpensslCmsVerifier(o) {
  if (!o?.caFile) throw new TypeError('createOpensslCmsVerifier: caFile (the trusted root certificates) is required');
  const run = o.execFile ?? nodeExecFile; const bin = o.openssl ?? 'openssl';
  const parse = o.parseCertificate ?? parseBelarusCertificate;
  const baseEnv = Object.fromEntries(['PATH', 'SystemRoot', 'LD_LIBRARY_PATH', 'OPENSSL_CONF', 'OPENSSL_MODULES', 'OPENSSL_ENGINES'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const exec = (args) => new Promise((resolve, reject) => {
    run(bin, args, { env: { ...baseEnv, ...o.env }, timeout: o.timeoutMs ?? 15_000, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr })) : resolve({ stdout, stderr })));
  });
  return {
    scheme: o.scheme ?? 'by',
    describe: () => ({ type: 'openssl-cms', bin, crl: (o.crlFiles ?? []).length > 0 }),
    async verify({ nonce, signature }) {
      const text = String(signature).trim();
      const pem = text.startsWith('-----BEGIN');
      const der = pem ? Buffer.from(text) : Buffer.from(text.replace(/\s+/g, ''), 'base64');
      if (der.length < 64 || der.length > 150_000) throw new EsignError('BAD_SIGNATURE', 'the signature has an impossible size');
      const dir = await mkdtemp(join(tmpdir(), 'esign-'));
      try {
        const sig = join(dir, 'sig'); const content = join(dir, 'content'); const signer = join(dir, 'signer.pem');
        await writeFile(sig, der, { mode: 0o600 }); await writeFile(content, Buffer.from(String(nonce), 'utf8'), { mode: 0o600 });
        const args = ['cms', '-verify', '-binary', '-inform', pem ? 'PEM' : 'DER', '-in', sig, '-content', content, '-CAfile', o.caFile, '-no-CApath', '-no-CAstore', '-purpose', o.purpose ?? 'any', '-signer', signer, '-out', join(dir, 'out')];
        if (o.crlFiles?.length) { args.push('-crl_check_all'); for (const f of o.crlFiles) args.push('-CRLfile', f); }
        try { await exec(args); } catch (e) { throw new EsignError('VERIFY_FAILED', `openssl: ${quiet(e.stderr ?? e.message)}`); }
        let x; try { x = new X509Certificate(await readFile(signer)); } catch { throw new EsignError('VERIFY_FAILED', 'openssl: the signer certificate could not be read'); }
        const id = parse(x);
        return { ...id, validFrom: Date.parse(x.validFrom), validUntil: Date.parse(x.validTo), extKeyUsages: x.keyUsage ?? [], revocationChecked: (o.crlFiles?.length ?? 0) > 0 };
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
  };
}
