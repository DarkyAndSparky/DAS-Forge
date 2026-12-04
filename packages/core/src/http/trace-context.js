// W3C Trace Context (https://www.w3.org/TR/trace-context/): one trace id travels through every service a request touches,
// so "slow request" in the admin panel can be matched with the same id in logs and in the next service's logs.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

const storage = new AsyncLocalStorage();
const RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** Parses a `traceparent` header; null when it is malformed or has an all-zero id (the spec says to start a new trace then). */
export function parseTraceparent(value) {
  if (typeof value !== 'string') return null;
  const m = RE.exec(value.trim().toLowerCase());
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return null;
  return { traceId: m[1], parentId: m[2], flags: m[3] };
}

export const formatTraceparent = ({ traceId, spanId, flags = '01' }) => `00-${traceId}-${spanId}-${flags}`;

/** A fresh span id (16 hex) for this service's own step. */
export const newSpanId = () => randomBytes(8).toString('hex');

/**
 * Middleware: takes the incoming `traceparent` (or starts a trace), gives this request its own span id, sets `req.trace`
 * ({traceId, spanId, parentId, flags}) and answers with the same `traceparent` header. Everything the request does afterwards
 * (outgoing safeFetch, logs) can read it through `currentTrace()`.
 */
export function traceContext() {
  return (req, res, next) => {
    const incoming = parseTraceparent(req.headers?.traceparent);
    const trace = { traceId: incoming?.traceId ?? randomBytes(16).toString('hex'), spanId: newSpanId(), parentId: incoming?.parentId ?? null, flags: incoming?.flags ?? '01' };
    req.trace = trace;
    res.setHeader('traceparent', formatTraceparent(trace));
    storage.run(trace, next);
  };
}

/** The trace of the request being handled right now (or undefined outside a request). */
export const currentTrace = () => storage.getStore();
/** Header object `{ traceparent }` for an outgoing call, or `{}` outside a request. */
export function outboundTraceHeaders() {
  const t = storage.getStore();
  return t ? { traceparent: formatTraceparent({ traceId: t.traceId, spanId: newSpanId(), flags: t.flags }) } : {};
}
