import { isIP, BlockList } from 'node:net';

/**
 * Helpers of the ban list (admin section, "Безопасность"): durations, address and network normalisation, SQL fragments. The ban
 * list itself is `createBansAsync` in `./async.js`: bans are rows in `security_bans` (lifting sets `lifted_at`, so the history stays).
 */
/** "30m", "2h", "7d", "45s" -> ms; null/'' -> null (permanent). */
export function parseDuration(text) {
  if (text == null || text === '') return null;
  const m = /^(\d{1,6})\s*([smhd])$/i.exec(String(text).trim());
  if (!m) throw new TypeError(`bans: invalid duration "${text}" (use 30m, 2h, 7d)`);
  return Number(m[1]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2].toLowerCase()];
}

/** "10.0.0.0/24" / "2001:db8::/32" -> `{ addr, prefix, family }`, or null when it is not a network. */
export function parseCidr(text) {
  const m = /^([^/]+)\/(\d{1,3})$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const addr = m[1].toLowerCase();
  const family = isIP(addr);
  const prefix = Number(m[2]);
  if (!family || prefix > (family === 4 ? 32 : 128)) return null;
  return { addr, prefix, family: family === 4 ? 'ipv4' : 'ipv6' };
}

/** Is `ip` inside one of the banned networks (rows of `security_bans` whose value is a CIDR)? Uses node:net BlockList. */
export function cidrHit(rows, ip) {
  const plain = String(ip ?? '').toLowerCase().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, '$1');
  const family = isIP(plain);
  if (!family) return null;
  for (const r of rows) {
    const c = parseCidr(r.value);
    if (!c || c.family !== (family === 4 ? 'ipv4' : 'ipv6')) continue;
    const list = new BlockList();
    list.addSubnet(c.addr, c.prefix, c.family);
    if (list.check(plain, c.family)) return r;
  }
  return null;
}

/** Is `ip` inside one of `nets` (each "10.0.0.0/24", "2001:db8::/32" or a single address)? An unreadable address is never inside. */
export function ipInNets(nets, ip) {
  const rows = (nets ?? []).map((n) => ({ value: String(n).includes('/') ? String(n) : `${n}/${isIP(String(n)) === 6 ? 128 : 32}` }));
  return cidrHit(rows, ip) !== null;
}

export const activeRangesSql = `SELECT * FROM security_bans WHERE kind = 'ip' AND value LIKE '%/%' AND ${'lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)'} ORDER BY id DESC LIMIT 500`;

export function normalizeBanValue(kind, value, { range = false } = {}) {
  const v = String(value ?? '').trim();
  if (kind === 'ip') {
    if (range && v.includes('/')) {
      const c = parseCidr(v);
      if (!c) throw new TypeError(`bans: not a network (use 10.0.0.0/24): ${v}`);
      return `${c.addr}/${c.prefix}`;
    }
    // IPv4-mapped IPv6 ("::ffff:1.2.3.4") is the same client as the plain IPv4
    const plain = v.toLowerCase().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/, '$1');
    if (!isIP(plain)) throw new TypeError(`bans: not an IP address: ${v}`);
    return plain;
  }
  if (kind === 'user') {
    if (!v || v.length > 64 || /[\u0000-\u001f]/.test(v)) throw new TypeError('bans: invalid username');
    return v;
  }
  throw new TypeError(`bans: unknown kind "${kind}" (ip|user)`);
}

export const activeSql = `lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`;

export function rowOut(r) {
  return { id: r.id, kind: r.kind, value: r.value, reason: r.reason, createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at, liftedAt: r.lifted_at, liftedBy: r.lifted_by };
}
