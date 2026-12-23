import { describe, it, expect } from 'vitest';
import { createSqliteAdapter } from '../src/database/index.js';
import {
  getCompanyBranding,
  getCompanyBrandingAsync, setCompanyBrandingAsync, getEffectiveBrandingAsync,
  brandingHtml, brandingHtmlAsync, themeWithBranding, themeWithBrandingAsync,
} from '../src/branding/index.js';

describe('branding async twins', () => {
  it('read, write and effective branding', async () => {
    const a = createSqliteAdapter({ file: ':memory:', walMode: false });
    const b = createSqliteAdapter({ file: ':memory:', walMode: false });
    expect(await getCompanyBrandingAsync(a)).toEqual(getCompanyBranding(b));
    const patch = { name: 'Acme', accent: '#aa3300' };
    const x = await setCompanyBrandingAsync(a, patch, { actor: 'u1' });
    await setCompanyBrandingAsync(b, patch, { actor: 'u1' });
    expect(x.name).toBe('Acme');
    expect(x.updatedBy).toBe('u1');
    expect((await getCompanyBrandingAsync(a)).accent).toBe('#aa3300');
    const id = { name: 'Vendor', getLogo: () => ({ format: 'none' }) };
    expect((await getEffectiveBrandingAsync(a, id)).name).toBe('Acme');
    expect(await brandingHtmlAsync(a, { fallbackName: 'F' })).toBe(brandingHtml(b, { fallbackName: 'F' }));
    expect(await themeWithBrandingAsync(a, {})).toEqual(themeWithBranding(b, {}));
  });
  it('rejects invalid patches', async () => {
    const a = createSqliteAdapter({ file: ':memory:', walMode: false });
    let err;
    try { await setCompanyBrandingAsync(a, { accent: 'not-a-colour' }); } catch (e) { err = e; }
    expect(err).toBeDefined();
  });
});
