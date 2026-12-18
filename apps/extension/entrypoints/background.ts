import { createBrowserAdapter } from '@omnishield/browser-adapters';
import { DiagnosticLog } from '@omnishield/diagnostics';
import { FilterEngine } from '@omnishield/filtering';
import { isContentScriptMessageCandidate } from '@omnishield/shared';
import { SettingsRepository } from '@omnishield/storage';
import { ThreatManager } from '@omnishield/threat-intelligence';
import { createBackgroundService } from '../background/service';

declare const __OMNISHIELD_BUILD_TARGET__: string;

export default defineBackground(() => {
  const adapter = createBrowserAdapter({
    target: typeof __OMNISHIELD_BUILD_TARGET__ === 'string' ? __OMNISHIELD_BUILD_TARGET__ : '',
  });
  const settings = new SettingsRepository(adapter.storage);
  const diagnostics = new DiagnosticLog(adapter.storage);
  const threatManager = new ThreatManager({
    storage: adapter.storage,
    fetch: (url, init) => fetch(url, init),
  });
  const filterEngine = new FilterEngine({
    storage: adapter.storage,
    dnr: adapter.dnr,
    isOnline: () =>
      typeof navigator === 'undefined' || navigator.onLine !== false,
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
      const current = await settings.load().catch(() => null);
      if (current && !current.diagnosticsEnabled) {
        return;
      }
      await diagnostics.record(event).catch(() => undefined);
    },
  });
  const service = createBackgroundService({
    adapter,
    settings,
    diagnostics,
    filterEngine,
    threatManager,
  });

  adapter.runtime.onMessage((message, sender, sendResponse) => {
    const task = isContentScriptMessageCandidate(message)
      ? service.handleContentMessage(message, sender)
      : service.handleRequest(message, sender);

    task
      .then((response) => {
        sendResponse(response);
      })
      .catch(() => {
        sendResponse({
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'OmniShield could not complete the request.',
          },
        });
      });
    return true;
  });

  adapter.runtime.onInstalled((details) => {
    void service.handleInstalled(details.reason);
  });

  adapter.runtime.onStartup(() => {
    void service.handleStartup();
  });

  adapter.tabs.onActivated((tabId) => {
    void service.refreshBadge(tabId);
  });

  adapter.tabs.onUpdated((tabId, change) => {
    if (change.url) {
      void service.pushCosmeticConfigToTab(tabId);
    }
    if (change.url || change.status === 'complete') {
      void service.refreshBadge(tabId);
    }
  });

  // Wake-ups without an onStartup event still reconcile installed rules.
  void filterEngine
    .initialize()
    .then(() => filterEngine.runScheduledUpdates())
    .catch((error: unknown) => {
      console.error('OmniShield filter deployment failed during startup.', error);
    });
  if (adapter.alarms) {
    const alarms = adapter.alarms;
    // Create the periodic alarm only when it is missing. Recreating an existing
    // alarm on every worker wake would reset its schedule and could delay updates.
    void (async () => {
      try {
        const existing = await alarms.get('omnishield-filter-update');
        if (!existing) {
          await alarms.create('omnishield-filter-update', { periodInMinutes: 5 });
        }
      } catch {
        // Alarm failure must not stop blocking or startup work.
      }
    })();
    alarms.onAlarm((name) => {
      if (name !== 'omnishield-filter-update') {
        return;
      }
      void filterEngine
        .runScheduledUpdates()
        .then(() => service.refreshActiveBadge())
        .catch((error: unknown) => {
          console.error('OmniShield scheduled filter update failed.', error);
        });
    });
  }
  void service.refreshActiveBadge().catch((error: unknown) => {
    console.error('OmniShield could not refresh the active badge.', error);
  });
});
