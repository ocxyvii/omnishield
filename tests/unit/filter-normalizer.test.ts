import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RuleCategory } from '@omnishield/shared';
import {
  canonicalCosmeticKey,
  canonicalNetworkKey,
  computeSpecificity,
  normalizeParsedList,
  parseFilterList,
} from '@omnishield/filtering';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/filter-lists/${name}`, import.meta.url), 'utf8');
}

function parseAndNormalize(text: string, listId = 'list', category: RuleCategory = 'custom') {
  return normalizeParsedList(parseFilterList({ listId, category, text }));
}

describe('filter normalizer: canonicalization and deduplication', () => {
  it('normalizes equivalent network rules to one canonical key', () => {
    const parsed = parseFilterList({
      listId: 'equivalence',
      category: 'advertising',
      text: [
        '/ad-banner.js$script,domain=news.example.test|~safe.news.example.test',
        '/ad-banner.js$script,domain=~safe.news.example.test|news.example.test',
        '/option-order.js$script,third-party,domain=Example.Test',
        '/option-order.js$third-party,script,domain=example.test',
      ].join('\n'),
    });
    expect(parsed.rules).toHaveLength(4);
    const first = parsed.rules[0];
    const second = parsed.rules[1];
    if (first?.kind !== 'network' || second?.kind !== 'network') {
      throw new Error('Expected network rules.');
    }
    expect(canonicalNetworkKey(first)).toBe(canonicalNetworkKey(second));

    const normalized = normalizeParsedList(parsed);
    expect(normalized.stats.inputRules).toBe(4);
    expect(normalized.stats.networkRules).toBe(2);
    expect(normalized.stats.duplicatesRemoved).toBe(2);
    expect(normalized.networkRules).toHaveLength(2);
    expect(normalized.diagnostics.filter((item) => item.code === 'duplicate-rule')).toHaveLength(2);
    for (const diagnostic of normalized.diagnostics) {
      expect(diagnostic.related?.rawText.length).toBeGreaterThan(0);
    }

    const keys = normalized.networkRules.map((rule) => rule.canonicalKey);
    expect(keys).toEqual([...keys].sort());
  });

  it('normalizes domain case and cosmetic duplicates deterministically', () => {
    const normalized = parseAndNormalize(
      [
        '||Example.COM/Ad.JS$script,domain=News.Example.Test',
        'example.test##.ad',
        'example.test##.ad',
        '##.generic',
        '##.generic',
      ].join('\n'),
      'normalize',
      'advertising',
    );
    expect(normalized.stats.duplicatesRemoved).toBe(2);
    expect(normalized.stats.cosmeticRules).toBe(2);
    const network = normalized.networkRules[0];
    if (!network) {
      throw new Error('Expected network rule.');
    }
    expect(network.pattern.value).toBe('Example.COM/Ad.JS');
    expect(network.options.includeDomains).toEqual(['news.example.test']);
    expect(canonicalCosmeticKey(normalized.cosmeticRules[0]!)).toContain('selector=.ad');
    expect(canonicalCosmeticKey(normalized.cosmeticRules[1]!)).toContain('selector=.generic');
    expect(normalizeParsedList(parseFilterList({
      listId: 'normalize',
      category: 'advertising',
      text: '||Example.COM/Ad.JS$script,domain=News.Example.Test\nexample.test##.ad\nexample.test##.ad\n##.generic\n##.generic',
    }))).toEqual(normalized);
  });

  it('removes duplicates in the comprehensive fixture and reports conflicts and dedupe counts', () => {
    const normalized = normalizeParsedList(
      parseFilterList({
        listId: 'comprehensive',
        category: 'advertising',
        text: fixture('valid-comprehensive.txt'),
      }),
    );

    expect(normalized.stats.inputRules).toBe(26);
    expect(normalized.stats.networkRules + normalized.stats.networkExceptions).toBe(21);
    expect(normalized.stats.cosmeticRules).toBe(3);
    expect(normalized.stats.cosmeticExceptions).toBe(1);
    expect(normalized.stats.duplicatesRemoved).toBe(1);
    expect(normalized.stats.conflicts).toBe(1);
    expect(normalized.diagnostics.some((item) => item.code === 'duplicate-rule')).toBe(true);
    const conflict = normalized.diagnostics.find((item) => item.code === 'conflicting-rules');
    expect(conflict).toMatchObject({
      listId: 'comprehensive',
      rawText: '@@/blocked.js$script,domain=allow.example.test',
    });
    expect(conflict?.related?.rawText).toBe('/blocked.js$script,domain=allow.example.test');
  });

  it('flags broad exceptions for precedence protection', () => {
    const normalized = normalizeParsedList(
      parseFilterList({
        listId: 'precedence',
        category: 'advertising',
        text: fixture('precedence.txt'),
      }),
    );
    const broad = normalized.diagnostics.filter((item) => item.code === 'broad-exception');
    expect(broad).toHaveLength(1);
    expect(broad[0]).toMatchObject({
      severity: 'warn',
      rawText: '@@*',
    });
    expect(normalized.stats.broadExceptions).toBe(1);
    expect(normalized.stats.conflicts).toBe(1);
  });

  it('gives more specific patterns and conditions a higher specificity score', () => {
    const parsed = parseFilterList({
      listId: 'specificity',
      category: 'advertising',
      text: [
        '@@*',
        '/ads.js$script',
        '/ads.js$script,domain=news.example.test,third-party',
        '||tracked.example.test^$script',
        '||tracked.example.test/banner.js$script',
        '/regex-tracker/[0-9]+\\.js/$script',
      ].join('\n'),
    });
    const rules = parsed.rules;
    if (rules.some((rule) => rule.kind !== 'network')) {
      throw new Error('Expected network rules.');
    }
    const scores = rules.map((rule) => computeSpecificity(rule as Extract<typeof rule, { kind: 'network' }>));
    expect(scores[0]).toBe(0);
    expect(scores[1]).toBeGreaterThan(scores[0]!);
    expect(scores[2]).toBeGreaterThan(scores[1]!);
    expect(scores[4]).toBeGreaterThan(scores[3]!);
    expect(scores[5]).toBeGreaterThan(0);
  });
});
