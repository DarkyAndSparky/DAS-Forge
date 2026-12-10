import { asyncDb } from '../database/async.js';
import { pickTexts } from '../i18n/overrides.js';
import { timeHtml } from '../ui/time.js';
import { generateQrSvg } from '../qr/index.js';
import { pairingUri } from '../device-tokens/index.js';
import { readForm, emptyRow } from './sections.js';
import { pageParams, pagerFor } from './paging.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const DEVICES_TEXTS = {
  ru: {
    devices: 'Устройства',
    hint: 'Программы и устройства, которые входят по токену (настольное и мобильное приложение). Отозванное устройство перестаёт работать сразу. Здесь же можно привязать новое устройство по QR.',
    pairTitle: 'Привязать устройство по QR', pairUser: 'Для кого (логин)', pairMake: 'Создать код', pairHint: 'Одноразовый код действует 10 минут. Покажите QR на устройстве, где открыто приложение, и больше нигде его не сохраняйте.',
    pairReady: 'Код привязки создан', pairFor: 'Для', pairCode: 'Код', pairLink: 'Ссылка', pairOnce: 'Код показан один раз: после закрытия страницы его не восстановить. Действует 10 минут.', back: 'К списку',
    user: 'Пользователь', device: 'Устройство', platform: 'Платформа', how: 'Как подключено', ip: 'Адрес', created: 'Подключено', lastUsed: 'Последний вход', status: 'Состояние', never: 'не использовалось',
    active: 'Работает', revoked: 'Отозвано', expired: 'Истёк срок', frozen: 'Заморожено', over_quota: 'Лимит исчерпан',
    expires: 'Действует до', traffic: 'Трафик', unlimited: 'без лимита', freeze: 'Заморозить', unfreeze: 'Разморозить', freezeConfirm: 'Заморозить устройство? Оно перестанет работать, но запись и история останутся.',
    limits: 'Изменить', days: 'Продлить на (дней)', quotaGb: 'Лимит (ГБ, пусто — без лимита)', resetUsage: 'обнулить счётчик', revoke: 'Отозвать', revokeConfirm: 'Отозвать это устройство? Оно сразу потеряет доступ.', empty: 'Устройств пока нет.',
    m_password: 'пароль', m_approval: 'подтверждение с другого устройства', m_pairing: 'QR от администратора',
    done: 'Готово.', bad: 'Не получилось.', e_USER_NOT_FOUND: 'Такого пользователя нет или он отключён.', e_NOT_FOUND: 'Устройство не найдено.',
  },
  en: {
    devices: 'Devices',
    hint: 'Programs and devices that sign in with a token (the desktop and mobile application). A revoked device stops working at once. A new device can be paired here with a QR code.',
    pairTitle: 'Pair a device with a QR code', pairUser: 'For whom (login)', pairMake: 'Create a code', pairHint: 'The one-time code is valid for 10 minutes. Show the QR on the device where the application is open and do not keep it anywhere else.',
    pairReady: 'Pairing code created', pairFor: 'For', pairCode: 'Code', pairLink: 'Link', pairOnce: 'The code is shown once: it cannot be recovered after you leave the page. Valid for 10 minutes.', back: 'Back to the list',
    user: 'User', device: 'Device', platform: 'Platform', how: 'Connected by', ip: 'Address', created: 'Connected', lastUsed: 'Last used', status: 'State', never: 'never used',
    active: 'Active', revoked: 'Revoked', expired: 'Expired', frozen: 'Frozen', over_quota: 'Quota used up',
    expires: 'Valid until', traffic: 'Traffic', unlimited: 'no limit', freeze: 'Freeze', unfreeze: 'Unfreeze', freezeConfirm: 'Freeze this device? It stops working, but its record and history stay.',
    limits: 'Change', days: 'Extend by (days)', quotaGb: 'Quota (GB, empty = no limit)', resetUsage: 'reset the counter', revoke: 'Revoke', revokeConfirm: 'Revoke this device? It loses access at once.', empty: 'No devices yet.',
    m_password: 'password', m_approval: 'approval from another device', m_pairing: 'QR from an administrator',
    done: 'Done.', bad: 'Failed.', e_USER_NOT_FOUND: 'No such user, or the account is disabled.', e_NOT_FOUND: 'Device not found.',
  },
};

/**
 * The "Devices" section: every device token with its owner, a "Revoke" button, and a form that creates a one-time pairing code shown as a QR.
 * @param {Record<string, any>} o.devices - `createDeviceTokens()` instance
 * @param {string} [o.publicUrl] - address the devices reach the server at (goes into the QR); by default the address of this request
 */
export function mountDevicesSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, stepUp = [], devices, publicUrl = null }) {
  const p = `${basePath}/devices`;
  const tx = (req) => pickTexts(DEVICES_TEXTS, texts['admin-devices'], localeOf(req), 'admin-devices');
  const toast = (l, q) => (q?.msg === 'ok' ? `<div class="adm-toast">${esc(l.done)}</div>` : q?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l[`e_${String(q.e ?? '')}`] ?? l.bad)}</div>` : '');
  const iso = (ms) => new Date(ms).toISOString();

  const actions = (d, l) => {
    const post = (path, label, cls, confirm) => `<form method="post" action="${p}/${d.id}/${path}" style="display:inline"><button class="adm-btn ${cls}" type="submit"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>${esc(label)}</button></form>`;
    const lim = `<details style="display:inline-block"><summary class="adm-btn">${esc(l.limits)}</summary><form method="post" action="${p}/${d.id}/limits" class="adm-filters"><label class="adm-field">${esc(l.days)}<input class="adm-input" name="days" inputmode="numeric" pattern="[0-9]*" maxlength="4"></label><label class="adm-field">${esc(l.quotaGb)}<input class="adm-input" name="quotaGb" inputmode="decimal" maxlength="8" value="${d.quotaBytes == null ? '' : esc(String(Math.round(d.quotaBytes / 1073741824 * 100) / 100))}"></label><label><input type="checkbox" name="reset" value="1"> ${esc(l.resetUsage)}</label><button class="adm-btn primary" type="submit">${esc(l.limits)}</button></form></details>`;
    return `${d.frozen ? post('unfreeze', l.unfreeze, '') : post('freeze', l.freeze, '', l.freezeConfirm)} ${lim} ${post('revoke', l.revoke, 'danger', l.revokeConfirm)}`;
  };

  app.get(p, ...guard, async (req, res) => {
    const l = tx(req);
    const locale = localeOf(req);
    const pg = pageParams(req);
    const { rows, total } = await devices.listAll({ limit: pg.size, offset: pg.offset });
    const mb = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} ${locale === 'ru' ? 'ГБ' : 'GB'}` : `${(n / 1048576).toFixed(1)} ${locale === 'ru' ? 'МБ' : 'MB'}`);
    const body = rows.map((d) => `<tr><td>${esc(d.username ?? d.userId)}</td><td>${esc(d.name ?? '')}</td><td>${esc(d.platform ?? '')}</td><td>${esc(l[`m_${d.method}`] ?? d.method)}</td><td>${esc(d.ip ?? '')}</td><td>${timeHtml(iso(d.createdAt), locale)}</td><td>${d.lastUsedAt ? timeHtml(iso(d.lastUsedAt), locale) : `<span class="adm-muted">${esc(l.never)}</span>`}</td><td>${timeHtml(iso(d.expiresAt), locale)}</td><td>${esc(mb(d.usedBytes))} / ${d.quotaBytes == null ? esc(l.unlimited) : esc(mb(d.quotaBytes))}</td>`
      + `<td><span class="adm-badge ${d.status === 'active' ? 'ok' : d.status === 'revoked' ? 'danger' : 'warn'}">${esc(l[d.status])}</span></td>`
      + `<td>${['active', 'frozen', 'over_quota'].includes(d.status) ? actions(d, l) : ''}</td></tr>`).join('') || emptyRow(11, l.empty);
    const pair = `<form method="post" action="${p}/pair" class="adm-card adm-filters"><strong style="flex-basis:100%">${esc(l.pairTitle)}</strong><label class="adm-field">${esc(l.pairUser)}<input class="adm-input" name="username" required maxlength="64" autocomplete="off" style="height:2.4rem;box-sizing:border-box"></label><div><button class="adm-btn primary" type="submit">${esc(l.pairMake)}</button></div><p class="adm-muted" style="flex-basis:100%">${esc(l.pairHint)}</p></form>`;
    const pager = pagerFor({ req, res, path: p, name: 'devices', page: pg.page, size: pg.size, count: rows.length, total, locale });
    await render(req, res, { active: p, title: l.devices, bodyHtml: `${toast(l, req.query)}<p class="adm-muted">${esc(l.hint)}</p>${pair}<table class="adm-table"><thead><tr><th>${esc(l.user)}</th><th>${esc(l.device)}</th><th>${esc(l.platform)}</th><th>${esc(l.how)}</th><th>${esc(l.ip)}</th><th>${esc(l.created)}</th><th>${esc(l.lastUsed)}</th><th>${esc(l.expires)}</th><th>${esc(l.traffic)}</th><th>${esc(l.status)}</th><th></th></tr></thead><tbody data-paged="devices">${body}</tbody></table>${pager}` });
  });

  app.post(`${p}/:id/revoke`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const n = Number.isInteger(id) ? await devices.revoke({ id, actor: req.user?.username ?? null, ip: req.ip ?? null }) : 0;
      res.redirect(303, n ? `${p}?msg=ok` : `${p}?msg=bad&e=NOT_FOUND`);
    } catch (e) { next(e); }
  });

  const act = (fn) => async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const ok = Number.isInteger(id) && await fn(id, { actor: req.user?.username ?? null, ip: req.ip ?? null });
      res.redirect(303, ok ? `${p}?msg=ok` : `${p}?msg=bad&e=NOT_FOUND`);
    } catch (e) { next(e); }
  };
  app.post(`${p}/:id/freeze`, ...guard, ...stepUp, act((id, who) => devices.freeze(id, who)));
  app.post(`${p}/:id/unfreeze`, ...guard, ...stepUp, act((id, who) => devices.unfreeze(id, who)));
  app.post(`${p}/:id/limits`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const f = await readForm(req);
      const days = String(f.days ?? '').trim();
      const gb = String(f.quotaGb ?? '').trim().replace(',', '.');
      const patch = { actor: req.user?.username ?? null, ip: req.ip ?? null, resetUsage: f.reset === '1' };
      if (days !== '') { const n = Number(days); if (!Number.isInteger(n) || n < 1 || n > 3650) return res.redirect(303, `${p}?msg=bad`); patch.extendMs = n * 86400_000; }
      if (gb === '') patch.quotaBytes = null;
      else { const g = Number(gb); if (!Number.isFinite(g) || g <= 0 || g > 100000) return res.redirect(303, `${p}?msg=bad`); patch.quotaBytes = Math.round(g * 1073741824); }
      const ok = Number.isInteger(id) && await devices.setLimits(id, patch);
      res.redirect(303, ok ? `${p}?msg=ok` : `${p}?msg=bad&e=NOT_FOUND`);
    } catch (e) { next(e); }
  });

  // The page that shows the code is the response of the POST itself: no redirect, so the code is never in a URL or in the history.
  app.post(`${p}/pair`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const f = await readForm(req);
      const user = await asyncDb(db).get('SELECT id, username FROM users WHERE username = ? AND disabled = 0', [String(f.username ?? '').trim().slice(0, 64)]);
      if (!user) return res.redirect(303, `${p}?msg=bad&e=USER_NOT_FOUND`);
      const { code } = await devices.createPairing({ userId: Number(user.id), createdBy: req.user?.username ?? null });
      const server = publicUrl ?? `${req.protocol}://${req.get('host')}`;
      const link = pairingUri(server, code);
      const qr = await generateQrSvg(link, { size: 240 });
      const l = tx(req);
      res.set('Cache-Control', 'no-store');
      await render(req, res, { active: p, title: l.pairReady, bodyHtml: `<div class="adm-card"><p>${esc(l.pairFor)}: <strong>${esc(user.username)}</strong></p><div style="background:#fff;display:inline-block;padding:.25rem;border-radius:6px" role="img" aria-label="QR">${qr}</div><p>${esc(l.pairCode)}: <code>${esc(code)}</code></p><p class="adm-muted">${esc(l.pairLink)}: <code>${esc(link)}</code></p><p class="adm-muted">${esc(l.pairOnce)}</p><p><a class="adm-btn" href="${p}">${esc(l.back)}</a></p></div>` });
    } catch (e) { next(e); }
  });
}
