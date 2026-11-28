import { test, expect } from '@playwright/test';

// Browser-level checks that the unit tests cannot make: what a real browser receives and does. Written without a run in the
// author's environment (no browser stack there): if a selector or address is off for your build, the failure message says which.
const ADMIN = { username: 'e2eadmin', password: 'e2e-admin-password-1' };
const PAGES = ['/admin', '/admin/audit', '/admin/users', '/admin/policy', '/admin/incidents', '/admin/devices', '/admin/config', '/admin/password-policy', '/control', '/control/tasks', '/control/maintenance'];

async function signIn(page) {
  await page.goto('/login');
  await page.fill('#username', ADMIN.username);
  await page.fill('#password', ADMIN.password);
  await page.locator('#step1 button[type=submit], #step1 button').first().click();
  await page.waitForURL('**/ui');
}

test.describe.configure({ mode: 'serial' });

test('public pages carry the security headers and do not name the framework', async ({ request }) => {
  for (const path of ['/login', '/about', '/policy']) {
    const res = await request.get(path);
    const h = res.headers();
    expect(res.status(), path).toBe(200);
    expect(h['x-content-type-options'], `${path} nosniff`).toBe('nosniff');
    expect(h['content-security-policy'], `${path} CSP`).toBeTruthy();
    expect(h['x-powered-by'], `${path} x-powered-by`).toBeUndefined();
  }
});

test('without signing in, the data and the administration are closed', async ({ request }) => {
  const list = await request.get('/assets', { maxRedirects: 0 });
  expect([401, 403], 'GET /assets').toContain(list.status());
  const create = await request.post('/assets', { data: { name: 'x' }, maxRedirects: 0 });
  expect([401, 403], 'POST /assets').toContain(create.status());
  const admin = await request.get('/admin', { maxRedirects: 0 });
  expect(admin.status(), 'GET /admin').not.toBe(200);
});

test('a wrong password does not sign in and does not say which part was wrong', async ({ page }) => {
  await page.goto('/login');
  await page.fill('#username', ADMIN.username);
  await page.fill('#password', 'definitely-not-the-password');
  await page.locator('#step1 button[type=submit], #step1 button').first().click();
  await page.waitForLoadState('networkidle');
  expect(page.url()).toContain('/login');
  const text = (await page.locator('body').innerText()).toLowerCase();
  expect(text).not.toContain('no such user');
  expect(text).not.toContain('user not found');
});

test('the language button switches the page language and the page stays usable', async ({ page }) => {
  await page.goto('/login');
  const before = await page.locator('html').getAttribute('lang');
  await page.locator('.lang-switch').first().click();
  await page.waitForLoadState('networkidle');
  const after = await page.locator('html').getAttribute('lang');
  expect(after).not.toBe(before);
  await expect(page.locator('#username')).toBeVisible();
});

test('the first Tab on the sign-in page lands on something, and focus is visible', async ({ page }) => {
  await page.goto('/login');
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => { const e = globalThis.document.activeElement; return e && e !== globalThis.document.body ? e.tagName : null; });
  expect(focused, 'something takes the focus').not.toBeNull();
  const outline = await page.evaluate(() => { const s = globalThis.getComputedStyle(globalThis.document.activeElement); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
  expect(outline.style !== 'none' && outline.width > 0, 'a visible focus outline').toBe(true);
});

test('every administration page opens without script errors or blocked resources', async ({ page }) => {
  await signIn(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  for (const path of PAGES) {
    const res = await page.goto(path);
    expect(res.status(), path).toBe(200);
    await page.waitForLoadState('networkidle');
  }
  expect(problems).toEqual([]);
});

test('the overview shows how fresh the data is and the p95 response time chart', async ({ page }) => {
  await signIn(page);
  await page.goto('/admin');
  await expect(page.locator('[data-fresh]').first()).toContainText('Data as of');
  await expect(page.getByText('Response time p95', { exact: false }).first()).toBeVisible();
});
