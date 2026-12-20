import { describe, expect, it } from 'vitest';
import {
  assessCosmeticSelector,
  compileCosmeticRules,
  compileNetworkRules,
  normalizeParsedList,
  parseFilterList,
  validateDnrRules,
  validateFilterListContent,
  FilterEngine,
  type FilterFetch,
  type FilterFetchResponse,
} from '@omnishield/filtering';
import { createDefaultSettings, normalizePausedSites, sanitizeSettings } from '@omnishield/core';
import { DiagnosticLog, DIAGNOSTICS_KEY } from '@omnishield/diagnostics';
import { isClientRequest, isSettingsSnapshot } from '@omnishield/shared';
import { ThreatManager } from '@omnishield/threat-intelligence';
import { FakeDnrPort } from '../helpers/fake-dnr';
import { MemoryStorageArea } from '../helpers/memory-storage';

function makeResponse(
  body: string,
  options: {
    status?: number;
    headers?: Record<string, string>;
    url?: string;
  } = {},
): FilterFetchResponse {
  const status = options.status ?? 200;
  const headers = new Map(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    ...(options.url ? { url: options.url } : {}),
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: async () => body,
  };
}

function createEngine(fetch?: FilterFetch, storage = new MemoryStorageArea()) {
  const dnr = new FakeDnrPort();
  const engine = new FilterEngine({
    storage,
    dnr,
    now: () => new Date('2026-12-19T10:00:00.000Z'),
    ...(fetch ? { fetch } : {}),
  });
  return { engine, dnr, storage };
}

function deterministicRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('security: filter parser adversarial input', () => {
  it('handles malformed rules, invalid unicode and truncated or HTML content without throwing', () => {
    const samples = [
      '',
      '\u0000\u0001\u0002',
      '||',
      '##',
      'example.com##',
      'example.com##{}',
      '/bad[regex/',
      '@@',
      '||example.com^$domain=',
      '||example.com^$redirect=https://evil.example/x',
      '!&#x202e;spoof',
      'a'.repeat(10000),
      '\uFFFD\u202E\u2066malformed',
    ];
    for (const sample of samples) {
      expect(() => {
        const parsed = parseFilterList({ listId: 'fuzz', category: 'custom', text: sample });
        const normalized = normalizeParsedList(parsed);
        compileNetworkRules([normalized]);
        compileCosmeticRules([
          {
            listId: 'fuzz',
            listTitle: 'Fuzz',
            category: 'advertising',
            rules: normalized.cosmeticRules,
          },
        ]);
      }).not.toThrow();
    }

    expect(validateFilterListContent({ text: 'a\u0000b' }).ok).toBe(false);
    expect(validateFilterListContent({ text: 'a\uFFFDb' }).ok).toBe(false);
    expect(validateFilterListContent({ text: '<!doctype html><html></html>' }).ok).toBe(false);
    expect(
      validateFilterListContent({ text: 'not html', contentType: 'text/html; charset=utf-8' }).ok,
    ).toBe(false);
    expect(validateFilterListContent({ text: '{"rules": []}', contentType: 'application/json' }).ok).toBe(
      false,
    );
    expect(
      validateFilterListContent({
        text: [' ||ads.example/a.js$script', ...Array.from({ length: 25 }, (_, i) => `/r${i}.js`)].join('\n'),
        previousText: Array.from({ length: 60 }, (_, i) => `/old-${i}.js$script`).join('\n'),
      }).code,
    ).toBe('truncated');
  });

  it('bounds pathological regular expressions and extremely long rules', () => {
    const text = [
      '/^(a+)+$/',
      '/(?=lookahead)/',
      '/(?<named>group)/',
      '/(a)\\1/',
      `/${'a'.repeat(3000)}/`,
      `||example.com/${'x'.repeat(3000)}`,
      `/${'('.repeat(1500)}/${')'.repeat(1500)}`,
    ].join('\n');
    const started = performance.now();
    const parsed = parseFilterList({ listId: 'regex', category: 'custom', text });
    const normalized = normalizeParsedList(parsed);
    const compiled = compileNetworkRules([normalized]);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(2000);
    expect(parsed.rules.length).toBeLessThanOrEqual(1);
    expect(validateDnrRules(compiled.rules)).toEqual([]);
    expect(compiled.rules.every((rule) => !rule.condition.regexFilter?.includes('(?='))).toBe(true);
    expect(compiled.rules.every((rule) => (rule.condition.urlFilter ?? '').length <= 2048)).toBe(true);
  });

  it('rejects excessive domain entries instead of compiling them', () => {
    const networkDomains = Array.from({ length: 1500 }, (_, index) => `d${index}.example.test`).join('|');
    const parsed = parseFilterList({
      listId: 'domains',
      category: 'custom',
      text: `||ads.example/a.js$script,domain=${networkDomains}`,
    });
    expect(parsed.rules).toHaveLength(0);
    expect(parsed.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'too-long', option: 'domain' }),
    );

    const cosmeticDomains = Array.from({ length: 1500 }, (_, index) => `c${index}.example.test`).join(',');
    const cosmetic = parseFilterList({
      listId: 'domains',
      category: 'custom',
      text: `${cosmeticDomains}##.ad-slot`,
    });
    expect(cosmetic.rules).toHaveLength(0);
    expect(cosmetic.diagnostics).toContainEqual(expect.objectContaining({ code: 'too-long' }));
  });

  it('caps duplicate rule floods and avoids quadratic source merging across lists', () => {
    const duplicateLine = '/duplicate/ad.js$script';
    const listA = parseFilterList({
      listId: 'a',
      category: 'custom',
      text: Array.from({ length: 20_000 }, () => duplicateLine).join('\n'),
    });
    const listB = parseFilterList({
      listId: 'b',
      category: 'custom',
      text: Array.from({ length: 20_000 }, () => duplicateLine).join('\n'),
    });
    const started = performance.now();
    const normalizedA = normalizeParsedList(listA);
    const normalizedB = normalizeParsedList(listB);
    const compiled = compileNetworkRules([normalizedA, normalizedB]);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(3000);
    expect(normalizedA.stats.duplicatesRemoved).toBe(19_999);
    expect(normalizedA.networkRules[0]?.sources.length).toBeLessThanOrEqual(32);
    expect(compiled.rules).toHaveLength(1);
    expect(compiled.records[0]?.sources.length).toBeLessThanOrEqual(32);
  });

  it('keeps exception precedence and only allows safe local redirects', () => {
    const text = [
      '||ads.example/a.js$script',
      '@@||ads.example/a.js$script',
      '@@*',
      '||track.example/pixel.png$image,redirect=noopjs',
      '||bad.example/x.js$script,redirect=https://evil.example/x.js',
      '||bad.example/y.js$script,redirect=javascript:alert(1)',
    ].join('\n');
    const parsed = parseFilterList({ listId: 'precedence', category: 'custom', text });
    const normalized = normalizeParsedList(parsed);
    const compiled = compileNetworkRules([normalized]);
    const redirects = compiled.rules.filter((rule) => rule.action.type === 'redirect');
    expect(redirects).toHaveLength(1);
    expect(redirects[0]?.action.redirect?.extensionPath).toBe('/redirect/noop.js');
    expect(parsed.diagnostics.filter((item) => item.option === 'redirect')).toHaveLength(2);
    expect(validateDnrRules(compiled.rules)).toEqual([]);
    const block = compiled.rules.find(
      (rule) => rule.action.type === 'block' && rule.condition.urlFilter?.includes('ads.example'),
    );
    expect(block).toBeDefined();
    expect(block?.priority).toBeGreaterThan(5);
    const specificException = compiled.rules.find(
      (rule) =>
        rule.action.type === 'allow' &&
        rule.condition.urlFilter?.includes('ads.example') &&
        rule.priority > (block?.priority ?? 0),
    );
    expect(specificException).toBeDefined();
    const broadException = compiled.rules.find(
      (rule) => rule.action.type === 'allow' && rule.condition.urlFilter === '*',
    );
    expect(broadException?.priority).toBe(5);
    expect(normalized.diagnostics.some((item) => item.code === 'conflicting-rules')).toBe(true);
    expect(normalized.diagnostics.some((item) => item.code === 'broad-exception')).toBe(true);
  });

  it('strips control and bidirectional formatting characters from list metadata', () => {
    const text = [
      `! Title: ${'T'.repeat(400)}\u202Eevil\u0000name`,
      '! Homepage: https://lists.example.test/\u2066path',
      '! Version: 1.0.0',
      '||ads.example/a.js$script',
    ].join('\n');
    const parsed = parseFilterList({ listId: 'meta', category: 'custom', text });
    expect(parsed.metadata.title?.length).toBeLessThanOrEqual(256);
    expect(parsed.metadata.title).not.toMatch(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/);
    expect(parsed.metadata.homepage).not.toMatch(/[\u2066-\u2069]/);
  });

  it('rejects expensive or unsafe cosmetic selectors and caps compiled cosmetic rules', () => {
    expect(
      assessCosmeticSelector({ selector: '.ad-slot:has(.banner)', includeDomains: ['news.example'], isException: false }).safe,
    ).toBe(false);
    const rules = Array.from({ length: 5100 }, (_, index) => ({
      kind: 'cosmetic' as const,
      source: { listId: 'huge', lineNumber: index + 1, rawText: `news.example##.ad-slot-${index}` },
      category: 'advertising' as const,
      isException: false,
      selector: `.ad-slot-${index}`,
      includeDomains: ['news.example'],
      excludeDomains: [],
      canonicalKey: `##|domains=news.example|exclude=|selector=.ad-slot-${index}`,
      sources: [{ listId: 'huge', lineNumber: index + 1, rawText: `news.example##.ad-slot-${index}` }],
    }));
    const catalog = compileCosmeticRules([
      { listId: 'huge', listTitle: 'Huge', category: 'advertising', rules },
    ]);
    expect(catalog.hideRules.length).toBe(5000);
    expect(catalog.diagnostics.some((item) => item.code === 'rule-limit')).toBe(true);
  });
});

describe('security: storage, update and message adversarial input', () => {
  it('ignores prototype-pollution attempts in subscription, update, settings and diagnostic state', async () => {
    const storage = new MemoryStorageArea();
    const pollutedState = JSON.parse(
      JSON.stringify({
        schemaVersion: 1,
        order: ['__proto__', 'constructor', 'toString', 'safe-list'],
        categories: { advertising: true },
        subscriptions: {
          __proto__: { id: '__proto__', sourceType: 'url', category: 'advertising', enabled: true },
          constructor: { id: 'constructor', sourceType: 'url', category: 'advertising', enabled: true },
          toString: { id: 'toString', sourceType: 'url', category: 'advertising', enabled: true },
          'safe-list': {
            id: 'safe-list',
            title: 'Safe',
            sourceType: 'file',
            category: 'custom',
            enabled: true,
            isBundled: false,
          },
        },
        customRules: '',
      }),
    ) as Record<string, unknown>;
    storage.setRaw('omnishield.filtering.state.v1', pollutedState);
    storage.setRaw('omnishield.filtering.updates.v1', {
      retry: JSON.parse('{"__proto__":{"attempts":1},"constructor":{"attempts":2},"ok":{"attempts":3}}'),
      history: [],
      changelog: [],
    });
    storage.setRaw('omnishield.diagnostics', [
      {
        id: 'x',
        timestamp: new Date().toISOString(),
        level: 'info',
        code: 'TEST',
        message: 'Fine',
        url: 'https://private.example/account?token=secret',
        query: 'token=secret',
      },
    ]);
    const { engine } = createEngine(undefined, storage);
    await engine.initialize();
    const state = await engine.getState();
    expect(state.subscriptions.some((item) => item.id === 'safe-list')).toBe(true);
    expect(state.subscriptions.some((item) => ['__proto__', 'constructor', 'toString'].includes(item.id))).toBe(
      false,
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as unknown as Record<string, unknown>).attempts).toBeUndefined();
    const update = await engine.getUpdateCentreState();
    expect(update.retry.map((entry) => entry.listId)).toEqual(['ok']);

    const diagnostics = new DiagnosticLog(storage);
    const events = await diagnostics.list();
    expect(events).toHaveLength(1);
    expect(events[0]).not.toHaveProperty('url');
    expect(events[0]).not.toHaveProperty('query');
    expect(JSON.stringify(events[0])).not.toContain('secret');

    const pollutedSettings = JSON.parse('{"__proto__":{"polluted":true},"protectionEnabled":"yes","pausedSites":["__proto__"]}');
    const settings = sanitizeSettings(pollutedSettings);
    expect(settings.protectionEnabled).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(settings.pausedSites).toEqual([]);
  });

  it('caps site lists and rejects oversized settings imports', () => {
    const sites = Array.from({ length: 5000 }, (_, index) => `site${index}.example.test`);
    expect(normalizePausedSites(sites)).toHaveLength(500);
    const defaults = createDefaultSettings();
    expect(isSettingsSnapshot({ ...defaults, pausedSites: sites })).toBe(false);
    expect(isSettingsSnapshot({ ...defaults, pausedSites: ['a.example', 'b.example'] })).toBe(true);
    expect(isSettingsSnapshot({ ...defaults, disabledCosmeticRules: Array.from({ length: 2001 }, () => ({ hostname: 'a.example', ruleKey: 'k' })) })).toBe(false);
    expect(isClientRequest({ type: 'IMPORT_SETTINGS', settings: { ...defaults, pausedSites: sites } })).toBe(false);
  });

  it('bounds diagnostics and strips unknown URL fields', async () => {
    const area = new MemoryStorageArea();
    area.setRaw(DIAGNOSTICS_KEY, [
      {
        id: 'long',
        timestamp: new Date().toISOString(),
        level: 'info',
        code: 'C'.repeat(500),
        message: 'M'.repeat(5000),
        url: 'https://private.example/path?token=secret',
      },
    ]);
    const log = new DiagnosticLog(area);
    const events = await log.list();
    expect(events[0]?.code.length).toBeLessThanOrEqual(128);
    expect(events[0]?.message.length).toBeLessThanOrEqual(1000);
    expect(JSON.stringify(events[0])).not.toContain('secret');
    const recorded = await log.record({
      level: 'info',
      code: 'E'.repeat(300),
      message: 'X'.repeat(3000),
    });
    expect(recorded.code.length).toBeLessThanOrEqual(128);
    expect(recorded.message.length).toBeLessThanOrEqual(1000);
  });

  it('rejects oversized, HTML, insecure redirect and malformed subscription updates while keeping the last good configuration', async () => {
    let response: FilterFetchResponse;
    let shouldThrow = false;
    const fetch: FilterFetch = async () => {
      if (shouldThrow) {
        throw new Error('network down');
      }
      return response;
    };
    const { engine, dnr } = createEngine(fetch);
    await engine.initialize();

    const baseList = ['/base/a.js$script', '/base/b.js$script', '/base/c.js$script'].join('\n');
    response = makeResponse(baseList, { headers: { 'content-type': 'text/plain' } });
    await engine.addSubscriptionUrl('https://lists.example.test/list.txt', 'custom');
    const oldRules = structuredClone(dnr.dynamicRules);
    const state = await engine.getState();
    const listId = state.subscriptions.find((item) => item.sourceType === 'url')?.id;
    expect(listId).toBeDefined();

    response = makeResponse('x'.repeat(2_000_001), {
      headers: { 'content-type': 'text/plain', 'content-length': '2500000' },
    });
    await expect(engine.refreshSubscription(listId!)).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });
    expect(dnr.dynamicRules).toEqual(oldRules);

    // Streamed oversized body without content-length is cut off too.
    response = makeResponse('', {
      headers: { 'content-type': 'text/plain' },
    });
    const chunks = Array.from({ length: 40 }, () => new Uint8Array(64_000).fill(97));
    let chunkIndex = 0;
    (response as unknown as { body: unknown }).body = {
      getReader: () => ({
        read: async () =>
          chunkIndex < chunks.length
            ? { done: false, value: chunks[chunkIndex++] }
            : { done: true },
        cancel: async () => undefined,
      }),
    };
    await expect(engine.refreshSubscription(listId!)).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });
    expect(dnr.dynamicRules).toEqual(oldRules);

    response = makeResponse('<html><body>not a list</body></html>', {
      headers: { 'content-type': 'text/html' },
    });
    await expect(engine.refreshSubscription(listId!)).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });
    response = makeResponse('/redirected.js$script', { url: 'http://lists.example.test/list.txt' });
    await expect(engine.refreshSubscription(listId!)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_FAILED',
    });
    await expect(
      engine.addSubscriptionUrl('http://lists.example.test/list.txt', 'custom'),
    ).rejects.toMatchObject({ code: 'INVALID_SUBSCRIPTION' });
    await expect(
      engine.addSubscriptionUrl('https://user:pass@lists.example.test/list.txt', 'custom'),
    ).rejects.toMatchObject({ code: 'INVALID_SUBSCRIPTION' });
    await expect(
      engine.addSubscriptionUrl('javascript:alert(1)', 'custom'),
    ).rejects.toMatchObject({ code: 'INVALID_SUBSCRIPTION' });

    shouldThrow = true;
    await expect(engine.refreshSubscription(listId!)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_FAILED',
    });
    const after = await engine.getState();
    expect(after.stats.dynamicRuleCount).toBe(3);
    expect(dnr.dynamicRules).toEqual(oldRules);
    expect(after.subscriptions.find((item) => item.id === listId)?.status).toBe('update-failed');
  });

  it('recovers from corrupted JSON structures in storage without crashing', async () => {
    const storage = new MemoryStorageArea();
    storage.setRaw('omnishield.filtering.state.v1', 'not-an-object');
    storage.setRaw('omnishield.filtering.updates.v1', [1, 2, 3]);
    storage.setRaw('omnishield.settings', { pausedSites: { bad: true } });
    storage.setRaw('omnishield.threat.state.v1', { feeds: 'bad', falsePositiveReports: { x: 1 } });
    const { engine } = createEngine(undefined, storage);
    await engine.initialize();
    const state = await engine.getState();
    expect(state.subscriptions).toHaveLength(6);
    expect(state.categories.advertising).toBe(true);
    const threat = new ThreatManager({ storage });
    await expect(threat.getActiveDomains()).resolves.toBeInstanceOf(Array);
    const settings = sanitizeSettings('garbage');
    expect(settings.protectionEnabled).toBe(true);
  });

  it('does not crash or emit unsafe rules when fuzzing filter text with a deterministic seed', () => {
    const random = deterministicRandom(0x5eed1337);
    const tokens = [
      '||',
      '/',
      '@@',
      '##',
      '#@#',
      '$',
      ',',
      'domain=',
      'script',
      'redirect=noopjs',
      'redirect=https://evil.example/x',
      '|',
      '*',
      '^',
      '~',
      'example.test',
      '__proto__',
      'constructor',
      '\u202E',
      '\uFFFD',
      '\u0000',
      ':has(',
      ':not(',
      '[',
      ']',
      '(',
      ')',
      '{',
      '}',
      'a'.repeat(80),
      '.ad-slot',
      '! Title: ',
    ];
    const started = performance.now();
    for (let iteration = 0; iteration < 250; iteration += 1) {
      const lineCount = 1 + Math.floor(random() * 8);
      const lines: string[] = [];
      for (let lineIndex = 0; lineIndex < lineCount; lineIndex += 1) {
        const tokenCount = 1 + Math.floor(random() * 12);
        let line = '';
        for (let tokenIndex = 0; tokenIndex < tokenCount; tokenIndex += 1) {
          line += tokens[Math.floor(random() * tokens.length)] ?? '';
        }
        lines.push(line);
      }
      const text = lines.join('\n');
      const parsed = parseFilterList({ listId: 'fuzz', category: 'custom', text });
      const normalized = normalizeParsedList(parsed);
      const network = compileNetworkRules([normalized]);
      expect(validateDnrRules(network.rules)).toEqual([]);
      for (const rule of network.rules) {
        if (rule.action.type === 'redirect') {
          expect(rule.action.redirect?.extensionPath ?? '').toMatch(
            /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]*$/,
          );
        }
      }
      const cosmetic = compileCosmeticRules([
        {
          listId: 'fuzz',
          listTitle: 'Fuzz',
          category: 'advertising',
          rules: normalized.cosmeticRules,
        },
      ]);
      for (const rule of cosmetic.hideRules) {
        expect(rule.selector).not.toMatch(/:has\s*\(/i);
        expect(assessCosmeticSelector({ selector: rule.selector, includeDomains: rule.includeDomains, isException: false }).safe).toBe(true);
      }
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
