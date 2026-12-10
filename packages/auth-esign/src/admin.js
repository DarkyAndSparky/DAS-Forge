
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  ru: { title: 'Вход по ЭЦП', hint: 'Сертификаты ЭЦП, привязанные к учётным записям. Заблокированный сертификат не даёт войти; отвязанный нужно привязать заново.', user: 'Пользователь', scheme: 'Схема', subject: 'Владелец (ИИН / личный номер / ИНН)', org: 'Организация', name: 'Имя', issuer: 'Удостоверяющий центр', created: 'Привязан', used: 'Последний вход', state: 'Состояние', never: 'не входил', active: 'Работает', blocked: 'Заблокирован', block: 'Заблокировать', unblock: 'Разблокировать', remove: 'Отвязать', removeConfirm: 'Отвязать сертификат? Войти им больше не получится, пока его не привяжут снова.', empty: 'Привязок нет.', done: 'Готово.', bad: 'Не получилось.', more: 'Показаны первые {n} из {total}.' },
  en: { title: 'Sign-in by certificate', hint: 'Digital-signature certificates linked to accounts. A blocked certificate cannot sign in; a removed one has to be linked again.', user: 'User', scheme: 'Scheme', subject: 'Owner (IIN / personal number / tax id)', org: 'Organisation', name: 'Name', issuer: 'Certificate authority', created: 'Linked', used: 'Last sign-in', state: 'State', never: 'never', active: 'Active', blocked: 'Blocked', block: 'Block', unblock: 'Unblock', remove: 'Unlink', removeConfirm: 'Unlink this certificate? It cannot be used to sign in until it is linked again.', empty: 'No certificates linked.', done: 'Done.', bad: 'Failed.', more: 'Showing the first {n} of {total}.' },
};
const when = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : null);

/**
 * The administration section "Sign-in by certificate": list, block / unblock, unlink. Pass it to the core admin:
 * `createAdmin({ ..., extensions: [esignAdminExtension({ esign })] })`. The console twin is `registerEsignCommands`.
 * @param {{ esign: ReturnType<typeof import('./index.js').createEsignAuth> }} o
 */
export function esignAdminExtension({ esign }) {
  if (!esign?.listAll) throw new TypeError('esignAdminExtension: esign is required');
  return {
    id: 'esign',
    nav: { path: '/esign', label: { ru: T.ru.title, en: T.en.title } },
    mount({ app, guard, page, basePath, localeOf, stepUp = [] }) {
      const p = `${basePath}/esign`;
      const L = (req) => T[localeOf(req) === 'en' ? 'en' : 'ru'];
      app.get(p, ...guard, async (req, res) => {
        const l = L(req); const { rows, total } = await esign.listAll({ limit: 200 });
        const form = (b, act, cls, label, confirm) => `<form method="post" action="${p}/${encodeURIComponent(b.id)}/${act}" style="display:inline"><button class="adm-btn ${cls}" type="submit"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>${esc(label)}</button></form>`;
        const body = rows.map((b) => `<tr><td>${esc(b.username ?? b.userId)}</td><td>${esc(b.scheme)}</td><td><code translate="no">${esc(b.subjectId)}</code></td><td>${esc(b.orgId ?? '')}</td><td>${esc(b.name ?? '')}</td><td>${esc(b.issuer ?? '')}</td><td>${esc(when(b.createdAt))}</td><td>${b.lastUsedAt ? esc(when(b.lastUsedAt)) : `<span class="adm-muted">${esc(l.never)}</span>`}</td><td><span class="adm-badge ${b.blocked ? 'danger' : 'ok'}">${esc(b.blocked ? l.blocked : l.active)}</span></td><td>${form(b, b.blocked ? 'unblock' : 'block', '', b.blocked ? l.unblock : l.block)} ${form(b, 'remove', 'danger', l.remove, l.removeConfirm)}</td></tr>`).join('')
          || `<tr><td colspan="10" class="adm-empty">${esc(l.empty)}</td></tr>`;
        const toast = req.query?.msg === 'ok' ? `<div class="adm-toast">${esc(l.done)}</div>` : req.query?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l.bad)}</div>` : '';
        const more = total > rows.length ? `<p class="adm-muted">${esc(l.more.replace('{n}', String(rows.length)).replace('{total}', String(total)))}</p>` : '';
        await page(req, res, { active: p, title: l.title, bodyHtml: `${toast}<p class="adm-muted">${esc(l.hint)}</p><table class="adm-table"><thead><tr>${['user', 'scheme', 'subject', 'org', 'name', 'issuer', 'created', 'used', 'state'].map((k) => `<th>${esc(l[k])}</th>`).join('')}<th></th></tr></thead><tbody>${body}</tbody></table>${more}` });
      });
      const act = (fn) => async (req, res, next) => {
        try { const ok = await fn(String(req.params.id ?? ''), { actor: req.user?.username ?? null }); res.redirect(303, `${p}?msg=${ok ? 'ok' : 'bad'}`); } catch (e) { next(e); }
      };
      app.post(`${p}/:id/block`, ...guard, ...stepUp, act((id, w) => esign.adminBlock(id, true, w)));
      app.post(`${p}/:id/unblock`, ...guard, ...stepUp, act((id, w) => esign.adminBlock(id, false, w)));
      app.post(`${p}/:id/remove`, ...guard, ...stepUp, act((id, w) => esign.adminRemove(id, w)));
    },
  };
}
