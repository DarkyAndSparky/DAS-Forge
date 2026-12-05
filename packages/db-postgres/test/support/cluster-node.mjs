// One "process" of a small cluster for test/cluster.test.js: takes part in the leadership and in the shared event bus on the
// real database, and reports what happens as JSON lines on stdout. Stops on a line "stop" on stdin; a kill -9 simulates a crash.
import { scheduler, realtime } from '@das-forge/core';
import { openTestDb } from './pg-test-db.js';

const name = process.argv[2] ?? 'node';
const say = (o) => process.stdout.write(`${JSON.stringify({ node: name, ...o })}\n`);
const db = await openTestDb({ clean: false });
const bus = realtime.createSharedEventBus({ db, log: (m) => say({ log: m }) });
bus.subscribe('chat', (e) => say({ got: e }));
await bus.start();
const lead = scheduler.createLeadership({ db, retryMs: 100, onGain: () => say({ leader: true }), onLose: () => say({ leader: false }) });
await lead.start();
say({ ready: true, pid: process.pid });
process.stdin.on('data', async (d) => {
  const line = String(d).trim();
  if (line === 'stop') { await lead.stop(); await bus.stop(); await db.close(); process.exit(0); }
  if (line.startsWith('say ')) bus.publish('chat', { from: name, text: line.slice(4) });
});
