import { describe, expect, it } from 'vitest';
import { constantTimeEqual, lookupUser, parseUserTokens, userHasGroupAccess } from '../src/auth.ts';

const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);
const HEX_C = 'c'.repeat(64);

describe('parseUserTokens', () => {
  it('parses a valid array of users', () => {
    const json = JSON.stringify([
      { label: 'admin', token: HEX_A },
      { label: 'mom', token: HEX_B, groups: ['mts'] },
    ]);
    const users = parseUserTokens(json);
    expect(users).toHaveLength(2);
    expect(users[0]!.label).toBe('admin');
    expect(users[0]!.groups).toBeUndefined();
    expect(users[1]!.groups).toEqual(['mts']);
  });

  it('rejects malformed JSON', () => {
    expect(() => parseUserTokens('{not json')).toThrow(/not valid JSON/);
  });

  it('rejects non-array root', () => {
    expect(() => parseUserTokens('{}')).toThrow(/must be a JSON array/);
  });

  it('rejects entries missing required fields', () => {
    expect(() => parseUserTokens('[{}]')).toThrow(/label/);
    expect(() => parseUserTokens(JSON.stringify([{ label: 'x' }]))).toThrow(/token/);
  });

  it('rejects tokens that are not 64-char lowercase hex', () => {
    const cases = [
      'short',
      'A'.repeat(64), // uppercase
      'g'.repeat(64), // non-hex
      `${'a'.repeat(63)}!`,
    ];
    for (const t of cases) {
      expect(() => parseUserTokens(JSON.stringify([{ label: 'x', token: t }]))).toThrow(/64-char/);
    }
  });

  it('rejects duplicate tokens', () => {
    const json = JSON.stringify([
      { label: 'a', token: HEX_A },
      { label: 'b', token: HEX_A },
    ]);
    expect(() => parseUserTokens(json)).toThrow(/duplicate token/);
  });

  it('rejects invalid groups field', () => {
    const json = JSON.stringify([{ label: 'x', token: HEX_A, groups: 'mts' }]);
    expect(() => parseUserTokens(json)).toThrow(/groups must be an array/);
  });
});

describe('constantTimeEqual', () => {
  it('returns true for equal strings', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual(HEX_A, HEX_A)).toBe(true);
  });

  it('returns false for different strings of equal length', () => {
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual(HEX_A, HEX_B)).toBe(false);
  });

  it('returns false for different lengths without timing leak', () => {
    expect(constantTimeEqual('a', 'aa')).toBe(false);
    expect(constantTimeEqual('', 'x')).toBe(false);
  });
});

describe('lookupUser', () => {
  const users = parseUserTokens(
    JSON.stringify([
      { label: 'admin', token: HEX_A },
      { label: 'mom', token: HEX_B, groups: ['mts'] },
    ]),
  );

  it('returns the matching user', () => {
    expect(lookupUser(users, HEX_A)?.label).toBe('admin');
    expect(lookupUser(users, HEX_B)?.label).toBe('mom');
  });

  it('returns null when no match', () => {
    expect(lookupUser(users, HEX_C)).toBeNull();
    expect(lookupUser(users, '')).toBeNull();
    expect(lookupUser(users, 'short')).toBeNull();
  });
});

describe('userHasGroupAccess', () => {
  it('grants any group when groups field is undefined', () => {
    const u = { label: 'x', token: HEX_A };
    expect(userHasGroupAccess(u, 'mts')).toBe(true);
    expect(userHasGroupAccess(u, 'all')).toBe(true);
  });

  it('grants only listed groups when groups field is set', () => {
    const u = { label: 'x', token: HEX_A, groups: ['mts', 'extra'] };
    expect(userHasGroupAccess(u, 'mts')).toBe(true);
    expect(userHasGroupAccess(u, 'extra')).toBe(true);
    expect(userHasGroupAccess(u, 'megafon')).toBe(false);
  });
});
