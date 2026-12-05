import { describe, it, expect } from 'vitest';
import { createEventBus } from '../src/realtime/event-bus.js';
import { syncCacheAcrossProcesses } from '../src/realtime/cache-sync.js';

describe('syncCacheAcrossProcesses', () => {
  it('a change through a wrapped method (sync or async) drops the cache in every process', async () => {
    const bus = createEventBus(); // stands for the shared bus: both "processes" use it
    const make = () => { const s = { drops: 0, ban: () => 1, lift: async () => 2, other: () => 3 }; syncCacheAcrossProcesses({ eventBus: bus, name: 'bans', target: s, methods: ['ban', 'lift'], invalidate: () => { s.drops++; } }); return s; };
    const web = make(); const admin = make();
    expect(admin.ban()).toBe(1);
    expect([web.drops, admin.drops]).toEqual([1, 1]);
    expect(await admin.lift()).toBe(2);
    expect(web.drops).toBe(2);
    admin.other();
    expect(web.drops).toBe(2);
  });
  it('another cache name is left alone; a missing method is an error', () => {
    const bus = createEventBus(); let n = 0;
    syncCacheAcrossProcesses({ eventBus: bus, name: 'a', target: { f() {} }, methods: ['f'], invalidate: () => { n++; } });
    bus.publish('das:cache', { name: 'b' });
    expect(n).toBe(0);
    expect(() => syncCacheAcrossProcesses({ eventBus: bus, name: 'a', target: {}, methods: ['x'], invalidate: () => {} })).toThrow(/not a function/);
  });
});
