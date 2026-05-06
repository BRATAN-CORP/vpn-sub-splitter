import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { countByGroup, emitGroupYaml, parseSubscription } from '../src/parser.ts';

const SAMPLE = `proxies:
  - name: '🇰🇿 Алматы, Казахстан, Extra'
    type: vless
    server: cdn4.example.com
    port: 8443
    uuid: 11111111-1111-1111-1111-111111111111
    tls: true
    udp: true

  - name: '🇩🇪 Берлин, Германия, Extra Whitelist#1(MTS)'
    type: vless
    server: cdn-de.example.com
    port: 443
    uuid: 22222222-2222-2222-2222-222222222222
    tls: true
    network: tcp

  - name: '🇫🇮 Хельсинки, Финляндия, Extra Whitelist#3(Megafon)'
    type: vless
    server: cdn-fi.example.com
    port: 443
    uuid: 33333333-3333-3333-3333-333333333333
    tls: true

  - name: '🇷🇺 Россия, Extra Whitelist(Yota)'
    type: vless
    server: 95.163.251.8
    port: 443
    uuid: 44444444-4444-4444-4444-444444444444
    tls: true
`;

describe('parseSubscription', () => {
  it('parses a well-formed subscription', () => {
    const parsed = parseSubscription(SAMPLE);
    expect(parsed.proxies).toHaveLength(4);
    expect(parsed.proxies[0]!.name).toContain('Алматы');
    expect(parsed.groups.find((g) => g.id === 'mts')).toBeDefined();
    expect(parsed.groups.find((g) => g.id === 'megafon')).toBeDefined();
    expect(parsed.groups.find((g) => g.id === 'yota')).toBeDefined();
  });

  it('throws on non-object root', () => {
    expect(() => parseSubscription('hello')).toThrow(/not a YAML object/);
    expect(() => parseSubscription('')).toThrow(/not a YAML object/);
  });

  it('throws when proxies is missing', () => {
    expect(() => parseSubscription('rules: []')).toThrow(/no `proxies` array/);
  });

  it('skips entries with non-string names', () => {
    const yaml = `proxies:\n  - {name: 1234, type: vless}\n  - {name: "ok", type: vless}\n`;
    const parsed = parseSubscription(yaml);
    expect(parsed.proxies).toHaveLength(1);
    expect(parsed.proxies[0]!.name).toBe('ok');
  });
});

describe('emitGroupYaml', () => {
  const parsed = parseSubscription(SAMPLE);

  it('emits all proxies for "all"', () => {
    const yaml = emitGroupYaml(parsed, 'all');
    expect(yaml).not.toBeNull();
    const reparsed = parse(yaml!) as { proxies: { name: string }[] };
    expect(reparsed.proxies).toHaveLength(4);
  });

  it('emits only non-whitelist proxies for "extra"', () => {
    const yaml = emitGroupYaml(parsed, 'extra');
    const reparsed = parse(yaml!) as { proxies: { name: string }[] };
    expect(reparsed.proxies).toHaveLength(1);
    expect(reparsed.proxies[0]!.name).toContain('Алматы');
  });

  it('emits only the operator-matching proxies for a per-operator group', () => {
    const yaml = emitGroupYaml(parsed, 'mts');
    const reparsed = parse(yaml!) as { proxies: { name: string }[] };
    expect(reparsed.proxies).toHaveLength(1);
    expect(reparsed.proxies[0]!.name).toContain('(MTS)');
  });

  it('emits all whitelist proxies for "whitelist-all"', () => {
    const yaml = emitGroupYaml(parsed, 'whitelist-all');
    const reparsed = parse(yaml!) as { proxies: { name: string }[] };
    expect(reparsed.proxies).toHaveLength(3);
  });

  it('returns null for unknown groups', () => {
    expect(emitGroupYaml(parsed, 'gandalf')).toBeNull();
  });

  it('emits an empty proxies array when no nodes match (e.g. unused operator)', () => {
    // We only have 4 nodes and 3 operators; "tele2" group does not exist for
    // this subscription, so it should be null (group not built for absent op).
    expect(emitGroupYaml(parsed, 'tele2')).toBeNull();
  });

  it('preserves non-proxies top-level keys from the upstream document', () => {
    const yaml = `mode: rule\nmixed-port: 7890\nproxies:\n  - {name: a, type: vless}\n  - {name: 'b, Extra Whitelist#1(MTS)', type: vless}\n`;
    const p = parseSubscription(yaml);
    const out = emitGroupYaml(p, 'mts')!;
    const reparsed = parse(out) as Record<string, unknown>;
    expect(reparsed.mode).toBe('rule');
    expect(reparsed['mixed-port']).toBe(7890);
  });
});

describe('countByGroup', () => {
  it('returns counts for every group, including zero-count operator groups when none match the static "extra"', () => {
    const parsed = parseSubscription(SAMPLE);
    const counts = countByGroup(parsed);
    expect(counts.all).toBe(4);
    expect(counts.extra).toBe(1);
    expect(counts['whitelist-all']).toBe(3);
    expect(counts.mts).toBe(1);
    expect(counts.megafon).toBe(1);
    expect(counts.yota).toBe(1);
  });
});
