import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFilterList, parseNetworkOptions } from '@omnishield/filtering';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/filter-lists/${name}`, import.meta.url), 'utf8');
}

describe('filter parser: supported syntax', () => {
  it('parses the comprehensive fixture with metadata, rules and source locations', () => {
    const parsed = parseFilterList({
      listId: 'comprehensive',
      category: 'advertising',
      text: fixture('valid-comprehensive.txt'),
    });

    expect(parsed.metadata).toMatchObject({
      title: 'OmniShield Comprehensive Test List',
      homepage: 'https://omnishield.example/fixtures/comprehensive',
      licence: 'CC0-1.0',
      version: '2.0.0',
      expires: '3 days',
      lastModified: '2026-12-01',
    });
    expect(parsed.stats.rulesParsed).toBe(26);
    expect(parsed.stats.rejectedRules).toBe(0);
    expect(parsed.stats.unsupportedRules).toBe(0);
    expect(parsed.stats.networkRules + parsed.stats.networkExceptions).toBe(22);
    expect(parsed.stats.cosmeticRules).toBe(3);
    expect(parsed.stats.cosmeticExceptions).toBe(1);
    for (const rule of parsed.rules) {
      expect(rule.source.listId).toBe('comprehensive');
      expect(rule.source.lineNumber).toBeGreaterThan(0);
      expect(rule.source.rawText.length).toBeGreaterThan(0);
      expect(rule.category).toBe('advertising');
    }
  });

  it('parses network options, aliases, domains, party, types and redirects', () => {
    const parsed = parseFilterList({
      listId: 'options',
      category: 'tracking',
      text: [
        '||tracker.example.test^$third-party,script,image',
        '@@||example.test/allowed^$document',
        '/alias-script$1p,css,xhr,frame',
        '/redirected.js$script,redirect=noopjs',
        '/case-sensitive$match-case',
        '/denyallow.js$script,denyallow=allowed.example.test',
        '/important.js$image,important',
        '||cdn.example.test/pixel$image,domain=News.Example.Test|~safe.news.example.test',
      ].join('\n'),
    });

    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.rules).toHaveLength(8);
    const rules = parsed.rules;

    const thirdParty = rules[0];
    expect(thirdParty).toMatchObject({
      kind: 'network',
      isException: false,
      pattern: { kind: 'url-pattern', value: 'tracker.example.test^', anchors: { domain: true } },
    });
    if (thirdParty?.kind === 'network') {
      expect(thirdParty.options.party).toBe('third-party');
      expect(thirdParty.options.includedTypes).toEqual(['script', 'image']);
    }

    const documentException = rules[1];
    if (documentException?.kind === 'network') {
      expect(documentException.isException).toBe(true);
      expect(documentException.options.documentException).toBe(true);
    }

    const aliases = rules[2];
    if (aliases?.kind === 'network') {
      expect(aliases.options.party).toBe('first-party');
      expect(aliases.options.includedTypes).toEqual([
        'stylesheet',
        'xmlhttprequest',
        'subdocument',
      ]);
    }

    const redirect = rules[3];
    if (redirect?.kind === 'network') {
      expect(redirect.options.redirect).toBe('noopjs');
    }

    const caseSensitive = rules[4];
    if (caseSensitive?.kind === 'network') {
      expect(caseSensitive.options.matchCase).toBe(true);
    }

    const denyallow = rules[5];
    if (denyallow?.kind === 'network') {
      expect(denyallow.options.excludedRequestDomains).toEqual(['allowed.example.test']);
    }

    const important = rules[6];
    if (important?.kind === 'network') {
      expect(important.options.important).toBe(true);
    }

    const domainRule = rules[7];
    if (domainRule?.kind === 'network') {
      expect(domainRule.options.includeDomains).toEqual(['news.example.test']);
      expect(domainRule.options.excludeDomains).toEqual(['safe.news.example.test']);
    }
  });

  it('accepts the documented option aliases and normalizes option order', () => {
    const result = parseNetworkOptions('script,third-party,image,domain=B.example|A.example', false);
    expect(result.issues).toEqual([]);
    expect(result.options.party).toBe('third-party');
    expect(result.options.includedTypes).toEqual(['script', 'image']);
    expect(result.options.includeDomains).toEqual(['a.example', 'b.example']);
  });

  it('parses regular expressions and cosmetic filters with generic and domain scopes', () => {
    const parsed = parseFilterList({
      listId: 'cosmetic',
      category: 'custom',
      text: `${fixture('cosmetic-rules.txt')}\n/regex-tracker/[0-9]+\\.js/$script`,
    });

    expect(parsed.stats.rejectedRules).toBe(0);
    const cosmetic = parsed.rules.filter((rule) => rule.kind === 'cosmetic');
    expect(cosmetic).toHaveLength(5);
    expect(cosmetic[0]).toMatchObject({
      selector: '.generic-banner',
      isException: false,
      includeDomains: [],
      excludeDomains: [],
    });
    expect(cosmetic[1]).toMatchObject({
      selector: '.domain-banner',
      includeDomains: ['example.test'],
    });
    expect(cosmetic[2]).toMatchObject({
      selector: '.excluded-banner',
      includeDomains: ['example.test'],
      excludeDomains: ['safe.example.test'],
    });
    expect(cosmetic[3]).toMatchObject({
      selector: '.domain-banner',
      isException: true,
      includeDomains: ['example.test'],
    });
    expect(cosmetic[4]).toMatchObject({
      selector: 'div[data-ad="true"]',
      includeDomains: ['example.test', 'other.test'],
    });

    const regexRule = parsed.rules.find((rule) => rule.kind === 'network');
    expect(regexRule?.pattern).toEqual({
      raw: '/regex-tracker/[0-9]+\\.js/',
      kind: 'regex',
      value: 'regex-tracker/[0-9]+\\.js',
      anchors: { domain: false, start: false, end: false },
    });
  });

  it('supports start and end anchors and wildcard patterns', () => {
    const parsed = parseFilterList({
      listId: 'anchors',
      category: 'custom',
      text: '|http://example.test/start|$script\n||host.example.test/ads/*^',
    });
    expect(parsed.diagnostics).toEqual([]);
    const first = parsed.rules[0];
    expect(first?.kind).toBe('network');
    if (first?.kind === 'network') {
      expect(first.pattern).toMatchObject({
        value: 'http://example.test/start',
        anchors: { start: true, end: true, domain: false },
      });
    }
    const second = parsed.rules[1];
    if (second?.kind === 'network') {
      expect(second.pattern.anchors).toEqual({ domain: true, start: false, end: false });
      expect(second.pattern.value).toBe('host.example.test/ads/*^');
    }
  });
});

describe('filter parser: structured diagnostics', () => {
  it('keeps every unsupported option and syntax line as a diagnostic with source text', () => {
    const parsed = parseFilterList({
      listId: 'unsupported',
      category: 'custom',
      text: fixture('unsupported-options.txt'),
    });

    expect(parsed.rules).toEqual([]);
    expect(parsed.diagnostics).toHaveLength(24);
    expect(parsed.stats.rejectedRules).toBe(24);
    expect(parsed.stats.unsupportedRules).toBeGreaterThanOrEqual(15);
    for (const diagnostic of parsed.diagnostics) {
      expect(diagnostic.listId).toBe('unsupported');
      expect(diagnostic.lineNumber).toBeGreaterThan(0);
      expect(diagnostic.rawText.length).toBeGreaterThan(0);
      expect(diagnostic.reason.length).toBeGreaterThan(0);
    }

    const codes = new Set(parsed.diagnostics.map((item) => item.code));
    expect(codes.has('unsupported-option')).toBe(true);
    expect(codes.has('unsupported-cosmetic')).toBe(true);
    expect(codes.has('unsupported-directive')).toBe(true);
    expect(codes.has('unsupported-domain')).toBe(true);
    expect(codes.has('invalid-regex')).toBe(true);

    const reasons = parsed.diagnostics.map((item) => `${item.option ?? ''} ${item.reason}`).join('\n');
    const lowerReasons = reasons.toLowerCase();
    expect(reasons).toContain('badfilter');
    expect(reasons).toContain('csp');
    expect(reasons).toContain('header');
    expect(reasons).toContain('removeparam');
    expect(reasons).toContain('safe local redirect allowlist');
    expect(reasons).toContain('popup');
    expect(lowerReasons).toContain('scriptlet');
    expect(reasons).toContain('Extended CSS');
    expect(reasons).toContain('Inline CSS style actions');
    expect(reasons).toContain('!#include');
    expect(reasons).toMatch(/Entity wildcard/);
    expect(reasons).toMatch(/Lookaround|Backreferences/);
  });

  it('rejects invalid syntax and option conflicts instead of dropping lines silently', () => {
    const parsed = parseFilterList({
      listId: 'invalid',
      category: 'custom',
      text: fixture('invalid-syntax.txt'),
    });

    expect(parsed.rules).toEqual([]);
    expect(parsed.diagnostics).toHaveLength(12);
    expect(parsed.stats.rejectedRules).toBe(12);
    expect(parsed.diagnostics[0]).toMatchObject({
      code: 'invalid-syntax',
      listId: 'invalid',
      lineNumber: 5,
      rawText: '||example.test^$script,image,~script',
    });
    expect(parsed.diagnostics.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'invalid-syntax',
        'unsupported-option',
        'invalid-domain',
        'invalid-selector',
        'unsupported-cosmetic',
      ]),
    );
  });

  it('retains list id, line number and original text for a single bad custom rule', () => {
    const parsed = parseFilterList({
      listId: 'my-custom-list',
      category: 'custom',
      text: '! comment\n||example.test^$badfilter',
    });
    expect(parsed.rules).toEqual([]);
    expect(parsed.diagnostics).toEqual([
      expect.objectContaining({
        listId: 'my-custom-list',
        lineNumber: 2,
        rawText: '||example.test^$badfilter',
        option: 'badfilter',
      }),
    ]);
  });
});
