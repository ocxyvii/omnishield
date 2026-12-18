import { describe, expect, it } from 'vitest';
import {
  assessCosmeticSelector,
  compileCosmeticRules,
  resolveCosmeticPageConfig,
  selectorHasAdSpecificHook,
  type CosmeticSourceList,
} from '@omnishield/filtering';
import { canonicalCosmeticKey, type NormalizedCosmeticRule } from '@omnishield/filtering';

function cosmeticRule(
  listId: string,
  lineNumber: number,
  input: {
    selector: string;
    includeDomains?: string[];
    excludeDomains?: string[];
    isException?: boolean;
    rawText?: string;
  },
): NormalizedCosmeticRule {
  const includeDomains = [...(input.includeDomains ?? [])].sort();
  const excludeDomains = [...(input.excludeDomains ?? [])].sort();
  const isException = input.isException ?? false;
  const selector = input.selector;
  const source = {
    listId,
    lineNumber,
    rawText:
      input.rawText ??
      `${includeDomains.join(',')}${isException ? '#@#' : '##'}${selector}`,
  };
  return {
    kind: 'cosmetic',
    source,
    category: 'advertising',
    isException,
    selector,
    includeDomains,
    excludeDomains,
    canonicalKey: canonicalCosmeticKey({
      isException,
      selector,
      includeDomains,
      excludeDomains,
    }),
    sources: [source],
  };
}

function list(id: string, rules: NormalizedCosmeticRule[]): CosmeticSourceList {
  return {
    listId: id,
    listTitle: `List ${id}`,
    category: 'advertising',
    rules,
  };
}

describe('cosmetic selector safety', () => {
  it('accepts explicit ad hooks and rejects broad selectors', () => {
    expect(assessCosmeticSelector({ selector: '.ad-slot', includeDomains: [], isException: false })).toEqual({ safe: true });
    expect(assessCosmeticSelector({ selector: '[data-ad-slot]', includeDomains: [], isException: false })).toEqual({ safe: true });
    expect(assessCosmeticSelector({ selector: '.sponsored-block', includeDomains: [], isException: false })).toEqual({ safe: true });
    expect(assessCosmeticSelector({ selector: 'ytd-ad-slot-renderer', includeDomains: ['youtube.com'], isException: false })).toEqual({ safe: true });

    for (const selector of [
      'div',
      '*',
      'nav',
      'article',
      'video',
      'body',
      '[class*="ad"]',
      '[class^="ad"]',
      '[id*="banner"]',
      '[class]',
      'div:not(.keep)',
      '.ad-slot, .article',
      'article.ad-slot',
      'nav .ad-slot',
      '.promo-card',
      'a:hover',
    ]) {
      const result = assessCosmeticSelector({ selector, includeDomains: [], isException: false });
      expect(result.safe, selector).toBe(false);
    }
  });

  it('allows explicit non-ad hooks on domain-specific rules but not generic rules', () => {
    expect(
      assessCosmeticSelector({
        selector: '.promo-card',
        includeDomains: ['example.test'],
        isException: false,
      }),
    ).toEqual({ safe: true });
    expect(
      assessCosmeticSelector({
        selector: '.promo-card',
        includeDomains: [],
        isException: false,
      }).safe,
    ).toBe(false);
    expect(selectorHasAdSpecificHook('#player-ads')).toBe(true);
    expect(selectorHasAdSpecificHook('.advertising-mention')).toBe(true);
    expect(selectorHasAdSpecificHook('.video-player')).toBe(false);
  });
});

describe('cosmetic compiler and provenance', () => {
  it('compiles supported rules, merges provenance and reports unsafe selectors with source text', () => {
    const first = list('alpha', [
      cosmeticRule('alpha', 3, { selector: '.ad-slot' }),
      cosmeticRule('alpha', 4, { selector: 'ytd-ad-slot-renderer', includeDomains: ['youtube.com'], rawText: 'youtube.com##ytd-ad-slot-renderer' }),
      cosmeticRule('alpha', 5, { selector: '.promo-box', includeDomains: ['example.test'] }),
    ]);
    const second = list('beta', [
      cosmeticRule('beta', 8, { selector: '.ad-slot', rawText: '! duplicate selector from beta' }),
      cosmeticRule('beta', 9, { selector: '.content', rawText: '##.content' }),
      cosmeticRule('beta', 10, { selector: 'div', rawText: '##div' }),
      cosmeticRule('beta', 11, { selector: '.promo-box', includeDomains: ['example.test'], isException: true, rawText: 'example.test#@#.promo-box' }),
    ]);
    const catalog = compileCosmeticRules([first, second]);
    expect(catalog.hideRules.map((rule) => rule.selector)).toEqual([
      '.promo-box',
      'ytd-ad-slot-renderer',
      '.ad-slot',
    ]);
    expect(catalog.exceptionRules.map((rule) => rule.selector)).toEqual(['.promo-box']);
    const adSlot = catalog.hideRules.find((rule) => rule.selector === '.ad-slot');
    expect(adSlot?.sources).toEqual([
      { listId: 'alpha', listTitle: 'List alpha', lineNumber: 3, rawText: '##.ad-slot' },
      { listId: 'beta', listTitle: 'List beta', lineNumber: 8, rawText: '! duplicate selector from beta' },
    ]);
    expect(adSlot?.generic).toBe(true);
    expect(catalog.stats).toMatchObject({
      hideRules: 3,
      exceptionRules: 1,
      genericRules: 1,
      domainRules: 2,
      rejectedRules: 2,
    });
    expect(catalog.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'unsafe-selector',
          listId: 'beta',
          listTitle: 'List beta',
          lineNumber: 9,
          rawText: '##.content',
          selector: '.content',
        }),
        expect.objectContaining({ lineNumber: 10, rawText: '##div' }),
      ]),
    );
  });

  it('produces deterministic catalogs regardless of list input order', () => {
    const alpha = list('alpha', [cosmeticRule('alpha', 2, { selector: '.ad-slot' })]);
    const beta = list('beta', [cosmeticRule('beta', 2, { selector: '.ad-banner' })]);
    const first = compileCosmeticRules([alpha, beta]);
    const second = compileCosmeticRules([beta, alpha]);
    expect(first.hideRules).toEqual(second.hideRules);
    expect(first.stats).toEqual(second.stats);
  });
});

describe('cosmetic host resolution and precedence', () => {
  const catalog = compileCosmeticRules([
    list('alpha', [
      cosmeticRule('alpha', 2, { selector: '.ad-slot' }),
      cosmeticRule('alpha', 3, { selector: '.promo-box', includeDomains: ['example.test'] }),
      cosmeticRule('alpha', 4, { selector: '.sub-promo', includeDomains: ['sub.example.test'] }),
      cosmeticRule('alpha', 5, { selector: '.ad-excluded', includeDomains: [], excludeDomains: ['news.example.test'] }),
      cosmeticRule('alpha', 6, { selector: '.promo-box', includeDomains: ['news.example.test'], isException: true, rawText: 'news.example.test#@#.promo-box' }),
    ]),
  ]);
  const base = {
    hostname: 'www.example.test',
    protectionEnabled: true,
    pausedSites: [],
    cosmeticDisabledSites: [],
    temporaryCosmeticExceptions: [],
    disabledCosmeticRules: [],
    now: new Date('2026-12-15T10:00:00.000Z'),
  };

  it('applies generic and intended-domain rules only, with exceptions winning', () => {
    const selectors = (hostname: string): string[] =>
      resolveCosmeticPageConfig(catalog, { ...base, hostname })
        .rules.map((rule) => rule.selector)
        .sort();
    expect(resolveCosmeticPageConfig(catalog, base).enabled).toBe(true);
    expect(selectors('www.example.test')).toEqual(['.ad-excluded', '.ad-slot', '.promo-box']);
    expect(selectors('news.example.test')).toEqual(['.ad-slot']);
    expect(selectors('sub.example.test')).toEqual([
      '.ad-excluded',
      '.ad-slot',
      '.promo-box',
      '.sub-promo',
    ]);
    expect(selectors('other.test')).toEqual(['.ad-excluded', '.ad-slot']);
  });

  it('excludes disabled rules and supports persistent and temporary site pauses', () => {
    const target = catalog.hideRules.find((rule) => rule.selector === '.ad-slot');
    expect(target).toBeDefined();
    const disabled = resolveCosmeticPageConfig(catalog, {
      ...base,
      disabledCosmeticRules: [{ hostname: 'example.test', ruleKey: target!.ruleKey }],
    });
    expect(disabled.rules.map((rule) => rule.selector)).not.toContain('.ad-slot');
    expect(disabled.disabledRuleKeys).toEqual([target!.ruleKey]);
    expect(disabled.revision).not.toBe(resolveCosmeticPageConfig(catalog, base).revision);

    const sitePaused = resolveCosmeticPageConfig(catalog, {
      ...base,
      cosmeticDisabledSites: ['example.test'],
    });
    expect(sitePaused).toMatchObject({
      enabled: false,
      pauseReason: 'cosmetic-site-paused',
      rules: [],
    });

    const temp = resolveCosmeticPageConfig(catalog, {
      ...base,
      temporaryCosmeticExceptions: [
        { hostname: 'example.test', expiresAt: '2026-12-15T11:00:00.000Z' },
      ],
    });
    expect(temp).toMatchObject({
      enabled: false,
      pauseReason: 'temporary-exception',
      temporaryExceptionExpiresAt: '2026-12-15T11:00:00.000Z',
      rules: [],
    });

    const expired = resolveCosmeticPageConfig(catalog, {
      ...base,
      temporaryCosmeticExceptions: [
        { hostname: 'example.test', expiresAt: '2026-12-15T09:00:00.000Z' },
      ],
    });
    expect(expired.enabled).toBe(true);
    expect(expired.pauseReason).toBeNull();
  });

  it('pauses for global protection off and allowlisted sites', () => {
    expect(
      resolveCosmeticPageConfig(catalog, { ...base, protectionEnabled: false }),
    ).toMatchObject({ enabled: false, pauseReason: 'global-protection-off', rules: [] });
    expect(
      resolveCosmeticPageConfig(catalog, { ...base, pausedSites: ['example.test'] }),
    ).toMatchObject({ enabled: false, pauseReason: 'site-paused', rules: [] });
  });
});
