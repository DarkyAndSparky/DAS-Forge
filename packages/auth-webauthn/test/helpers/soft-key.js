import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { b64u } from '../../src/index.js';

export const RP = 'app.example.ru'; export const ORIGIN = 'https://app.example.ru';
const sha = (b) => createHash('sha256').update(b).digest();
const hdr = (major, n) => (n < 24 ? Buffer.from([major | n]) : n < 256 ? Buffer.from([major | 24, n]) : Buffer.from([major | 25, n >> 8, n & 255]));
const enc = (v) => { // tiny CBOR encoder for the test keys
  if (typeof v === 'number') return v >= 0 ? hdr(0, v) : hdr(0x20, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([hdr(0x40, v.length), v]);
  if (typeof v === 'string') { const b = Buffer.from(v); return Buffer.concat([hdr(0x60, b.length), b]); }
  if (v instanceof Map) return Buffer.concat([hdr(0xa0, v.size), ...[...v].flatMap(([k, x]) => [enc(k), enc(x)])]);
  throw new Error('enc');
};

/** a software key: does what a real one does */
export function softKey(kind = 'ES256', { uv = true, counter = 0, be = false, rpId = RP, origin = ORIGIN } = {}) {
  const id = randomBytes(32); let c = counter;
  let cose; let signer;
  if (kind === 'ES256') {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const j = publicKey.export({ format: 'jwk' });
    cose = enc(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(j.x, 'base64url')], [-3, Buffer.from(j.y, 'base64url')]]));
    signer = (d) => sign('sha256', d, { key: privateKey, dsaEncoding: 'der' });
  } else if (kind === 'EdDSA') {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519'); const j = publicKey.export({ format: 'jwk' });
    cose = enc(new Map([[1, 1], [3, -8], [-1, 6], [-2, Buffer.from(j.x, 'base64url')]]));
    signer = (d) => sign(null, d, privateKey);
  } else {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); const j = publicKey.export({ format: 'jwk' });
    cose = enc(new Map([[1, 3], [3, -257], [-1, Buffer.from(j.n, 'base64url')], [-2, Buffer.from(j.e, 'base64url')]]));
    signer = (d) => sign('sha256', d, privateKey);
  }
  const flags = (extra) => 0x01 | (uv ? 0x04 : 0) | (be ? 0x08 : 0) | extra;
  const ctr = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  return {
    id: b64u(id), cose,
    create(challenge, o = {}) {
      const ad = Buffer.concat([sha(Buffer.from(o.rpId ?? rpId)), Buffer.from([o.flags ?? flags(0x40)]), ctr(c), Buffer.alloc(16, 1), Buffer.from([0, id.length]), id, cose]);
      const cd = Buffer.from(JSON.stringify({ type: o.type ?? 'webauthn.create', challenge, origin: o.origin ?? origin }));
      const att = enc(new Map([['fmt', o.fmt ?? 'none'], ['attStmt', new Map()], ['authData', ad]]));
      return { id: this.id, rawId: this.id, type: 'public-key', response: { clientDataJSON: b64u(cd), attestationObject: b64u(att), transports: ['usb'] } };
    },
    get(challenge, o = {}) {
      if (!o.keepCounter) c += 1;
      const ad = Buffer.concat([sha(Buffer.from(o.rpId ?? rpId)), Buffer.from([o.flags ?? flags(0)]), ctr(o.counter ?? c)]);
      const cd = Buffer.from(JSON.stringify({ type: o.type ?? 'webauthn.get', challenge, origin: o.origin ?? origin, ...(o.crossOrigin ? { crossOrigin: true } : {}) }));
      let sig = signer(Buffer.concat([ad, sha(cd)])); if (o.badSig) sig = Buffer.from(sig).fill(1, 4, 8);
      return { id: o.id ?? this.id, rawId: this.id, type: 'public-key', response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(sig), ...(o.userHandle ? { userHandle: b64u(Buffer.from(String(o.userHandle))) } : {}) } };
    },
  };
}
