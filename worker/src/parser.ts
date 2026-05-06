import { parse, stringify } from 'yaml';
import { type Group, buildGroups, findGroup } from './groups.ts';

/**
 * Minimal subset of a Clash proxy entry. We don't validate every field; we
 * just round-trip whatever the upstream sent and expose `name` for matching.
 */
// biome-ignore lint/suspicious/noExplicitAny: proxy entries are heterogeneous Clash YAML
export type ProxyNode = { name: string } & Record<string, any>;

export interface ParsedSubscription {
  /** All proxy entries, in upstream order. */
  proxies: ProxyNode[];
  /** All groups derived from the proxy names (static + operator-specific). */
  groups: Group[];
  /** Original parsed YAML root, so we can preserve any non-proxies keys. */
  // biome-ignore lint/suspicious/noExplicitAny: clash root has many optional keys
  raw: Record<string, any>;
}

/**
 * Parses a Clash YAML subscription string. Throws on malformed input or if
 * the document doesn't expose a `proxies:` array of objects with string names.
 */
export function parseSubscription(yamlText: string): ParsedSubscription {
  const doc = parse(yamlText);
  if (!doc || typeof doc !== 'object') {
    throw new Error('subscription is not a YAML object');
  }
  const root = doc as Record<string, unknown>;
  const proxiesRaw = root.proxies;
  if (!Array.isArray(proxiesRaw)) {
    throw new Error('subscription has no `proxies` array');
  }
  const proxies: ProxyNode[] = [];
  for (const entry of proxiesRaw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.name !== 'string') continue;
    proxies.push(e as ProxyNode);
  }
  const groups = buildGroups(proxies.map((p) => p.name));
  // biome-ignore lint/suspicious/noExplicitAny: see ParsedSubscription.raw
  return { proxies, groups, raw: root as Record<string, any> };
}

/**
 * Filters the parsed subscription down to a single group and serialises back
 * to Clash YAML. Returns null if the requested group is unknown for this
 * subscription.
 */
export function emitGroupYaml(parsed: ParsedSubscription, groupId: string): string | null {
  const group = findGroup(parsed.groups, groupId);
  if (!group) return null;
  const filtered = parsed.proxies.filter((p) => group.match(p.name));
  // Preserve any non-proxies top-level keys from upstream (e.g. some clients
  // ship `mode`, `mixed-port`, etc. inside the subscription itself).
  const out = { ...parsed.raw, proxies: filtered };
  return stringify(out, { lineWidth: 0 });
}

/**
 * Returns a per-group node count for diagnostics / the admin UI.
 */
export function countByGroup(parsed: ParsedSubscription): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const g of parsed.groups) {
    counts[g.id] = parsed.proxies.filter((p) => g.match(p.name)).length;
  }
  return counts;
}
