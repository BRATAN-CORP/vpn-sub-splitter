/**
 * Cloudflare Worker entry point.
 *
 * Routes:
 *   GET /                         → opaque 200 with no signal about config
 *   GET /healthz                  → liveness probe (no auth, no upstream call)
 *   GET /s/:token/:group          → filtered Clash YAML for the user's group
 *   GET /s/:token/_meta           → JSON {label, groups: [{id, label, count}]}
 *
 * Anything else → 404. Bad token, missing token, unknown group, or group the
 * user is not permitted to access all return identical 404s. This denies an
 * attacker the ability to probe for token validity or per-user permissions.
 */
import { type UserEntry, lookupUser, parseUserTokens, userHasGroupAccess } from './auth.ts';
import { fetchMasterSubscription } from './fetcher.ts';
import { countByGroup, emitGroupYaml, parseSubscription } from './parser.ts';
import { takeToken } from './ratelimit.ts';

export interface Env {
  /** Upstream Clash subscription URL. Required secret. */
  MASTER_SUBSCRIPTION_URL: string;
  /** JSON array of user entries — see auth.ts. Required secret. */
  USER_TOKENS_JSON: string;
  /** Optional override of the upstream User-Agent header. */
  UPSTREAM_USER_AGENT?: string;
  /** Cache TTL for the upstream subscription. Stringified number. */
  CACHE_TTL_SECONDS?: string;
  /** Per-(token, IP) requests per minute. Stringified number. */
  RATELIMIT_PER_MINUTE?: string;
}

const TEXT_404 = 'Not Found\n';
const TEXT_429 = 'Too Many Requests\n';

const PATH_RE = /^\/s\/([0-9a-f]{64})\/([A-Za-z0-9_-]+)$/;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return text(405, 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
    }

    if (url.pathname === '/healthz') {
      return json(200, { ok: true });
    }
    if (url.pathname === '/' || url.pathname === '') {
      // Deliberately opaque so a stranger can't tell what runs here.
      return text(200, 'ok\n');
    }

    const m = url.pathname.match(PATH_RE);
    if (!m) {
      return text(404, TEXT_404);
    }
    const token = m[1]!;
    const groupId = m[2]!;

    // --- AuthN: validate token ---
    let users: UserEntry[];
    try {
      users = parseUserTokens(env.USER_TOKENS_JSON);
    } catch (err) {
      console.error('USER_TOKENS_JSON parse error:', (err as Error).message);
      return text(500, 'Server misconfigured\n');
    }
    const user = lookupUser(users, token);
    if (!user) {
      return text(404, TEXT_404);
    }

    // --- Rate limit on (token, IP) ---
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const perMin = clampInt(env.RATELIMIT_PER_MINUTE, 60, 1, 10_000);
    if (!takeToken(`${token}:${ip}`, perMin)) {
      return text(429, TEXT_429, { 'Retry-After': '60' });
    }

    // --- Fetch + parse upstream ---
    const ttl = clampInt(env.CACHE_TTL_SECONDS, 60, 1, 24 * 60 * 60);
    let upstream: Awaited<ReturnType<typeof fetchMasterSubscription>>;
    try {
      upstream = await fetchMasterSubscription({
        url: env.MASTER_SUBSCRIPTION_URL,
        userAgent: env.UPSTREAM_USER_AGENT,
        cacheTtlSeconds: ttl,
      });
    } catch (err) {
      console.error('upstream fetch error:', (err as Error).message);
      return text(502, 'Upstream Unavailable\n');
    }

    let parsed: ReturnType<typeof parseSubscription>;
    try {
      parsed = parseSubscription(upstream.body);
    } catch (err) {
      console.error('subscription parse error:', (err as Error).message);
      return text(502, 'Upstream parse failed\n');
    }

    // --- Meta endpoint (lists groups available to this user) ---
    if (groupId === '_meta') {
      const counts = countByGroup(parsed);
      const groups = parsed.groups
        .filter((g) => userHasGroupAccess(user, g.id))
        .map((g) => ({
          id: g.id,
          label: g.label,
          description: g.description,
          count: counts[g.id] ?? 0,
        }));
      // CORS: the GitHub Pages landing page calls this from a browser. We
      // allow any origin because the URL itself contains the auth secret —
      // there's nothing extra a CSRF could leak.
      return json(
        200,
        {
          label: user.label,
          total_proxies: parsed.proxies.length,
          upstream_from_cache: upstream.fromCache,
          upstream_stale: upstream.stale,
          groups,
        },
        { 'access-control-allow-origin': '*' },
      );
    }

    // --- Group endpoint ---
    if (!userHasGroupAccess(user, groupId)) {
      return text(404, TEXT_404);
    }
    const yaml = emitGroupYaml(parsed, groupId);
    if (yaml === null) {
      return text(404, TEXT_404);
    }

    // The body is a Clash subscription. We mirror the content-type the
    // upstream uses (text/yaml; charset=utf-8) and add a short max-age so a
    // family member's "refresh" gets fresh data within the cache TTL window.
    const headers: Record<string, string> = {
      'content-type': 'text/yaml; charset=utf-8',
      'cache-control': `public, max-age=${ttl}`,
      'x-group': groupId,
      'x-user-label': user.label,
    };
    if (upstream.stale) headers['x-upstream-stale'] = '1';
    void ctx; // currently unused — reserved for future waitUntil work
    return new Response(yaml, { status: 200, headers });
  },
} satisfies ExportedHandler<Env>;

function text(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
  });
}

function json(status: number, body: unknown, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders },
  });
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}
