import { afterEach, describe, expect, it } from 'vitest';
import { resetRateLimit, takeToken } from '../src/ratelimit.ts';

afterEach(() => resetRateLimit());

describe('takeToken', () => {
  it('allows up to N requests in a window', () => {
    const t = 1_000_000;
    expect(takeToken('k', 3, t)).toBe(true);
    expect(takeToken('k', 3, t + 1)).toBe(true);
    expect(takeToken('k', 3, t + 2)).toBe(true);
    expect(takeToken('k', 3, t + 3)).toBe(false);
  });

  it('refills after the window slides', () => {
    const t = 1_000_000;
    expect(takeToken('k', 1, t)).toBe(true);
    expect(takeToken('k', 1, t + 100)).toBe(false);
    expect(takeToken('k', 1, t + 60_001)).toBe(true);
  });

  it('keeps separate counters per key', () => {
    const t = 1_000_000;
    expect(takeToken('a', 1, t)).toBe(true);
    expect(takeToken('b', 1, t)).toBe(true);
    expect(takeToken('a', 1, t + 1)).toBe(false);
  });
});
