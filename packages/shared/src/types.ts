export type ThemePreference = 'system' | 'dark' | 'light';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'dark', 'light'];

export const RULE_CATEGORIES = [
  'advertising',
  'tracking',
  'analytics',
  'malvertising',
  'annoyances',
  'social',
  'custom',
] as const;

export type RuleCategory = (typeof RULE_CATEGORIES)[number];

export const RULE_CATEGORY_LABELS: Record<RuleCategory, string> = {
  advertising: 'Ads',
  tracking: 'Trackers',
  analytics: 'Analytics',
  malvertising: 'Malicious advertising infrastructure',
  annoyances: 'Annoyances',
  social: 'Social widgets',
  custom: 'Custom filters',
};

export const RULE_CATEGORY_DESCRIPTIONS: Record<RuleCategory, string> = {
  advertising: 'Blocks ad serving and promotional content.',
  tracking: 'Blocks cross-site tracking and tracking pixels. Trackers are not labelled as malware.',
  analytics: 'Blocks analytics collection endpoints.',
  malvertising:
    'Blocks known malicious advertising infrastructure. This is distinct from ordinary tracking.',
  annoyances: 'Blocks intrusive overlays, notices and other page annoyances.',
  social: 'Blocks embedded social widgets and buttons.',
  custom: 'Rules imported by the user or entered as custom rules.',
};

export type ProtectionStatus = 'protected' | 'paused-global' | 'paused-site' | 'unsupported';

export type UnsupportedReason =
  | 'invalid-url'
  | 'unsupported-scheme'
  | 'restricted-host'
  | 'no-active-tab'
  | 'tab-unavailable';

export interface TemporaryCosmeticException {
  hostname: string;
  expiresAt: string;
}

export interface DisabledCosmeticRule {
  hostname: string;
  ruleKey: string;
}

export interface SettingsSnapshot {
  schemaVersion: number;
  protectionEnabled: boolean;
  pausedSites: string[];
  /** Sites where only cosmetic (page-level) filtering is turned off. */
  cosmeticDisabledSites: string[];
  /** Short-lived exceptions for cosmetic filtering only. */
  temporaryCosmeticExceptions: TemporaryCosmeticException[];
  /** Problematic cosmetic rules disabled by the user, per site. */
  disabledCosmeticRules: DisabledCosmeticRule[];
  theme: ThemePreference;
  onboardingComplete: boolean;
  /** Show short in-extension confirmation messages after actions. */
  notificationsEnabled: boolean;
  /** Record new local diagnostic events. Existing events stay until cleared. */
  diagnosticsEnabled: boolean;
  /** Remove curated tracking parameters from main-frame GET URLs. */
  safeParameterRemovalEnabled: boolean;
  /** Block domains from the validated malicious-domain threat feed. */
  maliciousDomainProtectionEnabled: boolean;
  /** Sites where tracking-parameter removal is skipped without pausing other protection. */
  parameterExceptionSites: string[];
}

export interface SiteState {
  tabId: number | null;
  url: string | null;
  hostname: string | null;
  title: string | null;
  supported: boolean;
  reason: UnsupportedReason | null;
  status: ProtectionStatus;
  protected: boolean;
  sitePaused: boolean;
  contentScriptReady: boolean;
}

export interface EngineStatus {
  stage: string;
  networkFilteringImplemented: boolean;
  cosmeticFilteringImplemented: boolean;
  youtubeProtectionImplemented: boolean;
  summary: string;
}

export type BlockingActivity = {
  /** Session total when DNR feedback is available; otherwise 0 with implemented false. */
  networkBlocked: number;
  /** Current-tab cosmetic hidden count when a page report exists; otherwise 0. */
  cosmeticHidden: number;
  implemented: boolean;
  scope: 'session';
  note: string;
  /** True when the browser exposes declarativeNetRequest rule-match feedback. */
  feedbackAvailable: boolean;
  currentTabId: number | null;
  currentTabNetworkBlocked: number | null;
  sessionNetworkBlocked: number | null;
  currentTabTrackersBlocked: number | null;
  sessionTrackersBlocked: number | null;
  currentTabMalvertisingMatches: number | null;
  sessionMalvertisingMatches: number | null;
  currentTabCosmeticHidden: number | null;
  currentTabYoutubeNetworkBlocked: number | null;
  currentTabThreatFeedMatches: number | null;
  sessionThreatFeedMatches: number | null;
  currentTabParameterRemovals: number | null;
  sessionParameterRemovals: number | null;
};

export type DiagnosticLevel = 'info' | 'warn' | 'error';

export interface DiagnosticEvent {
  id: string;
  timestamp: string;
  level: DiagnosticLevel;
  code: string;
  message: string;
  /** Optional metadata from browser rule-match feedback or a page report. */
  ruleId?: number;
  rulesetId?: string;
  category?: RuleCategory;
  sourceList?: string;
  site?: string;
  reason?: string;
  requestType?: string;
  /** Names of curated tracking parameters removed from a main-frame URL. Never a full URL. */
  removedParams?: string[];
}

export interface DiagnosticInput {
  level: DiagnosticLevel;
  code: string;
  message: string;
  ruleId?: number;
  rulesetId?: string;
  category?: RuleCategory;
  sourceList?: string;
  site?: string;
  reason?: string;
  requestType?: string;
  removedParams?: string[];
}

export type BrowserTarget =
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'brave'
  | 'opera'
  | 'vivaldi'
  | 'unknown';

export interface BrowserNetworkCapabilities {
  staticRulesets: boolean;
  dynamicRules: boolean;
  sessionRules: boolean;
  regexRules: boolean;
  /** DNR redirect URL transform support, used for safe tracking-parameter removal. */
  redirectTransform: boolean;
  /** Development-only rule-match debug feedback. */
  debugFeedback: boolean;
  maxStaticRules: number | null;
  maxDynamicRules: number | null;
  maxSessionRules: number | null;
  maxRegexRules: number | null;
  maxEnabledStaticRulesets: number | null;
}

export interface BrowserCapabilities {
  browser: BrowserTarget;
  browserLabel: string;
  engine: 'chromium' | 'gecko' | 'unknown';
  manifestVersion: number;
  storage: boolean;
  storageArea: 'local';
  storageBehavior: string;
  tabs: boolean;
  actionBadge: boolean;
  declarativeNetRequest: boolean;
  networkFiltering: BrowserNetworkCapabilities;
  dnrFeedback: boolean;
  contentScripts: {
    allFrames: boolean;
    runAtDocumentIdle: boolean;
    hostAccessNote: string;
  };
  permissions: {
    hostPermissions: boolean;
    optionalHostPermissions: boolean;
    permissionsRequest: boolean;
    note: string;
  };
  updateBehavior: {
    staticData: string;
    filterLists: string;
    threatFeeds: string;
  };
  /** Features that are missing or limited in this browser. Show these in the UI. */
  unsupportedFeatures: string[];
  notes: string[];
}

export type SubscriptionSourceType = 'bundled' | 'url' | 'file' | 'custom';
export type SubscriptionStatus = 'ok' | 'update-failed';

export interface SubscriptionSummary {
  id: string;
  title: string;
  category: RuleCategory;
  sourceType: SubscriptionSourceType;
  sourceUrl: string | null;
  fileName: string | null;
  license: string;
  version: string | null;
  updatedAt: string;
  enabled: boolean;
  isBundled: boolean;
  status: SubscriptionStatus;
  lastError: string | null;
  lastAttemptAt: string | null;
  rulesLoaded: number;
  rulesParsed: number;
  rulesCompiled: number;
  rulesRejected: number;
  unsupportedRules: number;
}

export type DeploymentStatus = 'not-run' | 'unchanged' | 'applied' | 'failed' | 'rolled-back';

export interface EngineStats {
  totalRulesLoaded: number;
  rulesParsed: number;
  rulesCompiled: number;
  rulesRejected: number;
  unsupportedRules: number;
  cosmeticRulesCompiled: number;
  cosmeticRulesRejected: number;
  duplicatesRemoved: number;
  activeRulesets: string[];
  staticRuleCount: number;
  dynamicRuleCount: number;
  updateFailures: number;
  installationFailures: number;
  lastDeploymentStatus: DeploymentStatus;
  lastDeploymentMessage: string | null;
  lastDeploymentAt: string | null;
}

export type FilterCategoryMap = Record<RuleCategory, boolean>;

export interface FilterEngineState {
  categories: FilterCategoryMap;
  subscriptions: SubscriptionSummary[];
  customRules: string;
  stats: EngineStats;
}

export interface CosmeticRuleSource {
  listId: string;
  listTitle: string;
  lineNumber: number;
  rawText: string;
}

export interface CosmeticAppliedRule {
  ruleKey: string;
  selector: string;
  category: RuleCategory;
  generic: boolean;
  sources: CosmeticRuleSource[];
}

export type CosmeticPauseReason =
  | 'global-protection-off'
  | 'site-paused'
  | 'cosmetic-site-paused'
  | 'temporary-exception'
  | null;

/** Rules sent from the background worker to a page for one hostname only. */
export interface CosmeticConfig {
  revision: string;
  hostname: string;
  enabled: boolean;
  pauseReason: CosmeticPauseReason;
  temporaryExceptionExpiresAt: string | null;
  rules: CosmeticAppliedRule[];
  disabledRuleKeys: string[];
}

export interface CosmeticAppliedRuleReport {
  ruleKey: string;
  selector: string;
  category: RuleCategory;
  generic: boolean;
  sources: CosmeticRuleSource[];
  hiddenCount: number;
  skippedCount: number;
}

export interface CosmeticRuntimeMetrics {
  initialScanMs: number;
  initialElementsScanned: number;
  mutationBatches: number;
  mutationRecords: number;
  addedNodesProcessed: number;
  attributeChangesProcessed: number;
  selectorChecks: number;
  hiddenElements: number;
  restoredElements: number;
  skippedUnsafe: number;
  lastFlushMs: number;
  totalProcessingMs: number;
  pendingNodes: number;
  observerActive: boolean;
}

export interface CosmeticPageReport {
  revision: string;
  hostname: string;
  url: string;
  enabled: boolean;
  pauseReason: CosmeticPauseReason;
  hiddenCount: number;
  appliedRules: CosmeticAppliedRuleReport[];
  skippedUnsafe: number;
  metrics: CosmeticRuntimeMetrics;
  updatedAt: string;
}

export interface CosmeticSiteState {
  available: boolean;
  enabled: boolean;
  pauseReason: CosmeticPauseReason;
  siteDisabled: boolean;
  temporaryExceptionExpiresAt: string | null;
  disabledRuleKeys: string[];
  report: CosmeticPageReport | null;
}

export interface YoutubePlayerSnapshot {
  playerPresent: boolean;
  videoPresent: boolean;
  playerState: number | null;
  adState: number | null;
  paused: boolean | null;
  readyState: number | null;
  currentTime: number | null;
  duration: number | null;
  fullscreen: boolean;
  errorCode: number | null;
  errorMessage: string | null;
  controlsPresent: boolean;
}

export type YoutubePlayerHealthStatus = 'starting' | 'healthy' | 'degraded' | 'failed';

export type YoutubePlayerHealthIssueCode =
  | 'player-initialization-failure'
  | 'playback-startup-failure'
  | 'media-error'
  | 'missing-controls'
  | 'broken-spa-navigation'
  | 'unexpected-interruption'
  | 'rule-caused-failure';

export interface YoutubePlayerHealthIssue {
  code: YoutubePlayerHealthIssueCode;
  detail: string;
  detectedAt: string;
}

export interface YoutubePlayerHealthSnapshot {
  status: YoutubePlayerHealthStatus;
  startupComplete: boolean;
  playbackStarted: boolean;
  issues: YoutubePlayerHealthIssue[];
  lastIssue: YoutubePlayerHealthIssue | null;
}

export interface YoutubeAdvertisingClassification {
  /** Network blocks are counted by the background service; null means unavailable. */
  networkDelivered: number | null;
  cosmeticAdvertisingElements: number;
  cosmeticPromotionalElements: number;
  sponsoredLabels: number;
  creatorSponsoredContent: number;
  productPlacements: number;
  promotionalContent: number;
  removableAdvertising: number;
  nonRemovablePromotional: number;
}

export interface YoutubeRuleAttribution {
  ruleId: number;
  rulesetId: string;
  sourceList: string | null;
  reason: string;
}

export interface YoutubePageReport {
  isYoutubePage: boolean;
  hostname: string;
  url: string;
  cosmeticElementsHidden: number;
  hiddenSelectors: string[];
  advertisingCasesDetected: number;
  advertisingCasesNotHandled: number;
  detectedSelectors: string[];
  creatorSponsoredLabelsDetected: number;
  playerErrors: number;
  recoveryEvents: number;
  player: YoutubePlayerSnapshot;
  classification: YoutubeAdvertisingClassification;
  health: YoutubePlayerHealthSnapshot;
  ruleAttribution: YoutubeRuleAttribution | null;
  updatedAt: string;
}

export interface YoutubeDiagnosticsView {
  active: boolean;
  page: YoutubePageReport | null;
  networkRequestsBlockedByYoutubeRules: number;
  testCasesPassed: number;
  testCasesFailed: number;
}

export interface ParameterRemovalRecord {
  hostname: string;
  removedParameters: string[];
  timestamp: string;
}

export interface PrivacyProtectionState {
  safeParameterRemovalEnabled: boolean;
  maliciousDomainProtectionEnabled: boolean;
  trackingProtectionEnabled: boolean;
  parameterExceptionSites: string[];
  trackerRuleCount: number;
  fingerprintingRuleCount: number;
  parameterRuleCount: number;
  maliciousDomainRuleCount: number;
  parameterRemovals: {
    sessionCount: number;
    currentTabCount: number | null;
    recent: ParameterRemovalRecord[];
  };
  fingerprinting: {
    approach: string;
    protects: string[];
    doesNotProtect: string[];
    avoidedTechniques: string[];
  };
}

export type ThreatFeedStatus = 'bundled' | 'updated' | 'stale' | 'update-failed' | 'rejected';

export interface ThreatFeedSummary {
  sourceId: string;
  title: string;
  description: string;
  homepage: string;
  feedUrl: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  refreshIntervalHours: number;
  staleAfterHours: number;
  status: ThreatFeedStatus;
  stale: boolean;
  version: string;
  updatedAt: string;
  lastKnownGoodVersion: string;
  lastKnownGoodUpdatedAt: string;
  lastAttemptAt: string | null;
  lastError: string | null;
  domainCount: number;
  excludedDomainCount: number;
}

export interface FalsePositiveReport {
  id: string;
  domain: string;
  note: string;
  sourceId: string | null;
  createdAt: string;
  allowDomain: boolean;
}

export interface ThreatIntelligenceState {
  feeds: ThreatFeedSummary[];
  reports: FalsePositiveReport[];
  excludedDomains: string[];
  activeDomainCount: number;
}

export type UpdateTrigger = 'manual' | 'scheduled';
export type UpdateOutcome =
  | 'updated'
  | 'unchanged'
  | 'failed'
  | 'skipped-offline'
  | 'skipped-backoff'
  | 'skipped-no-url-lists';

export interface FilterUpdateStep {
  step: string;
  status: 'ok' | 'unchanged' | 'skipped' | 'failed';
  detail: string;
}

export interface FilterUpdateHistoryEntry {
  id: string;
  listId: string;
  listTitle: string;
  trigger: UpdateTrigger;
  startedAt: string;
  finishedAt: string;
  outcome: UpdateOutcome;
  versionBefore: string | null;
  versionAfter: string | null;
  changed: boolean;
  steps: FilterUpdateStep[];
  error: string | null;
}

export interface FilterUpdateChangelogEntry {
  timestamp: string;
  listId: string;
  listTitle: string;
  versionBefore: string | null;
  versionAfter: string | null;
  summary: string;
}

export interface FilterUpdateRetryState {
  listId: string;
  listTitle: string;
  attempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
}

export interface FilterUpdateCentreState {
  schedule: {
    intervalHours: number;
    retryBaseMinutes: number;
    retryMaxMinutes: number;
    lastScheduledCheckAt: string | null;
    lastManualCheckAt: string | null;
    nextScheduledCheckAt: string;
  };
  history: FilterUpdateHistoryEntry[];
  changelog: FilterUpdateChangelogEntry[];
  retry: FilterUpdateRetryState[];
}

export interface DashboardState {
  settings: SettingsSnapshot;
  activeSite: SiteState;
  blockingActivity: BlockingActivity;
  engineStatus: EngineStatus;
  events: DiagnosticEvent[];
  capabilities: BrowserCapabilities;
  filterEngine: FilterEngineState;
  updates: FilterUpdateCentreState;
  cosmetic: CosmeticSiteState;
  youtube: YoutubeDiagnosticsView;
  privacy: PrivacyProtectionState;
  threatIntelligence: ThreatIntelligenceState;
}
