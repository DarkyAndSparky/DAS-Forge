import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, existsSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { removeOrphanUploadsFrom, createLocalUploadStore, createTargetUploadStore, createUploadStoreFromConfig, asUploadStore } from '../src/files/upload-store.js';
import { acceptUpload } from '../src/files/accept-upload.js';
import { sendUpload } from '../src/files/serve-upload.js';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'das-ust-'));
// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** A "remote place" in a folder: the same four calls a real S3/WebDAV target has. */
function fakeTarget(dir) {
  mkdirSync(dir, { recursive: true });
  return {
    describe: () => `fake://${dir}`,
    async put(localFile, name) { copyFileSync(localFile, path.join(dir, name)); },
    async fetch(name, localFile) { if (!existsSync(path.join(dir, name))) throw new Error('404'); copyFileSync(path.join(dir, name), localFile); },
    async remove(name) { unlinkSync(path.join(dir, name)); },
  };
}
const closeStream = (o) => new Promise((r) => { o.stream.once('close', r); o.stream.once('error', () => {}); o.stream.destroy(); });
const sink = () => { const chunks = []; const w = new Writable({ write(c, _e, cb) { chunks.push(c); cb(); } }); w.setHeader = () => {}; w.chunks = chunks; return w; };

describe('upload stores (C3)', () => {
  it('local store: put, open, remove, and refuses odd names', async () => {
    const store = createLocalUploadStore(tmp());
    const { filename } = await store.put(PNG, 'png');
    const o = await store.open(filename);
    expect(o.size).toBe(PNG.length);
    await closeStream(o);
    expect(await store.open('../../etc/passwd')).toBeNull();
    expect(await store.remove(filename)).toBe(true);
    expect(await store.open(filename)).toBeNull();
  });

  it('target store: the file travels through a temporary copy that is removed afterwards', async () => {
    const place = path.join(tmp(), 'share'); const work = tmp();
    const store = createTargetUploadStore(fakeTarget(place), { tmpRoot: work });
    const { filename } = await store.put(PNG, 'png');
    expect(readdirSync(place)).toEqual([filename]);
    expect(readdirSync(work)).toEqual([]);
    const o = await store.open(filename);
    expect(o.size).toBe(PNG.length);
    await closeStream(o); o.done();
    expect(readdirSync(work)).toEqual([]);
    expect(await store.open('11111111-1111-1111-1111-111111111111.png')).toBeNull(); // not there
    expect(await store.open('../x.png')).toBeNull();
    expect(await store.remove(filename)).toBe(true);
    expect(readdirSync(place)).toEqual([]);
  });

  it('acceptUpload and sendUpload work with a store, two "nodes" on one place see the same file', async () => {
    const place = path.join(tmp(), 'share');
    const nodeA = createTargetUploadStore(fakeTarget(place), { tmpRoot: tmp() });
    const nodeB = createTargetUploadStore(fakeTarget(place), { tmpRoot: tmp() });
    const r = await acceptUpload(PNG, { allowedTypes: ['png'], maxBytes: 10_000, storageDir: nodeA });
    expect(r.fullPath).toBeNull();
    const res = sink();
    expect(await sendUpload(res, nodeB, r.filename)).toBe(true);
    expect(Buffer.concat(res.chunks).length).toBeGreaterThan(0);
    expect(await sendUpload(sink(), nodeB, '22222222-2222-2222-2222-222222222222.png')).toBe(false);
  });

  it('a folder path still works everywhere (old callers)', async () => {
    const dir = tmp();
    const r = await acceptUpload(PNG, { allowedTypes: ['png'], maxBytes: 10_000, storageDir: dir });
    expect(r.fullPath).toBe(path.join(path.resolve(dir), r.filename));
    expect(existsSync(r.fullPath)).toBe(true);
    expect(asUploadStore(dir).local).toBe(path.resolve(dir));
    expect(() => asUploadStore('')).toThrow();
  });

  it('the configuration picks the store: local by default, a storage.targets entry by id', async () => {
    const base = tmp();
    expect(createUploadStoreFromConfig({}, { localDir: path.join(base, 'u') }).local).toBe(path.join(base, 'u'));
    expect(() => createUploadStoreFromConfig({ uploads: { target: 'nope' }, storage: { targets: [] } }, { localDir: base })).toThrow(/not in storage.targets/);
    const share = path.join(base, 'share'); mkdirSync(share);
    const cfg = { uploads: { target: 'nas' }, storage: { targets: [{ id: 'nas', type: 'local', path: share }] } };
    const local = createUploadStoreFromConfig(cfg, { localDir: base, baseDir: base });
    expect(local.local).toBe(share);
  });

  it('a real mounted-share target holds the files in its own sub-folder', async () => {
    const base = tmp(); const share = path.join(base, 'share'); mkdirSync(share);
    const cfg = { uploads: { target: 'nas' }, storage: { targets: [{ id: 'nas', type: 'mount', path: share, config: { allowSameDevice: true } }] } };
    const store = createUploadStoreFromConfig(cfg, { localDir: path.join(base, 'u'), baseDir: base });
    expect(store.describe()).toContain('share');
    const { filename } = await store.put(PNG, 'png');
    expect(readdirSync(path.join(share, 'uploads'))).toEqual([filename]);
    const o = await store.open(filename);
    expect(readFileSync(path.join(share, 'uploads', filename)).length).toBe(o.size);
    await closeStream(o); o.done();
    expect(await store.remove(filename)).toBe(true);
    // an unmounted share is not silently replaced by a local folder
    const gone = createUploadStoreFromConfig({ uploads: { target: 'x' }, storage: { targets: [{ id: 'x', type: 'mount', path: path.join(base, 'missing') }] } }, { localDir: base, baseDir: base });
    await expect(gone.put(PNG, 'png')).rejects.toThrow(/mounted/);
  });

  it('sweeps files no row refers to, from a shared place too (young files stay)', async () => {
    const place = path.join(tmp(), 'share');
    const target = fakeTarget(place);
    const old = Date.now() - 2 * 3_600_000;
    target.list = async () => readdirSync(place).map((name) => ({ name, size: 70, mtimeMs: name.startsWith('a') ? old : Date.now() }));
    const store = createTargetUploadStore(target, { tmpRoot: tmp() });
    const keep = '1aaaaaaa-0000-0000-0000-000000000001.png';
    const drop = 'aaaaaaaa-0000-0000-0000-000000000002.png';
    const young = 'bbbbbbbb-0000-0000-0000-000000000003.png';
    for (const n of [keep.replace('1aaa', 'aaaa'), drop, young]) writeFileSync(path.join(place, n), PNG);
    const kept = keep.replace('1aaa', 'aaaa');
    const dry = await removeOrphanUploadsFrom(store, [kept], { dryRun: true });
    expect(dry.names).toEqual([drop]);
    expect(existsSync(path.join(place, drop))).toBe(true);
    const done = await removeOrphanUploadsFrom(store, [kept]);
    expect(done).toMatchObject({ removed: 1, names: [drop] });
    expect(readdirSync(place).sort()).toEqual([kept, young].sort());
  });
});
