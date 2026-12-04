import { describe, it, expect } from 'vitest';
import { dictionaries, t } from '../../../templates/client/ui/i18n.js';

describe('client texts', () => {
  it('English has every key Russian has, and the other way round', () => {
    expect(Object.keys(dictionaries.en).sort()).toEqual(Object.keys(dictionaries.ru).sort());
  });
  it('fills placeholders, falls back to Russian, then to the key', () => {
    expect(t('en', 'removeNamed', { name: 'Phone' })).toBe('Remove Phone');
    expect(t('de', 'signOut')).toBe('Выйти');
    expect(t('en', 'no.such.key')).toBe('no.such.key');
  });
  it('keeps the same placeholders in both languages', () => {
    const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(dictionaries.en)) expect(ph(dictionaries.en[k]), k).toBe(ph(dictionaries.ru[k] ?? ''));
  });
});
