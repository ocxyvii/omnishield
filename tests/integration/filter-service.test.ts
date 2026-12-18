import { describe, expect, it } from 'vitest';
import { DiagnosticLog } from '@omnishield/diagnostics';
import { FilterEngine, type FilterFetch } from '@omnishield/filtering';
import type { MessageSenderInfo } from '@omnishield/browser-adapters';
import { SettingsRepository } from '@omnishield/storage';
import { createBackgroundService, type RequestResponse } from '../../apps/extension/background/service';
import { FakeBrowserAdapter, TEST_EXTENSION_ID } from '../helpers/fake-adapter';

const TRUSTED_SENDER: MessageSenderInfo = {
  id: TEST_EXTENSION_ID,
  tabId: null,
  url: `chrome-extension://${TEST_EXTENSION_ID}/dashboard.html`,
  origin: `chrome-extension://${TEST_EXTENSION_ID}`,
};

const ALL_RULESETS = ['advertising', 'analytics', 'annoyances', 'malvertising', 'social', 'tracking'];

function createHarness(fetch?: FilterFetch) {
  const adapter = new FakeBrowserAdapter();
  const storage = adapter.storage;
  const settings = new SettingsRepository(storage);
  const now = () => new Date('2026-12-15T10:00:00.000Z');
  const diagnostics = new DiagnosticLog(storage, { now });
  const filterEngine = new FilterEngine({
    storage,
    dnr: adapter.dnr,
    now,
    ...(fetch ? { fetch } : {}),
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

describe('background service: filter engine requests', () => {
  it('initializes baseline static rulesets and exposes real engine data', async () => {
    const { adapter, service } = createHarness();
    adapter.openTab(1, 'https://example.com/');

    await service.handleStartup();
    const state = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(state.engineStatus).toMatchObject({
      networkFilteringImplemented: true,
      cosmeticFilteringImplemented: true,
      youtubeProtectionImplemented: true,
    });
    expect(state.capabilities.declarativeNetRequest).toBe(true);
    expect(state.filterEngine.stats).toMatchObject({
      activeRulesets: ALL_RULESETS,
      staticRuleCount: 24,
      dynamicRuleCount: 0,
      rulesCompiled: 24,
      lastDeploymentStatus: 'applied',
      installationFailures: 0,
    });
    expect(state.filterEngine.subscriptions).toHaveLength(6);
    expect(state.events.map((event) => event.code)).toContain('RULES_DEPLOYED');
    expect([...adapter.dnr.enabledRulesets].sort()).toEqual(ALL_RULESETS);
  });

  it('toggles categories, records events and reports deployment failures honestly', async () => {
    const { adapter, service } = createHarness();
    await service.handleStartup();

    const trackingOff = await expectOk(
      await service.handleRequest(
        { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    expect(trackingOff.filterEngine.categories.tracking).toBe(false);
    expect(trackingOff.filterEngine.stats.activeRulesets).toEqual(
      ALL_RULESETS.filter((id) => id !== 'tracking'),
    );
    expect(adapter.dnr.enabledRulesets.has('tracking')).toBe(false);
    expect(trackingOff.events.map((event) => event.code)).toContain('CATEGORY_TOGGLED');

    // A browser-level static ruleset update failure preserves the old rules.
    adapter.dnr.failNextUpdateEnabledRulesets = new Error('static quota reached');
    const failed = await service.handleRequest(
      { type: 'SET_CATEGORY_ENABLED', category: 'advertising', enabled: false },
      TRUSTED_SENDER,
    );
    expect(failed).toMatchObject({ ok: false, error: { code: 'DEPLOYMENT_FAILED' } });
    const afterFailure = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(afterFailure.filterEngine.categories.advertising).toBe(false);
    expect(afterFailure.filterEngine.stats).toMatchObject({
      lastDeploymentStatus: 'failed',
      installationFailures: 1,
    });
    expect(afterFailure.filterEngine.stats.activeRulesets).toContain('advertising');
    expect(adapter.dnr.enabledRulesets.has('advertising')).toBe(true);
    expect(afterFailure.events.map((event) => event.code)).toContain('RULE_INSTALLATION_FAILED');

    // Recovery re-applies the desired state.
    const recovered = await expectOk(
      await service.handleRequest(
        { type: 'SET_CATEGORY_ENABLED', category: 'advertising', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    expect(recovered.filterEngine.categories.advertising).toBe(true);
    expect(recovered.filterEngine.stats.installationFailures).toBe(1);
    expect(adapter.dnr.enabledRulesets.has('advertising')).toBe(true);
  });

  it('saves custom rules, rejects invalid submissions and preserves old dynamic rules on failure', async () => {
    const { adapter, service } = createHarness();
    await service.handleStartup();

    const saved = await expectOk(
      await service.handleRequest(
        {
          type: 'SET_CUSTOM_RULES',
          text: '/custom/service.js$script\n/unsupported.js$csp=script-src none',
        },
        TRUSTED_SENDER,
      ),
    );
    expect(saved.filterEngine.customRules).toContain('/custom/service.js$script');
    expect(saved.filterEngine.stats).toMatchObject({
      dynamicRuleCount: 1,
      rulesCompiled: 25,
      rulesRejected: 1,
      unsupportedRules: 1,
    });
    expect(adapter.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual([
      '/custom/service.js',
    ]);
    expect(saved.events.map((event) => event.code)).toContain('CUSTOM_RULES_UPDATED');

    const htmlRejected = await service.handleRequest(
      { type: 'SET_CUSTOM_RULES', text: '<html><body>not rules</body></html>' },
      TRUSTED_SENDER,
    );
    expect(htmlRejected).toMatchObject({ ok: false, error: { code: 'INVALID_SUBSCRIPTION' } });
    const afterRejected = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(afterRejected.filterEngine.customRules).toContain('/custom/service.js$script');
    expect(adapter.dnr.dynamicRules).toHaveLength(1);

    // Browser-level dynamic rule failure keeps old rules installed and increments the counter.
    adapter.dnr.failNextUpdateDynamicRules = new Error('dynamic rule quota reached');
    const deployFailed = await service.handleRequest(
      { type: 'SET_CUSTOM_RULES', text: '/custom/next.js$script' },
      TRUSTED_SENDER,
    );
    expect(deployFailed).toMatchObject({ ok: false, error: { code: 'DEPLOYMENT_FAILED' } });
    const afterDeployFailure = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(afterDeployFailure.filterEngine.stats).toMatchObject({
      installationFailures: 1,
      lastDeploymentStatus: 'failed',
      dynamicRuleCount: 1,
    });
    expect(adapter.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual([
      '/custom/service.js',
    ]);
    expect(afterDeployFailure.events.map((event) => event.code)).toContain(
      'RULE_INSTALLATION_FAILED',
    );

    const retried = await expectOk(
      await service.handleRequest(
        { type: 'SET_CUSTOM_RULES', text: '/custom/next.js$script' },
        TRUSTED_SENDER,
      ),
    );
    expect(retried.filterEngine.stats).toMatchObject({
      installationFailures: 1,
      lastDeploymentStatus: 'applied',
      dynamicRuleCount: 1,
    });
    expect(adapter.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual([
      '/custom/next.js',
    ]);

    const cleared = await expectOk(
      await service.handleRequest({ type: 'SET_CUSTOM_RULES', text: '' }, TRUSTED_SENDER),
    );
    expect(cleared.filterEngine.customRules).toBe('');
    expect(cleared.filterEngine.stats.dynamicRuleCount).toBe(0);
    expect(adapter.dnr.dynamicRules).toEqual([]);
  });

  it('imports, toggles, removes and rejects bundled list removals and refreshes', async () => {
    const { adapter, service } = createHarness();
    await service.handleStartup();

    const imported = await expectOk(
      await service.handleRequest(
        {
          type: 'IMPORT_SUBSCRIPTION_FILE',
          fileName: 'service-list.txt',
          text: '[Adblock Plus 2.0]\n! Title: Service Import\n! Licence: MIT\n/service/block.js$script\n',
          category: 'custom',
        },
        TRUSTED_SENDER,
      ),
    );
    expect(imported.filterEngine.subscriptions).toHaveLength(7);
    const importedRecord = imported.filterEngine.subscriptions.find(
      (item) => item.sourceType === 'file',
    );
    expect(importedRecord).toMatchObject({
      title: 'Service Import',
      fileName: 'service-list.txt',
      license: 'MIT',
      rulesCompiled: 1,
    });
    expect(imported.filterEngine.stats.dynamicRuleCount).toBe(1);
    expect(imported.events.map((event) => event.code)).toContain('SUBSCRIPTION_IMPORTED');

    const malformed = await service.handleRequest(
      {
        type: 'IMPORT_SUBSCRIPTION_FILE',
        fileName: 'broken.html',
        text: '<!doctype html><html><body>error</body></html>',
        category: 'custom',
      },
      TRUSTED_SENDER,
    );
    expect(malformed).toMatchObject({ ok: false, error: { code: 'INVALID_SUBSCRIPTION' } });
    const afterMalformed = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(afterMalformed.filterEngine.subscriptions).toHaveLength(7);
    expect(afterMalformed.filterEngine.stats.updateFailures).toBe(1);

    const removed = await expectOk(
      await service.handleRequest(
        { type: 'REMOVE_SUBSCRIPTION', id: importedRecord!.id },
        TRUSTED_SENDER,
      ),
    );
    expect(removed.filterEngine.subscriptions).toHaveLength(6);
    expect(removed.filterEngine.stats.dynamicRuleCount).toBe(0);
    expect(adapter.dnr.dynamicRules).toEqual([]);
    expect(removed.events.map((event) => event.code)).toContain('SUBSCRIPTION_REMOVED');

    const bundledRefresh = await service.handleRequest(
      { type: 'REFRESH_SUBSCRIPTION', id: 'omnishield-social' },
      TRUSTED_SENDER,
    );
    expect(bundledRefresh).toMatchObject({ ok: false, error: { code: 'INVALID_SUBSCRIPTION' } });

    const bundledRemove = await service.handleRequest(
      { type: 'REMOVE_SUBSCRIPTION', id: 'omnishield-social' },
      TRUSTED_SENDER,
    );
    expect(bundledRemove).toMatchObject({ ok: false, error: { code: 'INVALID_SUBSCRIPTION' } });

    const disabled = await expectOk(
      await service.handleRequest(
        { type: 'SET_SUBSCRIPTION_ENABLED', id: 'omnishield-social', enabled: false },
        TRUSTED_SENDER,
      ),
    );
    expect(disabled.filterEngine.stats.activeRulesets).not.toContain('social');
    expect(adapter.dnr.enabledRulesets.has('social')).toBe(false);
    expect(
      disabled.filterEngine.subscriptions.find((item) => item.id === 'omnishield-social'),
    ).toMatchObject({ enabled: false, rulesCompiled: 0 });

    const enabled = await expectOk(
      await service.handleRequest(
        { type: 'SET_SUBSCRIPTION_ENABLED', id: 'omnishield-social', enabled: true },
        TRUSTED_SENDER,
      ),
    );
    expect(enabled.filterEngine.stats.activeRulesets).toContain('social');
    expect(adapter.dnr.enabledRulesets.has('social')).toBe(true);
  });

  it('adds URL subscriptions through the engine and rejects duplicate URLs', async () => {
    let failNextFetch = false;
    const fetch: FilterFetch = async () => {
      if (failNextFetch) {
        throw new Error('offline');
      }
      return {
        ok: true,
        status: 200,
        headers: {
          get: (name) => (name.toLowerCase() === 'etag' ? '"service-v1"' : null),
        },
        text: async () =>
          '[Adblock Plus 2.0]\n! Title: Service URL List\n! Licence: CC0-1.0\n/service-url/rule.js$script\n',
      };
    };
    const { adapter, service } = createHarness(fetch);
    await service.handleStartup();

    const added = await expectOk(
      await service.handleRequest(
        {
          type: 'ADD_SUBSCRIPTION_URL',
          url: 'https://lists.example.test/service.txt',
          category: 'analytics',
        },
        TRUSTED_SENDER,
      ),
    );
    const urlRecord = added.filterEngine.subscriptions.find((item) => item.sourceType === 'url');
    expect(urlRecord).toMatchObject({
      title: 'Service URL List',
      sourceUrl: 'https://lists.example.test/service.txt',
      license: 'CC0-1.0',
      rulesCompiled: 1,
    });
    expect(added.filterEngine.stats.dynamicRuleCount).toBe(1);
    expect(adapter.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual([
      '/service-url/rule.js',
    ]);
    expect(added.events.map((event) => event.code)).toContain('SUBSCRIPTION_ADDED');

    const duplicate = await service.handleRequest(
      {
        type: 'ADD_SUBSCRIPTION_URL',
        url: 'https://lists.example.test/service.txt',
        category: 'analytics',
      },
      TRUSTED_SENDER,
    );
    expect(duplicate).toMatchObject({ ok: false, error: { code: 'INVALID_SUBSCRIPTION' } });

    failNextFetch = true;
    const refreshFailed = await service.handleRequest(
      { type: 'REFRESH_SUBSCRIPTION', id: urlRecord!.id },
      TRUSTED_SENDER,
    );
    expect(refreshFailed).toMatchObject({ ok: false, error: { code: 'SUBSCRIPTION_FAILED' } });
    const afterFailure = await expectOk(
      await service.handleRequest({ type: 'GET_STATE' }, TRUSTED_SENDER),
    );
    expect(afterFailure.filterEngine.stats).toMatchObject({
      updateFailures: 1,
      dynamicRuleCount: 1,
      lastDeploymentStatus: 'applied',
    });
    expect(afterFailure.filterEngine.subscriptions.find((item) => item.id === urlRecord!.id)).toMatchObject({
      status: 'update-failed',
    });
    expect(adapter.dnr.dynamicRules).toHaveLength(1);
  });
});
