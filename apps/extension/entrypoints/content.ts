import {
  CONTENT_SCRIPT_VERSION,
  isBackgroundResponse,
  isContentScriptPingMessage,
  isCosmeticConfig,
  isCosmeticConfigUpdateMessage,
  type BackgroundResponse,
  type ContentScriptPong,
  type CosmeticConfig,
  type CosmeticPageReport,
  type YoutubePageReport,
} from '@omnishield/shared';
import { getExtensionApi, sendRuntimeMessage } from '@omnishield/browser-adapters';
import { CosmeticDomRuntime } from '@omnishield/filtering/dom-runtime';
import {
  YoutubePlayerMonitor,
  detectYoutubeAdvertising,
  isYoutubePageUrl,
  isYoutubePlayerPageUrl,
} from '@omnishield/youtube-protection';

type ContentReply = BackgroundResponse<{
  accepted: true;
  cosmeticConfig?: CosmeticConfig | null;
}>;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  runAt: 'document_idle',
  main() {
    let latestCosmeticReport: CosmeticPageReport | null = null;
    let latestYoutubeReport: YoutubePageReport | null = null;
    let currentHref = location.href;
    let reportTimer: ReturnType<typeof setTimeout> | null = null;
    let youtubeTimer: ReturnType<typeof setTimeout> | null = null;
    let temporaryExceptionTimer: ReturnType<typeof setTimeout> | null = null;
    let navigationInFlight = false;
    let navigationQueued = false;
    let youtubePageErrorCount = 0;
    let youtubeRecoveryCount = 0;

    const isTopFrame = (() => {
      try {
        return window.top === window;
      } catch {
        return false;
      }
    })();

    const runtime = new CosmeticDomRuntime({
      onReport(report) {
        latestCosmeticReport = report;
        if (isTopFrame) {
          scheduleCosmeticReport();
        }
      },
      onNavigation() {
        void handleNavigationChange();
      },
    });

    const youtubeMonitor = new YoutubePlayerMonitor({
      document,
      pollIntervalMs: 1000,
      expectPlayer: () => isYoutubePlayerPageUrl(location.href),
      onUpdate() {
        scheduleYoutubeReport();
      },
      onError() {
        scheduleYoutubeReport();
      },
      onHealthIssue() {
        scheduleYoutubeReport();
      },
    });

    function scheduleCosmeticReport(): void {
      if (reportTimer !== null) {
        return;
      }
      reportTimer = setTimeout(() => {
        reportTimer = null;
        if (latestCosmeticReport) {
          void sendRuntimeMessage({
            type: 'CONTENT_SCRIPT_COSMETIC_REPORT',
            report: latestCosmeticReport,
          }).catch(() => undefined);
        }
      }, 40);
    }

    function buildYoutubeReport(): YoutubePageReport | null {
      if (!isYoutubePageUrl(location.href)) {
        return null;
      }
      const detection = detectYoutubeAdvertising(document);
      const cosmetic = latestCosmeticReport;
      const youtubeAppliedRules =
        cosmetic?.appliedRules.filter((rule) =>
          rule.sources.some((source) => source.listId === 'youtube-protection'),
        ) ?? [];
      const hiddenSelectors = youtubeAppliedRules
        .filter((rule) => rule.hiddenCount > 0)
        .map((rule) => rule.selector);
      const cosmeticElementsHidden = youtubeAppliedRules.reduce(
        (total, rule) => total + rule.hiddenCount,
        0,
      );
      const player = youtubeMonitor.getSnapshot();
      const observedErrors = youtubeMonitor.getObservedErrors();
      if (observedErrors > youtubePageErrorCount) {
        youtubePageErrorCount = observedErrors;
      }
      return {
        isYoutubePage: true,
        hostname: location.hostname.toLowerCase().replace(/\.+$/, ''),
        url: location.href,
        cosmeticElementsHidden,
        hiddenSelectors,
        advertisingCasesDetected: detection.advertisingCasesDetected,
        advertisingCasesNotHandled: detection.advertisingCasesNotHandled,
        detectedSelectors: detection.detectedSelectors,
        creatorSponsoredLabelsDetected: detection.creatorSponsoredLabelsDetected,
        playerErrors: youtubePageErrorCount,
        recoveryEvents: youtubeRecoveryCount,
        player,
        classification: detection.classification,
        health: youtubeMonitor.getHealth(),
        ruleAttribution: null,
        updatedAt: new Date().toISOString(),
      };
    }

    function scheduleYoutubeReport(): void {
      if (!isTopFrame || !isYoutubePageUrl(location.href) || youtubeTimer !== null) {
        return;
      }
      youtubeTimer = setTimeout(() => {
        youtubeTimer = null;
        const report = buildYoutubeReport();
        if (report) {
          latestYoutubeReport = report;
          void sendRuntimeMessage({
            type: 'CONTENT_SCRIPT_YOUTUBE_REPORT',
            report,
          }).catch(() => undefined);
        }
      }, 120);
    }

    function clearTemporaryTimer(): void {
      if (temporaryExceptionTimer !== null) {
        clearTimeout(temporaryExceptionTimer);
        temporaryExceptionTimer = null;
      }
    }

    function applyConfig(config: CosmeticConfig | null, force = false): void {
      if (!config) {
        runtime.applyConfig(
          {
            revision: 'empty',
            hostname: location.hostname.toLowerCase().replace(/\.+$/, ''),
            enabled: false,
            pauseReason: null,
            temporaryExceptionExpiresAt: null,
            rules: [],
            disabledRuleKeys: [],
          },
          { force: false },
        );
        return;
      }
      const pageHostname = location.hostname.toLowerCase().replace(/\.+$/, '');
      if (config.hostname !== pageHostname) {
        return;
      }
      runtime.applyConfig(config, { force });
      clearTemporaryTimer();
      if (config.temporaryExceptionExpiresAt) {
        const delay = Date.parse(config.temporaryExceptionExpiresAt) - Date.now();
        if (Number.isFinite(delay) && delay > 0 && delay < 2_147_000_000) {
          temporaryExceptionTimer = setTimeout(() => {
            temporaryExceptionTimer = null;
            void requestFreshConfig(false);
          }, delay + 150);
        }
      }
      if (isTopFrame && isYoutubePageUrl(location.href)) {
        youtubeMonitor.start();
        scheduleYoutubeReport();
      } else {
        youtubeMonitor.stop();
      }
    }

    async function requestFreshConfig(resetRuntime: boolean): Promise<void> {
      try {
        const response = (await sendRuntimeMessage({
          type: 'CONTENT_SCRIPT_READY',
          version: CONTENT_SCRIPT_VERSION,
        })) as unknown;
        if (!isBackgroundResponse(response)) {
          return;
        }
        const reply = response as ContentReply;
        if (!reply.ok) {
          return;
        }
        const config = reply.data.cosmeticConfig;
        if (!config || !isCosmeticConfig(config)) {
          return;
        }
        if (resetRuntime) {
          runtime.reset();
          latestCosmeticReport = null;
        }
        currentHref = location.href;
        applyConfig(config, resetRuntime);
      } catch {
        // The background worker may be starting. The next page event retries.
      }
    }

    async function handleNavigationChange(): Promise<void> {
      if (navigationInFlight) {
        navigationQueued = true;
        return;
      }
      navigationInFlight = true;
      try {
        const previousHref = currentHref;
        currentHref = location.href;
        youtubeMonitor.noteNavigation(previousHref, currentHref);
        youtubeMonitor.resetHealth();
        youtubeMonitor.stop();
        youtubePageErrorCount = 0;
        youtubeRecoveryCount = 0;
        latestYoutubeReport = null;
        await requestFreshConfig(true);
        if (isTopFrame && isYoutubePageUrl(location.href)) {
          youtubeMonitor.start();
          scheduleYoutubeReport();
        }
      } finally {
        navigationInFlight = false;
        if (navigationQueued) {
          navigationQueued = false;
          void handleNavigationChange();
        }
      }
    }

    function checkLocationFallback(): void {
      if (location.href !== currentHref && !navigationInFlight) {
        void handleNavigationChange();
      }
    }

    window.addEventListener('popstate', () => void handleNavigationChange());
    window.addEventListener('hashchange', () => void handleNavigationChange());
    window.addEventListener('pagehide', () => {
      clearTemporaryTimer();
      if (reportTimer !== null) {
        clearTimeout(reportTimer);
      }
      if (youtubeTimer !== null) {
        clearTimeout(youtubeTimer);
      }
      youtubeMonitor.stop();
      runtime.destroy();
    });
    const locationTimer = setInterval(checkLocationFallback, 1500);
    window.addEventListener('unload', () => clearInterval(locationTimer));

    const runtimeApi = getExtensionApi().runtime as {
      id: string;
      onMessage: {
        addListener: (
          listener: (
            message: unknown,
            sender: unknown,
            sendResponse: (response: unknown) => void,
          ) => void,
        ) => void;
      };
    };
    runtimeApi.onMessage.addListener((message, sender, sendResponse) => {
      if ((sender as { id?: unknown } | null | undefined)?.id !== runtimeApi.id) {
        return undefined;
      }
      if (isContentScriptPingMessage(message)) {
        const pong: ContentScriptPong = {
          ok: true,
          data: {
            version: CONTENT_SCRIPT_VERSION,
            url: location.href,
            ...(isTopFrame && latestCosmeticReport
              ? { cosmeticReport: latestCosmeticReport }
              : {}),
            ...(isTopFrame && latestYoutubeReport ? { youtubeReport: latestYoutubeReport } : {}),
          },
        };
        sendResponse(pong);
        return undefined;
      }
      if (isCosmeticConfigUpdateMessage(message)) {
        if (message.config.hostname === location.hostname.toLowerCase().replace(/\.+$/, '')) {
          currentHref = location.href;
          applyConfig(message.config);
        }
        sendResponse({ ok: true });
        return undefined;
      }
      if (
        typeof message === 'object' &&
        message !== null &&
        (message as { type?: unknown }).type === 'YOUTUBE_RECOVERY'
      ) {
        const result = youtubeMonitor.recoverPlayback();
        if (result.action !== 'none' || result.ok) {
          youtubeRecoveryCount += 1;
        }
        scheduleYoutubeReport();
        sendResponse({ ok: true, data: result });
        return undefined;
      }
      return undefined;
    });

    void (async () => {
      await requestFreshConfig(false);
      if (isTopFrame && isYoutubePageUrl(location.href)) {
        youtubeMonitor.start();
        scheduleYoutubeReport();
      }
      if (isTopFrame) {
        scheduleCosmeticReport();
      }
    })();
  },
});
