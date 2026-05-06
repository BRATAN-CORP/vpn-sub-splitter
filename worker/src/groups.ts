/**
 * Group definitions and matching logic.
 *
 * A "group" is a logical bucket of proxy nodes. Each node from the master
 * subscription is classified by inspecting its `name` field (the only
 * human-readable signal in a Clash YAML). We support a baked-in set of groups
 * (all, extra, whitelist-all) plus one group per detected mobile operator.
 *
 * Operator detection is intentionally regex-based and case-insensitive so a
 * future operator like "Yota" or "T-Mobile" is picked up automatically without
 * code changes — we surface every operator that ever appears inside `Whitelist(...)`.
 */
export type GroupId = string;

export interface Group {
  id: GroupId;
  label: string;
  description: string;
  match: (name: string) => boolean;
}

const WHITELIST_RE = /Whitelist[^()]*\(([^)]+)\)/i;

/**
 * Extracts the operator name from a node name like
 * "🇩🇪 Берлин, Germany, Extra Whitelist#1(MTS)" → "MTS".
 * Returns null if the node is not a Whitelist node.
 */
export function extractOperator(name: string): string | null {
  const m = name.match(WHITELIST_RE);
  return m?.[1]?.trim() ?? null;
}

/**
 * Slugifies an operator name for use in URLs / file names.
 * "T-Mobile" → "t-mobile", "Megafon" → "megafon".
 */
export function slugifyOperator(op: string): string {
  // Strip combining diacritics one codepoint at a time. We can't use a
  // character class like /[\u0300-\u036f]/ here because Biome's
  // noMisleadingCharacterClass — correctly — flags it: a class can't decide
  // whether it should match a base char or a combining char in isolation.
  return [...op.toLowerCase().normalize('NFKD')]
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c < 0x0300 || c > 0x036f;
    })
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Static groups that are always present regardless of subscription contents. */
export const STATIC_GROUPS: readonly Group[] = [
  {
    id: 'all',
    label: 'All servers',
    description: 'Every proxy from the master subscription, no filter.',
    match: () => true,
  },
  {
    id: 'extra',
    label: 'Extra (no operator)',
    description: 'Standard servers without any mobile-operator whitelist binding.',
    match: (name) => !WHITELIST_RE.test(name),
  },
  {
    id: 'whitelist-all',
    label: 'All whitelist (any operator)',
    description: 'All servers tagged as bypass for any mobile operator.',
    match: (name) => WHITELIST_RE.test(name),
  },
];

/**
 * Builds the full group list for a given set of node names. Returns
 * STATIC_GROUPS plus one group per detected operator, ordered alphabetically
 * by operator slug. Pure function of `names`.
 */
export function buildGroups(names: readonly string[]): Group[] {
  const operators = new Map<string, string>(); // slug -> display name
  for (const name of names) {
    const op = extractOperator(name);
    if (op) {
      const slug = slugifyOperator(op);
      if (slug && !operators.has(slug)) {
        operators.set(slug, op);
      }
    }
  }

  const operatorGroups: Group[] = [...operators.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slug, displayName]) => ({
      id: slug,
      label: `${displayName} bypass`,
      description: `Servers tagged as whitelist bypass for the "${displayName}" mobile operator.`,
      match: (name: string) => {
        const op = extractOperator(name);
        return op !== null && slugifyOperator(op) === slug;
      },
    }));

  return [...STATIC_GROUPS, ...operatorGroups];
}

/** Look up a single group by id from a precomputed group list. */
export function findGroup(groups: readonly Group[], id: string): Group | undefined {
  return groups.find((g) => g.id === id);
}
