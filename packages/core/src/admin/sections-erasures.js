import { pickTexts } from '../i18n/overrides.js';
import { emptyRow } from './sections.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ERASURE_TEXTS = {
  ru: {
    erasures: 'Стирания данных',
    hint: 'Каждое стирание персональных данных записывается с состоянием. «Частично» значит, что учётная запись стёрта, но часть обязательных действий (модуль, псевдонимы в аудите) не выполнена: устраните причину и нажмите «Дозавершить» — повторятся только недостающие части.',
    colId: '№', colUser: 'Пользователь', colMode: 'Режим', colState: 'Состояние', colStarted: 'Начато', colMissing: 'Не выполнено', colActions: 'Действия',
    stPending: 'Выполняется', stPartial: 'Частично', stCompleted: 'Завершено', stFailed: 'Не выполнено', mAnonymize: 'Обезличивание', mDelete: 'Удаление',
    resume: 'Дозавершить', showAll: 'Показать все', showOpen: 'Только незавершённые', empty: 'Незавершённых стираний нет.', emptyAll: 'Стираний не было.',
    done: 'Стирание завершено.', still: 'Стирание всё ещё не завершено: см. колонку «Не выполнено».', bad: 'Не удалось дозавершить.',
  },
  en: {
    erasures: 'Data erasures',
    hint: 'Every erasure of personal data is recorded with its state. "Partial" means the account is erased but some required part (a module, the audit pseudonyms) is not done: fix the cause and press "Finish"; only the missing parts run again.',
    colId: '#', colUser: 'User', colMode: 'Mode', colState: 'State', colStarted: 'Started', colMissing: 'Not done', colActions: 'Actions',
    stPending: 'Running', stPartial: 'Partial', stCompleted: 'Completed', stFailed: 'Failed', mAnonymize: 'Anonymise', mDelete: 'Delete',
    resume: 'Finish', showAll: 'Show all', showOpen: 'Unfinished only', empty: 'No unfinished erasures.', emptyAll: 'No erasures yet.',
    done: 'Erasure completed.', still: 'The erasure is still not complete: see the "Not done" column.', bad: 'Could not finish the erasure.',
  },
};

/** The "Data erasures" section: the register of erasures and a button that finishes an unfinished one (same as `privacy erase --resume`). */
export function mountErasuresSection({ app, guard, page: render, basePath, localeOf, texts = {}, stepUp = [], erasures }) {
  const p = `${basePath}/erasures`;
  const tx = (req) => pickTexts(ERASURE_TEXTS, texts['admin-erasures'], localeOf(req), 'admin-erasures');
  const state = (l, v) => ({ pending: l.stPending, partial: l.stPartial, completed: l.stCompleted, failed: l.stFailed }[v] ?? v);
  const badge = (l, v) => `<span class="adm-badge ${v === 'completed' ? 'ok' : v === 'pending' ? 'info' : v === 'partial' ? 'warn' : 'danger'}">${esc(state(l, v))}</span>`;
  const toast = (l, req) => (req.query?.msg === 'ok' ? `<div class="adm-toast">${esc(l.done)}</div>` : req.query?.msg === 'still' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l.still)}</div>` : req.query?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l.bad)}</div>` : '');

  app.get(p, ...guard, async (req, res) => {
    const l = tx(req);
    const all = req.query?.all === '1';
    const rows = await erasures.operations.list({ unfinished: !all, limit: 200 });
    const body = rows.length ? rows.map((o) => {
      const missing = Object.entries(o.details?.parts ?? {}).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}${String(v).startsWith('error: ') ? ` (${String(v).slice(7)})` : ''}`);
      const action = o.state === 'completed' ? '' : `<form method="post" action="${p}/${o.id}/resume" style="display:inline"><button class="adm-btn" type="submit">${esc(l.resume)}</button></form>`;
      return `<tr><td>${o.id}</td><td>${esc(o.username ?? `#${o.userId}`)}</td><td>${esc(o.mode === 'delete' ? l.mDelete : l.mAnonymize)}</td><td>${badge(l, o.state)}</td><td>${esc(String(o.startedAt).slice(0, 16))}</td><td>${esc(missing.join(', '))}</td><td>${action}</td></tr>`;
    }).join('') : emptyRow(7, all ? l.emptyAll : l.empty);
    const toggle = `<a class="adm-btn" href="${p}${all ? '' : '?all=1'}">${esc(all ? l.showOpen : l.showAll)}</a>`;
    await render(req, res, { active: p, title: l.erasures, bodyHtml: `${toast(l, req)}<div class="adm-card"><p class="adm-muted">${esc(l.hint)}</p><p>${toggle}</p></div><div class="adm-card" style="margin-top:1rem;overflow:auto"><table class="adm-table"><thead><tr><th>${esc(l.colId)}</th><th>${esc(l.colUser)}</th><th>${esc(l.colMode)}</th><th>${esc(l.colState)}</th><th>${esc(l.colStarted)}</th><th>${esc(l.colMissing)}</th><th>${esc(l.colActions)}</th></tr></thead><tbody>${body}</tbody></table></div>` });
  });

  app.post(`${p}/:id/resume`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const r = await erasures.resume(Number(req.params.id), { actor: req.user?.username ?? null });
      res.redirect(303, `${p}?msg=${r?.state === 'completed' ? 'ok' : 'still'}`);
    } catch (err) {
      if (err instanceof Error && /^(No erasure operation|Erasure operation)/.test(err.message)) return res.redirect(303, `${p}?msg=bad`);
      next(err);
    }
  });
}
