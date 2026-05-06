import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        // Use the same wrangler.toml the production deploy uses, so test
        // bindings (env vars, compatibility flags) match real runtime.
        wrangler: { configPath: '../wrangler.toml' },
        miniflare: {
          compatibilityFlags: ['nodejs_compat'],
          // Test-only bindings. Real production secrets live in Cloudflare
          // Worker secrets and are never committed.
          bindings: {
            MASTER_SUBSCRIPTION_URL: 'https://upstream.example.test/sub',
            USER_TOKENS_JSON: JSON.stringify([
              { label: 'admin', token: HEX_A },
              { label: 'mom', token: HEX_B, groups: ['mts'] },
            ]),
            CACHE_TTL_SECONDS: '60',
            RATELIMIT_PER_MINUTE: '1000',
          },
        },
      },
    },
  },
});
