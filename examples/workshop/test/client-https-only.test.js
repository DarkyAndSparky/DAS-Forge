import { describe, it, expect } from 'vitest';
import { createClient, parsePairingUri, isSecureServer } from '../../../templates/client/ui/api.js';

// The device token is a Bearer secret: the client talks to HTTPS servers only (plain HTTP just to the machine itself).
describe('client template: HTTPS only', () => {
  it('judges server addresses', () => {
    expect(isSecureServer('https://forge.example.by')).toBe(true);
    expect(isSecureServer('http://localhost:3000')).toBe(true);
    expect(isSecureServer('http://127.0.0.1:3000')).toBe(true);
    expect(isSecureServer('http://forge.example.by')).toBe(false);
    expect(isSecureServer('ftp://forge.example.by')).toBe(false);
    expect(isSecureServer('not a url')).toBe(false);
  });
  it('refuses a plain-HTTP server in setServer and in a pairing link', () => {
    const mem = { v: null };
    const c = createClient({ storage: { get: () => mem.v, set: (x) => { mem.v = x; } }, fetch: async () => { throw new Error('no'); }, clientVersion: '0.1.0', platform: 'linux' });
    expect(() => c.setServer('http://forge.example.by')).toThrow(/https/);
    expect(parsePairingUri('dasforge://pair?s=http%3A%2F%2Fforge.example.by&c=ABCD')).toBeNull();
    expect(parsePairingUri('dasforge://pair?s=https%3A%2F%2Fforge.example.by&c=ABCD')).toEqual({ server: 'https://forge.example.by', code: 'ABCD' });
  });
});
