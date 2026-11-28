import { describe, it, expect } from 'vitest';
import { quantileFromBuckets, LATENCY_BOUNDS_MS } from '../src/admin/metrics.js';

describe('quantileFromBuckets', () => {
  const zero = () => new Array(LATENCY_BOUNDS_MS.length + 1).fill(0);
  it('returns null without requests', () => {
    expect(quantileFromBuckets(zero(), 0.95)).toBeNull();
  });
  it('interpolates inside the bucket', () => {
    const c = zero();
    c[3] = 10; // 25..50 ms
    expect(quantileFromBuckets(c, 0.5)).toBeCloseTo(37.5, 5);
  });
  it('p95 shows a spike that the average hides', () => {
    const c = zero();
    c[0] = 90; // ≤5ms
    c[8] = 10; // 1000..2500ms
    expect(quantileFromBuckets(c, 0.5)).toBeLessThanOrEqual(5);
    expect(quantileFromBuckets(c, 0.95)).toBeGreaterThan(1000);
  });
  it('overflow bucket answers with the last bound', () => {
    const c = zero();
    c[LATENCY_BOUNDS_MS.length] = 5;
    expect(quantileFromBuckets(c, 0.99)).toBe(5000);
  });
});
