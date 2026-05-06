import { SELF, fetchMock } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';

import { sampleClashYaml as sampleSub } from './fixtures/sample-clash.ts';

// Tokens here must match the ones declared in vitest.config.ts.
const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);
const HEX_C = 'c'.repeat(64);

// We register a single persistent interceptor for the whole suite — multiple
// tests share the Worker's edge cache (caches.default), so only the first
// request to populate the cache actually hits undici.
beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get('https://upstream.example.test')
    .intercept({ path: '/sub' })
    .reply(200, sampleSub, { headers: { 'content-type': 'text/yaml; charset=utf-8' } })
    .persist();
});

describe('worker routes', () => {
  it('GET / returns opaque ok', async () => {
    const res = await SELF.fetch('https://w.test/');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok\n');
  });

  it('GET /healthz returns JSON', async () => {
    const res = await SELF.fetch('https://w.test/healthz');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('rejects non-GET methods', async () => {
    const res = await SELF.fetch('https://w.test/', { method: 'POST' });
    expect(res.status).toBe(405);
  });

  it('handles CORS preflight on /s/:token/* with 204 and CORS headers', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/all`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://example.test',
        'Access-Control-Request-Method': 'GET',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods') ?? '').toContain('GET');
  });

  it('attaches CORS headers to the unknown-token 404 (so browsers see the error)', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_C}/all`);
    expect(res.status).toBe(404);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('attaches CORS headers to the meta success response', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/_meta`);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('attaches CORS headers to the group YAML success response', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/all`);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('returns 404 for an unknown path', async () => {
    const res = await SELF.fetch('https://w.test/nope');
    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown token', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_C}/all`);
    expect(res.status).toBe(404);
  });

  it('returns the all-group YAML for a valid admin token', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/all`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/yaml');
    expect(res.headers.get('x-group')).toBe('all');
    expect(res.headers.get('x-user-label')).toBe('admin');
    const body = await res.text();
    expect(body).toContain('proxies:');
    // SAMPLE has 4 nodes (see fixture).
    expect(body.match(/^\s*- name:/gm)?.length).toBe(4);
  });

  it('emits a filtered group for an operator', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/mts`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body.match(/^\s*- name:/gm)?.length).toBe(1);
    expect(body).toContain('(MTS)');
  });

  it('blocks a restricted user from a non-allowed group', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_B}/megafon`);
    expect(res.status).toBe(404);
  });

  it('allows a restricted user on their allowed group', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_B}/mts`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-user-label')).toBe('mom');
  });

  it('returns 404 for unknown group on a valid token', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/nope`);
    expect(res.status).toBe(404);
  });

  it('returns the meta endpoint as JSON', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_A}/_meta`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      label: string;
      total_proxies: number;
      groups: { id: string; count: number }[];
    };
    expect(body.label).toBe('admin');
    expect(body.total_proxies).toBe(4);
    const ids = body.groups.map((g) => g.id);
    expect(ids).toContain('all');
    expect(ids).toContain('extra');
    expect(ids).toContain('mts');
    expect(body.groups.find((g) => g.id === 'all')?.count).toBe(4);
  });

  it('meta endpoint hides groups the user lacks access to', async () => {
    const res = await SELF.fetch(`https://w.test/s/${HEX_B}/_meta`);
    const body = (await res.json()) as { groups: { id: string }[] };
    expect(body.groups.map((g) => g.id)).toEqual(['mts']);
  });
});
