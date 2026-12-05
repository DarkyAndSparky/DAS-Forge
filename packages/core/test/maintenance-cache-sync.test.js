import { describe, it, expect } from 'vitest';
import { createMaintenance } from '../src/maintenance/index.js';
import { createSqliteAdapter } from '../src/database/index.js';
import { createEventBus, syncCacheAcrossProcesses } from '../src/realtime/index.js';

describe('maintenance cache across processes', () => {
  it('a switch made by one process is seen by the other at once, not after the 2 s cache', async () => {
    const db = createSqliteAdapter({ file: ':memory:' }); // one shared database stands for two processes
    const bus = createEventBus();
    const a = createMaintenance({ db, cacheMs: 60_000 });
    const b = createMaintenance({ db, cacheMs: 60_000 });
    for (const m of [a, b]) syncCacheAcrossProcesses({ eventBus: bus, name: 'maintenance', target: m, methods: ['enable', 'disable', 'enableAsync', 'disableAsync'], invalidate: () => m.invalidate() });
    expect(b.get().enabled).toBe(false); // b caches "off"
    await a.enableAsync({ message: 'x' });
    expect((await b.getAsync()).enabled).toBe(true);
    await a.disableAsync();
    expect(b.get().enabled).toBe(false);
  });
});
