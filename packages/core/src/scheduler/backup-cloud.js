import { createHmac, createHash } from 'node:crypto';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';

import { S3DestinationConfigSchema, WebdavDestinationConfigSchema, RcloneDestinationConfigSchema } from '../config/schema.js';
import { resolveEnvRef } from '../logs/sinks.js';
import { trimTrailingSlashes } from '../util/trim-slashes.js';
import { assertPlainName, assertSubdir, hashFile, hashStream, isBackupFileName } from './backup-remote.js';

/**
 * Storage targets that live in a cloud or behind a web protocol, written with node:crypto / node:http only (no SDK):
 *   - `s3`      any S3-compatible store (Yandex Object Storage, MinIO, Ceph, AWS) - requests signed with AWS Signature V4;
 *   - `webdav`  WebDAV (Nextcloud / ownCloud, Yandex Disk over WebDAV, a NAS, Apache/nginx dav);
 *   - `rclone`  the installed `rclone` program with one of its configured remotes (Google Drive, OneDrive, Dropbox, ... 70+ services).
 * Same interface as the mount and SFTP targets (preflight, put, list, remove, fetch, close).
 *
 * Rules: secrets are `env:NAME` references; plain http is refused except for a loopback address (or `allowHttp`); an object is
 * never visible under its final name until it is complete and checked (S3: the PUT itself is atomic and the server checks the
 * announced SHA-256; WebDAV: upload under `.tmp`, check, MOVE; rclone: copy under `.tmp`, check size, move).
 */

const MAX_TEXT = 8 * 1024 * 1024;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function assertUrl(raw, allowHttp, what) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`${what}: "${String(raw).slice(0, 80)}" is not a valid URL`); }
  if (u.username || u.password) throw new Error(`${what}: no user name or password inside the URL - use the username/password settings (env:NAME)`);
  if (u.protocol === 'http:' && !allowHttp && !LOOPBACK.has(u.hostname)) throw new Error(`${what}: plain http would send the credentials unencrypted - use https (allowHttp only for tests)`);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`${what}: only http(s) is supported`);
  return u;
}

/** One request; a stream or a buffer body; resolves with the response stream (the caller reads or drains it). */
export function httpRequest(url, { method = 'GET', headers = {}, body = null, timeoutMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method, headers }, (res) => resolve(res));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no answer from ${u.host} within ${Math.round(timeoutMs / 1000)} s`)));
    req.on('error', reject);
    if (body && typeof body.pipe === 'function') { body.on('error', (e) => req.destroy(e)); body.pipe(req); } else req.end(body ?? undefined);
  });
}
async function readText(res) {
  const chunks = []; let n = 0;
  for await (const c of res) { n += c.length; if (n > MAX_TEXT) { res.destroy(); throw new Error('the answer is unexpectedly large'); } chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
const drain = (res) => { res.resume(); };
const xmlText = (block, tag) => { const m = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'i').exec(block); return m ? m[1] : null; };
const unxml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>[\\s\\S]*?</(?:\\w+:)?${tag}>`, 'gi'))].map((m) => m[0]);
const errText = (s) => String(s).replace(/\s+/g, ' ').slice(0, 200);

// ---------------------------------------------------------------------- AWS Signature V4

const sha256hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const rfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Signs a request with AWS Signature Version 4 (header form). `headers` are the extra headers to sign (e.g. Range);
 * Host, x-amz-date and x-amz-content-sha256 are added. Returns every header to send.
 */
export function signV4({ method, url, headers = {}, payloadHash, accessKeyId, secretAccessKey, region, service = 's3', date = new Date() }) {
  const u = new URL(url);
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const all = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: u.host, 'x-amz-date': amzDate, 'x-amz-content-sha256': payloadHash };
  const names = Object.keys(all).sort();
  const canonicalHeaders = names.map((n) => `${n}:${all[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalUri = u.pathname.split('/').map((seg) => rfc3986(decodeURIComponent(seg))).join('/') || '/';
  const query = [...u.searchParams.entries()].map(([k, v]) => [rfc3986(k), rfc3986(v)]).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [method, canonicalUri, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

// ---------------------------------------------------------------------- S3

export function createS3Target(destination, { env = process.env, subdir = '', filter = isBackupFileName } = {}) {
  const cfg = S3DestinationConfigSchema.parse(destination.config ?? {});
  const sub = assertSubdir(subdir);
  const endpoint = assertUrl(cfg.endpoint, cfg.allowHttp, `storage "${destination.id}" (s3) endpoint`);
  const dirPrefix = [trimTrailingSlashes(cfg.prefix).replace(/^\/+/, ''), sub].filter(Boolean).join('/');
  const listPrefix = dirPrefix ? `${dirPrefix}/` : '';
  const keyOf = (name) => `${listPrefix}${assertPlainName(name)}`;
  const creds = () => ({ accessKeyId: resolveEnvRef(cfg.accessKeyId, env), secretAccessKey: resolveEnvRef(cfg.secretAccessKey, env) });

  function urlFor(key, query = '') {
    const path = key.split('/').map(rfc3986).join('/');
    const host = cfg.pathStyle ? endpoint.host : `${cfg.bucket}.${endpoint.host}`;
    const base = cfg.pathStyle ? `/${rfc3986(cfg.bucket)}${path ? `/${path}` : ''}` : `/${path}`;
    return `${endpoint.protocol}//${host}${trimTrailingSlashes(endpoint.pathname)}${base}${query ? `?${query}` : ''}`;
  }
  async function call(method, url, { payloadHash = sha256hex(''), headers = {}, body = null } = {}) {
    const signed = signV4({ method, url, headers, payloadHash, region: cfg.region, ...creds() });
    return httpRequest(url, { method, headers: signed, body, timeoutMs: cfg.timeoutMs });
  }
  async function fail(res, what) {
    const text = await readText(res).catch(() => '');
    const code = xmlText(text, 'Code'); const msg = xmlText(text, 'Message');
    throw new Error(`${what}: HTTP ${res.statusCode}${code ? ` ${unxml(code)}` : ''}${msg ? ` - ${errText(unxml(msg))}` : ''}`);
  }
  async function page(token) {
    const q = ['list-type=2', `prefix=${rfc3986(listPrefix)}`, 'delimiter=%2F', ...(token ? [`continuation-token=${rfc3986(token)}`] : [])].sort().join('&');
    const res = await call('GET', urlFor('', q));
    if (res.statusCode !== 200) await fail(res, `listing s3://${cfg.bucket}/${listPrefix}`);
    return readText(res);
  }

  return {
    id: destination.id,
    type: 's3',
    options: cfg,
    describe: () => `s3://${cfg.bucket}/${listPrefix}`,
    async preflight() { await page(null); },
    async put(localFile, name) {
      const key = keyOf(name);
      const sourceHash = await hashFile(localFile);
      const bytes = statSync(localFile).size;
      // The server recomputes the SHA-256 of what it received and refuses the object if it differs from the one announced here.
      const res = await call('PUT', urlFor(key), { payloadHash: sourceHash, headers: { 'content-length': bytes, 'content-type': 'application/octet-stream' }, body: createReadStream(localFile) });
      if (res.statusCode !== 200) await fail(res, `uploading ${name}`);
      drain(res);
      const head = await call('HEAD', urlFor(key));
      drain(head);
      if (head.statusCode !== 200 || Number(head.headers['content-length']) !== bytes) {
        await call('DELETE', urlFor(key)).then(drain, () => {});
        throw new Error(`size mismatch on the server after uploading ${name}`);
      }
      return { location: `s3://${cfg.bucket}/${key}`, bytes, sha256: sourceHash, verified: 'hash' };
    },
    async list() {
      const out = []; let token = null;
      do {
        const xml = await page(token);
        for (const c of blocks(xml, 'Contents')) {
          const key = unxml(xmlText(c, 'Key') ?? '');
          const name = key.slice(listPrefix.length);
          if (!key.startsWith(listPrefix) || name === '' || name.includes('/') || !filter(name)) continue;
          out.push({ name, size: Number(xmlText(c, 'Size') ?? 0), mtimeMs: Date.parse(xmlText(c, 'LastModified') ?? '') || 0 });
        }
        token = /true/i.test(xmlText(xml, 'IsTruncated') ?? '') ? unxml(xmlText(xml, 'NextContinuationToken') ?? '') || null : null;
      } while (token);
      return out;
    },
    async remove(name) {
      const res = await call('DELETE', urlFor(keyOf(name)));
      if (res.statusCode !== 204 && res.statusCode !== 200) await fail(res, `removing ${name}`);
      drain(res);
    },
    async fetch(name, localFile) {
      const res = await call('GET', urlFor(keyOf(name)));
      if (res.statusCode !== 200) await fail(res, `downloading ${name}`);
      await pipeline(res, createWriteStream(localFile, { mode: 0o600 }));
    },
    async close() {},
  };
}

// ---------------------------------------------------------------------- WebDAV

export function createWebdavTarget(destination, { env = process.env, subdir = '', filter = isBackupFileName } = {}) {
  const cfg = WebdavDestinationConfigSchema.parse(destination.config ?? {});
  const sub = assertSubdir(subdir);
  const base = assertUrl(cfg.url, cfg.allowHttp, `storage "${destination.id}" (webdav) url`);
  const root = new URL(base.href);
  root.pathname = trimTrailingSlashes(`${trimTrailingSlashes(base.pathname)}/${[...cfg.remotePath.split('/').filter(Boolean)].map(rfc3986).join('/')}`);
  const dirUrl = () => `${root.origin}${root.pathname}${sub ? `/${rfc3986(sub)}` : ''}`;
  const fileUrl = (name) => `${dirUrl()}/${rfc3986(assertPlainName(name))}`;
  const auth = () => (cfg.bearerToken ? `Bearer ${resolveEnvRef(cfg.bearerToken, env)}` : `Basic ${Buffer.from(`${cfg.username}:${resolveEnvRef(cfg.password, env)}`).toString('base64')}`);
  const call = (method, url, { headers = {}, body = null } = {}) => httpRequest(url, { method, headers: { authorization: auth(), ...headers }, body, timeoutMs: cfg.timeoutMs });
  const PROP = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>';
  const propfind = (url, depth) => call('PROPFIND', url, { headers: { depth: String(depth), 'content-type': 'application/xml' }, body: Buffer.from(PROP) });
  async function fail(res, what) {
    const text = await readText(res).catch(() => '');
    throw new Error(`${what}: HTTP ${res.statusCode}${text ? ` - ${errText(text.replace(/<[^>]*>/g, ' '))}` : ''}`);
  }
  async function sizeOf(url) {
    const res = await propfind(url, 0);
    if (res.statusCode !== 207) { await fail(res, 'checking the uploaded file'); }
    return Number(xmlText(await readText(res), 'getcontentlength') ?? -1);
  }

  return {
    id: destination.id,
    type: 'webdav',
    options: cfg,
    describe: () => dirUrl(),
    async preflight() {
      const parent = new URL(dirUrl()); if (sub) parent.pathname = parent.pathname.replace(/\/[^/]+$/, '');
      const res = await propfind(parent.href, 0);
      if (res.statusCode === 404) { drain(res); throw new Error(`${parent.href} does not exist on the server (create the folder first; the job only writes inside it)`); }
      if (res.statusCode !== 207) await fail(res, `opening ${parent.href}`);
      drain(res);
      if (sub) {
        const r2 = await propfind(dirUrl(), 0);
        drain(r2);
        if (r2.statusCode === 404) {
          const mk = await call('MKCOL', dirUrl());
          if (mk.statusCode !== 201) await fail(mk, `creating the folder ${sub}`);
          drain(mk);
        } else if (r2.statusCode !== 207) throw new Error(`opening ${dirUrl()}: HTTP ${r2.statusCode}`);
      }
    },
    async put(localFile, name) {
      const finalUrl = fileUrl(name); const tmpUrl = `${finalUrl}.tmp`;
      const sourceHash = await hashFile(localFile);
      const bytes = statSync(localFile).size;
      try {
        const up = await call('PUT', tmpUrl, { headers: { 'content-length': bytes, 'content-type': 'application/octet-stream' }, body: createReadStream(localFile) });
        if (![200, 201, 204].includes(up.statusCode)) await fail(up, `uploading ${name}`);
        drain(up);
        const got = await sizeOf(tmpUrl);
        if (got !== bytes) throw new Error(`size mismatch on the server (${got} != ${bytes})`);
        if (cfg.verify === 'hash') {
          const back = await call('GET', tmpUrl);
          if (back.statusCode !== 200) await fail(back, 'reading the file back');
          if ((await hashStream(back)) !== sourceHash) throw new Error('checksum mismatch on the server');
        }
        const mv = await call('MOVE', tmpUrl, { headers: { destination: finalUrl, overwrite: 'T' } });
        if (![200, 201, 204].includes(mv.statusCode)) await fail(mv, `renaming ${name}`);
        drain(mv);
      } catch (err) {
        await call('DELETE', tmpUrl).then(drain, () => {});
        throw err;
      }
      return { location: finalUrl, bytes, sha256: sourceHash, verified: cfg.verify };
    },
    async list() {
      const res = await propfind(`${dirUrl()}/`, 1);
      if (res.statusCode !== 207) await fail(res, `listing ${dirUrl()}`);
      const xml = await readText(res);
      const out = [];
      for (const r of blocks(xml, 'response')) {
        if (/<(?:\w+:)?collection\b/i.test(r)) continue;
        const href = xmlText(r, 'href'); if (!href) continue;
        let name; try { name = decodeURIComponent(unxml(href).split('/').filter(Boolean).pop() ?? ''); } catch { continue; }
        if (!name || !filter(name)) continue;
        out.push({ name, size: Number(xmlText(r, 'getcontentlength') ?? 0), mtimeMs: Date.parse(xmlText(r, 'getlastmodified') ?? '') || 0 });
      }
      return out;
    },
    async remove(name) {
      const res = await call('DELETE', fileUrl(name));
      if (![200, 204].includes(res.statusCode)) await fail(res, `removing ${name}`);
      drain(res);
    },
    async fetch(name, localFile) {
      const res = await call('GET', fileUrl(name));
      if (res.statusCode !== 200) await fail(res, `downloading ${name}`);
      await pipeline(res, createWriteStream(localFile, { mode: 0o600 }));
    },
    async close() {},
  };
}

// ---------------------------------------------------------------------- rclone

function runProgram(bin, args, { timeoutMs, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true });
    let out = ''; let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${bin} did not finish within ${Math.round(timeoutMs / 1000)} s`)); }, timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < MAX_TEXT) out += d; });
    child.stderr.on('data', (d) => { if (err.length < 65536) err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e.code === 'ENOENT' ? new Error(`"${bin}" is not installed or not in PATH (install it: https://rclone.org/install/ , source https://github.com/rclone/rclone ; or set config.binary to its full path)`) : e); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

export function createRcloneTarget(destination, { env = process.env, subdir = '', filter = isBackupFileName } = {}) {
  const cfg = RcloneDestinationConfigSchema.parse(destination.config ?? {});
  const sub = assertSubdir(subdir);
  const join = (a, b) => (a.endsWith(':') || a.endsWith('/') ? `${a}${b}` : `${a}/${b}`);
  const base = cfg.remote;
  const dir = sub ? join(base, sub) : base;
  const run = async (args) => {
    const r = await runProgram(cfg.binary, args, { timeoutMs: cfg.timeoutMs, env });
    if (r.code !== 0) throw new Error(`rclone ${args[0]} failed (exit ${r.code}): ${errText(r.err) || 'no message'}`);
    return r.out;
  };
  async function list() {
    const items = JSON.parse((await run(['lsjson', '--files-only', dir])) || '[]');
    return items.filter((i) => !i.IsDir && filter(i.Name)).map((i) => ({ name: i.Name, size: Number(i.Size), mtimeMs: Date.parse(i.ModTime) || 0 }));
  }

  return {
    id: destination.id,
    type: 'rclone',
    options: cfg,
    describe: () => dir,
    async preflight() {
      await run(['version']);
      await run(['lsjson', '--max-depth', '1', base]);
      if (sub) await run(['mkdir', dir]);
    },
    async put(localFile, name) {
      assertPlainName(name);
      const finalName = join(dir, name); const tmp = `${finalName}.tmp`;
      const sourceHash = await hashFile(localFile);
      const bytes = statSync(localFile).size;
      try {
        await run(['copyto', localFile, tmp]); // rclone compares checksums (or sizes where the service has none) after the transfer
        const seen = (await run(['lsjson', '--files-only', dir]).then((t) => JSON.parse(t || '[]'))).find((i) => i.Name === `${name}.tmp`);
        if (!seen || Number(seen.Size) !== bytes) throw new Error(`size mismatch on the remote (${seen?.Size ?? 'missing'} != ${bytes})`);
        await run(['moveto', tmp, finalName]);
      } catch (err) {
        await run(['deletefile', tmp]).catch(() => {});
        throw err;
      }
      return { location: `rclone:${finalName}`, bytes, sha256: sourceHash, verified: 'rclone' };
    },
    list,
    async remove(name) { await run(['deletefile', join(dir, assertPlainName(name))]); },
    async fetch(name, localFile) { await run(['copyto', join(dir, assertPlainName(name)), localFile]); },
    async close() {},
  };
}
