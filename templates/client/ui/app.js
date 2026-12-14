import { createClient, localStorageBackend, ClientError } from './api.js';
import { chooseStorage } from './storage.js';
import { t as tr } from './i18n.js';

const VERSION = '0.1.0';
// In Tauri the request is sent from Rust (no browser CORS); in a plain browser the normal fetch is used.
const tauriFetch = globalThis.__TAURI__?.http?.fetch;
// The device token goes to the system store (Windows Credential Manager and the like). Without it (a phone, a plain browser) it is kept in memory only
// (the next start asks to sign in again) unless the person agrees to keep it in localStorage.
const plainStorage = localStorageBackend();
const INSECURE_KEY = 'das-client-insecure-ok';
const insecureOk = () => { try { return globalThis.localStorage.getItem(INSECURE_KEY) === '1'; } catch { return false; } };
const chosen = await chooseStorage({
  invoke: globalThis.__TAURI__?.core?.invoke, plain: plainStorage, allowInsecure: insecureOk(),
  onError: () => showStorageBanner(),
});
const client = createClient({
  fetch: tauriFetch
    ? (url, init) => tauriFetch(url, globalThis.__DAS_INSECURE_DEV__ ? { ...init, danger: { acceptInvalidCerts: true, acceptInvalidHostnames: true } } : init)
    : (url, init) => fetch(url, init),
  storage: chosen.storage,
  clientVersion: VERSION,
  platform: /android/i.test(navigator.userAgent) ? 'android' : 'desktop',
});

const root = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The window is drawn anew on every step: the heading takes the focus, so a screen reader reads the new screen and the keyboard starts at its top.
const view = (html) => { root.innerHTML = html; const h = root.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
// Language: the person's own choice (kept on this device) or the system's.
const LANG_KEY = 'das-client-lang';
const langPref = () => { try { const v = globalThis.localStorage.getItem(LANG_KEY); return v === 'ru' || v === 'en' ? v : 'auto'; } catch { return 'auto'; } };
let lang = langPref() === 'auto' ? (navigator.language?.startsWith('en') ? 'en' : 'ru') : langPref();
const t = (key, vars) => tr(lang, key, vars);
document.documentElement.lang = lang;
// Manual theme: 'auto' follows the system, 'light' / 'dark' are the person's own choice (kept on this device only).
const THEME_KEY = 'das-client-theme';
const themePref = () => { try { const v = globalThis.localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; } };
const isDark = () => (themePref() === 'auto' ? globalThis.matchMedia('(prefers-color-scheme: dark)').matches : themePref() === 'dark');
function setLang(v) {
  try { if (v === 'auto') globalThis.localStorage.removeItem(LANG_KEY); else globalThis.localStorage.setItem(LANG_KEY, v); } catch { /* not kept */ }
  lang = langPref() === 'auto' ? (navigator.language?.startsWith('en') ? 'en' : 'ru') : langPref();
  document.documentElement.lang = lang;
}
function setTheme(v) {
  try { if (v === 'auto') globalThis.localStorage.removeItem(THEME_KEY); else globalThis.localStorage.setItem(THEME_KEY, v); } catch { /* not kept */ }
  if (v === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = v;
}
setTheme(themePref());
let tab = 'account';
let logoUrl = null;

/** Makes the window look like the server: the company's name, accent colour and logo (the last known look is used when offline). */
async function applyBranding() {
  let b = client.cachedBranding;
  if (client.server) { try { b = await client.branding(); } catch { /* the cached look stays */ } }
  const dark = isDark();
  const st = document.documentElement.style;
  const accent = b?.accent?.[dark ? 'dark' : 'light'];
  if (accent) { st.setProperty('--accent', accent.color); st.setProperty('--on-accent', accent.text); } else { st.removeProperty('--accent'); st.removeProperty('--on-accent'); }
  document.title = b?.name ?? t('appName');
  const box = document.getElementById('brand');
  if (logoUrl) { URL.revokeObjectURL(logoUrl); logoUrl = null; }
  let img = '';
  try { const blob = await client.logoBlob(b?.logo?.[dark ? 'dark' : 'light']); if (blob) { logoUrl = URL.createObjectURL(blob); img = `<img src="${logoUrl}" alt="">`; } } catch { /* no logo */ }
  box.innerHTML = b?.name || img ? `${img}${b?.name ? `<span>${esc(b.name)}</span>` : ''}` : '';
}
globalThis.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themePref() === 'auto') applyBranding().catch(() => {}); });

const explain = (e) => (e instanceof ClientError ? (e.code && tr(lang, e.code) !== e.code ? t(e.code) : t('serverError', { status: e.status, code: e.code ? `, ${e.code}` : '' })) : t('noConnection'));
function showStorageBanner() {
  if (typeof document === 'undefined' || document.getElementById('storage-banner')) return;
  const b = document.createElement('p'); b.id = 'storage-banner'; b.className = 'error'; b.role = 'alert'; b.textContent = t('storageError');
  document.body.prepend(b);
}
// Sign out and wait until the token is really gone from the store; a failed deletion is shown, not hidden.
async function signOutChecked() {
  try { await client.signOut(); } catch (e) { if (e?.name === 'StorageError') showStorageBanner(); else throw e; }
  connectScreen();
}
globalThis.addEventListener?.('pagehide', () => { chosen.storage.flush().catch(() => {}); });
const fail = (e) => { const p = document.querySelector('.error') ?? root.appendChild(Object.assign(document.createElement('p'), { className: 'error', role: 'alert' })); p.textContent = explain(e); };

function connectScreen() {
  view(`<h1>${t('signIn')}</h1>
    <label>${t('serverAddress')}<input id="srv" type="url" placeholder="https://forge.example.com" value="${esc(client.server ?? '')}"></label>
    <p><button class="primary" id="approve">${t('signInApproval')}</button></p>
    <h2>${t('adminCode')}</h2>
    <label>${t('linkOrCode')}<input id="pair" autocomplete="off"></label>
    <p><button id="redeem">${t('signInCode')}</button></p>`);
  const name = `${navigator.platform || t('device')}`.slice(0, 40);
  const server = () => { const v = document.getElementById('srv').value.trim(); if (v) { client.setServer(v); applyBranding().catch(() => {}); } };
  document.getElementById('approve').onclick = async () => {
    try {
      server();
      await client.signInByApproval({ name, onCode: (c) => view(`<h1>${t('confirmSignIn')}</h1><p>${t('confirmHint')}</p><p class="code">${esc(c)}</p><p class="muted">${t('waiting')}</p>`) });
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
    <p><button class="primary" id="ok">${t('accept')}</button> <button id="no">${t('signOut')}</button></p>`);
  document.getElementById('ok').onclick = async () => {
    try { await client.acceptLegal(p.kind, doc.version); await start(); } catch (e) { fail(e); }
  };
  document.getElementById('no').onclick = signOutChecked;
}

async function shell() {
  const tabs = [['account', t('tabAccount')], ['devices', t('tabDevices')], ['security', t('tabSecurity')], ['about', t('tabAbout')], ['legal', t('tabLegal')]];
  const nav = tabs.map(([k, t]) => `<button data-t="${k}" ${k === tab ? 'aria-current="page"' : ''}>${t}</button>`).join('');
  let body;
  try {
    if (tab === 'account') {
      const a = await client.account();
      body = `<h1>${esc(a.username)}</h1><p class="muted">${t('role')}: ${esc(a.role)}${a.email ? `, ${esc(a.email)}` : ''}. ${t('secondFactor')}: ${a.totpEnabled ? t('on') : t('off')}.</p>
        <h2>${t('changePassword')}</h2><label>${t('currentPassword')}<input id="cur" type="password" autocomplete="current-password"></label>
        <label>${t('newPassword')}<input id="new" type="password" autocomplete="new-password"></label>
        <p><button id="chg">${t('change')}</button></p>
        <h2>${t('appearance')}</h2><label>${t('theme')}<select id="theme"><option value="auto">${t('themeAuto')}</option><option value="light">${t('themeLight')}</option><option value="dark">${t('themeDark')}</option></select></label>
        <label>${t('language')}<select id="lang"><option value="auto">${t('langAuto')}</option><option value="ru">Русский</option><option value="en">English</option></select></label>
        <p><button class="danger" id="out">${t('signOut')}</button></p>`;
    } else if (tab === 'devices') {
      const d = await client.devices();
      body = `<h1>${t('myDevices')}</h1><ul class="list">${d.map((x) => `<li><span>${esc(x.name)}${x.current ? ` ${t('thisDevice')}` : ''}<br><span class="muted">${esc(x.platform ?? '')}</span></span>${x.current ? '' : `<button class="danger" data-rev="${x.id}" aria-label="${esc(t('revokeDevice', { name: x.name }))}">${t('revoke')}</button>`}</li>`).join('')}</ul>`;
    } else if (tab === 'security') {
      const list = await client.totpList();
      body = `<h1>${t('secondFactorTitle')}</h1><p class="muted">${t('secondFactorHint')}</p>
        <label>${t('currentPassword')}<input id="pw" type="password" autocomplete="current-password"></label>
        <ul class="list">${list.length ? list.map((x) => `<li><span>${esc(x.name ?? t('app'))}<br><span class="muted">${esc(x.status)}</span></span><button class="danger" data-rm="${x.id}" aria-label="${esc(t('removeNamed', { name: x.name ?? t('app') }))}">${t('remove')}</button></li>`).join('') : `<li class="muted">${t('notSet')}</li>`}</ul>
        <p><button id="enr">${t('addAuthenticator')}</button> <button id="rec">${t('newRecovery')}</button></p><div id="sec"></div>`;
    } else if (tab === 'about') {
      const a = await client.about();
      body = `<h1>${t('aboutTitle')}</h1><p>${esc(a.app.name ?? t('app'))} ${esc(a.app.version ?? '')}<br>${t('core')} ${esc(a.core.name)} ${esc(a.core.version)}, ${t('license')} ${esc(a.core.license)}<br>${t('client')} ${VERSION}</p><p class="muted">${esc(a.core.repository)}</p>`;
      body += `<p class="muted">${chosen.mode === 'secure' ? t('tokenSystem') : chosen.mode === 'insecure-fallback' ? t('tokenFiles') : t('tokenMemory')}</p>`;
      if (chosen.mode === 'not-persistent') body += `<p><button id="rem">${t('storageRememberAnyway')}</button></p>`;
    } else {
      const l = await client.legalDocuments(lang);
      body = `<h1>${t('documents')}</h1><ul class="list">${l.documents.map((x) => `<li><button data-doc="${esc(x.kind)}">${esc(x.title)}</button></li>`).join('')}</ul><div id="docview"></div>`;
    }
  } catch (e) { if (!client.signedIn) return connectScreen(); body = `<p class="error">${esc(explain(e))}</p>`; }
  view(`<nav aria-label="${t('sections')}">${nav}</nav>${body}`);
  root.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tab = b.dataset.t; shell(); }; });
  root.querySelectorAll('[data-rev]').forEach((b) => { b.onclick = async () => { try { await client.revokeDevice(b.dataset.rev); shell(); } catch (e) { fail(e); } }; });
  root.querySelectorAll('[data-doc]').forEach((b) => { b.onclick = async () => { const d = await client.legalDocument(b.dataset.doc, lang); document.getElementById('docview').innerHTML = `<div class="doc">${esc(d.platformBody ? `${d.platformBody}\n\n${d.body}` : d.body)}</div>`; }; });
  const themeSel = document.getElementById('theme');
  if (themeSel) { themeSel.value = themePref(); themeSel.onchange = () => { setTheme(themeSel.value); applyBranding().catch(() => {}); }; }
  const langSel = document.getElementById('lang');
  if (langSel) { langSel.value = langPref(); langSel.onchange = () => { setLang(langSel.value); shell(); }; }
  const pw = () => document.getElementById('pw')?.value;
  const box = () => document.getElementById('sec');
  root.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = async () => { try { await client.totpRemove(b.dataset.rm, pw()); shell(); } catch (e) { fail(e); } }; });
  document.getElementById('enr')?.addEventListener('click', async () => {
    try {
      const st = await client.totpEnrollStart(pw(), t('app'));
      box().innerHTML = `<p>${t('enrollHint')}</p><p><code>${esc(st.secret)}</code></p>
        <label>${t('codeFromApp')}<input id="code" inputmode="numeric" autocomplete="one-time-code"></label><p><button id="ver" class="primary">${t('confirm')}</button></p>`;
      document.getElementById('ver').onclick = async () => { try { await client.totpEnrollVerify(st.authenticatorId, document.getElementById('code').value.trim(), pw()); shell(); } catch (e) { fail(e); } };
    } catch (e) { fail(e); }
  });
  document.getElementById('rec')?.addEventListener('click', async () => {
    try {
      const codes = await client.recoveryCodes(pw());
      box().innerHTML = `<p>${t('recoveryHint')}</p><pre class="doc">${esc(codes.join('\n'))}</pre>`;
    } catch (e) { fail(e); }
  });
  document.getElementById('out')?.addEventListener('click', signOutChecked);
  document.getElementById('rem')?.addEventListener('click', () => {
    try { globalThis.localStorage.setItem(INSECURE_KEY, '1'); } catch { /* not kept */ }
    chosen.allowInsecure(); shell();
  });
  document.getElementById('chg')?.addEventListener('click', async () => {
    try { await client.changePassword(document.getElementById('cur').value, document.getElementById('new').value); view(`<p>${t('passwordChanged')}</p>`); setTimeout(shell, 1500); } catch (e) { fail(e); }
  });
}

async function start() {
  if (!client.server) return connectScreen();
  if (!client.signedIn) return connectScreen();
  try {
    const st = await client.legalStatus(lang);
    if (!st.upToDate) return await licenseScreen(st.pending);
    await shell();
  } catch (e) { if (!client.signedIn) connectScreen(); else { view(`<h1>${t('noConnectionTitle')}</h1><p class="muted"></p><p><button id="retry">${t('retry')}</button></p>`); root.querySelector('.muted').textContent = explain(e); document.getElementById('retry').onclick = start; } }
}
applyBranding().catch(() => {});
start();
