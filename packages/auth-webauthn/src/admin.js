const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  ru: { title: 'Физические ключи', hint: 'Ключи (FIDO2 / passkey), зарегистрированные пользователями. Ключ, помеченный как клон, заблокирован навсегда: его можно только удалить.', user: 'Пользователь', name: 'Название', created: 'Добавлен', used: 'Последнее использование', state: 'Состояние', never: 'не использовался', active: 'Работает', blocked: 'Заблокирован (возможный клон)', synced: 'синхронизируется (passkey)', remove: 'Удалить', removeConfirm: 'Удалить ключ? Войти им больше не получится.', empty: 'Ключей нет.', done: 'Готово.', bad: 'Не получилось.', more: 'Показаны первые {n} из {total}.' },
  en: { title: 'Security keys', hint: 'Keys (FIDO2 / passkeys) registered by users. A key flagged as a clone stays blocked: it can only be removed.', user: 'User', name: 'Name', created: 'Added', used: 'Last used', state: 'State', never: 'never', active: 'Active', blocked: 'Blocked (possible clone)', synced: 'synced (passkey)', remove: 'Remove', removeConfirm: 'Remove this key? It cannot be used to sign in any more.', empty: 'No keys.', done: 'Done.', bad: 'Failed.', more: 'Showing the first {n} of {total}.' },
};
const when = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : null);

/** The administration section "Security keys": list and removal. `createAdmin({ extensions: [webauthnAdminExtension({ webauthn })] })`; console twin: `registerWebauthnCommands`. */
export function webauthnAdminExtension({ webauthn }) {
  if (!webauthn?.listAll) throw new TypeError('webauthnAdminExtension: webauthn is required');
  return {
    id: 'webauthn',
    nav: { path: '/webauthn', label: { ru: T.ru.title, en: T.en.title } },
    mount({ app, guard, page, basePath, localeOf, stepUp = [] }) {
      const p = `${basePath}/webauthn`;
      const L = (req) => T[localeOf(req) === 'en' ? 'en' : 'ru'];
      app.get(p, ...guard, async (req, res) => {
        const l = L(req); const { rows, total } = await webauthn.listAll({ limit: 200 });
        const body = rows.map((k) => `<tr><td>${esc(k.username ?? k.userId)}</td><td>${esc(k.name ?? '')}${k.backedUp ? ` <span class="adm-muted">(${esc(l.synced)})</span>` : ''}</td><td>${esc(when(k.createdAt))}</td><td>${k.lastUsedAt ? esc(when(k.lastUsedAt)) : `<span class="adm-muted">${esc(l.never)}</span>`}</td><td><span class="adm-badge ${k.blocked ? 'danger' : 'ok'}">${esc(k.blocked ? l.blocked : l.active)}</span></td><td><form method="post" action="${p}/${encodeURIComponent(k.id)}/remove" style="display:inline"><button class="adm-btn danger" type="submit" data-confirm="${esc(l.removeConfirm)}">${esc(l.remove)}</button></form></td></tr>`).join('')
          || `<tr><td colspan="6" class="adm-empty">${esc(l.empty)}</td></tr>`;
        const toast = req.query?.msg === 'ok' ? `<div class="adm-toast">${esc(l.done)}</div>` : req.query?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l.bad)}</div>` : '';
        const more = total > rows.length ? `<p class="adm-muted">${esc(l.more.replace('{n}', rows.length).replace('{total}', total))}</p>` : '';
        await page(req, res, { active: p, title: l.title, bodyHtml: `${toast}<p class="adm-muted">${esc(l.hint)}</p><table class="adm-table"><thead><tr>${['user', 'name', 'created', 'used', 'state'].map((k) => `<th>${esc(l[k])}</th>`).join('')}<th></th></tr></thead><tbody>${body}</tbody></table>${more}` });
      });
      app.post(`${p}/:id/remove`, ...guard, ...stepUp, async (req, res, next) => {
        try { const ok = await webauthn.adminRemove(String(req.params.id ?? ''), { actor: req.user?.username ?? null }); res.redirect(303, `${p}?msg=${ok ? 'ok' : 'bad'}`); } catch (e) { next(e); }
      });
    },
  };
}
