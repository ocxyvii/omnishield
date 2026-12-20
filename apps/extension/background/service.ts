import type { BrowserAdapter, MessageSenderInfo } from '@omnishield/browser-adapters';
import {
  classifyUrl,
  evaluateProtection,
  findActiveTemporaryCosmeticException,
  isHostPaused,
  normalizeHostname,
  toSettingsSnapshot,
  type UserSettings,
} from '@omnishield/core';
import type { DiagnosticLog } from '@omnishield/diagnostics';
import {
  EMPTY_BLOCKING_ACTIVITY,
  FILTERING_ENGINE_STATUS,
  FilteringDeploymentError,
  SubscriptionError,
  type FilterEngine,
} from '@omnishield/filtering';
import {
  isClientRequest,
  isContentScriptCosmeticReportMessage,
  isContentScriptPong,
  isContentScriptReadyMessage,
  isContentScriptYoutubeReportMessage,
  type BackgroundResponse,
  type CosmeticConfig,
  type CosmeticPageReport,
  type CosmeticPauseReason,
  type CosmeticSiteState,
  type DashboardState,
  type DiagnosticEvent,
  type DiagnosticInput,
  type ErrorCode,
  type ParameterRemovalRecord,
  type SiteState,
  type UnsupportedReason,
  type YoutubeDiagnosticsView,
  type YoutubePageReport,
} from '@omnishield/shared';
import { InvalidHostnameError, SettingsRepository, StorageError } from '@omnishield/storage';
import {
  FINGERPRINTING_PROTECTION_DOCUMENTATION,
  findTrackingParametersInUrl,
} from '@omnishield/privacy';
import { ThreatManager } from '@omnishield/threat-intelligence';
import {
  YOUTUBE_NETWORK_RULE_ID_SET,
  isYoutubePageUrl,
} from '@omnishield/youtube-protection';

export type RequestResponse = BackgroundResponse<DashboardState>;
export type ContentResponse = BackgroundResponse<{
  accepted: true;
  cosmeticConfig?: CosmeticConfig | null;
}>;

export interface BackgroundServiceDeps {
  adapter: BrowserAdapter;
  settings: SettingsRepository;
  diagnostics: DiagnosticLog;
  filterEngine: FilterEngine;
  /** Optional for tests; defaults to a local manager using the adapter storage. */
  threatManager?: ThreatManager;
}

export interface BackgroundService {
  handleRequest(message: unknown, sender: MessageSenderInfo): Promise<RequestResponse>;
  handleContentMessage(message: unknown, sender: MessageSenderInfo): Promise<ContentResponse>;
  handleInstalled(reason: string): Promise<void>;
  handleStartup(): Promise<void>;
  refreshBadge(tabId: number): Promise<void>;
  refreshActiveBadge(): Promise<void>;
  pushCosmeticConfigToTab(tabId: number): Promise<void>;
}

const CONTENT_PING_TIMEOUT_MS = 750;
const BADGE_ACTIVE_COLOR = '#7c5cff';
const BADGE_PAUSED_COLOR = '#64748b';

function failure<T>(code: ErrorCode, message: string): BackgroundResponse<T> {
  return { ok: false, error: { code, message } };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for the page script.'));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function emptySiteState(reason: UnsupportedReason): SiteState {
  return {
    tabId: null,
    url: null,
    hostname: null,
    title: null,
    supported: false,
    reason,
    status: 'unsupported',
    protected: false,
    sitePaused: false,
    contentScriptReady: false,
  };
}

export function createBackgroundService(deps: BackgroundServiceDeps): BackgroundService {
  const { adapter, settings, diagnostics, filterEngine } = deps;
  const threatManager = deps.threatManager ?? new ThreatManager({ storage: adapter.storage });
  const cosmeticReports = new Map<number, CosmeticPageReport>();
  const youtubeReports = new Map<number, YoutubePageReport>();
  const youtubeNetworkBlockedByTab = new Map<number, number>();
  let youtubeNetworkBlockedTotal = 0;
  const recentYoutubeRuleMatches = new Map<
    number,
    Array<{ ruleId: number; rulesetId: string; timestamp: number }>
  >();
  const networkBlockedByTab = new Map<number, number>();
  let networkBlockedSession = 0;
  const trackersBlockedByTab = new Map<number, number>();
  let trackersBlockedSession = 0;
  const malvertisingByTab = new Map<number, number>();
  let malvertisingSession = 0;
  const threatFeedByTab = new Map<number, number>();
  let threatFeedSession = 0;
  const parameterRemovalsByTab = new Map<number, number>();
  let parameterRemovalsSession = 0;
  const recentParameterRemovals: ParameterRemovalRecord[] = [];
  const recentMatchDiagnostics = new Map<string, number>();

  function incrementTabCounter(map: Map<number, number>, tabId: number | null): void {
    if (tabId !== null) {
      map.set(tabId, (map.get(tabId) ?? 0) + 1);
    }
  }

  async function recordMatchDiagnostic(
    info: {
      ruleId: number;
      rulesetId: string;
      tabId: number | null;
      requestType?: string;
      url: string;
    },
    description: ReturnType<FilterEngine['describeRuleMatch']>,
  ): Promise<void> {
    if (!description) {
      return;
    }
    const now = Date.now();
    const key = `${info.tabId ?? 'none'}:${info.ruleId}`;
    if (now - (recentMatchDiagnostics.get(key) ?? 0) < 1000) {
      return;
    }
    recentMatchDiagnostics.set(key, now);
    if (recentMatchDiagnostics.size > 500) {
      recentMatchDiagnostics.clear();
    }
    let site: string | undefined;
    if (info.tabId !== null) {
      try {
        const tab = await adapter.tabs.getTab(info.tabId);
        const classification = classifyUrl(tab?.url ?? null);
        if (classification.supported && classification.hostname) {
          site = classification.hostname;
        }
      } catch {
        // The tab may have closed before the diagnostic was recorded.
      }
    }
    if (description.privacyKind === 'tracking-parameter') {
      if (!site) {
        try {
          site = new URL(info.url).hostname.toLowerCase().replace(/\.+$/, '');
        } catch {
          // Keep the unknown-host fallback for malformed feedback URLs.
        }
      }
      const curated = new Set(description.removedParameters ?? []);
      const removedList = findTrackingParametersInUrl(info.url).filter((key) =>
        curated.has(key),
      );
      recentParameterRemovals.unshift({
        hostname: site ?? 'unknown',
        removedParameters: removedList,
        timestamp: new Date(now).toISOString(),
      });
      if (recentParameterRemovals.length > 20) {
        recentParameterRemovals.length = 20;
      }
      await safeRecord({
        level: 'info',
        code: 'TRACKING_PARAMETERS_REMOVED',
        message:
          removedList.length > 0
            ? `Removed tracking parameters: ${removedList.join(', ')}.`
            : 'Removed curated tracking parameters from a page address.',
        ruleId: info.ruleId,
        rulesetId: info.rulesetId,
        category: 'tracking',
        ...(description.sourceList ? { sourceList: description.sourceList } : {}),
        ...(site ? { site } : {}),
        reason: description.reason,
        ...(removedList.length > 0 ? { removedParams: removedList } : {}),
      });
      return;
    }
    const isThreatFeed = description.privacyKind === 'malicious-domain';
    await safeRecord({
      level: 'info',
      code: isThreatFeed ? 'MALICIOUS_REQUEST_BLOCKED' : 'REQUEST_BLOCKED',
      message: isThreatFeed
        ? `Blocked known malicious infrastructure from the threat feed with rule ${info.ruleId}. This is not a judgement about the website itself.`
        : `Blocked a ${description.category ?? 'network'} request with rule ${info.ruleId}.`,
      ruleId: info.ruleId,
      rulesetId: info.rulesetId,
      ...(description.category ? { category: description.category } : {}),
      ...(description.sourceList ? { sourceList: description.sourceList } : {}),
      ...(site ? { site } : {}),
      reason: description.reason,
      ...(info.requestType ? { requestType: info.requestType } : {}),
    });
  }

  if (typeof adapter.dnr.onRuleMatchedDebug === 'function') {
    adapter.dnr.onRuleMatchedDebug((info) => {
      const description = filterEngine.describeRuleMatch(info.ruleId, info.rulesetId);
      // Allow rules also emit debug matches. Count only blocking or redirect rules
      // whose metadata is available; never invent a category for unknown rules.
      if (
        !description ||
        (description.actionType !== 'block' && description.actionType !== 'redirect')
      ) {
        return;
      }
      if (description.privacyKind === 'tracking-parameter') {
        parameterRemovalsSession += 1;
        incrementTabCounter(parameterRemovalsByTab, info.tabId);
        void recordMatchDiagnostic(info, description);
        return;
      }
      networkBlockedSession += 1;
      incrementTabCounter(networkBlockedByTab, info.tabId);
      if (YOUTUBE_NETWORK_RULE_ID_SET.has(info.ruleId)) {
        youtubeNetworkBlockedTotal += 1;
        incrementTabCounter(youtubeNetworkBlockedByTab, info.tabId);
        if (typeof info.tabId === 'number') {
          const recent = recentYoutubeRuleMatches.get(info.tabId) ?? [];
          recent.push({ ruleId: info.ruleId, rulesetId: info.rulesetId, timestamp: Date.now() });
          recentYoutubeRuleMatches.set(info.tabId, recent.slice(-20));
        }
      }
      if (description.category === 'tracking') {
        trackersBlockedSession += 1;
        incrementTabCounter(trackersBlockedByTab, info.tabId);
      }
      if (description.privacyKind === 'malicious-domain') {
        threatFeedSession += 1;
        incrementTabCounter(threatFeedByTab, info.tabId);
      } else if (description.category === 'malvertising') {
        malvertisingSession += 1;
        incrementTabCounter(malvertisingByTab, info.tabId);
      }
      void recordMatchDiagnostic(info, description);
    });
  }

  async function safeRecord(input: DiagnosticInput): Promise<void> {
    try {
      const current = await settings.load();
      if (!current.diagnosticsEnabled) {
        return;
      }
      await diagnostics.record(input);
    } catch {
      // Diagnostics must never break the primary protection flow.
    }
  }

  function youtubeHealthEventCode(code: string): string {
    switch (code) {
      case 'player-initialization-failure':
        return 'YOUTUBE_PLAYER_INIT_FAILURE';
      case 'playback-startup-failure':
        return 'YOUTUBE_PLAYBACK_STARTUP_FAILURE';
      case 'media-error':
        return 'YOUTUBE_PLAYER_ERROR';
      case 'missing-controls':
        return 'YOUTUBE_CONTROLS_MISSING';
      case 'broken-spa-navigation':
        return 'YOUTUBE_SPA_NAVIGATION_FAILURE';
      case 'unexpected-interruption':
        return 'YOUTUBE_PLAYBACK_INTERRUPTION';
      case 'rule-caused-failure':
        return 'YOUTUBE_RULE_CAUSED_FAILURE';
      default:
        return 'YOUTUBE_PLAYER_HEALTH_ISSUE';
    }
  }

  async function storeYoutubeReport(tabId: number, report: YoutubePageReport): Promise<void> {
    const previous = youtubeReports.get(tabId);
    const merged: YoutubePageReport = {
      ...report,
      classification: { ...report.classification, networkDelivered: null },
      recoveryEvents: Math.max(report.recoveryEvents, previous?.recoveryEvents ?? 0),
      ruleAttribution:
        report.ruleAttribution ??
        (previous && previous.url === report.url ? previous.ruleAttribution : null),
    };
    const previousIssueKeys = new Set(
      (previous?.health?.issues ?? []).map((issue) => `${issue.code}:${issue.detail}`),
    );
    const newIssues = (report.health?.issues ?? []).filter(
      (issue) => !previousIssueKeys.has(`${issue.code}:${issue.detail}`),
    );
    for (const issue of newIssues) {
      await safeRecord({
        level: issue.code === 'media-error' ? 'warn' : 'info',
        code: youtubeHealthEventCode(issue.code),
        message: `YouTube player health issue: ${issue.code}. ${issue.detail}`,
        site: report.hostname,
      });
    }
    const ruleRelated = newIssues.some((issue) =>
      ['media-error', 'playback-startup-failure', 'unexpected-interruption', 'rule-caused-failure'].includes(
        issue.code,
      ),
    );
    if (ruleRelated && !merged.ruleAttribution) {
      const cutoff = Date.now() - 15_000;
      const match = [...(recentYoutubeRuleMatches.get(tabId) ?? [])]
        .reverse()
        .find((entry) => entry.timestamp >= cutoff);
      if (match) {
        const description = filterEngine.describeRuleMatch(match.ruleId, match.rulesetId);
        const attribution = {
          ruleId: match.ruleId,
          rulesetId: match.rulesetId,
          sourceList: description?.sourceList ?? null,
          reason:
            description?.reason ??
            'A recent YouTube protection rule match occurred before the player health issue.',
        };
        merged.ruleAttribution = attribution;
        await safeRecord({
          level: 'warn',
          code: 'YOUTUBE_RULE_CAUSED_FAILURE',
          message: `YouTube player health issue followed a match of rule ${match.ruleId}.`,
          ruleId: match.ruleId,
          rulesetId: match.rulesetId,
          ...(description?.sourceList ? { sourceList: description.sourceList } : {}),
          category: 'advertising',
          site: report.hostname,
          reason: attribution.reason,
        });
        try {
          const disabled = await filterEngine.disableYoutubeRule(match.ruleId);
          if (disabled) {
            merged.recoveryEvents = Math.max(
              merged.recoveryEvents + 1,
              (previous?.recoveryEvents ?? 0) + 1,
            );
            await safeRecord({
              level: 'info',
              code: 'YOUTUBE_RULE_DISABLED',
              message: `Disabled YouTube protection rule ${match.ruleId} after a player health issue. Other protection rules remain active.`,
              ruleId: match.ruleId,
              rulesetId: match.rulesetId,
              ...(description?.sourceList ? { sourceList: description.sourceList } : {}),
              category: 'advertising',
              site: report.hostname,
              reason: 'Narrow YouTube rule disabled automatically to protect playback.',
            });
          }
        } catch {
          // A failed exception deployment must not break report handling.
        }
      }
    }
    if (merged.recoveryEvents > (previous?.recoveryEvents ?? 0)) {
      await safeRecord({
        level: 'info',
        code: 'YOUTUBE_RECOVERY',
        message: 'YouTube player recovery was recorded.',
        site: report.hostname,
      });
    }
    youtubeReports.set(tabId, merged);
  }

  async function pingContentScript(
    tabId: number,
    expectedUrl: string | null,
  ): Promise<{
    ready: boolean;
    cosmeticReport: CosmeticPageReport | null;
    youtubeReport: YoutubePageReport | null;
  }> {
    try {
      const response = await withTimeout(
        adapter.tabs.sendMessageToTab(tabId, { type: 'CONTENT_SCRIPT_PING' }),
        CONTENT_PING_TIMEOUT_MS,
      );
      if (!isContentScriptPong(response)) {
        return { ready: false, cosmeticReport: null, youtubeReport: null };
      }
      const samePage = expectedUrl === null || response.data.url === expectedUrl;
      const cosmeticReport =
        samePage && response.data.cosmeticReport ? response.data.cosmeticReport : null;
      const youtubeReport =
        samePage && response.data.youtubeReport ? response.data.youtubeReport : null;
      if (cosmeticReport) {
        cosmeticReports.set(tabId, cosmeticReport);
      }
      if (youtubeReport) {
        await storeYoutubeReport(tabId, youtubeReport);
      }
      return { ready: true, cosmeticReport, youtubeReport };
    } catch {
      return { ready: false, cosmeticReport: null, youtubeReport: null };
    }
  }

  async function getActiveSite(settingsValue: UserSettings): Promise<SiteState> {
    let tab;
    try {
      tab = await adapter.tabs.queryActiveTab();
    } catch {
      return emptySiteState('tab-unavailable');
    }
    if (!tab) {
      return emptySiteState('no-active-tab');
    }

    const decision = evaluateProtection(
      tab.url,
      settingsValue.protectionEnabled,
      settingsValue.pausedSites,
    );
    const classification = decision.classification;

    if (!classification.supported || !classification.hostname) {
      return {
        tabId: tab.id,
        url: tab.url,
        hostname: null,
        title: tab.title,
        supported: false,
        reason: classification.reason ?? 'invalid-url',
        status: 'unsupported',
        protected: false,
        sitePaused: false,
        contentScriptReady: false,
      };
    }

    const ping = await pingContentScript(tab.id, classification.url);
    return {
      tabId: tab.id,
      url: classification.url,
      hostname: classification.hostname,
      title: tab.title,
      supported: true,
      reason: null,
      status: decision.status,
      protected: decision.protected,
      sitePaused: decision.sitePaused,
      contentScriptReady: ping.ready,
    };
  }

  function buildCosmeticSiteState(
    settingsValue: UserSettings,
    site: SiteState,
    now: Date,
  ): CosmeticSiteState {
    const hostname = site.supported ? site.hostname : null;
    const available = Boolean(hostname);
    const activeTemporary =
      hostname !== null
        ? findActiveTemporaryCosmeticException(
            hostname,
            settingsValue.temporaryCosmeticExceptions,
            now,
          )
        : null;
    const siteDisabled =
      hostname !== null && isHostPaused(hostname, settingsValue.cosmeticDisabledSites);
    let pauseReason: CosmeticPauseReason = null;
    if (available && hostname) {
      if (!settingsValue.protectionEnabled) {
        pauseReason = 'global-protection-off';
      } else if (site.sitePaused || isHostPaused(hostname, settingsValue.pausedSites)) {
        pauseReason = 'site-paused';
      } else if (siteDisabled) {
        pauseReason = 'cosmetic-site-paused';
      } else if (activeTemporary) {
        pauseReason = 'temporary-exception';
      }
    }
    const disabledRuleKeys =
      hostname !== null
        ? [
            ...new Set(
              settingsValue.disabledCosmeticRules
                .filter((entry) => isHostPaused(hostname, [entry.hostname]))
                .map((entry) => entry.ruleKey),
            ),
          ].sort()
        : [];
    const report =
      site.tabId !== null && hostname !== null && site.url !== null
        ? cosmeticReports.get(site.tabId) ?? null
        : null;
    const currentReport =
      report && report.hostname === hostname && report.url === site.url ? report : null;
    return {
      available,
      enabled: available && pauseReason === null,
      pauseReason,
      siteDisabled,
      temporaryExceptionExpiresAt: activeTemporary?.expiresAt ?? null,
      disabledRuleKeys,
      report: currentReport,
    };
  }

  function buildYoutubeDiagnostics(site: SiteState): YoutubeDiagnosticsView {
    const isYoutube = site.supported && isYoutubePageUrl(site.url);
    const report =
      site.tabId !== null && site.url !== null ? youtubeReports.get(site.tabId) ?? null : null;
    const currentReport =
      report && report.url === site.url && report.hostname === site.hostname ? report : null;
    const capabilities = adapter.getCapabilities();
    const feedbackAvailable =
      capabilities.dnrFeedback && typeof adapter.dnr.onRuleMatchedDebug === 'function';
    const networkCount =
      site.tabId !== null
        ? youtubeNetworkBlockedByTab.get(site.tabId) ?? 0
        : youtubeNetworkBlockedTotal;
    const page = currentReport
      ? {
          ...currentReport,
          classification: {
            ...currentReport.classification,
            networkDelivered: feedbackAvailable ? networkCount : null,
          },
        }
      : null;
    return {
      active: isYoutube,
      page: isYoutube ? page : null,
      networkRequestsBlockedByYoutubeRules: networkCount,
      testCasesPassed: 0,
      testCasesFailed: 0,
    };
  }

  function buildBlockingActivity(site: SiteState): DashboardState['blockingActivity'] {
    const capabilities = adapter.getCapabilities();
    const feedbackAvailable =
      capabilities.dnrFeedback && typeof adapter.dnr.onRuleMatchedDebug === 'function';
    const tabId = site.tabId;
    const report = tabId !== null ? cosmeticReports.get(tabId) ?? null : null;
    const currentReport =
      report && site.url !== null && report.url === site.url && report.hostname === site.hostname
        ? report
        : null;
    const currentTabNetworkBlocked =
      feedbackAvailable && tabId !== null ? networkBlockedByTab.get(tabId) ?? 0 : null;
    const sessionNetworkBlocked = feedbackAvailable ? networkBlockedSession : null;
    const currentTabCosmeticHidden = currentReport ? currentReport.hiddenCount : null;
    return {
      ...EMPTY_BLOCKING_ACTIVITY,
      networkBlocked: sessionNetworkBlocked ?? 0,
      cosmeticHidden: currentTabCosmeticHidden ?? 0,
      implemented: feedbackAvailable,
      scope: 'session',
      note: feedbackAvailable
        ? 'Network counts come from declarativeNetRequest debug feedback. Current-tab and session counts reset when the extension worker restarts.'
        : 'This browser does not expose declarativeNetRequest rule-match feedback. Network counts are unavailable.',
      feedbackAvailable,
      currentTabId: tabId,
      currentTabNetworkBlocked,
      sessionNetworkBlocked,
      currentTabTrackersBlocked:
        feedbackAvailable && tabId !== null ? trackersBlockedByTab.get(tabId) ?? 0 : null,
      sessionTrackersBlocked: feedbackAvailable ? trackersBlockedSession : null,
      currentTabMalvertisingMatches:
        feedbackAvailable && tabId !== null ? malvertisingByTab.get(tabId) ?? 0 : null,
      sessionMalvertisingMatches: feedbackAvailable ? malvertisingSession : null,
      currentTabCosmeticHidden,
      currentTabYoutubeNetworkBlocked:
        feedbackAvailable && tabId !== null ? youtubeNetworkBlockedByTab.get(tabId) ?? 0 : null,
      currentTabThreatFeedMatches:
        feedbackAvailable && tabId !== null ? threatFeedByTab.get(tabId) ?? 0 : null,
      sessionThreatFeedMatches: feedbackAvailable ? threatFeedSession : null,
      currentTabParameterRemovals:
        feedbackAvailable && tabId !== null ? parameterRemovalsByTab.get(tabId) ?? 0 : null,
      sessionParameterRemovals: feedbackAvailable ? parameterRemovalsSession : null,
    };
  }

  async function buildState(includeEvents = true): Promise<DashboardState> {
    const settingsValue = await settings.load();
    const [events, activeSite, filterEngineState, updates, feeds, reports, excludedDomains, activeDomains] =
      await Promise.all([
        includeEvents
          ? diagnostics.list().catch((): DiagnosticEvent[] => [])
          : Promise.resolve([] as DiagnosticEvent[]),
        getActiveSite(settingsValue),
        filterEngine.getState(),
        filterEngine.getUpdateCentreState(),
        threatManager.getFeeds(),
        threatManager.getReports(),
        threatManager.getExcludedDomains(),
        threatManager.getActiveDomains(),
      ]);
    const now = new Date();
    const privacyCounts = filterEngine.getPrivacyRuleCounts();
    return {
      settings: toSettingsSnapshot(settingsValue),
      activeSite,
      blockingActivity: buildBlockingActivity(activeSite),
      engineStatus: { ...FILTERING_ENGINE_STATUS },
      events,
      capabilities: adapter.getCapabilities(),
      filterEngine: filterEngineState,
      updates,
      cosmetic: buildCosmeticSiteState(settingsValue, activeSite, now),
      youtube: buildYoutubeDiagnostics(activeSite),
      privacy: {
        safeParameterRemovalEnabled: settingsValue.safeParameterRemovalEnabled,
        maliciousDomainProtectionEnabled: settingsValue.maliciousDomainProtectionEnabled,
        trackingProtectionEnabled:
          settingsValue.protectionEnabled && filterEngineState.categories.tracking,
        parameterExceptionSites: [...settingsValue.parameterExceptionSites],
        trackerRuleCount: privacyCounts.trackerRuleCount,
        fingerprintingRuleCount: privacyCounts.fingerprintingRuleCount,
        parameterRuleCount: privacyCounts.parameterRuleCount,
        maliciousDomainRuleCount: privacyCounts.maliciousDomainRuleCount,
        parameterRemovals: {
          sessionCount: parameterRemovalsSession,
          currentTabCount:
            activeSite.tabId !== null ? parameterRemovalsByTab.get(activeSite.tabId) ?? 0 : null,
          recent: recentParameterRemovals.map((entry) => ({
            ...entry,
            removedParameters: [...entry.removedParameters],
          })),
        },
        fingerprinting: {
          approach: FINGERPRINTING_PROTECTION_DOCUMENTATION.approach,
          protects: [...FINGERPRINTING_PROTECTION_DOCUMENTATION.protects],
          doesNotProtect: [...FINGERPRINTING_PROTECTION_DOCUMENTATION.doesNotProtect],
          avoidedTechniques: [...FINGERPRINTING_PROTECTION_DOCUMENTATION.avoidedTechniques],
        },
      },
      threatIntelligence: {
        feeds: feeds.map((feed) => ({ ...feed })),
        reports: reports.map((report) => ({ ...report })),
        excludedDomains: [...excludedDomains],
        activeDomainCount: activeDomains.length,
      },
    };
  }

  async function resolveCosmeticConfigForUrl(
    rawUrl: string | null,
    settingsValue: UserSettings,
  ): Promise<CosmeticConfig | null> {
    const classification = classifyUrl(rawUrl);
    if (!classification.supported || !classification.hostname) {
      return null;
    }
    const config = await filterEngine.getCosmeticConfig({
      hostname: classification.hostname,
      protectionEnabled: settingsValue.protectionEnabled,
      pausedSites: settingsValue.pausedSites,
      cosmeticDisabledSites: settingsValue.cosmeticDisabledSites,
      temporaryCosmeticExceptions: settingsValue.temporaryCosmeticExceptions,
      disabledCosmeticRules: settingsValue.disabledCosmeticRules,
      now: new Date(),
    });
    return {
      revision: config.revision,
      hostname: config.hostname,
      enabled: config.enabled,
      pauseReason: config.pauseReason,
      temporaryExceptionExpiresAt: config.temporaryExceptionExpiresAt,
      rules: config.rules,
      disabledRuleKeys: config.disabledRuleKeys,
    };
  }

  async function pushCosmeticConfigToTab(tabId: number): Promise<void> {
    try {
      const tab = await adapter.tabs.getTab(tabId);
      if (!tab || !tab.url) {
        return;
      }
      const classification = classifyUrl(tab.url);
      if (!classification.supported) {
        return;
      }
      const settingsValue = await settings.load();
      const config = await resolveCosmeticConfigForUrl(tab.url, settingsValue);
      if (!config) {
        return;
      }
      await adapter.tabs
        .sendMessageToTab(tabId, { type: 'COSMETIC_CONFIG_UPDATE', config })
        .catch(() => undefined);
    } catch {
      // Closed tabs and unavailable permission scopes are not errors here.
    }
  }

  async function broadcastCosmeticConfig(): Promise<void> {
    try {
      const tabs = await adapter.tabs.queryAllTabs();
      await Promise.all(
        tabs
          .filter((tab) => tab.url !== null && classifyUrl(tab.url).supported)
          .map((tab) => pushCosmeticConfigToTab(tab.id)),
      );
    } catch {
      // Configuration broadcasts must not fail a saved user action.
    }
  }

  async function refreshBadge(tabId: number): Promise<void> {
    try {
      const [tab, settingsValue] = await Promise.all([
        adapter.tabs.getTab(tabId),
        settings.load(),
      ]);
      if (!tab) {
        return;
      }
      const decision = evaluateProtection(
        tab.url,
        settingsValue.protectionEnabled,
        settingsValue.pausedSites,
      );

      if (decision.status === 'protected') {
        await adapter.action.setBadge(tabId, 'ON', BADGE_ACTIVE_COLOR);
      } else if (decision.status === 'unsupported') {
        await adapter.action.clearBadge(tabId);
      } else {
        await adapter.action.setBadge(tabId, 'OFF', BADGE_PAUSED_COLOR);
      }
    } catch {
      // A closed tab or unavailable storage must not crash the service worker.
    }
  }

  async function refreshActiveBadge(): Promise<void> {
    try {
      const tab = await adapter.tabs.queryActiveTab();
      if (tab) {
        await refreshBadge(tab.id);
      }
    } catch {
      // Ignore badge refresh failures.
    }
  }

  async function failureFor(error: unknown): Promise<RequestResponse> {
    if (error instanceof StorageError) {
      await safeRecord({
        level: 'error',
        code: 'STORAGE_FAILURE',
        message: 'A local storage read or write failed.',
      });
      return failure('STORAGE_FAILURE', error.message);
    }
    if (error instanceof InvalidHostnameError) {
      return failure('INVALID_HOSTNAME', error.message);
    }
    if (error instanceof SubscriptionError) {
      await safeRecord({
        level: 'warn',
        code: error.code === 'INVALID_SUBSCRIPTION' ? 'SUBSCRIPTION_REJECTED' : 'SUBSCRIPTION_FAILED',
        message: error.message,
      });
      return failure(error.code, error.message);
    }
    if (error instanceof FilteringDeploymentError) {
      await safeRecord({
        level: 'error',
        code: 'RULE_INSTALLATION_FAILED',
        message: error.message,
      });
      return failure('DEPLOYMENT_FAILED', error.message);
    }
    await safeRecord({
      level: 'error',
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred while handling a request.',
    });
    return failure('INTERNAL_ERROR', 'OmniShield could not complete the request.');
  }

  async function applyMutation(options: {
    run: () => Promise<unknown>;
    event: DiagnosticInput;
    updateBadge?: boolean;
    updateCosmetic?: boolean;
  }): Promise<RequestResponse> {
    try {
      await options.run();
      await safeRecord(options.event);
      if (options.updateCosmetic !== false) {
        await broadcastCosmeticConfig();
      }
      if (options.updateBadge !== false) {
        await refreshActiveBadge();
      }
      return { ok: true, data: await buildState() };
    } catch (error) {
      return failureFor(error);
    }
  }

  async function rejectWithDiagnostic(
    code: ErrorCode,
    message: string,
    diagnosticMessage: string,
  ): Promise<RequestResponse> {
    await safeRecord({ level: 'warn', code: 'MESSAGE_REJECTED', message: diagnosticMessage });
    return failure(code, message);
  }

  function isExtensionPageSender(sender: MessageSenderInfo): boolean {
    if (!sender.url) {
      return false;
    }
    try {
      const protocol = new URL(sender.url).protocol;
      return (
        protocol === 'chrome-extension:' ||
        protocol === 'moz-extension:' ||
        protocol === 'safari-web-extension:'
      );
    } catch {
      return false;
    }
  }

  async function handleRequest(
    message: unknown,
    sender: MessageSenderInfo,
  ): Promise<RequestResponse> {
    if (sender.id !== adapter.extensionId || !isExtensionPageSender(sender)) {
      return rejectWithDiagnostic(
        'INVALID_SENDER',
        'The request did not come from an OmniShield page.',
        'Rejected a request from an unknown or content-script sender.',
      );
    }

    if (!isClientRequest(message)) {
      return rejectWithDiagnostic(
        'INVALID_MESSAGE',
        'The request is not a valid OmniShield command.',
        'Rejected a message that did not match the OmniShield protocol.',
      );
    }

    if (message.type === 'GET_STATE') {
      try {
        return { ok: true, data: await buildState(message.includeEvents !== false) };
      } catch (error) {
        return failureFor(error);
      }
    }

    switch (message.type) {
      case 'SET_GLOBAL_PROTECTION':
        return applyMutation({
          run: async () => {
            await settings.setProtectionEnabled(message.enabled);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'PROTECTION_CHANGED',
            message: message.enabled
              ? 'Global protection turned on.'
              : 'Global protection turned off.',
          },
        });

      case 'SET_SITE_PAUSED': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid website address.',
          );
        }
        return applyMutation({
          run: async () => {
            await settings.setSitePaused(hostname, message.paused);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'SITE_PROTECTION_CHANGED',
            message: message.paused
              ? `Protection paused on ${hostname}.`
              : `Protection resumed on ${hostname}.`,
          },
        });
      }

      case 'ADD_ALLOWLIST_ENTRY': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid allowlist entry.',
          );
        }
        return applyMutation({
          run: async () => {
            await settings.addAllowlistEntry(hostname);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'ALLOWLIST_CHANGED',
            message: `Added ${hostname} to the allowlist.`,
          },
        });
      }

      case 'REMOVE_ALLOWLIST_ENTRY': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid allowlist removal.',
          );
        }
        return applyMutation({
          run: async () => {
            await settings.removeAllowlistEntry(hostname);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'ALLOWLIST_CHANGED',
            message: `Removed ${hostname} from the allowlist.`,
          },
        });
      }

      case 'COMPLETE_ONBOARDING':
        return applyMutation({
          run: () => settings.completeOnboarding(),
          event: {
            level: 'info',
            code: 'ONBOARDING_COMPLETED',
            message: 'First-run onboarding completed.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_THEME':
        return applyMutation({
          run: () => settings.setTheme(message.theme),
          event: {
            level: 'info',
            code: 'THEME_CHANGED',
            message: `Theme set to ${message.theme}.`,
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_NOTIFICATIONS_ENABLED':
        return applyMutation({
          run: () => settings.setNotificationsEnabled(message.enabled),
          event: {
            level: 'info',
            code: 'NOTIFICATIONS_CHANGED',
            message: message.enabled
              ? 'In-extension confirmation messages turned on.'
              : 'In-extension confirmation messages turned off.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_DIAGNOSTICS_ENABLED':
        return applyMutation({
          run: () => settings.setDiagnosticsEnabled(message.enabled),
          event: {
            level: 'info',
            code: 'DIAGNOSTICS_SETTING_CHANGED',
            message: message.enabled
              ? 'Local diagnostic recording turned on.'
              : 'Local diagnostic recording turned off.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_SAFE_PARAMETER_REMOVAL_ENABLED':
        return applyMutation({
          run: async () => {
            await settings.setSafeParameterRemovalEnabled(message.enabled);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'PRIVACY_SETTING_CHANGED',
            message: message.enabled
              ? 'Safe tracking-parameter removal turned on.'
              : 'Safe tracking-parameter removal turned off.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED':
        return applyMutation({
          run: async () => {
            await settings.setMaliciousDomainProtectionEnabled(message.enabled);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'PRIVACY_SETTING_CHANGED',
            message: message.enabled
              ? 'Malicious-domain threat-feed protection turned on.'
              : 'Malicious-domain threat-feed protection turned off.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_PARAMETER_SITE_EXCEPTION': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid tracking-parameter exception entry.',
          );
        }
        return applyMutation({
          run: async () => {
            await settings.setParameterSiteException(hostname, message.excepted);
            await filterEngine.synchronize();
          },
          event: {
            level: 'info',
            code: 'PRIVACY_SETTING_CHANGED',
            message: message.excepted
              ? `Tracking-parameter removal paused on ${hostname}.`
              : `Tracking-parameter removal resumed on ${hostname}.`,
          },
          updateBadge: false,
          updateCosmetic: false,
        });
      }

      case 'UPDATE_THREAT_FEED': {
        const result = await threatManager.updateFromUrl(message.sourceId);
        if (!result.ok) {
          await safeRecord({
            level: 'warn',
            code: 'THREAT_FEED_UPDATE_FAILED',
            message: `Threat feed update failed: ${result.reason}`,
          });
          return failure('THREAT_UPDATE_FAILED', result.reason);
        }
        return applyMutation({
          run: () => filterEngine.synchronize(),
          event: {
            level: 'info',
            code: 'THREAT_FEED_UPDATED',
            message: `Threat feed updated to ${result.domainCount} domains (${result.version}).`,
          },
          updateBadge: false,
          updateCosmetic: false,
        });
      }

      case 'REPORT_FALSE_POSITIVE': {
        const report = await threatManager.addFalsePositiveReport({
          domain: message.domain,
          ...(message.note !== undefined ? { note: message.note } : {}),
          ...(message.allowDomain !== undefined ? { allowDomain: message.allowDomain } : {}),
        });
        if (!report) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid domain name, such as example.com.',
            'Rejected an invalid false-positive domain.',
          );
        }
        if (report.allowDomain) {
          return applyMutation({
            run: () => filterEngine.synchronize(),
            event: {
              level: 'info',
              code: 'FALSE_POSITIVE_REPORTED',
              message: `Saved a local false-positive report for ${report.domain} and allowed it in threat-feed rules.`,
              site: report.domain,
            },
            updateBadge: false,
            updateCosmetic: false,
          });
        }
        return applyMutation({
          run: () => Promise.resolve(),
          event: {
            level: 'info',
            code: 'FALSE_POSITIVE_REPORTED',
            message: `Saved a local false-positive report for ${report.domain}. No data left this device.`,
            site: report.domain,
          },
          updateBadge: false,
          updateCosmetic: false,
        });
      }

      case 'SET_ONBOARDING_COMPLETE':
        return applyMutation({
          run: () => settings.setOnboardingComplete(message.complete),
          event: {
            level: 'info',
            code: message.complete ? 'ONBOARDING_COMPLETED' : 'ONBOARDING_RESET',
            message: message.complete
              ? 'First-run onboarding completed.'
              : 'First-run onboarding was restarted.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'IMPORT_SETTINGS':
        return applyMutation({
          run: () => settings.importSettings(message.settings),
          event: {
            level: 'info',
            code: 'SETTINGS_IMPORTED',
            message: 'Settings were imported from a local file.',
          },
        });

      case 'RESET_SETTINGS':
        return applyMutation({
          run: async () => {
            await settings.resetToDefaults();
            await threatManager.resetFeedsToBundled();
            await filterEngine.resetToDefaults();
          },
          event: {
            level: 'info',
            code: 'SETTINGS_RESET',
            message: 'All settings and filter configuration were reset to defaults.',
          },
        });

      case 'CLEAR_DIAGNOSTICS':
        try {
          await diagnostics.clear();
          await safeRecord({
            level: 'info',
            code: 'DIAGNOSTICS_CLEARED',
            message: 'Diagnostic log cleared.',
          });
          return { ok: true, data: await buildState() };
        } catch (error) {
          return failureFor(error);
        }

      case 'ADD_SUBSCRIPTION_URL':
        return applyMutation({
          run: () => filterEngine.addSubscriptionUrl(message.url, message.category),
          event: {
            level: 'info',
            code: 'SUBSCRIPTION_ADDED',
            message: 'Added a filter list from a URL.',
          },
          updateBadge: false,
        });

      case 'IMPORT_SUBSCRIPTION_FILE':
        return applyMutation({
          run: () =>
            filterEngine.importSubscriptionFile(message.fileName, message.text, message.category),
          event: {
            level: 'info',
            code: 'SUBSCRIPTION_IMPORTED',
            message: `Imported filter list file ${message.fileName}.`,
          },
          updateBadge: false,
        });

      case 'REMOVE_SUBSCRIPTION':
        return applyMutation({
          run: () => filterEngine.removeSubscription(message.id),
          event: {
            level: 'info',
            code: 'SUBSCRIPTION_REMOVED',
            message: 'Removed a filter list.',
          },
          updateBadge: false,
        });

      case 'SET_SUBSCRIPTION_ENABLED':
        return applyMutation({
          run: () => filterEngine.setSubscriptionEnabled(message.id, message.enabled),
          event: {
            level: 'info',
            code: 'SUBSCRIPTION_TOGGLED',
            message: message.enabled ? 'Enabled a filter list.' : 'Disabled a filter list.',
          },
          updateBadge: false,
        });

      case 'REFRESH_SUBSCRIPTION':
        return applyMutation({
          run: () => filterEngine.refreshSubscription(message.id),
          event: {
            level: 'info',
            code: 'SUBSCRIPTION_UPDATED',
            message: 'Refreshed a URL filter list.',
          },
          updateBadge: false,
        });

      case 'RUN_FILTER_UPDATES':
        return applyMutation({
          run: () => filterEngine.runFilterUpdates('manual'),
          event: {
            level: 'info',
            code: 'FILTER_UPDATE_CHECK',
            message: 'Manual filter update check completed.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      case 'SET_CATEGORY_ENABLED':
        return applyMutation({
          run: () => filterEngine.setCategoryEnabled(message.category, message.enabled),
          event: {
            level: 'info',
            code: 'CATEGORY_TOGGLED',
            message: `Filter category ${message.category} turned ${message.enabled ? 'on' : 'off'}.`,
          },
          updateBadge: false,
        });

      case 'SET_CUSTOM_RULES':
        return applyMutation({
          run: () => filterEngine.setCustomRules(message.text),
          event: {
            level: 'info',
            code: 'CUSTOM_RULES_UPDATED',
            message: 'Custom filter rules updated.',
          },
          updateBadge: false,
        });

      case 'SET_COSMETIC_SITE_PAUSED': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid cosmetic site setting.',
          );
        }
        return applyMutation({
          run: () => settings.setCosmeticSitePaused(hostname, message.paused),
          event: {
            level: 'info',
            code: 'COSMETIC_SITE_CHANGED',
            message: message.paused
              ? `Cosmetic filtering paused on ${hostname}.`
              : `Cosmetic filtering resumed on ${hostname}.`,
          },
        });
      }

      case 'SET_TEMPORARY_COSMETIC_EXCEPTION': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid temporary cosmetic exception.',
          );
        }
        return applyMutation({
          run: () => settings.setTemporaryCosmeticException(hostname, message.minutes),
          event: {
            level: 'info',
            code: 'TEMPORARY_COSMETIC_EXCEPTION',
            message: `Temporary cosmetic exception set on ${hostname} for ${message.minutes} minutes.`,
          },
        });
      }

      case 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid temporary cosmetic exception removal.',
          );
        }
        return applyMutation({
          run: () => settings.clearTemporaryCosmeticException(hostname),
          event: {
            level: 'info',
            code: 'TEMPORARY_COSMETIC_EXCEPTION_CLEARED',
            message: `Temporary cosmetic exception cleared on ${hostname}.`,
          },
        });
      }

      case 'SET_COSMETIC_RULE_DISABLED': {
        const hostname = normalizeHostname(message.hostname);
        if (!hostname) {
          return rejectWithDiagnostic(
            'INVALID_HOSTNAME',
            'Enter a valid website address, such as example.com.',
            'Rejected an invalid cosmetic rule site.',
          );
        }
        return applyMutation({
          run: () =>
            settings.setCosmeticRuleDisabled(hostname, message.ruleKey, message.disabled),
          event: {
            level: 'info',
            code: 'COSMETIC_RULE_CHANGED',
            message: message.disabled
              ? `Disabled a cosmetic rule on ${hostname}.`
              : `Re-enabled a cosmetic rule on ${hostname}.`,
          },
        });
      }

      case 'YOUTUBE_RECOVER':
        return applyMutation({
          run: async () => {
            const tab = await adapter.tabs.queryActiveTab();
            if (!tab || !isYoutubePageUrl(tab.url)) {
              return;
            }
            await adapter.tabs.sendMessageToTab(tab.id, { type: 'YOUTUBE_RECOVERY' });
          },
          event: {
            level: 'info',
            code: 'YOUTUBE_RECOVERY',
            message: 'Requested a safe YouTube player recovery.',
          },
          updateBadge: false,
          updateCosmetic: false,
        });

      default: {
        const exhaustive: never = message;
        return failure('INVALID_MESSAGE', `Unsupported request: ${String(exhaustive)}`);
      }
    }
  }

  async function handleContentMessage(
    message: unknown,
    sender: MessageSenderInfo,
  ): Promise<ContentResponse> {
    const senderUrlSupported = sender.url !== null && classifyUrl(sender.url).supported;
    if (
      sender.id !== adapter.extensionId ||
      sender.tabId === null ||
      !senderUrlSupported
    ) {
      await safeRecord({
        level: 'warn',
        code: 'MESSAGE_REJECTED',
        message: 'Rejected a page-script message from an invalid sender.',
      });
      return failure('INVALID_SENDER', 'The page-script message sender is not trusted.');
    }

    if (isContentScriptReadyMessage(message)) {
      const settingsValue = await settings.load();
      const config = await resolveCosmeticConfigForUrl(sender.url, settingsValue);
      return { ok: true, data: { accepted: true, cosmeticConfig: config } };
    }

    if (isContentScriptCosmeticReportMessage(message)) {
      const isMainFrame =
        sender.frameId === null || sender.frameId === undefined || sender.frameId === 0;
      if (isMainFrame && message.report.hostname === classifyUrl(sender.url).hostname) {
        cosmeticReports.set(sender.tabId, message.report);
      }
      return { ok: true, data: { accepted: true } };
    }

    if (isContentScriptYoutubeReportMessage(message)) {
      const isMainFrame =
        sender.frameId === null || sender.frameId === undefined || sender.frameId === 0;
      if (isMainFrame && message.report.hostname === classifyUrl(sender.url).hostname) {
        await storeYoutubeReport(sender.tabId, message.report);
      }
      return { ok: true, data: { accepted: true } };
    }

    await safeRecord({
      level: 'warn',
      code: 'MESSAGE_REJECTED',
      message: 'Rejected a page-script message that did not match the protocol.',
    });
    return failure('INVALID_MESSAGE', 'The page-script message is not valid.');
  }

  async function handleInstalled(reason: string): Promise<void> {
    const isInstall = reason === 'install';
    await safeRecord({
      level: 'info',
      code: isInstall ? 'EXTENSION_INSTALLED' : 'EXTENSION_UPDATED',
      message: isInstall
        ? 'OmniShield was installed.'
        : `OmniShield extension event: ${reason}.`,
    });

    await filterEngine.initialize();

    if (isInstall) {
      try {
        await adapter.runtime.openPage('onboarding.html');
      } catch {
        await safeRecord({
          level: 'error',
          code: 'ONBOARDING_OPEN_FAILED',
          message: 'Could not open the onboarding page automatically.',
        });
      }
    }
    await refreshActiveBadge();
  }

  async function handleStartup(): Promise<void> {
    await filterEngine.initialize();
    await filterEngine.runScheduledUpdates().catch(() => undefined);
    await refreshActiveBadge();
  }

  return {
    handleRequest,
    handleContentMessage,
    handleInstalled,
    handleStartup,
    refreshBadge,
    refreshActiveBadge,
    pushCosmeticConfigToTab,
  };
}
