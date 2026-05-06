/**
 * Simple per-(token, IP) sliding-window rate limit.
 *
 * Implemented in-memory inside a single Worker isolate. This is *not* a
 * cluster-wide limiter — each colo has its own counters — but that's fine for
 * the threat model: 256-bit tokens make brute force already infeasible, and
 * the limiter is only here as a soft brake against accidental loops in
 * misconfigured Clash clients.
 */

const WINDOW_MS = 60_000;

interface Bucket {
  /** Sliding window of request timestamps in ms. */
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

/**
 * Returns true if the request is allowed. Side effect: records the request
 * timestamp on success. On miss, evicts old timestamps lazily.
 */
export function takeToken(key: string, perMinuteLimit: number, now: number = Date.now()): boolean {
  const cutoff = now - WINDOW_MS;
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  }
  // Evict entries older than the window.
  while (bucket.timestamps.length > 0 && bucket.timestamps[0]! < cutoff) {
    bucket.timestamps.shift();
  }
  if (bucket.timestamps.length >= perMinuteLimit) {
    return false;
  }
  bucket.timestamps.push(now);
  return true;
}

/** Test-only: reset all buckets. */
export function resetRateLimit(): void {
  buckets.clear();
}
