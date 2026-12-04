import { describe, it, expect } from 'vitest';
import { hardeningChecks } from '../src/health/index.js';

const by = (r, name) => r.find((c) => c.name === name);
const run = (admin) => hardeningChecks({ appConfig: { server: { host: '127.0.0.1', trustProxy: false, https: { mode: 'self-signed' }, admin } } });

describe('doctor: administration listener', () => {
  it('warns when the panel listens on a non-loopback address without allowedNets', async () => {
    expect(by(await run({ host: '0.0.0.0', port: 9003, allowedNets: [] }), 'Administration listener')?.status).toBe('warn');
  });
  it('stays quiet for loopback (the default) and for a listed network', async () => {
    expect(by(await run({ port: 9003, allowedNets: [] }), 'Administration listener')).toBeUndefined();
    expect(by(await run({ host: '0.0.0.0', port: 9003, allowedNets: ['10.0.0.0/8'] }), 'Administration listener')).toBeUndefined();
  });
});
