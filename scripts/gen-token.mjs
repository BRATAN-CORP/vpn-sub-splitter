#!/usr/bin/env node
/**
 * Generate a fresh 256-bit token + the JSON snippet to add to USER_TOKENS_JSON.
 *
 * Usage:
 *   node scripts/gen-token.mjs <label> [group1 group2 ...]
 *
 * Example:
 *   node scripts/gen-token.mjs mom mts
 *   → prints
 *     {"label":"mom","token":"<64hex>","groups":["mts"]}
 *
 * The token comes from Node's crypto.randomBytes — cryptographically secure.
 */
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const label = args[0];
if (!label || /^[\s]*$/.test(label)) {
  console.error('usage: node scripts/gen-token.mjs <label> [group1 group2 ...]');
  process.exit(2);
}
const groups = args.slice(1);

const token = randomBytes(32).toString('hex');
const entry = groups.length > 0 ? { label, token, groups } : { label, token };

console.log(JSON.stringify(entry));
