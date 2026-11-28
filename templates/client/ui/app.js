import { createClient, localStorageBackend, ClientError } from './api.js';

const VERSION = '0.1.0';
// In Tauri the request is sent from Rust (no browser CORS); in a plain browser the normal fetch is used.
const tauriFetch = globalThis.__TAURI__?.http?.fetch;
const client = createClient({
  fetch: tauriFetch
    ? (url, init) => tauriFetch(url, globalThis.__DAS_INSECURE_DEV__ ? { ...init, danger: { acceptInvalidCerts: true, acceptInvalidHostnames: true } } : init)
    : (url, init) => fetch(url, init),
  storage: localStorageBackend(), // TODO before production: the system key store (see docs/guide/15-desktop-client.md)
  clientVersion: VERSION,
  platform: /android/i.test(navigator.userAgent) ? 'android' : 'desktop',
});

const root = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = (html) => { root.innerHTML = html; };
const lang = navigator.language?.startsWith('en') ? 'en' : 'ru';
let tab = 'account';

const messages = {
  CLIENT_TOO_OLD: 'Эта версия приложения устарела. Установите новую.',
  NO_SERVER: 'Сначала укажите адрес сервера.',
  DENIED: 'Вход отклонён на другом устройстве.',
  EXPIRED: 'Время подтверждения вышло. Начните заново.',
  NOT_FOUND: 'Код не найден или уже использован.',
  WRONG_CURRENT_PASSWORD: 'Текущий пароль неверен.',
  PASSWORD_REQUIRED: 'Введите текущий пароль.',
  INVALID_CODE: 'Код не подошёл. Проверьте время на устройстве и попробуйте ещё раз.',
  WEAK_PASSWORD: 'Новый пароль не подходит под правила сервера.',
};
const explain = (e) => (e instanceof ClientError ? (messages[e.code] ?? `Ошибка сервера (${e.status}${e.code ? `, ${e.code}` : ''}).`) : 'Нет связи с сервером.');
const fail = (e) => { const p = document.querySelector('.error') ?? root.appendChild(Object.assign(document.createElement('p'), { className: 'error', role: 'alert' })); p.textContent = explain(e); };

function connectScreen() {
  view(`<h1>Вход</h1>
    <label>Адрес сервера<input id="srv" type="url" placeholder="https://forge.example.com" value="${esc(client.server ?? '')}"></label>
    <p><button class="primary" id="approve">Войти с подтверждением на другом устройстве</button></p>
    <h2>Код от администратора</h2>
    <label>Ссылка dasforge://… или код<input id="pair" autocomplete="off"></label>
    <p><button id="redeem">Войти по коду</button></p>`);
  const name = `${navigator.platform || 'Устройство'}`.slice(0, 40);
  const server = () => { const v = document.getElementById('srv').value.trim(); if (v) client.setServer(v); };
  document.getElementById('approve').onclick = async () => {
    try {
      server();
      await client.signInByApproval({ name, onCode: (c) => view(`<h1>Подтвердите вход</h1><p>На устройстве, где вы уже вошли, откройте «Подтвердить вход» и введите код:</p><p class="code">${esc(c)}</p><p class="muted">Ждём подтверждения…</p>`) });
      await start();
    } catch (e) { connectScreen(); fail(e); }
  };
  document.getElementById('redeem').onclick = async () => {
    try { server(); await client.signInWithPairing(document.getElementById('pair').value, { name }); await start(); } catch (e) { fail(e); }
  };
}

async function licenseScreen(pending) {
  const p = pending[0];
  const doc = await client.legalDocument(p.kind, lang);
  view(`<h1>${esc(doc.title)}</h1><div class="doc">${esc(doc.platformBody ? `${doc.platformBody}\n\n${doc.body}` : doc.body)}</div>
    <p><button class="primary" id="ok">Принимаю</button> <button id="no">Выйти</button></p>`);
  document.getElementById('ok').onclick = async () => {
    try { await client.acceptLegal(p.kind, doc.version); await start(); } catch (e) { fail(e); }
  };
  document.getElementById('no').onclick = async () => { await client.signOut(); connectScreen(); };
}

async function shell() {
  const tabs = [['account', 'Учётная запись'], ['devices', 'Устройства'], ['security', 'Безопасность'], ['about', 'О системе'], ['legal', 'Документы']];
  const nav = tabs.map(([k, t]) => `<button data-t="${k}" ${k === tab ? 'aria-current="page"' : ''}>${t}</button>`).join('');
  let body;
  try {
    if (tab === 'account') {
      const a = await client.account();
      body = `<h1>${esc(a.username)}</h1><p class="muted">Роль: ${esc(a.role)}${a.email ? `, ${esc(a.email)}` : ''}. Второй фактор: ${a.totpEnabled ? 'включён' : 'выключен'}.</p>
        <h2>Сменить пароль</h2><label>Текущий пароль<input id="cur" type="password" autocomplete="current-password"></label>
        <label>Новый пароль<input id="new" type="password" autocomplete="new-password"></label>
        <p><button id="chg">Сменить</button></p><p><button class="danger" id="out">Выйти</button></p>`;
    } else if (tab === 'devices') {
      const d = await client.devices();
      body = `<h1>Мои устройства</h1><ul class="list">${d.map((x) => `<li><span>${esc(x.name)}${x.current ? ' (это устройство)' : ''}<br><span class="muted">${esc(x.platform ?? '')}</span></span>${x.current ? '' : `<button class="danger" data-rev="${x.id}">Отозвать</button>`}</li>`).join('')}</ul>`;
    } else if (tab === 'security') {
      const list = await client.totpList();
      body = `<h1>Второй фактор</h1><p class="muted">Любое изменение требует текущего пароля.</p>
        <label>Текущий пароль<input id="pw" type="password" autocomplete="current-password"></label>
        <ul class="list">${list.length ? list.map((x) => `<li><span>${esc(x.name ?? 'Приложение')}<br><span class="muted">${esc(x.status)}</span></span><button class="danger" data-rm="${x.id}">Удалить</button></li>`).join('') : '<li class="muted">Не настроен</li>'}</ul>
        <p><button id="enr">Добавить приложение-аутентификатор</button> <button id="rec">Новые коды восстановления</button></p><div id="sec"></div>`;
    } else if (tab === 'about') {
      const a = await client.about();
      body = `<h1>О системе</h1><p>${esc(a.app.name ?? 'Приложение')} ${esc(a.app.version ?? '')}<br>Ядро ${esc(a.core.name)} ${esc(a.core.version)}, лицензия ${esc(a.core.license)}<br>Клиент ${VERSION}</p><p class="muted">${esc(a.core.repository)}</p>`;
    } else {
      const l = await client.legalDocuments(lang);
      body = `<h1>Документы</h1><ul class="list">${l.documents.map((x) => `<li><button data-doc="${esc(x.kind)}">${esc(x.title)}</button></li>`).join('')}</ul><div id="docview"></div>`;
    }
  } catch (e) { if (!client.signedIn) return connectScreen(); body = `<p class="error">${esc(explain(e))}</p>`; }
  view(`<nav>${nav}</nav>${body}`);
  root.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tab = b.dataset.t; shell(); }; });
  root.querySelectorAll('[data-rev]').forEach((b) => { b.onclick = async () => { try { await client.revokeDevice(b.dataset.rev); shell(); } catch (e) { fail(e); } }; });
  root.querySelectorAll('[data-doc]').forEach((b) => { b.onclick = async () => { const d = await client.legalDocument(b.dataset.doc, lang); document.getElementById('docview').innerHTML = `<div class="doc">${esc(d.platformBody ? `${d.platformBody}\n\n${d.body}` : d.body)}</div>`; }; });
  const pw = () => document.getElementById('pw')?.value;
  const box = () => document.getElementById('sec');
  root.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = async () => { try { await client.totpRemove(b.dataset.rm, pw()); shell(); } catch (e) { fail(e); } }; });
  document.getElementById('enr')?.addEventListener('click', async () => {
    try {
      const st = await client.totpEnrollStart(pw(), 'Приложение');
      box().innerHTML = `<p>Введите этот ключ в приложение-аутентификатор (вручную) и затем код из него:</p><p><code>${esc(st.secret)}</code></p>
        <label>Код из приложения<input id="code" inputmode="numeric" autocomplete="one-time-code"></label><p><button id="ver" class="primary">Подтвердить</button></p>`;
      document.getElementById('ver').onclick = async () => { try { await client.totpEnrollVerify(st.authenticatorId, document.getElementById('code').value.trim(), pw()); shell(); } catch (e) { fail(e); } };
    } catch (e) { fail(e); }
  });
  document.getElementById('rec')?.addEventListener('click', async () => {
    try {
      const codes = await client.recoveryCodes(pw());
      box().innerHTML = `<p>Сохраните коды: каждый работает один раз, старые больше не действуют. Повторно они не показываются.</p><pre class="doc">${esc(codes.join('\n'))}</pre>`;
    } catch (e) { fail(e); }
  });
  document.getElementById('out')?.addEventListener('click', async () => { await client.signOut(); connectScreen(); });
  document.getElementById('chg')?.addEventListener('click', async () => {
    try { await client.changePassword(document.getElementById('cur').value, document.getElementById('new').value); view('<p>Пароль изменён. Остальные устройства вышли.</p>'); setTimeout(shell, 1500); } catch (e) { fail(e); }
  });
}

async function start() {
  if (!client.server) return connectScreen();
  if (!client.signedIn) return connectScreen();
  try {
    const st = await client.legalStatus(lang);
    if (!st.upToDate) return await licenseScreen(st.pending);
    await shell();
  } catch (e) { if (!client.signedIn) connectScreen(); else { view('<h1>Нет связи</h1><p class="muted"></p><p><button id="retry">Повторить</button></p>'); root.querySelector('.muted').textContent = explain(e); document.getElementById('retry').onclick = start; } }
}
start();
