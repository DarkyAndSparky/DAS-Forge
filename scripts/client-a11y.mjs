/* global document, getComputedStyle, localStorage */
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { fileURLToPath } from 'node:url';
// Usage: node scripts/client-a11y.mjs [ui-folder]  (needs Playwright with Chromium). Checks the client window in light and dark: focus, names, contrast 4.5:1, 44px targets, manual theme.
const ui = process.argv[2] ?? fileURLToPath(new URL('../templates/client/ui/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => {
  const f = q.url === '/' ? '/index.html' : q.url.split('?')[0];
  try { r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'text/plain' }); r.end(readFileSync(path.join(ui, f))); } catch { r.writeHead(404); r.end(); }
}).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;
const api = 'https://forge.test';
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
const out = []; let bad = 0;
const ok = (c, m) => { out.push(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) bad++; };
const browser = await chromium.launch();
// English: the system language drives the window; the person's own choice wins; no Russian text is left on the account screen.
{
  const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 400, height: 800 } });
  const page = await ctx.newPage();
  await page.route(`${api}/**`, (route) => {
    const u = new URL(route.request().url()).pathname;
    const j = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u === '/api/me/account') return j({ username: 'admin', role: 'admin', totpEnabled: false });
    if (u === '/api/me/legal') return j({ upToDate: true, pending: [] });
    return route.fulfill({ status: 404, body: '{}' });
  });
  await page.addInitScript(([k, v]) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, v); } catch {} }, ['das.client.v1', JSON.stringify({ server: api, token: 'dft_x', expiresAt: Date.now() + 1e9 })]);
  await page.goto(base); await page.waitForSelector('nav');
  ok(await page.evaluate(() => document.documentElement.lang) === 'en', '[en] html lang is en');
  const text = await page.evaluate(() => document.body.innerText);
  ok(!/[А-Яа-я]/.test(text.replace('Русский', '')), '[en] no Russian text on the account screen');
  ok(text.includes('Change password'), '[en] English texts shown');
  await page.selectOption('#lang', 'ru');
  ok((await page.evaluate(() => document.body.innerText)).includes('Сменить пароль'), '[en] the own choice (Russian) wins and is applied at once');
  await page.reload(); await page.waitForSelector('nav');
  ok(await page.evaluate(() => document.documentElement.lang) === 'ru', '[en] the language choice survives restart');
  await ctx.close();
}
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 400, height: 800 } });
  const page = await ctx.newPage();
  await page.route(`${api}/**`, (route) => {
    const u = new URL(route.request().url()).pathname;
    const j = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (u === '/api/me/account') return j({ username: 'admin', role: 'admin', totpEnabled: false });
    if (u === '/api/me/legal') return j({ upToDate: true, pending: [] });
    if (u === '/api/me/devices') return j({ devices: [{ id: '1', name: 'Телефон', platform: 'android', current: false }, { id: '2', name: 'ПК', current: true }] });
    if (u === '/api/branding') return j({ name: 'Тест' });
    return route.fulfill({ status: 404, body: '{}' });
  });
  await page.addInitScript(([k, v]) => { try { if (!localStorage.getItem(k)) localStorage.setItem(k, v); } catch {} }, ['das.client.v1', JSON.stringify({ server: api, token: 'dft_x', expiresAt: Date.now() + 1e9 })]);
  await page.goto(base);
  await page.waitForSelector('nav');
  const tag = `[${scheme}]`;
  ok(await page.evaluate(() => document.activeElement?.tagName === 'H1'), `${tag} focus moves to the heading`);
  ok(await page.evaluate(() => !!document.querySelector('nav[aria-label]')), `${tag} nav has a name`);
  ok(await page.evaluate(() => document.documentElement.lang.length === 2), `${tag} html lang set`);
  // contrast of every visible text element
  const bad1 = await page.evaluate(() => [...document.querySelectorAll('h1,h2,p,span,label,button,select,li')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => { const cs = getComputedStyle(e); let bg = e; let b = 'rgba(0, 0, 0, 0)'; while (bg) { b = getComputedStyle(bg).backgroundColor; if (b !== 'rgba(0, 0, 0, 0)') break; bg = bg.parentElement; } return { t: e.textContent.trim().slice(0, 25), fg: cs.color, bg: b, size: parseFloat(cs.fontSize) }; }));
  for (const x of bad1) { const r = ratio(rgb(x.fg), rgb(x.bg)); if (r < 4.5) ok(false, `${tag} contrast ${r.toFixed(2)} «${x.t}»`); }
  ok(bad1.length > 5, `${tag} contrast checked on ${bad1.length} texts`);
  // buttons have accessible names, targets >= 44
  const small = await page.evaluate(() => [...document.querySelectorAll('button,select,input')].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.id || e.textContent));
  ok(small.length === 0, `${tag} targets >= 44px ${small.join(',')}`);
  // theme toggle: force the opposite
  const want = scheme === 'light' ? 'dark' : 'light';
  await page.selectOption('#theme', want);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok((lum(rgb(bg)) < .5) === (want === 'dark'), `${tag} manual ${want} overrides system (${bg})`);
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === want, `${tag} data-theme=${want}`);
  await page.reload(); await page.waitForSelector('nav');
  ok(await page.evaluate(() => document.documentElement.dataset.theme) === want, `${tag} choice survives restart`);
  await page.selectOption('#theme', 'auto');
  ok(await page.evaluate(() => document.documentElement.dataset.theme === undefined), `${tag} auto removes override`);
  // devices tab labels
  await page.click('[data-t=devices]'); await page.waitForSelector('[data-rev]');
  ok(await page.evaluate(() => document.querySelector('[data-rev]').getAttribute('aria-label').includes('Телефон')), `${tag} revoke button names the device`);
  // keyboard focus ring visible
  await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  ok(ring !== 'none', `${tag} focus ring (${ring})`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(out.join('\n')); process.exit(bad ? 1 : 0);
