/**
 * The audit trail on another host (audit stage "off-site").
 *
 * Whoever takes the application host over can rewrite its database AND delete the local archive. A copy that left the machine
 * while the rows were still young is what makes the chain checkable afterwards. Every run sends the rows written since the last
 * successful run to each configured target (a mounted share or an SFTP server) as a numbered segment:
 *
 *   audit-seg-<first id, 12 digits>-<last id, 12 digits>.ndjson.gz[.enc]   one JSON row per line (all columns, hashes and seals)
 *   ... .sha256                                                              the checksum of the file as stored there
 *
 * The last line of a segment is a trailer (rows, first/last id, the hash of the last row and the `prev_hash` of the first), so
 * `verify()` can walk the segments of a target and prove that none is missing, damaged or reordered. Segments are encrypted with
 * the same container as backups (AES-256-GCM, passphrase) unless `allowUnencrypted` says otherwise; an unencrypted audit trail
 * holds logins and addresses and must not leave the host by accident.
 *
 * Every target has its own cursor (table `audit_offsite_state`): one failing target never holds the others back, and a target
 * that was down for a week catches up with the next run.
 */
import { createWriteStream, createReadStream, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createGzip, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asyncDb } from '../database/async.js';
import { ensureAuditTableAsync } from './async.js';
import { createRemoteTarget } from '../scheduler/backup-remote.js';
import { buildStorageRegistry } from '../storage/registry.js';
import { encryptBackupFile, decryptBackupFile, MIN_BACKUP_KEY_LENGTH } from '../scheduler/backup-crypto.js';

export const SEGMENT_FILE = /^audit-seg-(\d{12})-(\d{12})\.ndjson\.gz(\.enc)?(\.sha256)?$/;
export const isSegmentName = (name) => SEGMENT_FILE.test(name);
/** The folder inside a target where audit segments live (backups stay in the root). */
export const SEGMENT_SUBDIR = 'audit';

const pad = (n) => String(n).padStart(12, '0');
const PAGE = 2000;

const STATE_DDL = `CREATE TABLE IF NOT EXISTS audit_offsite_state (
  target_id TEXT PRIMARY KEY,
  last_id INTEGER NOT NULL DEFAULT 0,
  last_hash TEXT,
  last_ok_at TEXT,
  last_error TEXT,
  last_error_at TEXT,
  segments INTEGER NOT NULL DEFAULT 0,
  bytes_total INTEGER NOT NULL DEFAULT 0
)`;

async function sha256File(file) {
  const h = createHash('sha256');
  await new Promise((resolve, reject) => { const s = createReadStream(file); s.on('data', (c) => h.update(c)); s.on('end', resolve); s.on('error', reject); });
  return h.digest('hex');
}

/**
 * @param {object} o
 * @param {Record<string, any>} o.db - a synchronous adapter or an async one
 * @param {Array<{id: string, type: string}>} o.destinations - destination objects (as in `backup.destinations`)
 * @param {string[]} o.targetIds - which of them receive the audit trail
 * @param {(destination: object, opts: object) => object} o.createTarget - `scheduler.createRemoteTarget`-compatible factory
 * @param {string|null} [o.encryptionKey]
 * @param {boolean} [o.allowUnencrypted=false]
 * @param {number} [o.maxRowsPerSegment=50000]
 * @param {string} [o.localCheckPath] - the data directory (a share on the same device is refused, as for backups)
 * @param {{info?: Function, warn?: Function}} [o.logger]
 */
export function createAuditOffsite({ db, destinations = [], targetIds = [], createTarget, encryptionKey = null, allowUnencrypted = false, maxRowsPerSegment = 50_000, localCheckPath = null, logger = null }) {
  if (!createTarget) throw new TypeError('createAuditOffsite: createTarget is required');
  if (encryptionKey && String(encryptionKey).length < MIN_BACKUP_KEY_LENGTH) throw new RangeError(`createAuditOffsite: the encryption key needs at least ${MIN_BACKUP_KEY_LENGTH} characters`);
  const a = asyncDb(db);
  const wanted = new Set(targetIds);
  const chosen = destinations.filter((d) => wanted.has(d.id));
  const unknown = targetIds.filter((id) => !destinations.some((d) => d.id === id));
  let ready = null;
  const ensure = () => (ready ??= (async () => { await ensureAuditTableAsync(a); await a.exec(STATE_DDL); })());
  const open = (d) => createTarget(d, { subdir: SEGMENT_SUBDIR, filter: isSegmentName, localCheckPath });

  async function readState(id) {
    return (await a.get('SELECT * FROM audit_offsite_state WHERE target_id = ?', [id])) ?? { target_id: id, last_id: 0, last_hash: null, last_ok_at: null, last_error: null, last_error_at: null, segments: 0, bytes_total: 0 };
  }
  async function writeState(id, patch) {
    const cur = await readState(id);
    const n = { ...cur, ...patch };
    await a.run(
      `INSERT INTO audit_offsite_state (target_id, last_id, last_hash, last_ok_at, last_error, last_error_at, segments, bytes_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(target_id) DO UPDATE SET last_id = excluded.last_id, last_hash = excluded.last_hash, last_ok_at = excluded.last_ok_at, last_error = excluded.last_error, last_error_at = excluded.last_error_at, segments = excluded.segments, bytes_total = excluded.bytes_total`,
      [id, n.last_id, n.last_hash, n.last_ok_at, n.last_error, n.last_error_at, n.segments, n.bytes_total]
    );
  }

  /** Writes rows after `afterId` (at most maxRowsPerSegment) to a gzip file; null when there are none. */
  async function writeSegment(afterId, dir) {
    const first = await a.get('SELECT id FROM audit_log WHERE id > ? ORDER BY id LIMIT 1', [afterId]);
    if (!first) return null;
    const tmp = join(dir, 'segment.ndjson.gz');
    const gz = createGzip();
    const sink = createWriteStream(tmp, { mode: 0o600 });
    gz.pipe(sink);
    const write = async (line) => { if (!gz.write(`${line}\n`)) await once(gz, 'drain'); };
    let rows = 0; let firstId = null; let lastId = null; let lastHash = null; let firstPrevHash = null; let cursor = afterId;
    try {
      while (rows < maxRowsPerSegment) {
        const page = await a.all('SELECT * FROM audit_log WHERE id > ? ORDER BY id LIMIT ?', [cursor, Math.min(PAGE, maxRowsPerSegment - rows)]);
        if (page.length === 0) break;
        for (const r of page) {
          await write(JSON.stringify(r));
          if (rows === 0) { firstId = r.id; firstPrevHash = r.prev_hash ?? null; }
          rows += 1; lastId = r.id; lastHash = r.hash ?? null;
        }
        cursor = page[page.length - 1].id;
      }
      await write(JSON.stringify({ trailer: true, segment: true, rows, firstId, lastId, lastHash, firstPrevHash, createdAt: new Date().toISOString() }));
      gz.end();
      await once(sink, 'finish');
    } catch (err) {
      gz.destroy(); sink.destroy();
      throw err;
    }
    return { file: tmp, rows, firstId, lastId, lastHash };
  }

  async function exportToTarget(d) {
    const out = { id: d.id, ok: true, rows: 0, segments: 0, lastId: 0 };
    let target = null;
    const work = mkdtempSync(join(tmpdir(), 'das-audit-seg-'));
    try {
      if (!encryptionKey && !allowUnencrypted) throw new Error('refusing to send the audit trail unencrypted: set an encryption key (backup.encryptionKey / DAS_BACKUP_KEY) or audit.offsite.allowUnencrypted');
      let st = await readState(d.id);
      out.lastId = Number(st.last_id);
      target = open(d);
      let prepared = false;
      for (;;) {
        const seg = await writeSegment(Number(st.last_id), work);
        if (!seg) break;
        if (!prepared) { await target.preflight(); prepared = true; }
        let file = seg.file;
        let name = `audit-seg-${pad(seg.firstId)}-${pad(seg.lastId)}.ndjson.gz`;
        if (encryptionKey) {
          const enc = `${seg.file}.enc`;
          await encryptBackupFile(seg.file, enc, encryptionKey);
          file = enc; name += '.enc';
        }
        const sha = await sha256File(file);
        const sidecar = join(work, 'segment.sha256');
        writeFileSync(sidecar, `${sha}  ${name}\n`, { mode: 0o600 });
        await target.put(file, name);
        await target.put(sidecar, `${name}.sha256`);
        const bytes = statSync(file).size;
        st = { ...st, last_id: seg.lastId, last_hash: seg.lastHash, last_ok_at: new Date().toISOString(), last_error: null, last_error_at: null, segments: Number(st.segments) + 1, bytes_total: Number(st.bytes_total) + bytes };
        await writeState(d.id, st);
        out.rows += seg.rows; out.segments += 1; out.lastId = seg.lastId;
        rmSync(seg.file, { force: true }); rmSync(`${seg.file}.enc`, { force: true });
      }
      if (out.segments > 0) logger?.info?.('audit trail copied off the host', { target: d.id, segments: out.segments, rows: out.rows, lastId: out.lastId });
    } catch (err) {
      out.ok = false; out.error = err.message;
      try { await writeState(d.id, { last_error: String(err.message).slice(0, 500), last_error_at: new Date().toISOString() }); } catch { /* the state table is the only thing that can fail here */ }
      logger?.warn?.('audit trail copy failed', { target: d.id, error: err.message });
    } finally {
      try { await target?.close(); } catch { /* already closed */ }
      rmSync(work, { recursive: true, force: true });
    }
    return out;
  }

  return {
    targetIds: chosen.map((d) => d.id),
    unknownTargetIds: unknown,
    /** Sends what is new to every target. Never throws for one target's trouble: read `ok` / `error` per target. */
    async run() {
      await ensure();
      const results = [];
      for (const d of chosen) results.push(await exportToTarget(d));
      for (const id of unknown) results.push({ id, ok: false, rows: 0, segments: 0, lastId: 0, error: `no destination "${id}" in storage.targets` });
      return results;
    },
    /** Cursor, last success and last error per target, and how far behind the database head it is. */
    async status() {
      await ensure();
      const head = Number((await a.get('SELECT MAX(id) AS m FROM audit_log'))?.m ?? 0);
      const rows = [];
      for (const d of chosen) {
        const st = await readState(d.id);
        rows.push({ id: d.id, type: d.type, lastId: Number(st.last_id), behind: Math.max(0, head - Number(st.last_id)), lastOkAt: st.last_ok_at, lastError: st.last_error, lastErrorAt: st.last_error_at, segments: Number(st.segments), bytes: Number(st.bytes_total) });
      }
      return { head, targets: rows };
    },
    /**
     * Has every target already received all rows older than `cutoffIso`? `audit-gc` asks before it deletes (when the
     * administrator made the off-site copy mandatory): a row must not disappear from the database before it left the host.
     * @returns {Promise<{ok: boolean, needed: number, behind: string[]}>} `behind`: ids of targets whose cursor is below the newest row to delete
     */
    async coveredUpTo(cutoffIso) {
      await ensure();
      const needed = Number((await a.get('SELECT MAX(id) AS m FROM audit_log WHERE created_at < ?', [cutoffIso]))?.m ?? 0);
      const behind = [];
      for (const d of chosen) if (Number((await readState(d.id)).last_id) < needed) behind.push(d.id);
      for (const id of unknown) behind.push(id);
      return { ok: behind.length === 0 && chosen.length > 0, needed, behind };
    },
    /**
     * Reads every segment back from each target and checks: the checksum file, the decryption, the row count against the
     * trailer, the hash links between rows and between segments, and that nothing in the middle is missing.
     */
    async verify({ only = null } = {}) {
      await ensure();
      const reports = [];
      for (const d of chosen.filter((x) => !only || x.id === only)) reports.push(await verifyTarget(d));
      return { ok: reports.length > 0 && reports.every((r) => r.ok), targets: reports };
    },
  };

  async function verifyTarget(d) {
    const rep = { id: d.id, ok: true, segments: 0, rows: 0, firstId: null, lastId: null, problems: [] };
    const bad = (m) => { rep.ok = false; rep.problems.push(m); };
    const work = mkdtempSync(join(tmpdir(), 'das-audit-ver-'));
    let target = null;
    try {
      target = open(d);
      await target.preflight();
      const names = (await target.list()).map((f) => f.name).filter((n) => !n.endsWith('.sha256')).sort();
      let prev = null;
      for (const name of names) {
        const m = SEGMENT_FILE.exec(name);
        const enc = Boolean(m[3]);
        const file = join(work, 'seg'); const side = join(work, 'seg.sha256'); const plain = join(work, 'seg.plain');
        try {
          await target.fetch(name, file);
          let expected = null;
          try { await target.fetch(`${name}.sha256`, side); expected = readFileSync(side, 'utf8').split(/\s+/)[0]; } catch { bad(`${name}: the checksum file is missing`); }
          if (expected && (await sha256File(file)) !== expected) { bad(`${name}: checksum does not match`); continue; }
          let raw;
          if (enc) {
            if (!encryptionKey) { bad(`${name}: encrypted, and no key is configured to read it`); continue; }
            await decryptBackupFile(file, plain, encryptionKey);
            raw = readFileSync(plain);
          } else raw = readFileSync(file);
          const lines = gunzipSync(raw).toString('utf8').trimEnd().split('\n');
          const trailer = JSON.parse(lines[lines.length - 1]);
          const rows = lines.slice(0, -1).map((l) => JSON.parse(l));
          if (!trailer.trailer || trailer.rows !== rows.length) { bad(`${name}: row count differs from the trailer`); continue; }
          if (rows.length === 0 || rows[0].id !== Number(m[1]) || rows[rows.length - 1].id !== Number(m[2])) bad(`${name}: ids differ from the file name`);
          for (let i = 1; i < rows.length; i += 1) {
            if (rows[i].prev_hash != null && rows[i - 1].hash != null && rows[i].prev_hash !== rows[i - 1].hash) { bad(`${name}: broken hash link at row #${rows[i].id}`); break; }
          }
          if (prev && rows.length > 0 && rows[0].id !== prev.lastId + 1) bad(`${name}: ids jump from #${prev.lastId} to #${rows[0].id} (a segment is missing, or rows were deleted before they were copied)`);
          if (prev && rows.length > 0 && rows[0].prev_hash != null && prev.lastHash != null && rows[0].prev_hash !== prev.lastHash) bad(`${name}: does not continue the previous segment (rows are missing or replaced)`);
          rep.segments += 1; rep.rows += rows.length; rep.firstId ??= rows[0]?.id ?? null; rep.lastId = rows[rows.length - 1]?.id ?? rep.lastId;
          prev = { lastHash: trailer.lastHash, lastId: trailer.lastId };
        } catch (err) {
          bad(`${name}: ${err.message}`);
        } finally {
          for (const f of [file, side, plain]) rmSync(f, { force: true });
        }
      }
      if (rep.segments === 0 && rep.problems.length === 0) bad('no audit segments on this target yet');
    } catch (err) {
      bad(err.message);
    } finally {
      try { await target?.close(); } catch { /* closed */ }
      rmSync(work, { recursive: true, force: true });
    }
    return rep;
  }
}

/**
 * The off-site copy as the application configured it (`audit.offsite`, `backup.destinations`, `backup.encryptionKey`);
 * null when it is switched off. Call once at start-up and hand the result to `registerStandardJobs({auditOffsite})`.
 */
export function auditOffsiteFromConfig({ db, appConfig, logger = null, localCheckPath = null, createTarget = createRemoteTarget }) {
  const o = appConfig?.audit?.offsite;
  if (!o?.enabled) return null;
  return createAuditOffsite({
    db,
    destinations: buildStorageRegistry(appConfig).destinationsOf(o.targets),
    targetIds: o.targets,
    createTarget,
    encryptionKey: appConfig.backup?.encryptionKey ?? null,
    allowUnencrypted: o.allowUnencrypted,
    maxRowsPerSegment: o.maxRowsPerSegment,
    localCheckPath,
    logger,
  });
}
