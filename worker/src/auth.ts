/**
 * Per-user token validation.
 *
 * Tokens are 64-character lowercase hex strings (256 bits of entropy). The
 * authoritative list is stored as a JSON document in the `USER_TOKENS_JSON`
 * Worker secret; we parse it once per request and walk it with a
 * constant-time compare so timing leaks can't reveal token prefixes.
 *
 * Invariants:
 *   - The token in the URL is matched verbatim, no trimming, no case folding.
 *   - We never log token values, only labels.
 *   - We never reveal whether a token is recognised but lacks group access:
 *     bad token and lacks-access return the same opaque 404. (Probing for
 *     valid tokens is already intractable due to entropy.)
 */
export interface UserEntry {
  /** Human-readable label, e.g. "mom", "brother", "guest-2". Free-form. */
  label: string;
  /** 256-bit token (64 lowercase hex chars). */
  token: string;
  /** Optional whitelist of allowed group ids. Undefined / missing = all groups. */
  groups?: string[];
}

const HEX64_RE = /^[0-9a-f]{64}$/;

/**
 * Validates a `USER_TOKENS_JSON` document. Throws with a precise message if
 * malformed so misconfiguration is loud at deploy time, not silent at runtime.
 */
export function parseUserTokens(json: string): UserEntry[] {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch (err) {
    throw new Error(`USER_TOKENS_JSON is not valid JSON: ${(err as Error).message}`);
  }
  if (!Array.isArray(doc)) {
    throw new Error('USER_TOKENS_JSON must be a JSON array of user entries');
  }
  const out: UserEntry[] = [];
  const seenTokens = new Set<string>();
  for (const [i, raw] of doc.entries()) {
    if (!raw || typeof raw !== 'object') {
      throw new Error(`USER_TOKENS_JSON[${i}] must be an object`);
    }
    const e = raw as Record<string, unknown>;
    if (typeof e.label !== 'string' || e.label.length === 0) {
      throw new Error(`USER_TOKENS_JSON[${i}].label must be a non-empty string`);
    }
    if (typeof e.token !== 'string' || !HEX64_RE.test(e.token)) {
      throw new Error(
        `USER_TOKENS_JSON[${i}].token must be a 64-char lowercase hex string (got label="${e.label}")`,
      );
    }
    if (seenTokens.has(e.token)) {
      throw new Error(`USER_TOKENS_JSON has duplicate token for label="${e.label}"`);
    }
    seenTokens.add(e.token);
    if (e.groups !== undefined) {
      if (!Array.isArray(e.groups) || !e.groups.every((g) => typeof g === 'string')) {
        throw new Error(`USER_TOKENS_JSON[${i}].groups must be an array of strings`);
      }
    }
    out.push({
      label: e.label,
      token: e.token,
      groups: Array.isArray(e.groups) ? (e.groups as string[]) : undefined,
    });
  }
  return out;
}

/**
 * Constant-time string equality for tokens of equal length. Returns false
 * immediately for length mismatch (length is not secret).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Looks up the user entry for a given candidate token. Walks the entire user
 * list every time so timing is independent of position. Returns the matching
 * entry or null.
 */
export function lookupUser(users: readonly UserEntry[], candidate: string): UserEntry | null {
  let match: UserEntry | null = null;
  for (const u of users) {
    // Compare every entry to keep timing constant; assignment is gated by the
    // boolean result of the constant-time compare.
    if (constantTimeEqual(u.token, candidate)) {
      match = u;
    }
  }
  return match;
}

/**
 * Returns true if a user is allowed to access a given group id. Users without
 * an explicit `groups` whitelist are allowed everywhere.
 */
export function userHasGroupAccess(user: UserEntry, groupId: string): boolean {
  if (!user.groups) return true;
  return user.groups.includes(groupId);
}
