import { describe, it, expect, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTestDb, pgConfigured } from './support/pg-test-db.js';
import { scheduler, realtime } from '@das-forge/core';

const here = path.dirname(fileURLToPath(import.meta.url));
const wait = async (cond, ms = 8000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 25)); } };

/** Starts one separate Node process of the little cluster and collects its JSON lines. */
function startNode(name) {
  const child = spawn(process.execPath, [path.join(here, 'support/cluster-node.mjs'), name], { stdio: ['pipe', 'pipe', 'inherit'], env: process.env });
  const events = [];
  let buf = '';
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { events.push(JSON.parse(l)); } catch { /* not ours */ } } });
  return { name, child, events, has: (f) => events.some(f), say: (t) => child.stdin.write(`say ${t}\n`), stop: () => new Promise((r) => { child.once('exit', r); child.stdin.write('stop\n'); }), kill: () => new Promise((r) => { child.once('exit', r); child.kill('SIGKILL'); }) };
}

describe.skipIf(!pgConfigured)('several processes on one real PostgreSQL', () => {
  const nodes = [];
  afterAll(async () => { for (const n of nodes) if (n.child.exitCode === null) n.child.kill('SIGKILL'); });

  it('in one process: two instances, one leader; the server frees the lock when its connection is terminated', async () => {
    const dbA = await openTestDb(); const dbB = await openTestDb({ clean: false });
    const a = scheduler.createLeadership({ db: dbA, name: 'test-lead', retryMs: 50 });
    const b = scheduler.createLeadership({ db: dbB, name: 'test-lead', retryMs: 50 });
    expect(await a.start()).toBe(true);
    expect(await b.start()).toBe(false);
    // the real server drops the lock when the holder's session dies (what a crashed process looks like to it)
    const holder = await dbA.pool.query("SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND granted");
    const killer = await dbB.pool.query('SELECT pg_terminate_backend($1)', [holder.rows[0].pid]);
    expect(killer.rows[0].pg_terminate_backend).toBe(true);
    await wait(() => b.isLeader());
    await a.stop(); await b.stop();
    await dbA.close(); await dbB.close();
  });

  it('in one process: an event published through one connection reaches the other bus, and the sender once', async () => {
    const dbA = await openTestDb(); const dbB = await openTestDb({ clean: false });
    const busA = realtime.createSharedEventBus({ db: dbA }); const busB = realtime.createSharedEventBus({ db: dbB });
    await busA.start(); await busB.start();
    const seenA = []; const seenB = [];
    busA.subscribe('x', (e) => seenA.push(e)); busB.subscribe('x', (e) => seenB.push(e));
    busA.publish('x', { n: 1 });
    await wait(() => seenB.length === 1);
    expect(seenA).toEqual([{ n: 1 }]); expect(seenB).toEqual([{ n: 1 }]);
    await busA.stop(); await busB.stop(); await dbA.close(); await dbB.close();
  });

  it('three separate processes: one leader; messages reach all; kill -9 of the leader hands over', async () => {
    await (await openTestDb()).close(); // a clean database first
    const [n1, n2, n3] = ['n1', 'n2', 'n3'].map(startNode); nodes.push(n1, n2, n3);
    await wait(() => [n1, n2, n3].every((n) => n.has((e) => e.ready)));
    await wait(() => [n1, n2, n3].filter((n) => n.has((e) => e.leader === true)).length === 1);
    const leader = [n1, n2, n3].find((n) => n.has((e) => e.leader === true));
    const others = [n1, n2, n3].filter((n) => n !== leader);
    others[0].say('hello');
    await wait(() => [n1, n2, n3].every((n) => n.has((e) => e.got?.text === 'hello')));
    await leader.kill();
    await wait(() => others.some((n) => n.has((e) => e.leader === true)));
    expect(others.filter((n) => n.has((e) => e.leader === true)).length).toBe(1);
    await Promise.all(others.map((n) => n.stop()));
  }, 30000);
});
