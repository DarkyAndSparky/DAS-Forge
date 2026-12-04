import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, readdirSync, chmodSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { signV4 } from '../src/scheduler/backup-cloud.js';
import { createRemoteTarget, listRemoteBackups, pruneTarget } from '../src/scheduler/backup-remote.js';
import { StorageTargetSchema } from '../src/config/schema.js';
import { describePlace } from '../src/storage/registry.js';
import { testStorageTarget } from '../src/storage/check.js';

const NAME = 'backup-2026-11-29T01-02-03-004Z.zip.enc';
const tmp = mkdtempSync(path.join(tmpdir(), 'cloud-'));
const file = path.join(tmp, NAME);
const payload = Buffer.from('x'.repeat(100_000) + 'tail');
writeFileSync(file, payload);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

describe('SigV4', () => {
  it('matches the AWS documentation example (GET Object with Range)', () => {
    const h = signV4({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', headers: { Range: 'bytes=0-9' }, payloadHash: sha(''), accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', date: new Date('2013-05-24T00:00:00Z') });
    expect(h.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  it('matches the AWS documentation example (list objects, query string)', () => {
    const h = signV4({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J', payloadHash: sha(''), accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', date: new Date('2013-05-24T00:00:00Z') });
    expect(h.authorization).toContain('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });
});

// ---- fake S3: checks the signature itself and the announced payload hash
const objects = new Map();
let s3, s3url; const KEY = 'AKTEST'; const SECRET = 'secret/key+1';
beforeAll(async () => {
  s3 = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const got = req.headers;
    const signed = Object.fromEntries(String(got.authorization).match(/SignedHeaders=([^,]+)/)[1].split(';').filter((n) => n !== 'host' && !n.startsWith('x-amz-')).map((n) => [n, got[n]]));
    const d = got['x-amz-date']; const date = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`);
    const want = signV4({ method: req.method, url: `http://${got.host}${req.url}`, headers: signed, payloadHash: got['x-amz-content-sha256'], accessKeyId: KEY, secretAccessKey: SECRET, region: 'ru-central1', date });
    if (want.authorization !== got.authorization) { res.statusCode = 403; return res.end('<Error><Code>SignatureDoesNotMatch</Code><Message>bad signature</Message></Error>'); }
    const key = decodeURIComponent(u.pathname).replace(/^\/bkt\/?/, '');
    if (req.method === 'PUT') {
      const b = await body(req);
      if (sha(b) !== got['x-amz-content-sha256']) { res.statusCode = 400; return res.end('<Error><Code>XAmzContentSHA256Mismatch</Code><Message>hash</Message></Error>'); }
      objects.set(key, b); res.statusCode = 200; return res.end();
    }
    if (req.method === 'HEAD') { const o = objects.get(key); res.statusCode = o ? 200 : 404; if (o) res.setHeader('content-length', o.length); return res.end(); }
    if (req.method === 'DELETE') { objects.delete(key); res.statusCode = 204; return res.end(); }
    if (u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') ?? ''; const tok = Number(u.searchParams.get('continuation-token') ?? 0);
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).sort();
      const pageKeys = all.slice(tok, tok + 2); const more = tok + 2 < all.length;
      res.setHeader('content-type', 'application/xml');
      return res.end(`<?xml version="1.0"?><ListBucketResult>${pageKeys.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><LastModified>2026-11-29T01:02:03.000Z</LastModified><Size>${objects.get(k).length}</Size></Contents>`).join('')}<IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${tok + 2}</NextContinuationToken>` : ''}</ListBucketResult>`);
    }
    const o = objects.get(key); if (!o) { res.statusCode = 404; return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
    res.end(o);
  });
  await new Promise((r) => s3.listen(0, '127.0.0.1', r));
  s3url = `http://127.0.0.1:${s3.address().port}`;
});
afterAll(() => { s3?.close(); dav?.close(); rmSync(tmp, { recursive: true, force: true }); });

const s3dest = (extra = {}) => ({ id: 'y', type: 's3', config: { endpoint: s3url, region: 'ru-central1', bucket: 'bkt', prefix: 'das', accessKeyId: 'env:AK', secretAccessKey: 'env:SK', ...extra } });
const env = { AK: KEY, SK: SECRET };

describe('s3 target', () => {
  it('uploads, lists (with paging), fetches, removes; works in a sub-folder', async () => {
    const t = createRemoteTarget(s3dest(), { env });
    await t.preflight();
    const put = await t.put(file, NAME);
    expect(put.verified).toBe('hash'); expect(put.sha256).toBe(sha(payload));
    for (let i = 0; i < 4; i += 1) await t.put(file, `backup-2026-11-0${i + 1}T01-02-03-004Z.zip.enc`);
    const list = await t.list();
    expect(list).toHaveLength(5);
    expect(list.find((f) => f.name === NAME).size).toBe(payload.length);
    const out = path.join(tmp, 'got.bin'); await t.fetch(NAME, out);
    expect(readFileSync(out).equals(payload)).toBe(true);
    await t.remove(NAME);
    expect((await t.list()).some((f) => f.name === NAME)).toBe(false);
    const a = createRemoteTarget(s3dest(), { env, subdir: 'audit', filter: (n) => n.endsWith('.gz') });
    await a.preflight(); await a.put(file, 'seg.ndjson.gz');
    expect((await a.list()).map((f) => f.name)).toEqual(['seg.ndjson.gz']);
    expect(objects.has('das/audit/seg.ndjson.gz')).toBe(true);
  });
  it('reports a wrong secret with the server code, and prunes by retention', async () => {
    const bad = createRemoteTarget(s3dest(), { env: { AK: KEY, SK: 'nope' } });
    await expect(bad.preflight()).rejects.toThrow(/403 SignatureDoesNotMatch/);
    const t = createRemoteTarget(s3dest(), { env });
    const removed = await pruneTarget(t, { retentionDays: 1, minKeep: 1 });
    expect(removed.length).toBeGreaterThan(0);
  });
  it('refuses plain http to a non-loopback host and URLs with credentials', () => {
    expect(() => createRemoteTarget(s3dest({ endpoint: 'http://storage.example' }), { env })).toThrow(/plain http/);
    expect(() => createRemoteTarget(s3dest({ endpoint: 'https://u:p@storage.example' }), { env })).toThrow(/inside the URL/);
  });
  it('lists through listRemoteBackups and passes the connection check', async () => {
    const l = await listRemoteBackups([s3dest()], { env });
    expect(l.length).toBeGreaterThan(0); expect(l[0].path).toContain('s3://bkt/das/');
    const r = await testStorageTarget(s3dest(), { createTarget: (d, o) => createRemoteTarget(d, { ...o, env }) });
    expect(r.ok, JSON.stringify(r.steps)).toBe(true);
  });
});

// ---- fake WebDAV (Nextcloud style)
const files = new Map(); const dirs = new Set(['/dav/files/u', '/dav/files/u/backups']); let dav, davUrl;
beforeAll(async () => {
  dav = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Basic ${Buffer.from('u:pw').toString('base64')}`) { res.statusCode = 401; return res.end(); }
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '');
    const entry = (href, isDir, size = 0) => `<d:response><d:href>${href.split('/').map(encodeURIComponent).join('/')}${isDir ? '/' : ''}</d:href><d:propstat><d:prop>${isDir ? '<d:resourcetype><d:collection/></d:resourcetype>' : `<d:resourcetype/><d:getcontentlength>${size}</d:getcontentlength><d:getlastmodified>Sun, 29 Nov 2026 01:02:03 GMT</d:getlastmodified>`}</d:prop></d:propstat></d:response>`;
    if (req.method === 'PROPFIND') {
      await body(req);
      if (dirs.has(p)) {
        const kids = depth1(p);
        res.statusCode = 207; return res.end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${entry(p, true)}${req.headers.depth === '1' ? kids : ''}</d:multistatus>`);
      }
      if (files.has(p)) { res.statusCode = 207; return res.end(`<d:multistatus xmlns:d="DAV:">${entry(p, false, files.get(p).length)}</d:multistatus>`); }
      res.statusCode = 404; return res.end();
    }
    if (req.method === 'MKCOL') { dirs.add(p); res.statusCode = 201; return res.end(); }
    if (req.method === 'PUT') { files.set(p, await body(req)); res.statusCode = 201; return res.end(); }
    if (req.method === 'MOVE') { const dest = decodeURIComponent(new URL(req.headers.destination).pathname); files.set(dest, files.get(p)); files.delete(p); res.statusCode = 201; return res.end(); }
    if (req.method === 'DELETE') { files.delete(p); res.statusCode = 204; return res.end(); }
    if (req.method === 'GET') { const f = files.get(p); res.statusCode = f ? 200 : 404; return res.end(f); }
    res.statusCode = 405; res.end();
  });
  function depth1(p) { return [...files.keys()].filter((k) => path.posix.dirname(k) === p).map((k) => entry2(k)).join('') + [...dirs].filter((k) => path.posix.dirname(k) === p && k !== p).map((k) => `<d:response><d:href>${k}/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>`).join(''); }
  function entry2(k) { return `<d:response><d:href>${k.split('/').map(encodeURIComponent).join('/')}</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>${files.get(k).length}</d:getcontentlength><d:getlastmodified>Sun, 29 Nov 2026 01:02:03 GMT</d:getlastmodified></d:prop></d:propstat></d:response>`; }
  await new Promise((r) => dav.listen(0, '127.0.0.1', r));
  davUrl = `http://127.0.0.1:${dav.address().port}/dav/files/u`;
});
const davDest = (extra = {}) => ({ id: 'nc', type: 'webdav', config: { url: davUrl, remotePath: 'backups', username: 'u', password: 'env:P', ...extra } });

describe('webdav target', () => {
  const e = { P: 'pw' };
  it('uploads under .tmp, verifies, moves; lists, fetches, removes; makes the sub-folder', async () => {
    const t = createRemoteTarget(davDest(), { env: e });
    await t.preflight();
    const put = await t.put(file, NAME);
    expect(put.verified).toBe('hash');
    expect([...files.keys()].some((k) => k.endsWith('.tmp'))).toBe(false);
    expect((await t.list()).map((f) => f.name)).toEqual([NAME]);
    const out = path.join(tmp, 'dav.bin'); await t.fetch(NAME, out);
    expect(readFileSync(out).equals(payload)).toBe(true);
    await t.remove(NAME);
    expect(await t.list()).toEqual([]);
    const a = createRemoteTarget(davDest(), { env: e, subdir: 'audit', filter: () => true });
    await a.preflight();
    expect(dirs.has('/dav/files/u/backups/audit')).toBe(true);
    await a.put(file, 'seg.gz'); expect((await a.list()).map((f) => f.name)).toEqual(['seg.gz']);
  });
  it('fails clearly on a wrong password and on a missing folder', async () => {
    await expect(createRemoteTarget(davDest(), { env: { P: 'bad' } }).preflight()).rejects.toThrow(/401/);
    await expect(createRemoteTarget(davDest({ remotePath: 'missing' }), { env: e }).preflight()).rejects.toThrow(/does not exist/);
  });
  it('passes the connection check', async () => {
    const r = await testStorageTarget(davDest(), { createTarget: (d, o) => createRemoteTarget(d, { ...o, env: e }) });
    expect(r.ok, JSON.stringify(r.steps)).toBe(true);
  });
});

// ---- rclone: a small stand-in program with the same command line, over a local folder
// the stand-in is a node script with a shebang: Windows cannot run that as a program (EFTYPE)
describe.skipIf(process.platform === 'win32')('rclone target', () => {
  const store = path.join(tmp, 'rc'); mkdirSync(store);
  const bin = path.join(tmp, 'fake-rclone.mjs');
  writeFileSync(bin, `#!/usr/bin/env node
import fs from 'node:fs'; import path from 'node:path';
const [cmd, ...a] = process.argv.slice(2);
const loc = (s) => s.startsWith('fake:') ? path.join(${JSON.stringify(store)}, s.slice(5)) : s;
if (cmd === 'version') console.log('rclone v1.99');
else if (cmd === 'lsjson') { const d = loc(a.filter((x) => !x.startsWith('--') && x !== '1').pop()); if (!fs.existsSync(d)) { console.error('directory not found'); process.exit(3); } console.log(JSON.stringify(fs.readdirSync(d).map((n) => { const s = fs.statSync(path.join(d, n)); return { Name: n, Path: n, Size: s.size, ModTime: s.mtime.toISOString(), IsDir: s.isDirectory() }; }))); }
else if (cmd === 'mkdir') fs.mkdirSync(loc(a[0]), { recursive: true });
else if (cmd === 'copyto') fs.copyFileSync(loc(a[0]), loc(a[1]));
else if (cmd === 'moveto') fs.renameSync(loc(a[0]), loc(a[1]));
else if (cmd === 'deletefile') fs.unlinkSync(loc(a[0]));
else process.exit(2);
`);
  chmodSync(bin, 0o755);
  const dest = (extra = {}) => ({ id: 'rc', type: 'rclone', config: { remote: 'fake:', binary: bin, ...extra } });
  it('copies, checks, moves, lists, fetches, removes', async () => {
    const t = createRemoteTarget(dest(), {});
    await t.preflight();
    const put = await t.put(file, NAME);
    expect(put.verified).toBe('rclone');
    expect(readdirSync(store)).toEqual([NAME]);
    expect((await t.list())[0].size).toBe(payload.length);
    const out = path.join(tmp, 'rc.bin'); await t.fetch(NAME, out);
    expect(statSync(out).size).toBe(payload.length);
    await t.remove(NAME); expect(readdirSync(store)).toEqual([]);
    const a = createRemoteTarget(dest(), { subdir: 'audit', filter: () => true });
    await a.preflight(); await a.put(file, 'seg.gz'); expect(readdirSync(path.join(store, 'audit'))).toEqual(['seg.gz']);
  });
  it('says so when rclone is not installed, and rejects odd remotes', async () => {
    await expect(createRemoteTarget(dest({ binary: path.join(tmp, 'nope') }), {}).preflight()).rejects.toThrow(/not installed/);
    expect(StorageTargetSchema.safeParse({ id: 'x', type: 'rclone', config: { remote: '--evil' } }).success).toBe(false);
  });
});

describe('configuration', () => {
  it('accepts the new types and describes them without secrets', () => {
    const s3 = StorageTargetSchema.parse(s3dest({ endpoint: 'https://storage.yandexcloud.net' }));
    expect(describePlace(s3)).toBe('s3://bkt/das (storage.yandexcloud.net)');
    const wd = StorageTargetSchema.parse(davDest({ url: 'https://cloud.example/remote.php/dav/files/u' }));
    expect(describePlace(wd)).toBe('webdav https://cloud.example/remote.php/dav/files/u/backups');
    expect(StorageTargetSchema.safeParse(s3dest({ secretAccessKey: 'literal-secret' })).success).toBe(false);
    expect(StorageTargetSchema.safeParse({ id: 'w', type: 'webdav', config: { url: 'https://x.example' } }).success).toBe(false);
  });
});
