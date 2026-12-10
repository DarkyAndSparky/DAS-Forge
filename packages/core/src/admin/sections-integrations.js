import { randomBytes } from 'node:crypto';
import { pickTexts } from '../i18n/overrides.js';
import { timeHtml } from '../ui/time.js';
import { logAsync } from '../audit/async.js';
import { contextFromRequest } from '../audit/context.js';
import { emptyRow } from './sections.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const INTEGRATIONS_TEXTS = {
  ru: {
    integrations: 'Интеграции', hint: 'Внешние системы из настроек `integrations.targets` (1С, Битрикс24). Пароли и ключи здесь не показываются: они берутся из переменных окружения.',
    guide: 'Инструкция: руководство «Настройка», раздел «Внешние системы» (docs/guide/03-configuration.md).',
    id: 'Имя', type: 'Тип', where: 'Куда', secret: 'Секрет берётся из', auth: 'Авторизация', last: 'Последняя проверка', actions: 'Действия',
    check: 'Проверить связь', authorize: 'Авторизовать', reauthorize: 'Авторизовать заново', never: 'не проверялась', empty: 'Интеграций нет: добавьте их в `integrations.targets`.',
    notAuth: 'не авторизовано', authOk: 'авторизовано', daysLeft: 'refresh-токен ещё', days: 'дн.', ok: 'связь есть', fail: 'ошибка',
    done: 'Готово.', bad: 'Не получилось.', e_UNKNOWN: 'Такой интеграции нет.', e_STATE: 'Ответ портала не подошёл (устарела или чужая ссылка авторизации). Начните заново.', e_NOCODE: 'Портал не передал код. Начните заново.',
    e_FAILED: 'Портал не принял код (он живёт 30 секунд). Начните заново.', authorized: 'Приложение авторизовано.', checked: 'Проверка закончена: смотрите результат в строке.',
    redirectHint: 'Адрес возврата для приложения Битрикс24 (укажите его в настройках локального приложения):',
    m_onec: '1С (OData)', m_oauth: 'Битрикс24 (OAuth)', m_hook: 'Битрикс24 (вебхук)',
  },
  en: {
    integrations: 'Integrations', hint: 'External systems from `integrations.targets` (1C, Bitrix24). Passwords and keys are not shown here: they come from environment variables.',
    guide: 'Guide: "Configuration", section "External systems" (docs/guide/03-configuration.md).',
    id: 'Name', type: 'Type', where: 'Target', secret: 'Secret comes from', auth: 'Authorization', last: 'Last check', actions: 'Actions',
    check: 'Check the connection', authorize: 'Authorize', reauthorize: 'Authorize again', never: 'not checked yet', empty: 'No integrations: add them to `integrations.targets`.',
    notAuth: 'not authorized', authOk: 'authorized', daysLeft: 'refresh token for', days: 'more days', ok: 'connected', fail: 'error',
    done: 'Done.', bad: 'It did not work.', e_UNKNOWN: 'No such integration.', e_STATE: 'The portal answer does not match (an old or foreign authorization link). Start again.', e_NOCODE: 'The portal sent no code. Start again.',
    e_FAILED: 'The portal did not accept the code (it lives 30 seconds). Start again.', authorized: 'The application is authorized.', checked: 'Check finished: see the result in the row.',
    redirectHint: 'Return address for the Bitrix24 application (enter it in the local application settings):',
    m_onec: '1C (OData)', m_oauth: 'Bitrix24 (OAuth)', m_hook: 'Bitrix24 (webhook)',
  },
};

/**
 * Admin page "Integrations" (D6): the systems from `integrations.targets`, a connection check with the result kept, and the
 * "Authorize" button of a Bitrix24 OAuth application (the console twin is `app integrations ...`). No secret is ever rendered.
 *
 * @typedef {{list: () => Array<Record<string, any>>, test: (id: string) => Promise<{ok: boolean, steps: any[]}>, lastResult?: (id: string) => ({at: number, ok: boolean, steps: any[]}|null), oauth: any}} IntegrationsRegistry
 * @param {Record<string, any> & {integrations: IntegrationsRegistry, publicUrl?: string|null, now?: () => number}} o
 *   the usual admin section context (app, db, guard, page, basePath, localeOf, texts, stepUp) plus:
 *   `integrations` - `buildIntegrations()` result; `publicUrl` - address of this server as the portal reaches it (the return address), by default the address of the request
 */
export function mountIntegrationsSection(o) {
  const { app, db, guard, page: render, basePath, localeOf, texts = {}, stepUp = [], integrations, publicUrl = null, now = Date.now } = o;
  const p = `${basePath}/integrations`;
  const tx = (req) => pickTexts(INTEGRATIONS_TEXTS, texts['admin-integrations'], localeOf(req), 'admin-integrations');
  const pending = new Map(); // state -> { id, user, exp }: one authorization in flight per click, valid 10 minutes
  const sweep = () => { for (const [k, v] of pending) if (v.exp <= now()) pending.delete(k); };
  const origin = (req) => (publicUrl ?? `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const returnUrl = (req) => `${origin(req)}${p}/callback`;
  const toast = (l, q) => (q?.msg === 'ok' ? `<div class="adm-toast">${esc(l[`m_${q.e}`] ?? (q.e === 'AUTH' ? l.authorized : q.e === 'CHECK' ? l.checked : l.done))}</div>` : q?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l[`e_${String(q.e ?? '')}`] ?? l.bad)}</div>` : '');
  const known = (id) => integrations.list().some((r) => r.id === id);
  const typeName = (l, t) => l[t.startsWith('onec-') ? 'm_onec' : t === 'bitrix24-oauth' ? 'm_oauth' : 'm_hook'];

  app.get(p, ...guard, async (req, res) => {
    const l = tx(req);
    const locale = localeOf(req);
    const rows = [];
    for (const r of integrations.list()) {
      let auth = '<span class="adm-muted">—</span>';
      if (r.type === 'bitrix24-oauth') {
        try {
          const st = await integrations.oauth.session(r.id).status();
          auth = st.authorized
            ? `<span class="adm-badge ${st.refreshDaysLeft > 14 ? 'ok' : 'warn'}">${esc(l.authOk)}</span> <span class="adm-muted">${esc(l.daysLeft)} ${esc(st.refreshDaysLeft)} ${esc(l.days)}</span>`
            : `<span class="adm-badge warn">${esc(l.notAuth)}</span>`;
        } catch { auth = `<span class="adm-badge danger">${esc(l.fail)}</span>`; }
      }
      const last = integrations.lastResult?.(r.id);
      const lastHtml = last
        ? `<span class="adm-badge ${last.ok ? 'ok' : 'danger'}">${esc(last.ok ? l.ok : l.fail)}</span> ${timeHtml(new Date(last.at).toISOString(), locale)}${last.steps.filter((s) => !s.ok).map((s) => `<div class="adm-muted">${esc(s.name)}: ${esc(s.error)}</div>`).join('')}`
        : `<span class="adm-muted">${esc(l.never)}</span>`;
      const act = `<form method="post" action="${p}/${esc(r.id)}/test" style="display:inline"><button class="adm-btn" type="submit">${esc(l.check)}</button></form>`
        + (r.type === 'bitrix24-oauth' ? ` <form method="post" action="${p}/${esc(r.id)}/authorize" style="display:inline"><button class="adm-btn primary" type="submit">${esc(l.authorize)}</button></form>` : '');
      rows.push(`<tr><td>${esc(r.id)}</td><td>${esc(typeName(l, r.type))}</td><td>${esc(r.where)}</td><td><code>${esc(r.secretFrom)}</code></td><td>${auth}</td><td>${lastHtml}</td><td>${act}</td></tr>`);
    }
    const hasOauth = integrations.list().some((r) => r.type === 'bitrix24-oauth');
    await render(req, res, {
      active: p, title: l.integrations,
      bodyHtml: `${toast(l, req.query)}<p class="adm-muted">${esc(l.hint)}</p><p class="adm-muted">${esc(l.guide)}</p>${hasOauth ? `<p class="adm-muted">${esc(l.redirectHint)} <code>${esc(returnUrl(req))}</code></p>` : ''}`
        + `<table class="adm-table"><thead><tr><th>${esc(l.id)}</th><th>${esc(l.type)}</th><th>${esc(l.where)}</th><th>${esc(l.secret)}</th><th>${esc(l.auth)}</th><th>${esc(l.last)}</th><th>${esc(l.actions)}</th></tr></thead><tbody>${rows.join('') || emptyRow(7, l.empty)}</tbody></table>`,
    });
  });

  app.post(`${p}/:id/test`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (!known(id)) return res.redirect(303, `${p}?msg=bad&e=UNKNOWN`);
      let r;
      try { r = await integrations.test(id); } catch (err) { r = { ok: false, steps: [{ name: 'prepare', ok: false, ms: 0, error: String(err?.message ?? err).slice(0, 300) }] }; }
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.integration.test', entity: 'integration', entityId: id, meta: { ok: r.ok } });
      return res.redirect(303, `${p}?msg=ok&e=CHECK`);
    } catch (e) { return next(e); }
  });

  app.post(`${p}/:id/authorize`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (!known(id)) return res.redirect(303, `${p}?msg=bad&e=UNKNOWN`);
      sweep();
      const state = randomBytes(16).toString('hex');
      pending.set(state, { id, user: req.user?.username ?? null, exp: now() + 600_000 });
      const url = integrations.oauth.authorizeUrl(id, { redirectUri: returnUrl(req), state });
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.integration.authorize.start', entity: 'integration', entityId: id });
      return res.redirect(303, url);
    } catch (e) { return next(e); }
  });

  // The portal sends the person back here with ?code=...&state=...; the state must be one we issued to this administrator.
  app.get(`${p}/callback`, ...guard, async (req, res, next) => {
    try {
      sweep();
      const state = String(req.query?.state ?? '');
      const code = String(req.query?.code ?? '');
      const wait = pending.get(state);
      if (!wait || wait.user !== (req.user?.username ?? null)) return res.redirect(303, `${p}?msg=bad&e=STATE`);
      pending.delete(state); // one use
      if (!code) return res.redirect(303, `${p}?msg=bad&e=NOCODE`);
      try { await integrations.oauth.session(wait.id).exchangeCode(code); } catch { return res.redirect(303, `${p}?msg=bad&e=FAILED`); }
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.integration.authorize', entity: 'integration', entityId: wait.id });
      return res.redirect(303, `${p}?msg=ok&e=AUTH`);
    } catch (e) { return next(e); }
  });
}
