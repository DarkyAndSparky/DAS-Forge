import path from 'node:path';
import os from 'node:os';
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { removeOrphanUploads } from './upload-quota.js';
import { storeUpload, removeUpload, SAFE_STORED_NAME, generateSafeFilename } from './upload-storage.js';
import { createRemoteTarget } from '../scheduler/backup-remote.js';
import { describePlace } from '../storage/registry.js';

/**
 * Where stored uploads live (C3). One small interface, so the application code does not care whether the files sit in a folder
 * of this machine or in a place every node of a cluster can reach:
 *
 *   put(buffer, detectedType) -> Promise<{ filename }>   writes under a server-generated name (never the client's)
 *   open(filename)            -> Promise<{ size, stream, done() } | null>   null when the file is not there
 *   remove(filename)          -> Promise<boolean>
 *   describe()                -> string                  where it writes, for people (no secrets)
 *   local                     -> string | null           the folder, for a local store (quota and backup use it)
 *
 * Two kinds:
 *  - `createLocalUploadStore(dir)`   a folder of this machine (default);
 *  - `createTargetUploadStore(...)`  any `storage.targets` entry that can read back: a mounted share, SFTP, S3, WebDAV, rclone.
 *
 * Only names of the exact shape `generateSafeFilename()` makes ever reach a place (checked on every call).
 */

/**
 * @typedef {object} UploadStore
 * @property {string|null} local
 * @property {() => string} describe
 * @property {(buffer: Buffer, type: string) => Promise<{filename: string}>} put
 * @property {(filename: string) => Promise<{size: number, stream: import('node:stream').Readable, done: () => void}|null>} open
 * @property {(filename: string) => Promise<boolean>} remove
 * @property {() => Promise<Array<{name: string, size: number, mtimeMs: number}>>} list - stored files (for the sweep of files no row refers to)
 */

/** @param {string} dir @returns {UploadStore} */
export function createLocalUploadStore(dir) {
  const root = path.resolve(dir);
  return {
    local: root,
    describe: () => root,
    async put(buffer, type) { const { filename } = storeUpload(buffer, root, type); return { filename }; },
    async open(filename) {
      if (typeof filename !== 'string' || !SAFE_STORED_NAME.test(filename)) return null;
      const file = path.join(root, filename);
      let size;
      try { size = statSync(file).size; } catch { return null; }
      return { size, stream: createReadStream(file), done: () => {} };
    },
    async remove(filename) { return removeUpload(root, filename); },
    async list() {
      if (!existsSync(root)) return [];
      const out = [];
      for (const e of readdirSync(root, { withFileTypes: true })) {
        if (!e.isFile() || !SAFE_STORED_NAME.test(e.name)) continue;
        try { const st = statSync(path.join(root, e.name)); out.push({ name: e.name, size: st.size, mtimeMs: st.mtimeMs }); } catch { /* removed meanwhile */ }
      }
      return out;
    },
  };
}

/**
 * @param {any} target - from `createRemoteTarget()`: put(localFile, name), fetch(name, localFile), remove(name), describe()
 * @param {object} [o]
 * @param {string} [o.tmpRoot] - where the short-lived copy of a file is made while it travels
 * @param {string|null} [o.where] - text for people: where the files are
 * @returns {UploadStore}
 */
export function createTargetUploadStore(target, { tmpRoot = os.tmpdir(), where = null } = {}) {
  if (typeof target?.fetch !== 'function') throw new TypeError('this storage target cannot be read back, so it cannot hold uploads');
  const work = () => mkdtempSync(path.join(tmpRoot, 'das-upl-'));
  // The target proves itself first (a mounted share is really mounted, the sub-folder exists, the server answers); a failure is tried again next time.
  let ready = null;
  const ensure = () => (ready ??= Promise.resolve().then(() => target.preflight?.()).catch((e) => { ready = null; throw e; }));
  return {
    local: null,
    describe: () => where ?? target.describe?.() ?? 'remote storage',
    async put(buffer, type) {
      await ensure();
      const filename = generateSafeFilename(type);
      const dir = work();
      try {
        const tmp = path.join(dir, filename);
        writeFileSync(tmp, buffer, { mode: 0o600 });
        await target.put(tmp, filename);
      } finally { rmSync(dir, { recursive: true, force: true }); }
      return { filename };
    },
    async open(filename) {
      if (typeof filename !== 'string' || !SAFE_STORED_NAME.test(filename)) return null;
      await ensure();
      const dir = work();
      const tmp = path.join(dir, filename);
      const done = () => rmSync(dir, { recursive: true, force: true });
      try { await target.fetch(filename, tmp); } catch { done(); return null; }
      if (!existsSync(tmp)) { done(); return null; }
      return { size: statSync(tmp).size, stream: createReadStream(tmp), done };
    },
    async remove(filename) {
      if (typeof filename !== 'string' || !SAFE_STORED_NAME.test(filename)) return false;
      try { await ensure(); await target.remove(filename); return true; } catch { return false; }
    },
    async list() {
      await ensure();
      return (await target.list()).filter((f) => SAFE_STORED_NAME.test(f.name)).map((f) => ({ name: f.name, size: f.size ?? 0, mtimeMs: f.mtimeMs ?? 0 }));
    },
  };
}

/** A folder path or a store: always a store. @param {string|UploadStore} x @returns {UploadStore} */
export function asUploadStore(x) {
  if (x && typeof x === 'object' && typeof x.put === 'function' && typeof x.open === 'function') return x;
  if (typeof x === 'string' && x) return createLocalUploadStore(x);
  throw new TypeError('uploads: a folder path or an upload store is required');
}

/**
 * The store the configuration asks for: `uploads.target` names an entry of `storage.targets`; without it, the local folder.
 * @param {Record<string, any>} appConfig
 * @param {object} o
 * @param {string} o.localDir
 * @param {Record<string, string|undefined>} [o.env]
 * @param {string} [o.baseDir] - folder relative target paths are resolved against
 * @param {string} [o.subdir='uploads'] - sub-folder inside a shared place (the logos use 'branding')
 * @returns {UploadStore}
 */
export function createUploadStoreFromConfig(appConfig, { localDir, env = process.env, baseDir = process.cwd(), subdir = 'uploads' }) {
  const id = appConfig?.uploads?.target;
  if (!id) return createLocalUploadStore(localDir);
  const t = (appConfig?.storage?.targets ?? []).find((x) => x.id === id);
  if (!t) throw new Error(`uploads.target "${id}" is not in storage.targets`);
  if (t.type === 'local') return createLocalUploadStore(path.resolve(baseDir, t.path));
  const dest = (t.type === 'mount' && t.path) ? { ...t, path: path.resolve(baseDir, t.path) } : t;
  const localCheckPath = existsSync(localDir) ? localDir : baseDir; // a "share" on the same disk as the data is no shared place
  return createTargetUploadStore(createRemoteTarget(dest, { env, subdir, filter: (n) => SAFE_STORED_NAME.test(n), localCheckPath }), { where: describePlace(t) });
}

/** Removes a stored upload from a folder or a store. @param {string|UploadStore} storageDir @param {string} filename @returns {Promise<boolean>} */
export async function removeUploadFrom(storageDir, filename) { return asUploadStore(storageDir).remove(filename); }

/**
 * Deletes the files of a store that no database row refers to (a crash between "file written" and "row written", a deleted record).
 * `referenced` is every stored name still in use. A file younger than `minAgeMs`, or whose age the place does not tell, is never touched.
 * Pass `dryRun: true` to only report. @param {string|UploadStore} storageDir
 * @param {Iterable<string>} referenced
 * @param {{minAgeMs?: number, now?: number, dryRun?: boolean}} [o]
 * @returns {Promise<{removed: number, bytes: number, names: string[]}>}
 */
export async function removeOrphanUploadsFrom(storageDir, referenced, { minAgeMs = 3_600_000, now = Date.now(), dryRun = false } = {}) {
  const store = asUploadStore(storageDir);
  if (store.local) return removeOrphanUploads(store.local, referenced, /** @type {any} */ ({ minAgeMs, now, dryRun }));
  const used = referenced instanceof Set ? referenced : new Set(referenced);
  const names = []; let bytes = 0;
  for (const f of await store.list()) {
    if (used.has(f.name) || !f.mtimeMs || now - f.mtimeMs < minAgeMs) continue;
    if (!dryRun && !(await store.remove(f.name))) continue;
    names.push(f.name); bytes += f.size;
  }
  return { removed: names.length, bytes, names };
}
