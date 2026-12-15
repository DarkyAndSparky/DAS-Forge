import { BlockList, isIP } from 'node:net';
import { normalizeBanValue } from './bans.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const KEY = 'ip_ban_policy';
export const SYSTEM_BAN_AUTHOR = 'system:auto';

/**
 * Defaults. The threshold sits above the sign-in lock of one account (5), so a person who mistypes twice never gets an address ban;
 * the term grows with every earlier ban of the same address (`baseBanMs * factor ^ earlier bans`, at most `maxBanMs`).
 */
export const IP_BAN_DEFAULTS = Object.freeze({
  enabled: true,
  maxFailures: 10,
  findTimeMs: DAY,
  baseBanMs: HOUR,
  factor: 2,
  maxBanMs: 35 * DAY,
  recidiveCount: 3,
  recidiveWindowMs: DAY,
  recidiveBanMs: 7 * DAY,
  historyRetentionMs: 35 * DAY,
  ignore: Object.freeze(['127.0.0.0/8', '::1']),
});

/** Allowed range of every number: `[min, max]`. */
export const IP_BAN_LIMITS = Object.freeze({
  maxFailures: [1, 1000],
  findTimeMs: [MIN, 30 * DAY],
  baseBanMs: [MIN, 35 * DAY],
  factor: [1, 24],
  maxBanMs: [MIN, 365 * DAY],
  recidiveCount: [2, 50],
  recidiveWindowMs: [HOUR, 30 * DAY],
  recidiveBanMs: [MIN, 365 * DAY],
  historyRetentionMs: [DAY, 400 * DAY],
});
const MAX_IGNORE = 100;

export class IpBanPolicyError extends Error {
  /** @param {string} code `<FIELD>_INVALID`, `MAX_BAN_BELOW_BASE`, `HISTORY_TOO_SHORT`, `IGNORE_INVALID`, `IGNORE_TOO_LONG` */
  constructor(code) { super(code); this.name = 'IpBanPolicyError'; this.code = code; }
}

/** One ignore-list entry: an address or `address/prefix`. @returns {{ ip: string, prefix: number|null, family: 'ipv4'|'ipv6' }|null} */
export function parseIgnoreEntry(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 64) return null;
  const [addr, pfx, extra] = s.split('/');
  if (extra !== undefined) return null;
  let ip;
  try { ip = normalizeBanValue('ip', addr); } catch { return null; }
  const family = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  if (pfx === undefined) return { ip, prefix: null, family };
  if (!/^\d{1,3}$/.test(pfx)) return null;
  const prefix = Number(pfx);
  if (prefix > (family === 'ipv6' ? 128 : 32)) return null;
  return { ip, prefix, family };
}

const textOf = (e) => (e.prefix === null ? e.ip : `${e.ip}/${e.prefix}`);

/** Reads the ignore list from text (a line or a comma separated) or an array; throws IpBanPolicyError on a bad entry. */
export function parseIgnoreList(input) {
  const items = Array.isArray(input) ? input : String(input ?? '').split(/[\r\n,;\s]+/);
  const out = [];
  for (const it of items) {
    if (typeof it === 'string' && it.trim() === '') continue;
    const e = parseIgnoreEntry(it);
    if (!e) throw new IpBanPolicyError('IGNORE_INVALID');
    const t = textOf(e);
    if (!out.includes(t)) out.push(t);
  }
  if (out.length > MAX_IGNORE) throw new IpBanPolicyError('IGNORE_TOO_LONG');
  return out;
}

/** `[ms of 1st ban, 2nd, ...]` for the table the administrator sees. */
export function banSchedule(policy, count = 8) {
  const out = [];
  for (let n = 0; n < count; n += 1) out.push(Math.min(policy.maxBanMs, Math.round(policy.baseBanMs * policy.factor ** n)));
  return out;
}

const inRange = (k, v) => Number.isFinite(v) && v >= IP_BAN_LIMITS[k][0] && v <= IP_BAN_LIMITS[k][1];
const INTEGER_KEYS = new Set(['maxFailures', 'recidiveCount', 'factor']);

/** Values that are valid, from `layer`, over `into`; anything damaged keeps the earlier value. */
function overlay(into, layer) {
  const out = { ...into };
  if (!layer || typeof layer !== 'object') return out;
  if (typeof layer.enabled === 'boolean') out.enabled = layer.enabled;
  for (const k of Object.keys(IP_BAN_LIMITS)) if (inRange(k, layer[k]) && (INTEGER_KEYS.has(k) ? Number.isInteger(layer[k]) : true)) out[k] = layer[k];
  if (Array.isArray(layer.ignore)) { try { out.ignore = parseIgnoreList(layer.ignore); } catch { /* keep */ } }
  return out;
}

/** The two cross-field rules; a layer that breaks them is dropped whole on read. */
const consistent = (v) => v.maxBanMs >= v.baseBanMs && v.historyRetentionMs >= v.maxBanMs && v.historyRetentionMs >= v.recidiveBanMs;

/** The rules in force: defaults, then the configuration (`security.ipBan`), then the saved row (`stored`, or null); a layer that is inconsistent is dropped. */
export function resolvePolicy(config = {}, stored = null) {
  const defaults = { ...IP_BAN_DEFAULTS, ignore: [...IP_BAN_DEFAULTS.ignore] };
  const c = overlay(defaults, config);
  const base = consistent(c) ? c : defaults;
  const merged = overlay(base, stored);
  return consistent(merged) ? merged : base;
}

/** What `set(patch)` would save on top of the current rules `cur`; throws IpBanPolicyError. */
export function nextPolicy(cur, patch) {
  const next = { ...cur };
  if (patch.enabled !== undefined) next.enabled = patch.enabled === true || patch.enabled === 'on' || patch.enabled === '1' || patch.enabled === 'true';
  for (const k of Object.keys(IP_BAN_LIMITS)) {
    if (patch[k] === undefined || patch[k] === '') continue;
    const n = typeof patch[k] === 'number' ? patch[k] : /^\d{1,12}$/.test(String(patch[k]).trim()) ? Number(patch[k]) : NaN;
    if (!inRange(k, n) || (INTEGER_KEYS.has(k) && !Number.isInteger(n))) throw new IpBanPolicyError(`${k.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}_INVALID`);
    next[k] = n;
  }
  if (patch.ignore !== undefined) next.ignore = parseIgnoreList(patch.ignore);
  if (next.maxBanMs < next.baseBanMs) throw new IpBanPolicyError('MAX_BAN_BELOW_BASE');
  if (next.historyRetentionMs < next.maxBanMs || next.historyRetentionMs < next.recidiveBanMs) throw new IpBanPolicyError('HISTORY_TOO_SHORT');
  return next;
}

let listCache = { key: '', list: new BlockList() };
function blockList(ignore) {
  const key = ignore.join('|');
  if (listCache.key === key) return listCache.list;
  const list = new BlockList();
  for (const t of ignore) {
    const e = parseIgnoreEntry(t);
    if (!e) continue;
    if (e.prefix === null) list.addAddress(e.ip, e.family); else list.addSubnet(e.ip, e.prefix, e.family);
  }
  listCache = { key, list };
  return list;
}

/** True when `ip` is on the policy's ignore list. */
export function isIgnoredBy(ip, policy) {
  let v;
  try { v = normalizeBanValue('ip', ip); } catch { return false; }
  return blockList(policy.ignore).check(v, isIP(v) === 6 ? 'ipv6' : 'ipv4');
}

/** The term of the next automatic ban: grows with the earlier bans, and at least `recidiveBanMs` for a repeat offender. */
export function banTerm(p, { count, earlier, recent }) {
  let durationMs = Math.min(p.maxBanMs, Math.round(p.baseBanMs * p.factor ** Math.min(earlier, 60)));
  let why = `${count} failed sign-ins`;
  if (recent + 1 >= p.recidiveCount) { durationMs = Math.max(durationMs, p.recidiveBanMs); why += `, repeat offender (${recent + 1} bans in the window)`; }
  return { durationMs, why };
}

export { KEY as IP_BAN_SETTINGS_KEY };
