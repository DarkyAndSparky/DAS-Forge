import { pickTexts } from '../i18n/overrides.js';
import { logAsync } from '../audit/async.js';
import { contextFromRequest } from '../audit/context.js';
import { readForm } from './sections.js';
import { timeHtml } from '../ui/time.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const L = {
  ru: {
    protection: 'Защита установки', alTitle: 'Список разрешённого (модули, интеграции, LDAP)', igTitle: 'Целостность файлов приложения', svTitle: 'Перезапуск и остановка',
    mode: 'Режим', modeOff: 'выключено', modeWarn: 'предупреждать', modeEnforce: 'не запускать при расхождении', signed: 'Подписано', key: 'Ключ', files: 'Файлов в списке',
    okAll: 'Всё включённое утверждено подписанным списком.', okFiles: 'Файлы совпадают с подписанным списком.', problems: 'Расхождения', notChecked: 'Проверка при запуске выключена; ниже разовая сверка.',
    signHint: 'Подпись делается только из консоли ключом, который хранится вне сервера (`allowlist sign`, `integrity lock`): из веб-страницы подписать нельзя намеренно, иначе взлом админки позволил бы утвердить любую подмену.',
    svOff: 'Приложение запущено не под надсмотрщиком (`supervise`), поэтому перезапуск и остановка отсюда недоступны. См. главу «Перезапуск при падении» руководства.', svDown: 'Надсмотрщик не отвечает',
    state: 'Состояние', pid: 'Процесс', uptime: 'Работает, с', restarts: 'Перезапусков', health: 'Проверка состояния', healthOk: 'отвечает', healthFail: 'не отвечает подряд', lastExit: 'Последний выход',
    restart: 'Перезапустить приложение', stop: 'Остановить приложение', stopConfirm: 'Я понимаю: после остановки эта страница станет недоступна, запустить можно только из консоли (`supervisor start`)',
    restartDone: 'Команда отправлена. Приложение перезапускается, страница станет доступна через несколько секунд.', stopDone: 'Команда отправлена. Приложение останавливается.', needConfirm: 'Поставьте галочку подтверждения.', stopConsole: 'Остановка отсюда выключена настройкой надсмотрщика: останавливайте из консоли (`supervisor stop`).', failed: 'Не удалось отправить команду',
    stStarting: 'запускается', stRunning: 'работает', stBackoff: 'ждёт перед перезапуском', stFailed: 'сдался: слишком частые перезапуски', stBlocked: 'запуск запрещён: файлы не совпадают с подписанным списком', stStopped: 'остановлено', stStopping: 'останавливается',
  },
  en: {
    protection: 'Installation protection', alTitle: 'Allow-list (modules, integrations, LDAP)', igTitle: 'Application file integrity', svTitle: 'Restart and stop',
    mode: 'Mode', modeOff: 'off', modeWarn: 'warn', modeEnforce: 'refuse to start on a mismatch', signed: 'Signed', key: 'Key', files: 'Files in the list',
    okAll: 'Everything switched on is approved by the signed list.', okFiles: 'The files match the signed list.', problems: 'Mismatches', notChecked: 'The startup check is off; below is a one-off comparison.',
    signHint: 'Signing is done from the console only, with the key kept off the server (`allowlist sign`, `integrity lock`): it is deliberately not possible from this page, or a break-in to the admin could approve any tampering.',
    svOff: 'The application is not run under the supervisor (`supervise`), so restart and stop are not available here. See the guide chapter "Restart on failure".', svDown: 'The supervisor does not answer',
    state: 'State', pid: 'Process', uptime: 'Up for, s', restarts: 'Restarts', health: 'Health check', healthOk: 'answers', healthFail: 'failing in a row', lastExit: 'Last exit',
    restart: 'Restart the application', stop: 'Stop the application', stopConfirm: 'I understand: after the stop this page is unavailable; it can be started from the console only (`supervisor start`)',
    restartDone: 'Command sent. The application is restarting; the page will be back in a few seconds.', stopDone: 'Command sent. The application is stopping.', needConfirm: 'Tick the confirmation box.', stopConsole: 'Stopping from this page is switched off by the supervisor setting: stop from the console (`supervisor stop`).', failed: 'The command could not be sent',
    stStarting: 'starting', stRunning: 'running', stBackoff: 'waiting before a restart', stFailed: 'gave up: restarting too often', stBlocked: 'start refused: files do not match the signed list', stStopped: 'stopped', stStopping: 'stopping',
  },
};

export function mountProtectionSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, protection, stepUp = [] }) {
  const p = `${basePath}/protection`;
  const tx = (req) => pickTexts(L, texts['admin-protection'], localeOf(req), 'admin-protection');
  const modeName = (l, m) => ({ off: l.modeOff, warn: l.modeWarn, enforce: l.modeEnforce }[m] ?? m);
  const stateName = (l, s) => ({ starting: l.stStarting, running: l.stRunning, backoff: l.stBackoff, failed: l.stFailed, blocked: l.stBlocked, stopped: l.stStopped, stopping: l.stStopping }[s] ?? s);
  const card = (title, inner, bad = false) => `<div class="adm-card" style="margin-bottom:1rem${bad ? ';border-left:4px solid var(--adm-danger,#b42318)' : ''}"><h2>${esc(title)}</h2>${inner}</div>`;

  function checkCard(l, req, title, r, okText) {
    const off = r.configuredMode === 'off';
    const head = `<p>${esc(l.mode)}: <strong>${esc(modeName(l, r.configuredMode))}</strong>${off ? ` <span class="adm-muted">${esc(l.notChecked)}</span>` : ''}${r.signedAt ? `<br>${esc(l.signed)}: ${timeHtml(r.signedAt, localeOf(req))}, ${esc(l.key)} ${esc(r.keyId)}${r.total ? `, ${esc(l.files)}: ${esc(r.total)}` : ''}` : ''}</p>`;
    const body = r.ok ? `<p><span class="adm-badge ok">OK</span> ${esc(okText)}</p>` : `<p>${esc(l.problems)}:</p><ul>${r.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    return card(title, head + body, !r.ok);
  }

  async function body(req, note = '') {
    const l = tx(req);
    let html = note ? `<div class="adm-toast" role="status">${esc(note)}</div>` : '';
    html += checkCard(l, req, l.alTitle, protection.allowlist(), l.okAll);
    html += checkCard(l, req, l.igTitle, protection.integrity(), l.okFiles);
    html += `<p class="adm-muted" style="margin-bottom:1rem">${esc(l.signHint)}</p>`;
    if (!protection.supervisor) html += card(l.svTitle, `<p class="adm-muted">${esc(l.svOff)}</p>`);
    else {
      let st; try { st = await protection.supervisor.status(); } catch { st = null; }
      if (!st) html += card(l.svTitle, `<p><span class="adm-badge danger">!</span> ${esc(l.svDown)}</p>`, true);
      else {
        const ex = st.lastExit;
        const rows = [[l.state, stateName(l, st.state)], [l.pid, st.pid ?? '—'], [l.uptime, Math.round((st.uptimeMs ?? 0) / 1000)], [l.restarts, st.restarts],
          [l.health, st.health?.at ? (st.health.ok ? l.healthOk : `${l.healthFail}: ${st.health.failures}`) : '—'], [l.lastExit, ex ? `${ex.reason}, ${ex.code ?? '-'}/${ex.signal ?? '-'}` : '—']];
        html += card(l.svTitle, `<table class="adm-table"><tbody>${rows.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
          <form method="post" action="${p}/restart" style="margin:.75rem 0"><button class="adm-btn" type="submit">${esc(l.restart)}</button></form>
          ${st.webStop ? `<form method="post" action="${p}/stop"><label><input type="checkbox" name="confirm" value="yes"> ${esc(l.stopConfirm)}</label><br><button class="adm-btn danger" type="submit">${esc(l.stop)}</button></form>` : `<p class="adm-muted">${esc(l.stopConsole)}</p>`}`, st.state === 'failed');
      }
    }
    return { l, html };
  }

  app.get(p, ...guard, async (req, res, next) => {
    try { const { l, html } = await body(req); await render(req, res, { active: p, title: l.protection, bodyHtml: html }); } catch (err) { next(err); }
  });

  for (const cmd of ['restart', 'stop']) {
    app.post(`${p}/${cmd}`, ...guard, ...stepUp, async (req, res, next) => {
      try {
        const form = await readForm(req); const l = tx(req);
        if (cmd === 'stop' && form.confirm !== 'yes') { const b = await body(req, l.needConfirm); return await render(req, res, { active: p, title: l.protection, bodyHtml: b.html }); }
        // Written BEFORE the command: after "stop" this process is gone.
        await logAsync(db, { ...contextFromRequest(req), action: `admin.supervisor.${cmd}`, entity: 'supervisor', meta: {}, result: 'success' });
        let note = cmd === 'restart' ? l.restartDone : l.stopDone;
        try { await protection.supervisor.command(cmd); } catch (err) { note = `${l.failed}: ${String(err?.message ?? err).slice(0, 200)}`; }
        const b = await body(req, note);
        await render(req, res, { active: p, title: l.protection, bodyHtml: b.html });
      } catch (err) { next(err); }
    });
  }
}
