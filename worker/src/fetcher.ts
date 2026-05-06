/**
 * Upstream subscription fetcher with edge caching.
 *
 * The upstream server we proxy returns HTTP 503 for "default" UAs (browser,
 * curl) and 200 for known VPN clients. We always send `clash-verge/v1.6.0`
 * unless the operator explicitly overrides via `UPSTREAM_USER_AGENT`.
 *
 * Cache strategy:
 *   - Keyed on the upstream URL (so rotating `MASTER_SUBSCRIPTION_URL` busts
 *     the cache automatically).
 *   - Stored in the Worker's per-colocation Cache API with a TTL controlled
 *     by `CACHE_TTL_SECONDS`.
 *   - On upstream failure we fall back to a stale-but-still-cached copy if
 *     one is available. This is the "circuit breaker" pattern: if the
 *     upstream is briefly down, families still get a working subscription.
 */

const DEFAULT_USER_AGENT = 'clash-verge/v1.6.0';
const STALE_TTL_SECONDS = 24 * 60 * 60; // serve stale up to 24h on upstream errors

export interface FetchUpstreamOptions {
  url: string;
  userAgent?: string;
  cacheTtlSeconds: number;
  /** When true, bypass the cache and force a fresh fetch. */
  noCache?: boolean;
}

export interface FetchUpstreamResult {
  body: string;
  contentType: string;
  fromCache: boolean;
  /** True iff we served a stale copy because the upstream errored. */
  stale: boolean;
}

/**
 * Builds a stable Request object for caching purposes. Cloudflare's Cache
 * API uses the Request URL as the cache key; we wrap the upstream URL in a
 * synthetic origin so cache lookups don't accidentally collide with a
 * customer-domain GET to the same path.
 */
function buildCacheRequest(upstreamUrl: string): Request {
  const u = new URL(upstreamUrl);
  // Synthetic origin path: any unique URL works as long as it's deterministic.
  const cacheKey = `https://cache.vpn-sub-splitter.invalid/${encodeURIComponent(
    `${u.host}${u.pathname}${u.search}`,
  )}`;
  return new Request(cacheKey, { method: 'GET' });
}

export async function fetchMasterSubscription(
  opts: FetchUpstreamOptions,
): Promise<FetchUpstreamResult> {
  const cache = caches.default;
  const cacheReq = buildCacheRequest(opts.url);

  if (!opts.noCache) {
    const hit = await cache.match(cacheReq);
    if (hit) {
      const body = await hit.text();
      return {
        body,
        contentType: hit.headers.get('content-type') ?? 'text/plain; charset=utf-8',
        fromCache: true,
        stale: false,
      };
    }
  }

  const ua = opts.userAgent && opts.userAgent.length > 0 ? opts.userAgent : DEFAULT_USER_AGENT;
  let upstream: Response;
  try {
    upstream = await fetch(opts.url, {
      method: 'GET',
      headers: { 'User-Agent': ua, Accept: '*/*' },
      // Don't follow CF-internal cache; we manage our own cache layer.
      cf: { cacheTtl: 0, cacheEverything: false },
    });
  } catch (err) {
    const stale = await tryStale(cache, cacheReq);
    if (stale) return stale;
    throw new Error(`upstream fetch failed: ${(err as Error).message}`);
  }

  if (!upstream.ok) {
    const stale = await tryStale(cache, cacheReq);
    if (stale) return stale;
    throw new Error(`upstream returned HTTP ${upstream.status}`);
  }

  const body = await upstream.text();
  if (body.length === 0) {
    const stale = await tryStale(cache, cacheReq);
    if (stale) return stale;
    throw new Error('upstream returned empty body');
  }
  const contentType = upstream.headers.get('content-type') ?? 'text/yaml; charset=utf-8';

  // Store with both fresh and stale TTLs. We use a long TTL on the cached
  // entry but record `Cache-Control` so a downstream worker invocation knows
  // when fresh.
  const cacheRes = new Response(body, {
    status: 200,
    headers: {
      'content-type': contentType,
      'cache-control': `public, max-age=${opts.cacheTtlSeconds}`,
      'x-cached-at': String(Date.now()),
      'x-stale-until': String(Date.now() + STALE_TTL_SECONDS * 1000),
    },
  });
  await cache.put(cacheReq, cacheRes);

  return { body, contentType, fromCache: false, stale: false };
}

async function tryStale(cache: Cache, cacheReq: Request): Promise<FetchUpstreamResult | null> {
  const hit = await cache.match(cacheReq);
  if (!hit) return null;
  const body = await hit.text();
  return {
    body,
    contentType: hit.headers.get('content-type') ?? 'text/yaml; charset=utf-8',
    fromCache: true,
    stale: true,
  };
}
