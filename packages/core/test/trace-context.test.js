import { describe, it, expect } from 'vitest';
import { parseTraceparent, traceContext, currentTrace, outboundTraceHeaders } from '../src/http/trace-context.js';

const TP = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
describe('traceparent', () => {
  it('parses a valid header and rejects bad ones', () => {
    expect(parseTraceparent(TP)).toEqual({ traceId: '4bf92f3577b34da6a3ce929d0e0e4736', parentId: '00f067aa0ba902b7', flags: '01' });
    for (const bad of [undefined, '', 'x', '00-' + '0'.repeat(32) + '-00f067aa0ba902b7-01', '00-4bf92f3577b34da6a3ce929d0e0e4736-' + '0'.repeat(16) + '-01', '01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01']) expect(parseTraceparent(bad)).toBeNull();
  });
  const run = (headers) => new Promise((resolve) => {
    const res = { h: {}, setHeader(k, v) { this.h[k] = v; } };
    const req = { headers };
    traceContext()(req, res, () => resolve({ req, res, inside: currentTrace(), out: outboundTraceHeaders() }));
  });
  it('keeps the incoming trace id, makes a new span, propagates outward', async () => {
    const { req, res, inside, out } = await run({ traceparent: TP });
    expect(req.trace.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(req.trace.parentId).toBe('00f067aa0ba902b7');
    expect(req.trace.spanId).not.toBe('00f067aa0ba902b7');
    expect(inside).toBe(req.trace);
    expect(res.h.traceparent).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
    expect(out.traceparent).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
  });
  it('starts a new trace without a header; no headers outside a request', async () => {
    const { req } = await run({});
    expect(req.trace.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(req.trace.parentId).toBeNull();
    expect(outboundTraceHeaders()).toEqual({});
  });
});
