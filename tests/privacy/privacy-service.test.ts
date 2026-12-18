import { describe, expect, it } from 'vitest';
import type { MessageSenderInfo } from '@omnishield/browser-adapters';
import { DiagnosticLog } from '@omnishield/diagnostics';
import { FilterEngine } from '@omnishield/filtering';
import { SettingsRepository } from '@omnishield/storage';
import { ThreatManager, type ThreatFetch } from '@omnishield/threat-intelligence';
import { createBackgroundService, type RequestResponse } from '../../apps/extension/background/service';
import { FakeBrowserAdapter, TEST_EXTENSION_ID } from '../helpers/fake-adapter';

const TRUSTED_SENDER: MessageSenderInfo = {
  id: TEST_EXTENSION_ID,
  tabId: null,
  url: `chrome-extension://${TEST_EXTENSION_ID}/dashboard.html`,
  origin: `chrome-extension://${TEST_EXTENSION_ID}`,
};

function createHarness(fetchImpl?: ThreatFetch) {
  const adapter = new FakeBrowserAdapter();
  const storage = adapter.storage;
  const settings = new SettingsRepository(storage);
  const now = () => new Date('2026-12-16T10:00:00.000Z');
  const diagnostics = new DiagnosticLog(storage, { now });
  const threatManager = new ThreatManager({
    storage,
    now,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  const filterEngine = new FilterEngine({
    storage,
    dnr: adapter.dnr,
    now,
    getPrivacyContext: async () => {
      const current = await settings.load();
      const activeDomains = await threatManager.getActiveDomains();
      return {
        protectionEnabled: current.protectionEnabled,
        trackingProtectionEnabled: true,
        safeParameterRemovalEnabled: current.safeParameterRemovalEnabled,
        maliciousDomainProtectionEnabled: current.maliciousDomainProtectionEnabled,
        pausedSites: current.pausedSites,
        parameterExceptionSites: current.parameterExceptionSites,
        maliciousDomains: activeDomains.map((entry) => ({
          domain: entry.domain,
          sourceTitle: entry.sourceTitle,
        })),
      };
    },
    recordEvent: async (event) => {
      await diagnostics.record(event);
    },
  });
  const service = createBackgroundService({
    adapter,
    settings,
    diagnostics,
    filterEngine,
    threatManager,
  });
  return { adapter, settings, diagnostics, threatManager, filterEngine, service };
}

async function expectOk(response: RequestResponse) {
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(`Expected success, got ${response.error.code}: ${response.error.message}`);
  }
  return response.data;
}

describe('privacy engine integration: independent controls stop real rules', () => {
  it('deploys tracker, fingerprinting, parameter and threat-feed session rules at startup', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    const state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));

    expect(state.privacy.trackerRuleCount).toBeGreaterThan(20);
    expect(state.privacy.fingerprintingRuleCount).toBeGreaterThanOrEqual(3);
    expect(state.privacy.parameterRuleCount).toBe(1);
    expect(state.privacy.maliciousDomainRuleCount).toBe(15);
    expect(state.threatIntelligence.feeds[0]).toMatchObject({
      sourceId: 'urlhaus-filter-domains',
      status: 'bundled',
      license: 'CC0-1.0',
    });
    expect(state.threatIntelligence.activeDomainCount).toBe(15);
    expect(adapter.dnr.sessionRules.some((rule) => rule.action.type === 'redirect')).toBe(true);
    expect(
      adapter.dnr.sessionRules.some((rule) => rule.condition.requestDomains?.includes('google-analytics.com')),
    ).toBe(true);
    expect(
      adapter.dnr.sessionRules.some((rule) => rule.condition.requestDomains?.includes('fingerprintjs.com')),
    ).toBe(true);
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('03teste.com'),
      ),
    ).toBe(true);
  });

  it('turning tracking protection off removes only tracker rules; parameter removal stays independent', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    await expectOk(
      await service.handleRequest(
        { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    const off = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(off.privacy.trackerRuleCount).toBe(0);
    expect(off.privacy.fingerprintingRuleCount).toBe(0);
    expect(off.privacy.parameterRuleCount).toBe(1);
    expect(off.privacy.maliciousDomainRuleCount).toBe(15);
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('google-analytics.com'),
      ),
    ).toBe(false);
    expect(adapter.dnr.sessionRules.some((rule) => rule.action.type === 'redirect')).toBe(true);

    await expectOk(
      await service.handleRequest(
        { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    const on = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(on.privacy.trackerRuleCount).toBeGreaterThan(20);
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('google-analytics.com'),
      ),
    ).toBe(true);
  });

  it('turning parameter removal off removes only the redirect rule', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    await expectOk(
      await service.handleRequest(
        { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    let state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.settings.safeParameterRemovalEnabled).toBe(false);
    expect(state.privacy.parameterRuleCount).toBe(0);
    expect(adapter.dnr.sessionRules.some((rule) => rule.action.type === 'redirect')).toBe(false);
    expect(state.privacy.trackerRuleCount).toBeGreaterThan(20);

    await expectOk(
      await service.handleRequest(
        { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.privacy.parameterRuleCount).toBe(1);
    expect(adapter.dnr.sessionRules.some((rule) => rule.action.type === 'redirect')).toBe(true);
  });

  it('turning malicious-domain protection off removes only threat-feed rules', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    await expectOk(
      await service.handleRequest(
        { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    const state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.settings.maliciousDomainProtectionEnabled).toBe(false);
    expect(state.privacy.maliciousDomainRuleCount).toBe(0);
    expect(adapter.dnr.sessionRules.some((rule) => rule.condition.requestDomains?.includes('03teste.com'))).toBe(false);
    expect(state.privacy.trackerRuleCount).toBeGreaterThan(20);
  });

  it('global protection off removes every privacy session rule and restores them when on', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    expect(adapter.dnr.sessionRules.length).toBeGreaterThan(0);

    await expectOk(
      await service.handleRequest(
        { type: 'SET_GLOBAL_PROTECTION', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    let state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.privacy.trackerRuleCount).toBe(0);
    expect(state.privacy.parameterRuleCount).toBe(0);
    expect(state.privacy.maliciousDomainRuleCount).toBe(0);
    expect(adapter.dnr.sessionRules).toEqual([]);

    await expectOk(
      await service.handleRequest(
        { type: 'SET_GLOBAL_PROTECTION', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.privacy.trackerRuleCount).toBeGreaterThan(20);
    expect(state.privacy.parameterRuleCount).toBe(1);
    expect(adapter.dnr.sessionRules.length).toBeGreaterThan(20);
  });

  it('per-site allowlist and parameter exceptions are excluded from deployed rules', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    await expectOk(
      await service.handleRequest(
        { type: 'SET_SITE_PAUSED', hostname: 'paused.example.test', paused: true },
        TRUSTED_SENDER,
      ),
    );
    await expectOk(
      await service.handleRequest(
        { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'params.example.test', excepted: true },
        TRUSTED_SENDER,
      ),
    );
    const state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.settings.parameterExceptionSites).toEqual(['params.example.test']);
    expect(state.privacy.parameterExceptionSites).toEqual(['params.example.test']);

    const parameterRule = adapter.dnr.sessionRules.find((rule) => rule.action.type === 'redirect');
    expect([...(parameterRule?.condition.excludedInitiatorDomains ?? [])].sort()).toEqual([
      'params.example.test',
      'paused.example.test',
    ]);
    const trackerRule = adapter.dnr.sessionRules.find((rule) =>
      rule.condition.requestDomains?.includes('google-analytics.com'),
    );
    expect(trackerRule?.condition.excludedInitiatorDomains).toEqual(['paused.example.test']);

    await expectOk(
      await service.handleRequest(
        { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'params.example.test', excepted: false },
        TRUSTED_SENDER,
      ),
    );
    await expectOk(
      await service.handleRequest(
        { type: 'SET_SITE_PAUSED', hostname: 'paused.example.test', paused: false },
        TRUSTED_SENDER,
      ),
    );
    const parameterRuleAfter = adapter.dnr.sessionRules.find(
      (rule) => rule.action.type === 'redirect',
    );
    expect(parameterRuleAfter?.condition.excludedInitiatorDomains).toBeUndefined();
  });
});

describe('privacy engine integration: diagnostics and counters', () => {
  it('records parameter names removed, tracker blocks and threat-feed blocks separately', async () => {
    const { adapter, filterEngine, service } = createHarness();
    adapter.openTab(1, 'https://shop.example.test/item', 'Shop');
    await filterEngine.initialize();
    await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));

    const parameterRule = adapter.dnr.sessionRules.find((rule) => rule.action.type === 'redirect');
    const trackerRule = adapter.dnr.sessionRules.find((rule) =>
      rule.condition.requestDomains?.includes('google-analytics.com'),
    );
    const maliciousRule = adapter.dnr.sessionRules.find((rule) =>
      rule.condition.requestDomains?.includes('03teste.com'),
    );
    expect(parameterRule && trackerRule && maliciousRule).toBeTruthy();

    adapter.dnr.emitRuleMatchedDebug({
      ruleId: parameterRule!.id,
      rulesetId: '_session',
      tabId: 1,
      url: 'https://shop.example.test/item?utm_source=news&item=42&gclid=abc#reviews',
      requestType: 'main_frame',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: trackerRule!.id,
      rulesetId: '_session',
      tabId: 1,
      url: 'https://www.google-analytics.com/collect',
      requestType: 'image',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: maliciousRule!.id,
      rulesetId: '_session',
      tabId: 1,
      url: 'https://03teste.com/payload.js',
      requestType: 'script',
    });
    await new Promise((resolve) => setTimeout(resolve, 30));

    const state = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(state.blockingActivity).toMatchObject({
      currentTabTrackersBlocked: 1,
      currentTabThreatFeedMatches: 1,
      currentTabMalvertisingMatches: 0,
      currentTabParameterRemovals: 1,
      sessionParameterRemovals: 1,
      sessionNetworkBlocked: 2,
    });
    expect(state.privacy.parameterRemovals).toMatchObject({
      sessionCount: 1,
      currentTabCount: 1,
    });
    expect(state.privacy.parameterRemovals.recent[0]).toMatchObject({
      hostname: 'shop.example.test',
      removedParameters: ['utm_source', 'gclid'],
    });

    const parameterEvent = state.events.find((event) => event.code === 'TRACKING_PARAMETERS_REMOVED');
    expect(parameterEvent).toMatchObject({
      category: 'tracking',
      removedParams: ['utm_source', 'gclid'],
      site: 'shop.example.test',
    });
    expect(JSON.stringify(parameterEvent)).not.toContain('https://shop.example.test/item?');
    const threatEvent = state.events.find((event) => event.code === 'MALICIOUS_REQUEST_BLOCKED');
    expect(threatEvent).toMatchObject({
      sourceList: 'Threat feed: URLhaus Malicious Domains Blocklist',
    });
    expect(threatEvent?.reason).toContain('not a judgement about the website itself');
    const trackerEvent = state.events.find(
      (event) => event.code === 'REQUEST_BLOCKED' && event.sourceList?.includes('curated tracker'),
    );
    expect(trackerEvent?.reason).toContain('not labelled as malware');
  });
});

describe('privacy engine integration: threat updates and false positives', () => {
  it('updates the threat feed, keeps last-known-good on failure, and allows a false-positive domain', async () => {
    let fail = false;
    const fetchImpl: ThreatFetch = async () => {
      if (fail) {
        throw new Error('network down');
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          '# Updated: 2026-12-17T01:02:03Z\nfresh-malware.example\nanother.example\n',
      };
    };
    const { adapter, filterEngine, service } = createHarness(fetchImpl);
    await filterEngine.initialize();

    const updated = await expectOk(
      await service.handleRequest(
        { type: 'UPDATE_THREAT_FEED', sourceId: 'urlhaus-filter-domains' },
        TRUSTED_SENDER,
      ),
    );
    expect(updated.threatIntelligence.feeds[0]).toMatchObject({
      status: 'updated',
      domainCount: 2,
      lastError: null,
    });
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('fresh-malware.example'),
      ),
    ).toBe(true);
    expect(
      adapter.dnr.sessionRules.some((rule) => rule.condition.requestDomains?.includes('03teste.com')),
    ).toBe(false);

    fail = true;
    const failed = await service.handleRequest(
      { type: 'UPDATE_THREAT_FEED', sourceId: 'urlhaus-filter-domains' },
      TRUSTED_SENDER,
    );
    expect(failed).toMatchObject({ ok: false, error: { code: 'THREAT_UPDATE_FAILED' } });
    const afterFailure = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(afterFailure.threatIntelligence.feeds[0]).toMatchObject({
      status: 'update-failed',
      domainCount: 2,
      lastKnownGoodVersion: 'urlhaus-filter-domains@2026-12-17T01:02:03.000Z',
    });
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('fresh-malware.example'),
      ),
    ).toBe(true);

    const reported = await expectOk(
      await service.handleRequest(
        {
          type: 'REPORT_FALSE_POSITIVE',
          domain: 'fresh-malware.example',
          note: 'My own domain',
          allowDomain: true,
        },
        TRUSTED_SENDER,
      ),
    );
    expect(reported.threatIntelligence.reports[0]).toMatchObject({
      domain: 'fresh-malware.example',
      note: 'My own domain',
      allowDomain: true,
    });
    expect(reported.threatIntelligence.excludedDomains).toContain('fresh-malware.example');
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('fresh-malware.example'),
      ),
    ).toBe(false);
    expect(
      adapter.dnr.sessionRules.some((rule) =>
        rule.condition.requestDomains?.includes('another.example'),
      ),
    ).toBe(true);
  });

  it('rejects unknown update sources and invalid false-positive input without changing rules', async () => {
    const { adapter, filterEngine, service } = createHarness();
    await filterEngine.initialize();
    const before = structuredClone(adapter.dnr.sessionRules);

    const unknown = await service.handleRequest(
      { type: 'UPDATE_THREAT_FEED', sourceId: 'unknown-source' },
      TRUSTED_SENDER,
    );
    expect(unknown).toMatchObject({ ok: false, error: { code: 'THREAT_UPDATE_FAILED' } });

    const invalid = await service.handleRequest(
      { type: 'REPORT_FALSE_POSITIVE', domain: 'not a domain' },
      TRUSTED_SENDER,
    );
    expect(invalid).toMatchObject({ ok: false, error: { code: 'INVALID_HOSTNAME' } });
    expect(adapter.dnr.sessionRules).toEqual(before);
  });
});
