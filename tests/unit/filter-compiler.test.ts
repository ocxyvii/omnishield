import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compileNetworkRules,
  normalizeParsedList,
  parseFilterList,
  partitionRules,
  selectMatchingRule,
  stableRuleId,
  validateDnrRules,
  validateRegexForDnr,
  type CompiledRuleRecord,
  type DnrRule,
  type DnrRuleCondition,
} from '@omnishield/filtering';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/filter-lists/${name}`, import.meta.url), 'utf8');
}

function compileFixture(name: string, listId = 'fixture') {
  const parsed = parseFilterList({
    listId,
    category: 'advertising',
    text: fixture(name),
  });
  return compileNetworkRules([normalizeParsedList(parsed)]);
}

function recordFor(
  records: readonly CompiledRuleRecord[],
  urlFilter: string,
  actionType?: string,
): CompiledRuleRecord {
  const record = records.find(
    (item) =>
      item.rule.condition.urlFilter === urlFilter &&
      (actionType === undefined || item.rule.action.type === actionType),
  );
  if (!record) {
    throw new Error(`No compiled record for ${urlFilter} (${actionType ?? 'any'})`);
  }
  return record;
}

describe('Chrome declarativeNetRequest compiler', () => {
  it('compiles the comprehensive fixture into supported DNR actions and conditions', () => {
    const result = compileFixture('valid-comprehensive.txt');
    expect(result.stats.compiled).toBe(21);
    expect(result.stats.rejected).toBe(0);
    expect(result.stats.duplicatesRemoved).toBe(0);
    expect(result.stats.regexRules).toBe(1);
    expect(result.stats.unsafeRules).toBe(2);
    expect(result.stats.cosmeticRulesOmitted).toBe(4);
    expect(result.stats.omitted).toBe(4);
    expect(result.rejected).toEqual([]);
    expect(result.omitted.every((item) => item.code === 'cosmetic-not-deployed')).toBe(true);
    expect(result.omitted[0]).toMatchObject({
      listId: 'fixture',
      severity: 'info',
    });
    expect(result.omitted[0]?.rawText.length).toBeGreaterThan(0);

    const thirdParty = recordFor(result.records, '||tracker.example.test^');
    expect(thirdParty.rule).toMatchObject({
      priority: expect.any(Number),
      action: { type: 'block' },
      condition: {
        urlFilter: '||tracker.example.test^',
        domainType: 'thirdParty',
        resourceTypes: ['image', 'script'],
      },
    });

    const domainRule = recordFor(result.records, '/ad-banner.js');
    expect(domainRule.rule.condition).toEqual({
      urlFilter: '/ad-banner.js',
      initiatorDomains: ['news.example.test'],
      excludedInitiatorDomains: ['safe.news.example.test'],
      resourceTypes: ['script'],
    });

    const important = recordFor(result.records, '||cdn.example.test/pixel');
    expect(important.rule.action.type).toBe('block');
    expect(important.rule.priority).toBeGreaterThanOrEqual(100);
    expect(important.rule.condition.resourceTypes).toEqual(['image']);

    const blockedBlock = recordFor(result.records, '/blocked.js', 'block');
    const blockedException = recordFor(result.records, '/blocked.js', 'allow');
    expect(blockedException.rule.priority).toBeGreaterThan(blockedBlock.rule.priority);
    expect(blockedException.rule.condition.initiatorDomains).toEqual(['allow.example.test']);

    const caseSensitive = recordFor(result.records, '/case-sensitive');
    expect(caseSensitive.rule.condition.isUrlFilterCaseSensitive).toBe(true);

    const aliases = recordFor(result.records, '/alias-script');
    expect(aliases.rule.condition.domainType).toBe('firstParty');
    expect(aliases.rule.condition.resourceTypes).toEqual([
      'stylesheet',
      'sub_frame',
      'xmlhttprequest',
    ]);

    const redirect = recordFor(result.records, '/redirected.js');
    expect(redirect.rule.action).toEqual({
      type: 'redirect',
      redirect: { extensionPath: '/redirect/noop.js' },
    });
    expect(redirect.isUnsafe).toBe(true);
    expect(recordFor(result.records, '/empty-response').rule.action).toEqual({
      type: 'redirect',
      redirect: { extensionPath: '/redirect/noop.txt' },
    });

    const denyallow = recordFor(result.records, '/denyallow.js');
    expect(denyallow.rule.condition.excludedRequestDomains).toEqual(['allowed.example.test']);

    const documentException = recordFor(result.records, '||example.test/allowed^');
    expect(documentException.rule.action).toEqual({ type: 'allowAllRequests' });
    expect(documentException.rule.condition.resourceTypes).toEqual(['main_frame']);

    const regexRecord = result.records.find((item) => item.isRegex);
    expect(regexRecord?.rule.condition).toMatchObject({
      regexFilter: 'regex-tracker/[0-9]+\\.js',
      resourceTypes: ['script'],
    });

    for (const record of result.records) {
      expect(validateDnrRules([record.rule])).toEqual([]);
    }
  });

  it('generates stable unique deterministic rule IDs and rule order', () => {
    const first = compileFixture('valid-comprehensive.txt');
    const second = compileFixture('valid-comprehensive.txt');
    expect(first.rules).toEqual(second.rules);
    expect(first.records.map((item) => item.rule.id)).toEqual(
      second.records.map((item) => item.rule.id),
    );

    const ids = first.rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(Number.isInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(0);
      expect(id).toBeLessThanOrEqual(0x7fffffff);
    }

    const used = new Set<number>();
    const a = stableRuleId('key-a', used);
    const b = stableRuleId('key-a', used);
    expect(a).not.toBe(b);
    expect(stableRuleId('key-a', new Set())).toBe(a);

    const lines = Array.from({ length: 500 }, (_, index) => `/generated/rule-${index}.js$script`);
    const large = compileNetworkRules([
      normalizeParsedList(
        parseFilterList({ listId: 'large', category: 'custom', text: lines.join('\n') }),
      ),
    ]);
    expect(large.stats.compiled).toBe(500);
    expect(new Set(large.rules.map((rule) => rule.id)).size).toBe(500);
  });

  it('partitions rules deterministically into manageable rulesets', () => {
    const result = compileFixture('valid-comprehensive.txt');
    const partitions = partitionRules(result.rules, { maxRulesPerRuleset: 5 });
    expect(partitions.map((item) => item.id)).toEqual([
      'ruleset_1',
      'ruleset_2',
      'ruleset_3',
      'ruleset_4',
      'ruleset_5',
    ]);
    expect(partitions.map((item) => item.rules.length)).toEqual([5, 5, 5, 5, 1]);
    expect(partitions.flatMap((item) => item.rules).map((rule) => rule.id)).toEqual(
      result.rules.map((rule) => rule.id),
    );
    const compiledPartitions = compileNetworkRules(
      [
        normalizeParsedList(
          parseFilterList({ listId: 'fixture', category: 'advertising', text: fixture('valid-comprehensive.txt') }),
        ),
      ],
      { maxRulesPerRuleset: 10 },
    );
    expect(compiledPartitions.rulesets.map((item) => item.rules.length)).toEqual([10, 10, 1]);
  });

  it('reports quota-excess rules as omitted instead of generating invalid state', () => {
    const parsed = parseFilterList({
      listId: 'quota',
      category: 'custom',
      text: fixture('valid-comprehensive.txt'),
    });
    const normalized = normalizeParsedList(parsed);

    const limited = compileNetworkRules([normalized], { limits: { maxRules: 2 } });
    expect(limited.stats.compiled).toBe(2);
    expect(limited.stats.quotaOmitted).toBe(19);
    expect(limited.omitted.filter((item) => item.code === 'quota-exceeded')).toHaveLength(19);
    expect(limited.omitted.find((item) => item.code === 'quota-exceeded')?.reason).toContain(
      'compiled rule limit of 2',
    );

    const noRegex = compileNetworkRules([normalized], { limits: { maxRegexRules: 0 } });
    expect(noRegex.stats.regexRules).toBe(0);
    expect(noRegex.stats.quotaOmitted).toBe(1);
    expect(noRegex.omitted.some((item) => item.reason.includes('regular-expression rule limit'))).toBe(
      true,
    );

    const noUnsafe = compileNetworkRules([normalized], { limits: { maxUnsafeRules: 1 } });
    expect(noUnsafe.stats.unsafeRules).toBe(1);
    expect(noUnsafe.stats.quotaOmitted).toBe(1);
    expect(noUnsafe.omitted.some((item) => item.reason.includes('unsafe rule limit'))).toBe(true);
  });

  it('detects unsupported regular expressions locally', () => {
    expect(validateRegexForDnr('tracker[0-9]+\\.js')).toBeNull();
    expect(validateRegexForDnr('')).toContain('empty');
    expect(validateRegexForDnr('foo(?=bar)')).toContain('Lookaround');
    expect(validateRegexForDnr('foo(?!bar)')).toContain('Lookaround');
    expect(validateRegexForDnr('(?<=x)foo')).toContain('Lookaround');
    expect(validateRegexForDnr('(foo)\\1')).toContain('Backreferences');
    expect(validateRegexForDnr('(foo')).toContain('syntax error');
    expect(validateRegexForDnr('caf\u00e9')).toContain('ASCII');
    expect(validateRegexForDnr('a'.repeat(2049))).toContain('2048');
  });

  it('validates DNR rule structure and limits', () => {
    const base: DnrRule = {
      id: 1,
      priority: 10,
      action: { type: 'block' },
      condition: { urlFilter: '/ads.js' },
    };
    expect(validateDnrRules([base])).toEqual([]);
    const issues = validateDnrRules([
      base,
      { ...base, id: 1 },
      { ...base, id: 0, priority: 0 },
      { ...base, id: 2, condition: { urlFilter: '||*bad' } },
      { ...base, id: 3, condition: { regexFilter: 'foo(?=bar)' } },
      {
        ...base,
        id: 4,
        action: { type: 'allowAllRequests' },
        condition: { urlFilter: '/doc', resourceTypes: ['script'] },
      },
      {
        ...base,
        id: 5,
        action: { type: 'redirect', redirect: { extensionPath: 'https://evil.example/x.js' } },
      },
      {
        ...base,
        id: 6,
        condition: { urlFilter: '/both', regexFilter: '/x/' } as DnrRuleCondition,
      },
      { ...base, id: 7, condition: {} },
      { ...base, id: 8, condition: { urlFilter: '/empty', resourceTypes: [] } },
    ]);
    const messages = issues.map((issue) => issue.message).join('\n');
    expect(messages).toContain('Duplicate rule id');
    expect(messages).toContain('positive integer');
    expect(messages).toContain('||*');
    expect(messages).toContain('Lookaround');
    expect(messages).toContain('allowAllRequests');
    expect(messages).toContain('local extension path');
    expect(messages).toContain('Only one of urlFilter or regexFilter');
    expect(messages).toContain('A urlFilter or regexFilter is required');
    expect(messages).toContain('resourceTypes cannot be an empty array');
    expect(validateDnrRules([base], { maxRules: 0 }).map((issue) => issue.message)).toEqual(
      expect.arrayContaining([expect.stringContaining('exceeds limit 0')]),
    );
  });
});

describe('DNR rule matching and precedence', () => {
  it('protects specific blocks from broad allow rules and preserves exception precedence', () => {
    const result = compileFixture('precedence.txt');
    expect(result.stats.rejected).toBe(0);

    const specificBlock = selectMatchingRule(result.rules, {
      url: 'http://tracked.example.test/banner.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(specificBlock?.action.type).toBe('block');
    expect(specificBlock?.condition.urlFilter).toBe('||tracked.example.test/banner.js');

    const hostException = selectMatchingRule(result.rules, {
      url: 'http://tracked.example.test/other.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(hostException?.action.type).toBe('allow');
    expect(hostException?.condition.urlFilter).toBe('||tracked.example.test^');

    const broadAllow = selectMatchingRule(result.rules, {
      url: 'http://unrelated.example.test/app.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(broadAllow?.action.type).toBe('allow');
    expect(broadAllow?.priority).toBe(5);

    const exactException = selectMatchingRule(result.rules, {
      url: 'http://blocked.example.test/ok.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(exactException?.action.type).toBe('allow');
    expect(exactException?.condition.urlFilter).toBe('||blocked.example.test/ok.js');

    const exactBlock = selectMatchingRule(result.rules, {
      url: 'http://blocked.example.test/bad.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(exactBlock?.action.type).toBe('block');

    const importantBlock = selectMatchingRule(result.rules, {
      url: 'http://trusted.example.test/important-path.js',
      initiator: 'http://trusted.example.test/',
      type: 'script',
    });
    expect(importantBlock?.action.type).toBe('block');
    expect(importantBlock?.priority).toBeGreaterThan(100);

    const simpleBlock = selectMatchingRule(result.rules, {
      url: 'http://unrelated.example.test/banner.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(simpleBlock?.action.type).toBe('block');
    expect(simpleBlock?.condition.urlFilter).toBe('/banner.js');

    const wildcardImage = selectMatchingRule(result.rules, {
      url: 'http://unrelated.example.test/photo.jpg',
      initiator: 'http://news.example.test/',
      type: 'image',
    });
    expect(wildcardImage?.action.type).toBe('block');
    expect(wildcardImage?.condition.urlFilter).toBe('*');
  });

  it('matches resource types, initiator domains, party conditions, aliases and regex rules', () => {
    const result = compileFixture('valid-comprehensive.txt');

    const thirdPartyBlock = selectMatchingRule(result.rules, {
      url: 'http://tracker.example.test/t.js',
      initiator: 'http://news.example.test/',
      type: 'script',
    });
    expect(thirdPartyBlock?.action.type).toBe('block');
    expect(thirdPartyBlock?.condition.urlFilter).toBe('||tracker.example.test^');

    expect(
      selectMatchingRule(result.rules, {
        url: 'http://tracker.example.test/t.js',
        initiator: 'http://tracker.example.test/',
        type: 'script',
      }),
    ).toBeNull();

    expect(
      selectMatchingRule(result.rules, {
        url: 'http://tracker.example.test/t.js',
        initiator: 'http://news.example.test/',
        type: 'image',
      })?.action.type,
    ).toBe('block');
    expect(
      selectMatchingRule(result.rules, {
        url: 'http://tracker.example.test/t.js',
        initiator: 'http://news.example.test/',
        type: 'stylesheet',
      }),
    ).toBeNull();

    const excludedInitiator = selectMatchingRule(result.rules, {
      url: 'http://news.example.test/ad-banner.js',
      initiator: 'http://safe.news.example.test/',
      type: 'script',
    });
    expect(excludedInitiator).toBeNull();
    expect(
      selectMatchingRule(result.rules, {
        url: 'http://news.example.test/ad-banner.js',
        initiator: 'http://news.example.test/',
        type: 'script',
      })?.action.type,
    ).toBe('block');

    const aliasSubframe = selectMatchingRule(result.rules, {
      url: 'http://any.example.test/alias-script',
      initiator: 'http://any.example.test/',
      type: 'sub_frame',
    });
    expect(aliasSubframe?.action.type).toBe('block');
    expect(
      selectMatchingRule(result.rules, {
        url: 'http://any.example.test/alias-script',
        initiator: 'http://any.example.test/',
        type: 'script',
      }),
    ).toBeNull();

    const regexMatch = selectMatchingRule(result.rules, {
      url: 'http://any.example.test/regex-tracker/123.js',
      initiator: 'http://any.example.test/',
      type: 'script',
    });
    expect(regexMatch?.condition.regexFilter).toBe('regex-tracker/[0-9]+\\.js');
    expect(
      selectMatchingRule(result.rules, {
        url: 'http://any.example.test/regex-tracker/abc.js',
        initiator: 'http://any.example.test/',
        type: 'script',
      }),
    ).toBeNull();

    const redirect = selectMatchingRule(result.rules, {
      url: 'http://any.example.test/redirected.js',
      initiator: 'http://any.example.test/',
      type: 'script',
    });
    expect(redirect?.action).toEqual({
      type: 'redirect',
      redirect: { extensionPath: '/redirect/noop.js' },
    });

    const denyallowExcluded = selectMatchingRule(result.rules, {
      url: 'http://allowed.example.test/denyallow.js',
      initiator: 'http://any.example.test/',
      type: 'script',
    });
    expect(denyallowExcluded).toBeNull();
    expect(
      selectMatchingRule(result.rules, {
        url: 'http://other.example.test/denyallow.js',
        initiator: 'http://any.example.test/',
        type: 'script',
      })?.action.type,
    ).toBe('block');

    const document = selectMatchingRule(result.rules, {
      url: 'http://example.test/allowed/page',
      initiator: 'http://example.test/',
      type: 'main_frame',
    });
    expect(document?.action.type).toBe('allowAllRequests');
  });
});
