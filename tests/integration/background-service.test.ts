import { describe, expect, it } from 'vitest';
import { DiagnosticLog } from '@omnishield/diagnostics';
import { BUNDLED_RULESET_RULES, FilterEngine } from '@omnishield/filtering';
import { YOUTUBE_NETWORK_RULE_IDS } from '@omnishield/youtube-protection';
import type { MessageSenderInfo } from '@omnishield/browser-adapters';
import { SETTINGS_KEY, SettingsRepository } from '@omnishield/storage';
import { createBackgroundService, type RequestResponse } from '../../apps/extension/background/service';
import { FakeBrowserAdapter, TEST_EXTENSION_ID } from '../helpers/fake-adapter';

const TRUSTED_SENDER: MessageSenderInfo = {
  id: TEST_EXTENSION_ID,
  tabId: null,
  url: `chrome-extension://${TEST_EXTENSION_ID}/dashboard.html`,
  origin: `chrome-extension://${TEST_EXTENSION_ID}`,
};

const CONTENT_SCRIPT_SENDER: MessageSenderInfo = {
  id: TEST_EXTENSION_ID,
  tabId: 1,
  url: 'https://example.com/',
  origin: 'https://example.com',
};

function createHarness(adapter = new FakeBrowserAdapter()) {
  const storage = adapter.storage;
  const settings = new SettingsRepository(storage);
  const now = () => new Date('2026-12-15T10:00:00.000Z');
  const diagnostics = new DiagnosticLog(storage, { now });
  const filterEngine = new FilterEngine({
    storage,
    dnr: adapter.dnr,
    now,
    recordEvent: async (event) => {
      await diagnostics.record(event);
    },
  });
  const service = createBackgroundService({ adapter, settings, diagnostics, filterEngine });
  return { adapter, storage, settings, diagnostics, filterEngine, service };
}

async function expectOk(response: RequestResponse) {
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(`Expected success, got ${response.error.code}: ${response.error.message}`);
  }
  return response.data;
}

describe('background service: protection state', () => {
  it('rejects privileged client requests from content-script and unknown senders', async () => {
    const { service } = createHarness();
    const fromContentScript = await service.handleRequest({ type: 'GET_STATE' }, CONTENT_SCRIPT_SENDER);
    expect(fromContentScript).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });

    const fromUnknownTab = await service.handleRequest(
      { type: 'GET_STATE' },
      { ...TRUSTED_SENDER, tabId: 1, url: 'https://example.com/', origin: 'https://example.com' },
    );
    expect(fromUnknownTab).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });

    const fromUnknownUrl = await service.handleRequest(
      { type: 'GET_STATE' },
      { ...TRUSTED_SENDER, url: null, origin: null },
    );
    expect(fromUnknownUrl).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });

    const accepted = await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER);
    expect(accepted.ok).toBe(true);
  });

  it('reports current site protection and persists global toggle', async () => {
    const { adapter, storage, service } = createHarness();
    adapter.openTab(1, 'https://example.com/page', 'Example');
    adapter.setContentScriptReady(1, true);

    const initial = await expectOk(await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER));
    expect(initial.settings.protectionEnabled).toBe(true);
    expect(initial.activeSite).toMatchObject({
      tabId: 1,
      hostname: 'example.com',
      supported: true,
      status: 'protected',
      protected: true,
      sitePaused: false,
      contentScriptReady: true,
    });

    const paused = await expectOk(
      await service.handleRequest(
        { type: 'SET_GLOBAL_PROTECTION', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    expect(paused.settings.protectionEnabled).toBe(false);
    expect(paused.activeSite).toMatchObject({
      status: 'paused-global',
      protected: false,
    });

    const stored = storage.raw(SETTINGS_KEY) as { protectionEnabled: boolean };
    expect(stored.protectionEnabled).toBe(false);

    const reenabled = await expectOk(
      await service.handleRequest(
        { type: 'SET_GLOBAL_PROTECTION', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    expect(reenabled.activeSite.status).toBe('protected');
  });

  it('makes the per-site toggle affect protection logic, including subdomains', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/', 'Example');

    const paused = await expectOk(
      await service.handleRequest(
        { type: 'SET_SITE_PAUSED', hostname: 'Example.COM', paused: true },
        TRUSTED_SENDER,
      ),
    );
    expect(paused.settings.pausedSites).toEqual(['example.com']);
    expect(paused.activeSite).toMatchObject({
      status: 'paused-site',
      protected: false,
      sitePaused: true,
    });

    adapter.openTab(2, 'https://news.example.com/article', 'Subdomain');
    const subdomain = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(subdomain.activeSite).toMatchObject({
      hostname: 'news.example.com',
      status: 'paused-site',
      protected: false,
    });

    adapter.openTab(3, 'https://other.example.org/', 'Other');
    const other = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(other.activeSite).toMatchObject({
      hostname: 'other.example.org',
      status: 'protected',
      protected: true,
    });

    adapter.setActiveTab(1);
    const resumed = await expectOk(
      await service.handleRequest(
        { type: 'SET_SITE_PAUSED', hostname: 'example.com', paused: false },
        TRUSTED_SENDER,
      ),
    );
    expect(resumed.settings.pausedSites).toEqual([]);
    expect(resumed.activeSite).toMatchObject({
      status: 'protected',
      protected: true,
      sitePaused: false,
    });
  });

  it('manages the allowlist and rejects invalid hostnames', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');

    const added = await expectOk(
      await service.handleRequest(
        { type: 'ADD_ALLOWLIST_ENTRY', hostname: 'https://News.Example.com/path' },
        TRUSTED_SENDER,
      ),
    );
    expect(added.settings.pausedSites).toEqual(['news.example.com']);
    expect(added.activeSite.status).toBe('protected');

    const invalid = await service.handleRequest(
      { type: 'ADD_ALLOWLIST_ENTRY', hostname: 'not a website' },
      TRUSTED_SENDER,
    );
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'INVALID_HOSTNAME' },
    });

    const removed = await expectOk(
      await service.handleRequest(
        { type: 'REMOVE_ALLOWLIST_ENTRY', hostname: 'NEWS.EXAMPLE.COM' },
        TRUSTED_SENDER,
      ),
    );
    expect(removed.settings.pausedSites).toEqual([]);
  });

  it('handles theme, onboarding completion, reset and diagnostics clear', async () => {
    const { service } = createHarness();
    const theme = await expectOk(
      await service.handleRequest({ type: 'SET_THEME', theme: 'light' }, TRUSTED_SENDER),
    );
    expect(theme.settings.theme).toBe('light');

    const completed = await expectOk(
      await service.handleRequest({ type: 'COMPLETE_ONBOARDING' }, TRUSTED_SENDER),
    );
    expect(completed.settings.onboardingComplete).toBe(true);

    const cleared = await expectOk(
      await service.handleRequest({ type: 'CLEAR_DIAGNOSTICS' }, TRUSTED_SENDER),
    );
    expect(cleared.events).toHaveLength(1);
    expect(cleared.events[0]?.code).toBe('DIAGNOSTICS_CLEARED');

    await service.handleRequest(
      { type: 'SET_SITE_PAUSED', hostname: 'example.com', paused: true },
      TRUSTED_SENDER,
    );
    const reset = await expectOk(
      await service.handleRequest({ type: 'RESET_SETTINGS' }, TRUSTED_SENDER),
    );
    expect(reset.settings).toMatchObject({
      protectionEnabled: true,
      pausedSites: [],
      theme: 'system',
      onboardingComplete: false,
    });
  });
});

describe('background service: tabs, badges and unsupported pages', () => {
  it('refresh badge on activation and clears it for unsupported pages', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');
    await service.refreshActiveBadge();
    expect(adapter.badges.get(1)).toMatchObject({ text: 'ON' });

    adapter.openTab(2, 'https://paused.example/', 'Paused');
    await service.handleRequest(
      { type: 'SET_SITE_PAUSED', hostname: 'paused.example', paused: true },
      TRUSTED_SENDER,
    );
    expect(adapter.badges.get(1)?.text).toBe('ON');
    await service.refreshBadge(2);
    expect(adapter.badges.get(2)).toMatchObject({ text: 'OFF' });

    adapter.openTab(3, 'chrome://extensions/', 'Extensions');
    await service.refreshBadge(3);
    expect(adapter.badges.has(3)).toBe(false);
    expect(adapter.clearedBadges).toContain(3);

    adapter.addTab(1, 'chrome://settings/', 'Settings');
    await service.refreshBadge(1);
    expect(adapter.badges.has(1)).toBe(false);
    expect(adapter.clearedBadges).toContain(1);
  });

  it('reports unsupported pages without requiring per-site controls', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'chrome://extensions/', 'Extensions');
    const chromePage = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(chromePage.activeSite).toMatchObject({
      tabId: 1,
      supported: false,
      hostname: null,
      status: 'unsupported',
      protected: false,
      sitePaused: false,
      contentScriptReady: false,
      reason: 'unsupported-scheme',
    });

    adapter.openTab(2, 'https://chromewebstore.google.com/detail/x', 'Store');
    const storePage = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(storePage.activeSite).toMatchObject({
      supported: false,
      status: 'unsupported',
      reason: 'restricted-host',
    });
  });

  it('reports a missing active tab safely', async () => {
    const { service } = createHarness();
    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.activeSite).toMatchObject({
      tabId: null,
      supported: false,
      status: 'unsupported',
      reason: 'no-active-tab',
      contentScriptReady: false,
    });
  });

  it('reports page script readiness from the content ping', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');
    adapter.setContentScriptReady(1, false);
    const disconnected = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(disconnected.activeSite.contentScriptReady).toBe(false);

    adapter.setContentScriptReady(1, true);
    const connected = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(connected.activeSite.contentScriptReady).toBe(true);
  });
});

describe('background service: recovery, validation and storage failures', () => {
  it('recovers all critical state after a simulated service worker restart', async () => {
    const adapter = new FakeBrowserAdapter();
    adapter.openTab(1, 'https://example.com/', 'Example');
    const first = createHarness(adapter);
    await first.service.handleRequest(
      { type: 'SET_SITE_PAUSED', hostname: 'example.com', paused: true },
      TRUSTED_SENDER,
    );
    await first.service.handleRequest({ type: 'SET_THEME', theme: 'light' }, TRUSTED_SENDER);
    await first.service.handleRequest({ type: 'COMPLETE_ONBOARDING' }, TRUSTED_SENDER);
    await first.service.handleRequest(
      { type: 'SET_GLOBAL_PROTECTION', enabled: false },
      TRUSTED_SENDER,
    );

    const second = createHarness(adapter);
    const recovered = await expectOk(
      await second.service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(recovered.settings).toEqual({
      schemaVersion: 1,
      protectionEnabled: false,
      pausedSites: ['example.com'],
      cosmeticDisabledSites: [],
      temporaryCosmeticExceptions: [],
      disabledCosmeticRules: [],
      theme: 'light',
      onboardingComplete: true,
      notificationsEnabled: true,
      diagnosticsEnabled: true,
      safeParameterRemovalEnabled: true,
      maliciousDomainProtectionEnabled: true,
      parameterExceptionSites: [],
    });
    expect(recovered.activeSite).toMatchObject({
      hostname: 'example.com',
      status: 'paused-global',
      protected: false,
      sitePaused: true,
    });
    await second.service.refreshActiveBadge();
    expect(adapter.badges.get(1)).toMatchObject({ text: 'OFF' });
  });

  it('rejects invalid and unknown messages with diagnostics', async () => {
    const { adapter, service, diagnostics } = createHarness();
    adapter.openTab(1, 'https://example.com/');

    const invalidMessages: unknown[] = [
      null,
      undefined,
      {},
      { type: 'NOT_A_REQUEST' },
      { type: 'SET_GLOBAL_PROTECTION', enabled: 'yes' },
      { type: 'SET_GLOBAL_PROTECTION', enabled: false, extra: true },
      { type: 'GET_STATE', extra: true },
      { type: 'SET_THEME', theme: 'neon' },
      { type: 'SET_SITE_PAUSED', hostname: '', paused: true },
    ];
    for (const message of invalidMessages) {
      const response = await service.handleRequest(message, TRUSTED_SENDER);
      expect(response, JSON.stringify(message)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_MESSAGE' },
      });
    }

    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.settings.protectionEnabled).toBe(true);
    expect(state.events.filter((event) => event.code === 'MESSAGE_REJECTED').length).toBe(
      invalidMessages.length,
    );

    const untrusted = await service.handleRequest(
      { type: 'SET_GLOBAL_PROTECTION', enabled: false },
      { ...TRUSTED_SENDER, id: 'some-other-extension' },
    );
    expect(untrusted).toMatchObject({
      ok: false,
      error: { code: 'INVALID_SENDER' },
    });

    const events = await diagnostics.list();
    expect(events.some((event) => event.code === 'MESSAGE_REJECTED')).toBe(true);
  });

  it('validates content-script messages and sender identity', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');
    const contentSender: MessageSenderInfo = {
      id: TEST_EXTENSION_ID,
      tabId: 1,
      url: 'https://example.com/',
      origin: 'https://example.com',
    };

    const accepted = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_READY', version: 1 },
      contentSender,
    );
    expect(accepted).toMatchObject({
      ok: true,
      data: {
        accepted: true,
        cosmeticConfig: { hostname: 'example.com', enabled: true },
      },
    });

    const malformed = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_READY', version: 1, extra: true },
      contentSender,
    );
    expect(malformed).toMatchObject({ ok: false, error: { code: 'INVALID_MESSAGE' } });

    const wrongShape = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_PING' },
      contentSender,
    );
    expect(wrongShape).toMatchObject({ ok: false, error: { code: 'INVALID_MESSAGE' } });

    const noTab = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_READY', version: 1 },
      { ...contentSender, tabId: null },
    );
    expect(noTab).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });

    const internalPage = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_READY', version: 1 },
      { ...contentSender, url: 'chrome://extensions/' },
    );
    expect(internalPage).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });

    const wrongExtension = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_READY', version: 1 },
      { ...contentSender, id: 'other-extension' },
    );
    expect(wrongExtension).toMatchObject({ ok: false, error: { code: 'INVALID_SENDER' } });
  });

  it('handles storage failures without crashing', async () => {
    const { adapter, storage, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');

    storage.failAllSets = true;
    const writeFailure = await service.handleRequest(
      { type: 'SET_GLOBAL_PROTECTION', enabled: false },
      TRUSTED_SENDER,
    );
    expect(writeFailure).toMatchObject({
      ok: false,
      error: { code: 'STORAGE_FAILURE' },
    });

    const stillReadable = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(stillReadable.settings.protectionEnabled).toBe(true);

    storage.failAllSets = false;
    storage.failAllGets = true;
    const readFailure = await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER);
    expect(readFailure).toMatchObject({
      ok: false,
      error: { code: 'STORAGE_FAILURE' },
    });
  });

  it('opens onboarding on install and does not repeat on update', async () => {
    const { adapter, service } = createHarness();
    await service.handleInstalled('install');
    expect(adapter.openedPages).toEqual(['onboarding.html']);

    await service.handleInstalled('update');
    expect(adapter.openedPages).toEqual(['onboarding.html']);

    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.events.map((event) => event.code)).toContain('EXTENSION_INSTALLED');
    expect(state.events.map((event) => event.code)).toContain('EXTENSION_UPDATED');
  });

  it('reports live capability-aware counters and real engine status and capabilities', async () => {
    const { service } = createHarness();
    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.blockingActivity).toMatchObject({
      networkBlocked: 0,
      cosmeticHidden: 0,
      implemented: true,
      feedbackAvailable: true,
      currentTabId: null,
      currentTabNetworkBlocked: null,
      sessionNetworkBlocked: 0,
      sessionTrackersBlocked: 0,
      sessionMalvertisingMatches: 0,
    });
    expect(state.engineStatus).toMatchObject({
      networkFilteringImplemented: true,
      cosmeticFilteringImplemented: true,
      youtubeProtectionImplemented: true,
    });
    expect(state.capabilities).toMatchObject({
      browser: 'chrome',
      browserLabel: 'Google Chrome',
      engine: 'chromium',
      manifestVersion: 3,
      storage: true,
      tabs: true,
      actionBadge: true,
      declarativeNetRequest: true,
      dnrFeedback: true,
      networkFiltering: {
        staticRulesets: true,
        dynamicRules: true,
        sessionRules: true,
        regexRules: true,
        redirectTransform: true,
        maxStaticRules: 30000,
        maxSessionRules: 5000,
      },
    });
    expect(state.capabilities.unsupportedFeatures).toEqual([]);
    expect(state.filterEngine.subscriptions.length).toBeGreaterThanOrEqual(6);
    expect(state.filterEngine.stats.totalRulesLoaded).toBeGreaterThan(0);
    expect(state.filterEngine.stats.rulesParsed).toBeGreaterThan(0);
    expect(state.filterEngine.stats.rulesCompiled).toBeGreaterThan(0);
  });

  it('counts real DNR debug matches per tab and session and records rule metadata', async () => {
    const { adapter, service, filterEngine } = createHarness();
    adapter.openTab(1, 'https://example.com/page', 'Example');
    await filterEngine.initialize();
    const trackingRule = BUNDLED_RULESET_RULES.tracking?.find((rule) => rule.action.type === 'block');
    const trackingAllowRule = BUNDLED_RULESET_RULES.tracking?.find((rule) => rule.action.type === 'allow');
    const advertisingRule = BUNDLED_RULESET_RULES.advertising?.find(
      (rule) => rule.action.type === 'block' && rule.id !== YOUTUBE_NETWORK_RULE_IDS[0],
    );
    const malvertisingRule = BUNDLED_RULESET_RULES.malvertising?.find(
      (rule) => rule.action.type === 'block',
    );
    expect(trackingRule).toBeDefined();
    expect(trackingAllowRule).toBeDefined();
    expect(advertisingRule).toBeDefined();
    expect(malvertisingRule).toBeDefined();

    adapter.dnr.emitRuleMatchedDebug({
      ruleId: trackingRule!.id,
      rulesetId: 'tracking',
      tabId: 1,
      url: 'https://track.test/pixel',
      requestType: 'image',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: advertisingRule!.id,
      rulesetId: 'advertising',
      tabId: 1,
      url: 'https://ads.test/banner.js',
      requestType: 'script',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: malvertisingRule!.id,
      rulesetId: 'malvertising',
      tabId: 1,
      url: 'https://mal.test/payload',
      requestType: 'script',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: YOUTUBE_NETWORK_RULE_IDS[0],
      rulesetId: 'advertising',
      tabId: 1,
      url: 'https://www.youtube.com/api/stats/ads',
      requestType: 'xmlhttprequest',
    });
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: trackingAllowRule!.id,
      rulesetId: 'tracking',
      tabId: 1,
      url: 'https://example.com/track/collect.js',
      requestType: 'script',
    });
    adapter.openTab(2, 'https://other.example/', 'Other');
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: trackingRule!.id,
      rulesetId: 'tracking',
      tabId: 2,
      url: 'https://track.test/other',
    });
    adapter.setActiveTab(1);
    await new Promise((resolve) => setTimeout(resolve, 20));

    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.blockingActivity).toMatchObject({
      currentTabId: 1,
      currentTabNetworkBlocked: 4,
      sessionNetworkBlocked: 5,
      networkBlocked: 5,
      currentTabTrackersBlocked: 1,
      sessionTrackersBlocked: 2,
      currentTabMalvertisingMatches: 1,
      sessionMalvertisingMatches: 1,
      currentTabYoutubeNetworkBlocked: 1,
      feedbackAvailable: true,
      implemented: true,
    });
    const blockedEvents = state.events.filter((event) => event.code === 'REQUEST_BLOCKED');
    expect(
      blockedEvents.some(
        (event) =>
          event.ruleId === trackingRule!.id &&
          event.rulesetId === 'tracking' &&
          event.category === 'tracking' &&
          event.sourceList === 'OmniShield Demo Tracking List' &&
          event.site === 'example.com' &&
          event.reason === 'Matched static tracking rule' &&
          event.requestType === 'image',
      ),
    ).toBe(true);
    expect(
      blockedEvents.some(
        (event) =>
          event.ruleId === YOUTUBE_NETWORK_RULE_IDS[0] &&
          event.sourceList === 'OmniShield YouTube protection' &&
          event.reason === 'Matched YouTube ad-request rule',
      ),
    ).toBe(true);

    const lightweight = await expectOk(
      await service.handleRequest(
        { type: 'GET_STATE', includeEvents: false },
        TRUSTED_SENDER,
      ),
    );
    expect(lightweight.events).toEqual([]);
    expect(lightweight.blockingActivity.sessionNetworkBlocked).toBe(5);
  });

  it('stops recording diagnostics when local recording is off', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');
    await service.handleRequest(
      { type: 'SET_DIAGNOSTICS_ENABLED', enabled: false },
      TRUSTED_SENDER,
    );
    await service.handleRequest({ type: 'CLEAR_DIAGNOSTICS' }, TRUSTED_SENDER);
    await service.handleRequest({ type: 'SET_THEME', theme: 'light' }, TRUSTED_SENDER);
    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.settings.diagnosticsEnabled).toBe(false);
    expect(state.events).toEqual([]);

    const enabled = await expectOk(
      await service.handleRequest(
        { type: 'SET_DIAGNOSTICS_ENABLED', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    expect(enabled.settings.diagnosticsEnabled).toBe(true);
    expect(enabled.events.map((event) => event.code)).toContain('DIAGNOSTICS_SETTING_CHANGED');
  });

  it('attributes a YouTube player failure to the recent rule and disables only that rule', async () => {
    const { adapter, diagnostics, filterEngine, service } = createHarness();
    adapter.openTab(1, 'https://www.youtube.com/watch?v=test', 'YouTube');
    await filterEngine.initialize();
    const sender: MessageSenderInfo = {
      id: TEST_EXTENSION_ID,
      tabId: 1,
      url: 'https://www.youtube.com/watch?v=test',
      origin: 'https://www.youtube.com',
      frameId: 0,
    };
    adapter.dnr.emitRuleMatchedDebug({
      ruleId: YOUTUBE_NETWORK_RULE_IDS[0],
      rulesetId: 'advertising',
      tabId: 1,
      url: 'https://googleads.g.doubleclick.net/pagead/ads',
      requestType: 'script',
    });
    const issue = {
      code: 'media-error' as const,
      detail: 'Media error 4: MEDIA_ERR_SRC_NOT_SUPPORTED.',
      detectedAt: '2026-12-15T10:00:01.000Z',
    };
    const report = {
      isYoutubePage: true,
      hostname: 'www.youtube.com',
      url: 'https://www.youtube.com/watch?v=test',
      cosmeticElementsHidden: 1,
      hiddenSelectors: ['#player-ads'],
      advertisingCasesDetected: 1,
      advertisingCasesNotHandled: 0,
      detectedSelectors: ['#player-ads'],
      creatorSponsoredLabelsDetected: 0,
      playerErrors: 1,
      recoveryEvents: 0,
      player: {
        playerPresent: true,
        videoPresent: true,
        playerState: 2,
        adState: -1,
        paused: true,
        readyState: 1,
        currentTime: 0,
        duration: 0,
        fullscreen: false,
        errorCode: 4,
        errorMessage: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
        controlsPresent: true,
      },
      classification: {
        networkDelivered: null,
        cosmeticAdvertisingElements: 1,
        cosmeticPromotionalElements: 0,
        sponsoredLabels: 0,
        creatorSponsoredContent: 0,
        productPlacements: 0,
        promotionalContent: 0,
        removableAdvertising: 1,
        nonRemovablePromotional: 0,
      },
      health: {
        status: 'failed' as const,
        startupComplete: false,
        playbackStarted: false,
        issues: [issue],
        lastIssue: issue,
      },
      ruleAttribution: null,
      updatedAt: '2026-12-15T10:00:01.000Z',
    };
    const accepted = await service.handleContentMessage(
      { type: 'CONTENT_SCRIPT_YOUTUBE_REPORT', report },
      sender,
    );
    expect(accepted).toMatchObject({ ok: true, data: { accepted: true } });

    const audit = await diagnostics.list();
    const codes = audit.map((event) => event.code);
    expect(codes).toContain('YOUTUBE_PLAYER_ERROR');
    expect(codes).toContain('YOUTUBE_RULE_CAUSED_FAILURE');
    expect(codes).toContain('YOUTUBE_RULE_DISABLED');
    expect(codes).toContain('YOUTUBE_RECOVERY');
    const attributionEvent = audit.find((event) => event.code === 'YOUTUBE_RULE_CAUSED_FAILURE');
    expect(attributionEvent).toMatchObject({
      ruleId: YOUTUBE_NETWORK_RULE_IDS[0],
      rulesetId: 'advertising',
      sourceList: 'OmniShield YouTube protection',
      category: 'advertising',
      site: 'www.youtube.com',
    });

    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.youtube.page?.ruleAttribution).toMatchObject({
      ruleId: YOUTUBE_NETWORK_RULE_IDS[0],
      rulesetId: 'advertising',
      sourceList: 'OmniShield YouTube protection',
    });
    expect(state.youtube.page?.health.issues.map((entry) => entry.code)).toContain('media-error');
    expect(state.youtube.page?.recoveryEvents).toBe(1);
    expect(state.youtube.page?.classification.networkDelivered).toBe(1);
    expect(state.youtube.networkRequestsBlockedByYoutubeRules).toBe(1);

    expect(await filterEngine.getDisabledYoutubeRules()).toEqual([YOUTUBE_NETWORK_RULE_IDS[0]]);
    const exception = adapter.dnr.dynamicRules.find(
      (rule) =>
        rule.action.type === 'allow' &&
        rule.condition.urlFilter === '||googleads.g.doubleclick.net/pagead/',
    );
    expect(exception?.priority).toBe(1_000_001);
    expect(
      adapter.dnr.dynamicRules.some(
        (rule) =>
          rule.action.type === 'allow' &&
          (rule.condition.urlFilter ?? '').includes('instream/ad_status.js'),
      ),
    ).toBe(false);
    expect(adapter.dnr.enabledRulesets.has('tracking')).toBe(true);
    expect(adapter.dnr.enabledRulesets.has('advertising')).toBe(true);
    expect(adapter.dnr.enabledRulesets.has('malvertising')).toBe(true);
  });

  it('imports settings, toggles notifications, and resets filter configuration', async () => {
    const { service } = createHarness();
    await service.handleRequest({ type: 'SET_THEME', theme: 'light' }, TRUSTED_SENDER);
    const notificationsOff = await expectOk(
      await service.handleRequest(
        { type: 'SET_NOTIFICATIONS_ENABLED', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    expect(notificationsOff.settings.notificationsEnabled).toBe(false);
    const exported = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );

    await service.handleRequest(
      { type: 'SET_GLOBAL_PROTECTION', enabled: false },
      TRUSTED_SENDER,
    );
    await service.handleRequest(
      { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false },
      TRUSTED_SENDER,
    );
    await service.handleRequest(
      { type: 'SET_CUSTOM_RULES', text: '||custom.example.test^' },
      TRUSTED_SENDER,
    );
    const imported = await expectOk(
      await service.handleRequest(
        { type: 'IMPORT_SETTINGS', settings: exported.settings },
        TRUSTED_SENDER,
      ),
    );
    expect(imported.settings).toMatchObject({
      theme: 'light',
      notificationsEnabled: false,
      protectionEnabled: true,
    });
    expect(imported.filterEngine.categories.tracking).toBe(false);

    const reset = await expectOk(
      await service.handleRequest({ type: 'RESET_SETTINGS' }, TRUSTED_SENDER),
    );
    expect(reset.settings).toMatchObject({
      protectionEnabled: true,
      pausedSites: [],
      theme: 'system',
      onboardingComplete: false,
      notificationsEnabled: true,
      diagnosticsEnabled: true,
    });
    expect(reset.filterEngine.categories.tracking).toBe(true);
    expect(reset.filterEngine.customRules).toBe('');
    expect(reset.filterEngine.subscriptions.some((item) => !item.isBundled)).toBe(false);
  });
});
