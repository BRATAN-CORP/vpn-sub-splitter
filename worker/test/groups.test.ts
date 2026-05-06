import { describe, expect, it } from 'vitest';
import {
  STATIC_GROUPS,
  buildGroups,
  extractOperator,
  findGroup,
  slugifyOperator,
} from '../src/groups.ts';

describe('extractOperator', () => {
  it('extracts operator from a Whitelist tag', () => {
    expect(extractOperator('🇩🇪 Берлин, Германия, Extra Whitelist#1(MTS)')).toBe('MTS');
    expect(extractOperator('🇫🇮 Хельсинки, Финляндия, Extra Whitelist#3(Megafon)')).toBe('Megafon');
    expect(extractOperator('🇷🇺 Россия, Extra Whitelist(Yota)')).toBe('Yota');
    expect(extractOperator('🇱🇹 Литва, Extra Whitelist#2(T-Mobile)')).toBe('T-Mobile');
  });

  it('returns null for non-whitelist names', () => {
    expect(extractOperator('🇰🇿 Алматы, Казахстан, Extra')).toBeNull();
    expect(extractOperator('plain name no tags')).toBeNull();
    expect(extractOperator('')).toBeNull();
  });
});

describe('slugifyOperator', () => {
  it('lowercases and replaces non-alnum with dashes', () => {
    expect(slugifyOperator('MTS')).toBe('mts');
    expect(slugifyOperator('Megafon')).toBe('megafon');
    expect(slugifyOperator('T-Mobile')).toBe('t-mobile');
    expect(slugifyOperator('  Beeline ')).toBe('beeline');
  });

  it('strips trailing/leading dashes', () => {
    expect(slugifyOperator('-foo-')).toBe('foo');
    expect(slugifyOperator('!!Yota!!')).toBe('yota');
  });
});

describe('buildGroups', () => {
  const sampleNames = [
    '🇰🇿 Алматы, Казахстан, Extra',
    '🇩🇪 Берлин, Германия, Extra Whitelist#1(MTS)',
    '🇫🇮 Хельсинки, Финляндия, Extra Whitelist#3(Megafon)',
    '🇫🇮 Хельсинки, Финляндия, Extra Whitelist#4(Megafon)',
    '🇷🇺 Россия, Extra Whitelist(Yota)',
    '🇱🇹 Литва, Extra Whitelist#2(T-Mobile)',
    '🇫🇷 Париж, Франция, Extra Whitelist#3(Beeline)',
    '🇫🇮 Хельсинки, Финляндия, Extra Whitelist2(Tele2)',
  ];

  it('always returns the static groups first', () => {
    const groups = buildGroups(sampleNames);
    expect(groups.slice(0, STATIC_GROUPS.length).map((g) => g.id)).toEqual(
      STATIC_GROUPS.map((g) => g.id),
    );
  });

  it('emits one group per detected operator, sorted by slug', () => {
    const groups = buildGroups(sampleNames);
    const operatorIds = groups.slice(STATIC_GROUPS.length).map((g) => g.id);
    expect(operatorIds).toEqual(['beeline', 'megafon', 'mts', 't-mobile', 'tele2', 'yota']);
  });

  it('returns just the static groups when no operators are present', () => {
    const groups = buildGroups(['🇰🇿 Алматы, Казахстан, Extra', '🇩🇪 Берлин, Германия, Extra']);
    expect(groups.map((g) => g.id)).toEqual(STATIC_GROUPS.map((g) => g.id));
  });

  it('static "all" matches every name', () => {
    const groups = buildGroups(sampleNames);
    const all = findGroup(groups, 'all');
    expect(all).toBeDefined();
    expect(sampleNames.every((n) => all!.match(n))).toBe(true);
  });

  it('static "extra" matches only non-whitelist names', () => {
    const groups = buildGroups(sampleNames);
    const extra = findGroup(groups, 'extra');
    expect(extra).toBeDefined();
    expect(sampleNames.filter((n) => extra!.match(n))).toEqual(['🇰🇿 Алматы, Казахстан, Extra']);
  });

  it('static "whitelist-all" matches every operator-tagged name', () => {
    const groups = buildGroups(sampleNames);
    const wl = findGroup(groups, 'whitelist-all');
    expect(wl).toBeDefined();
    expect(sampleNames.filter((n) => wl!.match(n)).length).toBe(7);
  });

  it('per-operator group matches only its own operator', () => {
    const groups = buildGroups(sampleNames);
    const megafon = findGroup(groups, 'megafon');
    expect(megafon).toBeDefined();
    const matched = sampleNames.filter((n) => megafon!.match(n));
    expect(matched.every((n) => n.includes('(Megafon)'))).toBe(true);
    expect(matched.length).toBe(2);
  });

  it('deduplicates operators that appear under different Whitelist labels', () => {
    const groups = buildGroups([
      'X, Extra Whitelist(Tele2)',
      'Y, Extra Whitelist2(Tele2)',
      'Z, Extra Whitelist#1(Tele2)',
    ]);
    const operatorIds = groups.slice(STATIC_GROUPS.length).map((g) => g.id);
    expect(operatorIds).toEqual(['tele2']);
  });
});

describe('findGroup', () => {
  it('returns undefined for unknown ids', () => {
    expect(findGroup(buildGroups([]), 'not-a-group')).toBeUndefined();
  });
});
