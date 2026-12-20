import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FilterEngine,
  type FilterEngineEvent,
  type FilterFetch,
  type FilterFetchResponse,
} from '@omnishield/filtering';
import { FakeDnrPort } from '../helpers/fake-dnr';
import { YOUTUBE_NETWORK_RULE_IDS } from '@omnishield/youtube-protection';
import { MemoryStorageArea } from '../helpers/memory-storage';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/filter-lists/${name}`, import.meta.url), 'utf8');
}

function makeResponse(
  body: string,
  options: { status?: number; headers?: Record<string, string> } = {},
): FilterFetchResponse {
  const status = options.status ?? 200;
  const headers = new Map(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: async () => body,
  };
}

interface HarnessOptions {
  storage?: MemoryStorageArea;
  dnr?: FakeDnrPort;
  fetch?: FilterFetch;
}

function createHarness(options: HarnessOptions = {}) {
  const storage = options.storage ?? new MemoryStorageArea();
  const dnr = options.dnr ?? new FakeDnrPort();
  const events: FilterEngineEvent[] = [];
  const engine = new FilterEngine({
    storage,
    dnr,
    now: () => new Date('2026-12-15T10:00:00.000Z'),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    recordEvent: (event) => {
      events.push(event);
    },
  });
  return { storage, dnr, events, engine };
}

const ALL_RULESETS = ['advertising', 'analytics', 'annoyances', 'malvertising', 'social', 'tracking'];

describe('filter engine: baseline and categories', () => {
  it('initializes bundled static rulesets and reports real pipeline statistics', async () => {
    const { dnr, events, engine } = createHarness();
    await engine.initialize();

    expect([...dnr.enabledRulesets].sort()).toEqual(ALL_RULESETS);
    expect(dnr.dynamicRules).toEqual([]);
    expect(events).toContainEqual(
      expect.objectContaining({ level: 'info', code: 'RULES_DEPLOYED' }),
    );

    const state = await engine.getState();
    expect(state.categories).toEqual({
      advertising: true,
      tracking: true,
      analytics: true,
      malvertising: true,
      annoyances: true,
      social: true,
      custom: true,
    });
    expect(state.subscriptions).toHaveLength(6);
    expect(state.stats).toMatchObject({
      totalRulesLoaded: 27,
      rulesParsed: 27,
      rulesCompiled: 24,
      rulesRejected: 0,
      unsupportedRules: 0,
      duplicatesRemoved: 0,
      activeRulesets: ALL_RULESETS,
      staticRuleCount: 24,
      dynamicRuleCount: 0,
      updateFailures: 0,
      installationFailures: 0,
      lastDeploymentStatus: 'applied',
    });
    expect(state.stats.lastDeploymentMessage).toContain('Applied deployment');
    expect(state.stats.lastDeploymentAt).toBe('2026-12-15T10:00:00.000Z');

    const advertising = state.subscriptions.find((item) => item.id === 'omnishield-advertising');
    expect(advertising).toMatchObject({
      sourceType: 'bundled',
      category: 'advertising',
      license: 'CC0-1.0',
      version: '2026.12.1',
      rulesLoaded: 10,
      rulesParsed: 10,
      rulesCompiled: 8,
      rulesRejected: 0,
      unsupportedRules: 0,
      enabled: true,
      isBundled: true,
      status: 'ok',
    });
    const annoyances = state.subscriptions.find((item) => item.id === 'omnishield-annoyances');
    expect(annoyances).toMatchObject({
      rulesLoaded: 3,
      rulesParsed: 3,
      rulesCompiled: 2,
      rulesRejected: 0,
      unsupportedRules: 0,
    });

    const diagnostics = engine.getDiagnostics();
    expect(diagnostics.compile).toContainEqual(
      expect.objectContaining({
        code: 'cosmetic-not-deployed',
        listId: 'omnishield-annoyances',
        rawText: 'example.test##.annoying-overlay',
      }),
    );
  });

  it('disables and re-enables static rulesets and dynamic rules per category', async () => {
    const { dnr, engine } = createHarness();
    await engine.initialize();

    await engine.setCategoryEnabled('advertising', false);
    expect(dnr.enabledRulesets.has('advertising')).toBe(false);
    let state = await engine.getState();
    expect(state.categories.advertising).toBe(false);
    expect(state.stats.activeRulesets).not.toContain('advertising');
    expect(state.stats.staticRuleCount).toBe(16);
    expect(state.stats.rulesCompiled).toBe(16);
    expect(
      state.subscriptions.find((item) => item.id === 'omnishield-advertising')?.rulesCompiled,
    ).toBe(0);

    await engine.setCategoryEnabled('advertising', true);
    expect(dnr.enabledRulesets.has('advertising')).toBe(true);
    state = await engine.getState();
    expect(state.categories.advertising).toBe(true);
    expect(state.stats.activeRulesets).toEqual(ALL_RULESETS);
    expect(state.stats.staticRuleCount).toBe(24);
    expect(state.stats.rulesCompiled).toBe(24);

    await engine.setCategoryEnabled('tracking', false);
    expect(dnr.enabledRulesets.has('tracking')).toBe(false);
    state = await engine.getState();
    expect(state.stats.activeRulesets).toEqual(ALL_RULESETS.filter((id) => id !== 'tracking'));
  });
});

describe('filter engine: custom rules and diagnostics', () => {
  it('compiles valid custom rules, reports unsupported lines and removes dynamic rules when disabled', async () => {
    const { dnr, engine } = createHarness();
    await engine.initialize();
    const text = [
      '/custom/blocked.js$script',
      '/custom/blocked.js$script',
      '/custom/allowed.js$script,domain=allow.example.test',
      '@@/custom/allowed.js$script,domain=allow.example.test',
      '/unsupported.js$csp=script-src none',
      'example.test##.cosmetic',
    ].join('\n');
    await engine.setCustomRules(text);

    expect(dnr.dynamicRules).toHaveLength(3);
    let state = await engine.getState();
    expect(state.customRules).toBe(text);
    expect(state.stats).toMatchObject({
      activeRulesets: ALL_RULESETS,
      staticRuleCount: 24,
      dynamicRuleCount: 3,
      rulesCompiled: 27,
      rulesRejected: 1,
      unsupportedRules: 1,
      duplicatesRemoved: 1,
      installationFailures: 0,
      lastDeploymentStatus: 'applied',
    });
    const diagnostics = engine.getDiagnostics();
    expect(diagnostics.parse).toContainEqual(
      expect.objectContaining({
        listId: 'custom-rules',
        lineNumber: 5,
        rawText: '/unsupported.js$csp=script-src none',
        option: 'csp',
      }),
    );
    expect(diagnostics.compile).toContainEqual(
      expect.objectContaining({
        listId: 'custom-rules',
        rawText: 'example.test##.cosmetic',
        code: 'cosmetic-not-deployed',
      }),
    );

    await engine.setCategoryEnabled('custom', false);
    expect(dnr.dynamicRules).toEqual([]);
    state = await engine.getState();
    expect(state.categories.custom).toBe(false);
    expect(state.stats.dynamicRuleCount).toBe(0);
    expect(state.stats.rulesCompiled).toBe(24);
    expect(state.customRules).toBe(text);

    await engine.setCategoryEnabled('custom', true);
    expect(dnr.dynamicRules).toHaveLength(3);
    state = await engine.getState();
    expect(state.stats.dynamicRuleCount).toBe(3);

    await engine.setCustomRules('');
    expect(dnr.dynamicRules).toEqual([]);
    state = await engine.getState();
    expect(state.customRules).toBe('');
    expect(state.stats.dynamicRuleCount).toBe(0);
    expect(state.stats.rulesRejected).toBe(0);
  });

  it('rejects custom rules without supported rules and keeps previous rules installed', async () => {
    const { dnr, engine } = createHarness();
    await engine.initialize();
    await engine.setCustomRules('/custom/base.js$script');

    await expect(engine.setCustomRules('<html><body>bad</body></html>')).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });
    await expect(engine.setCustomRules('! only a comment')).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });

    const state = await engine.getState();
    expect(state.customRules).toBe('/custom/base.js$script');
    expect(dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/custom/base.js']);
  });
});

describe('filter engine: allowlist network exceptions', () => {
  it('installs high-priority allow rules for paused sites and removes them when resumed', async () => {
    let pausedSites: string[] = [];
    let protectionEnabled = true;
    const storage = new MemoryStorageArea();
    const dnr = new FakeDnrPort();
    const engine = new FilterEngine({
      storage,
      dnr,
      now: () => new Date('2026-12-15T10:00:00.000Z'),
      getPrivacyContext: () => ({
        protectionEnabled,
        trackingProtectionEnabled: true,
        safeParameterRemovalEnabled: true,
        maliciousDomainProtectionEnabled: true,
        pausedSites,
        parameterExceptionSites: [],
        maliciousDomains: [],
      }),
    });
    await engine.initialize();
    expect(dnr.dynamicRules).toEqual([]);

    pausedSites = ['news.example.test'];
    await engine.synchronize();
    const allowRules = dnr.dynamicRules.filter((rule) => rule.action.type === 'allow');
    expect(allowRules).toHaveLength(2);
    expect(allowRules.map((rule) => rule.priority)).toEqual([1_000_000, 1_000_000]);
    expect(allowRules.map((rule) => rule.condition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ urlFilter: '*', initiatorDomains: ['news.example.test'] }),
        expect.objectContaining({ urlFilter: '*', requestDomains: ['news.example.test'] }),
      ]),
    );
    expect((await engine.getState()).stats.dynamicRuleCount).toBe(2);

    // Paused-site exceptions override user lists too, and keep stable rule ids.
    await engine.setCustomRules('/ads/banner.js$script');
    const withCustom = dnr.dynamicRules.filter((rule) => rule.action.type === 'allow');
    expect(withCustom.map((rule) => rule.id)).toEqual(allowRules.map((rule) => rule.id));
    expect(dnr.dynamicRules.filter((rule) => rule.action.type === 'block')).toHaveLength(1);
    expect((await engine.getState()).stats.dynamicRuleCount).toBe(3);

    pausedSites = [];
    await engine.synchronize();
    expect(dnr.dynamicRules.filter((rule) => rule.action.type === 'allow')).toEqual([]);
    expect(dnr.dynamicRules).toHaveLength(1);
    expect((await engine.getState()).stats.dynamicRuleCount).toBe(1);

    // Global protection off needs no allowlist rules because blocking is disabled.
    pausedSites = ['news.example.test'];
    protectionEnabled = false;
    await engine.synchronize();
    expect(dnr.dynamicRules).toEqual([]);
    protectionEnabled = true;
    await engine.synchronize();
    expect(dnr.dynamicRules.filter((rule) => rule.action.type === 'allow')).toHaveLength(2);
  });
});

describe('filter engine: YouTube rule recovery', () => {
  it('disables only the selected YouTube rule and persists the narrow exception', async () => {
    const { dnr, engine, storage } = createHarness();
    await engine.initialize();
    await engine.disableYoutubeRule(YOUTUBE_NETWORK_RULE_IDS[0]);
    const exception = dnr.dynamicRules.find(
      (rule) =>
        rule.action.type === 'allow' &&
        rule.condition.urlFilter === '||googleads.g.doubleclick.net/pagead/',
    );
    expect(exception).toBeDefined();
    expect(exception?.priority).toBe(1_000_001);
    expect(exception?.condition.initiatorDomains).toEqual(['youtube.com']);
    expect(exception?.condition.resourceTypes).toEqual(
      expect.arrayContaining(['script', 'xmlhttprequest', 'image', 'sub_frame', 'other']),
    );
    expect(dnr.dynamicRules.some((rule) => rule.condition.urlFilter?.includes('instream/ad_status.js'))).toBe(false);
    expect([...dnr.enabledRulesets].sort()).toEqual(ALL_RULESETS);
    expect(await engine.getDisabledYoutubeRules()).toEqual([YOUTUBE_NETWORK_RULE_IDS[0]]);
    expect(await engine.disableYoutubeRule(YOUTUBE_NETWORK_RULE_IDS[0])).toBe(false);
    expect(await engine.disableYoutubeRule(999)).toBe(false);

    const secondDnr = new FakeDnrPort();
    const second = new FilterEngine({
      storage,
      dnr: secondDnr,
      now: () => new Date('2026-12-15T10:00:00.000Z'),
    });
    await second.initialize();
    expect(await second.getDisabledYoutubeRules()).toEqual([YOUTUBE_NETWORK_RULE_IDS[0]]);
    expect(secondDnr.dynamicRules.some((rule) => rule.action.type === 'allow')).toBe(true);
    expect([...secondDnr.enabledRulesets].sort()).toEqual(ALL_RULESETS);
  });
});

describe('filter engine: URL lists, imports, failures and rollback', () => {
  it('adds URL lists, refreshes them, and preserves old dynamic rules when an update fails', async () => {
    const storage = new MemoryStorageArea();
    let nextText = fixture('large-update-source.txt');
    let failFetch = false;
    let failHttp = false;
    const fetch: FilterFetch = async () => {
      if (failFetch) {
        throw new Error('network offline');
      }
      if (failHttp) {
        return makeResponse('error', { status: 500 });
      }
      return makeResponse(nextText, { headers: { etag: '"v1"' } });
    };
    const { dnr, engine } = createHarness({ storage, fetch });
    await engine.initialize();

    await engine.addSubscriptionUrl('https://lists.example.test/stable.txt', 'tracking');
    let state = await engine.getState();
    const record = state.subscriptions.find((item) => item.sourceType === 'url');
    expect(record).toMatchObject({
      sourceUrl: 'https://lists.example.test/stable.txt',
      category: 'tracking',
      license: 'CC0-1.0',
      enabled: true,
      status: 'ok',
      rulesCompiled: 24,
    });
    expect(state.stats.dynamicRuleCount).toBe(24);
    expect(state.stats.rulesCompiled).toBe(48);
    const oldDynamic = structuredClone(dnr.dynamicRules);

    // Network failure: refresh returns an error, list is marked failed, old rules stay installed.
    failFetch = true;
    await expect(engine.refreshSubscription(record!.id)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_FAILED',
    });
    state = await engine.getState();
    expect(state.subscriptions.find((item) => item.id === record!.id)).toMatchObject({
      status: 'update-failed',
      lastError: 'The filter list could not be downloaded.',
    });
    expect(state.stats.updateFailures).toBe(1);
    expect(state.stats.activeRulesets).toEqual(ALL_RULESETS);
    expect(state.stats.dynamicRuleCount).toBe(24);
    expect(dnr.dynamicRules).toEqual(oldDynamic);

    // HTTP failure: also preserves old rules and increments update failures.
    failFetch = false;
    failHttp = true;
    await expect(engine.refreshSubscription(record!.id)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_FAILED',
    });
    state = await engine.getState();
    expect(state.stats.updateFailures).toBe(2);
    expect(state.subscriptions.find((item) => item.id === record!.id)?.lastError).toContain('HTTP 500');
    expect(state.stats.dynamicRuleCount).toBe(24);
    expect(dnr.dynamicRules).toEqual(oldDynamic);

    // Truncated update is rejected and old content/rules remain.
    failHttp = false;
    nextText = fixture('truncated-update.txt');
    await expect(engine.refreshSubscription(record!.id)).rejects.toMatchObject({
      code: 'INVALID_SUBSCRIPTION',
    });
    state = await engine.getState();
    expect(state.stats.updateFailures).toBe(3);
    expect(state.stats.dynamicRuleCount).toBe(24);
    expect(dnr.dynamicRules).toEqual(oldDynamic);
    expect(state.subscriptions.find((item) => item.id === record!.id)?.lastError).toContain('50%');

    // A valid update replaces the content and dynamic rules.
    nextText = [
      '[Adblock Plus 2.0]',
      '! Title: Updated URL List',
      '! Licence: MIT',
      '! Version: 2.0.0',
      ...Array.from({ length: 12 }, (_, index) => `/updated/rule-${index + 1}.js$script`),
    ].join('\n');
    await engine.refreshSubscription(record!.id);
    state = await engine.getState();
    expect(state.stats.updateFailures).toBe(3);
    expect(state.stats.lastDeploymentStatus).toBe('applied');
    expect(state.stats.dynamicRuleCount).toBe(12);
    expect(state.stats.rulesCompiled).toBe(36);
    expect(state.subscriptions.find((item) => item.id === record!.id)).toMatchObject({
      title: 'Updated URL List',
      license: 'MIT',
      version: '2.0.0',
      status: 'ok',
      lastError: null,
      rulesCompiled: 12,
    });
    expect(dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toContain('/updated/rule-1.js');
  });

  it('imports local files and rejects malformed imports without adding a list', async () => {
    const { dnr, engine } = createHarness();
    await engine.initialize();

    await expect(
      engine.importSubscriptionFile('bad.html', fixture('malformed.html'), 'custom'),
    ).rejects.toMatchObject({ code: 'INVALID_SUBSCRIPTION' });
    let state = await engine.getState();
    expect(state.subscriptions).toHaveLength(6);
    expect(state.stats.updateFailures).toBe(1);
    expect(dnr.dynamicRules).toEqual([]);

    await engine.importSubscriptionFile(
      'custom-list.txt',
      '[Adblock Plus 2.0]\n! Title: Imported List\n! Licence: MIT\n/imported/block.js$script\n',
      'custom',
    );
    state = await engine.getState();
    expect(state.subscriptions).toHaveLength(7);
    const imported = state.subscriptions.find((item) => item.sourceType === 'file');
    expect(imported).toMatchObject({
      title: 'Imported List',
      fileName: 'custom-list.txt',
      license: 'MIT',
      enabled: true,
      rulesCompiled: 1,
    });
    expect(state.stats.dynamicRuleCount).toBe(1);
    expect(dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/imported/block.js']);

    await engine.removeSubscription(imported!.id);
    state = await engine.getState();
    expect(state.subscriptions).toHaveLength(6);
    expect(state.stats.dynamicRuleCount).toBe(0);
    expect(dnr.dynamicRules).toEqual([]);
  });

  it('counts installation failures, restores previous rules and recovers on retry', async () => {
    const { dnr, events, engine } = createHarness();
    await engine.initialize();
    await engine.setCustomRules('/custom/base.js$script');
    const oldRules = structuredClone(dnr.dynamicRules);

    dnr.failNextUpdateDynamicRules = new Error('browser quota reached');
    await expect(engine.setCustomRules('/custom/next.js$script')).rejects.toMatchObject({
      code: 'DEPLOYMENT_FAILED',
    });
    let state = await engine.getState();
    expect(state.stats).toMatchObject({
      installationFailures: 1,
      lastDeploymentStatus: 'failed',
      dynamicRuleCount: 1,
      staticRuleCount: 24,
    });
    expect(state.stats.lastDeploymentMessage).toContain('failed');
    expect(dnr.dynamicRules).toEqual(oldRules);
    expect(events).toContainEqual(
      expect.objectContaining({ level: 'error', code: 'RULE_INSTALLATION_FAILED' }),
    );

    await engine.setCustomRules('/custom/next.js$script');
    state = await engine.getState();
    expect(state.stats).toMatchObject({
      installationFailures: 1,
      lastDeploymentStatus: 'applied',
      dynamicRuleCount: 1,
    });
    expect(dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/custom/next.js']);
  });

  it('rolls back during verification failure and records the failure', async () => {
    const { dnr, events, engine } = createHarness();
    await engine.initialize();
    await engine.setCustomRules('/custom/base.js$script');
    const oldRules = structuredClone(dnr.dynamicRules);

    dnr.corruptAfterNextDynamicUpdate = true;
    await expect(engine.setCustomRules('/custom/rolled.js$script')).rejects.toMatchObject({
      code: 'DEPLOYMENT_FAILED',
    });

    const state = await engine.getState();
    expect(state.stats).toMatchObject({
      installationFailures: 1,
      lastDeploymentStatus: 'rolled-back',
      dynamicRuleCount: 1,
    });
    expect(dnr.dynamicRules).toEqual(oldRules);
    expect(events.filter((event) => event.code === 'RULE_INSTALLATION_FAILED')).toHaveLength(1);
  });

  it('records an initial deployment failure and succeeds on a later initialize', async () => {
    const { dnr, engine } = createHarness();
    dnr.failNextUpdateEnabledRulesets = new Error('static ruleset install failed');
    await engine.initialize();

    let state = await engine.getState();
    expect(state.stats).toMatchObject({
      lastDeploymentStatus: 'failed',
      installationFailures: 1,
      activeRulesets: [],
      staticRuleCount: 0,
      rulesCompiled: 24,
    });
    expect(dnr.enabledRulesets.size).toBe(0);

    await engine.initialize();
    state = await engine.getState();
    expect(state.stats).toMatchObject({
      lastDeploymentStatus: 'applied',
      installationFailures: 1,
      activeRulesets: ALL_RULESETS,
      staticRuleCount: 24,
    });
  });

  it('persists categories, custom rules, imports and counters across engine restarts', async () => {
    const storage = new MemoryStorageArea();
    const dnr = new FakeDnrPort();
    const first = createHarness({ storage, dnr });
    await first.engine.initialize();
    await first.engine.importSubscriptionFile(
      'restart-list.txt',
      '[Adblock Plus 2.0]\n! Title: Restart List\n/restart/rule.js$script\n',
      'custom',
    );
    await first.engine.setCustomRules('/restart/custom.js$script');
    await first.engine.setCategoryEnabled('tracking', false);

    const second = createHarness({ storage, dnr });
    await second.engine.initialize();
    const state = await second.engine.getState();
    expect(state.categories.tracking).toBe(false);
    expect(state.customRules).toBe('/restart/custom.js$script');
    expect(state.subscriptions).toHaveLength(7);
    expect(state.subscriptions.find((item) => item.fileName === 'restart-list.txt')).toBeDefined();
    expect(state.stats.activeRulesets).toEqual(ALL_RULESETS.filter((id) => id !== 'tracking'));
    expect(state.stats.dynamicRuleCount).toBe(2);
    expect(state.stats.lastDeploymentStatus).toBe('unchanged');
  });
});
