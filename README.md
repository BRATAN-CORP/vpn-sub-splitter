# vpn-sub-splitter

Splits one Clash VPN subscription into per-operator subscription URLs and
serves each one through an authenticated Cloudflare Worker. A static
GitHub Pages site lets each token holder grab their own copy-and-paste links
and QR codes.

```
                                                                       master
                                                                  Clash YAML sub
                                                                        ▲
                                                                        │ fetch
                                                                        │ (every
[browser] ─→ pages.github.io/vpn-sub-splitter (just a URL builder)      │ request,
                                                                        │ cached
[clash client] ─→ vpn-sub-splitter.workers.dev/s/<token>/<group> ───────┘ ~60s)
                                              │
                                              └─► verify token, parse YAML,
                                                  filter by group, return YAML
```

## Why this exists

The upstream provider returns one mega-subscription with ~120 nodes mixed
together — extra/general nodes, plus per-operator "whitelist bypass" nodes
for МТС / МегаФон / Билайн / Tele2 / Yota / T-Mobile. Family members on
different mobile operators want only the relevant subset, and we don't want
to share the master subscription URL with anyone outside the family.

`vpn-sub-splitter` solves both problems:

1. **Splits** one subscription into per-group subscriptions: `all`, `extra`,
   `whitelist-all`, plus one group per detected operator (auto-discovered
   from node names).
2. **Authenticates** each request with a 256-bit per-user token in the URL
   path. Different family members get different tokens; tokens can be
   restricted to specific groups; brute force is intractable.

## Architecture

- **Worker** (`worker/`) — vanilla Cloudflare Worker, TypeScript, no
  framework. Routes `GET /s/:token/:group` and `GET /s/:token/_meta`.
  Caches the upstream subscription in the per-colocation Cache API for
  ~60 seconds. Stale-while-error fallback up to 24 hours.
- **Pages** (`pages/`) — static HTML/JS landing page on GitHub Pages.
  Pure URL builder: paste your token, get copy-paste URLs and QR codes for
  each group available to your token. The Worker URL is stamped in at
  deploy time from the `WORKER_BASE_URL` repo variable.
- **CI** (`.github/workflows/`) — three workflows: `ci.yml` lints +
  typechecks + tests on every PR; `deploy-worker.yml` runs `wrangler
  deploy` on push; `deploy-pages.yml` deploys the static site.

## Threat model and what's intentionally out of scope

We defend against:

- **Random strangers stumbling on the page** — the page contains no
  credentials and lists no tokens; without a token, it's a brick.
- **Brute-force token guessing** — 256 bits of entropy. Even at one
  trillion guesses per second, expected time to find one valid token
  exceeds the age of the universe by many orders of magnitude.
- **Public-repo leak via GitHub UI** — secrets (master sub URL, user
  tokens) live only in Cloudflare Worker secrets and GitHub Repository
  Secrets. They never appear in the source tree, in build artifacts, or
  on the GitHub Pages site.
- **Upstream brief outage** — we serve from cache for the configured TTL
  and from a stale copy for up to 24 h on upstream errors.

We do **not** defend against:

- A token holder leaking their own URL (it's a capability — anyone with
  the URL gets the subscription). Mitigation: rotate the token.
- A compromised Cloudflare account or GitHub account.
- Network-level adversaries between the user and Cloudflare's edge
  (this is what HTTPS is for, and Cloudflare handles that).

## Configuration

### Cloudflare Worker

Three secrets must be set on the Worker (deployed automatically from
GitHub Repository Secrets via `deploy-worker.yml`):

| Name                      | Type    | Purpose                                                                                                                            |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `MASTER_SUBSCRIPTION_URL` | secret  | Full URL to the upstream Clash YAML subscription.                                                                                  |
| `USER_TOKENS_JSON`        | secret  | JSON array of user entries (see below).                                                                                            |
| `UPSTREAM_USER_AGENT`     | secret  | Optional — defaults to `clash-verge/v1.6.0`. Override if upstream blocks that UA.                                                  |
| `CACHE_TTL_SECONDS`       | var     | Optional — how long to cache the upstream subscription (default 60).                                                               |
| `RATELIMIT_PER_MINUTE`    | var     | Optional — soft per-(token, IP) limit (default 60).                                                                                |

`USER_TOKENS_JSON` schema:

```json
[
  { "label": "admin", "token": "<64 hex chars>" },
  { "label": "mom",   "token": "<64 hex chars>", "groups": ["mts"] },
  { "label": "guest", "token": "<64 hex chars>", "groups": ["extra"] }
]
```

`groups` is optional. If present, the user can only access the listed
groups; if absent, the user can access every group.

Generate a fresh secure token with:

```sh
node scripts/gen-token.mjs <label> [allowed-groups...]
# e.g.
node scripts/gen-token.mjs admin
node scripts/gen-token.mjs mom mts megafon
```

### GitHub repository secrets

Set under **Settings → Secrets and variables → Actions**:

| Type           | Name                      |
| -------------- | ------------------------- |
| Secret         | `CLOUDFLARE_API_TOKEN`    |
| Secret         | `CLOUDFLARE_ACCOUNT_ID`   |
| Secret         | `MASTER_SUBSCRIPTION_URL` |
| Secret         | `USER_TOKENS_JSON`        |
| Secret (opt)   | `UPSTREAM_USER_AGENT`     |
| Variable       | `WORKER_BASE_URL`         |

`WORKER_BASE_URL` is the public URL of the deployed Worker, e.g.
`https://vpn-sub-splitter-bratan-corp.<your-account>.workers.dev`. It is
**not** sensitive — it's stamped into the static page at deploy time.

## Local development

```sh
npm ci
npm run lint
npm run typecheck
npm test           # vitest with @cloudflare/vitest-pool-workers (real Workers runtime)
npm run dev        # wrangler dev — needs MASTER_SUBSCRIPTION_URL and USER_TOKENS_JSON in .dev.vars
```

`.dev.vars` (git-ignored) for `wrangler dev`:

```
MASTER_SUBSCRIPTION_URL=https://example.invalid/your-master-sub
USER_TOKENS_JSON=[{"label":"dev","token":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]
```

For the static page in dev mode, serve `pages/` and append
`?w=https://your-worker.workers.dev`:

```sh
python -m http.server -d pages 8080
# open http://localhost:8080/?w=https://vpn-sub-splitter-bratan-corp.<acc>.workers.dev
```

## License

MIT — see [LICENSE](./LICENSE).
