import type {
  CosmeticAppliedRule,
  CosmeticConfig,
  CosmeticPageReport,
  CosmeticPauseReason,
  CosmeticRuleSource,
  DiagnosticLevel,
  RuleCategory,
  SettingsSnapshot,
  ThemePreference,
  YoutubePageReport,
  YoutubePlayerSnapshot,
} from './types';
import { RULE_CATEGORIES } from './types';

export const PROTOCOL_VERSION = 1 as const;
export const CONTENT_SCRIPT_VERSION = 2 as const;
export const MAX_TEMPORARY_EXCEPTION_MINUTES = 24 * 60;

export type ClientRequest =
  | { type: 'GET_STATE'; includeEvents?: boolean }
  | { type: 'SET_GLOBAL_PROTECTION'; enabled: boolean }
  | { type: 'SET_SITE_PAUSED'; hostname: string; paused: boolean }
  | { type: 'ADD_ALLOWLIST_ENTRY'; hostname: string }
  | { type: 'REMOVE_ALLOWLIST_ENTRY'; hostname: string }
  | { type: 'COMPLETE_ONBOARDING' }
  | { type: 'SET_THEME'; theme: ThemePreference }
  | { type: 'SET_NOTIFICATIONS_ENABLED'; enabled: boolean }
  | { type: 'SET_DIAGNOSTICS_ENABLED'; enabled: boolean }
  | { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED'; enabled: boolean }
  | { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED'; enabled: boolean }
  | { type: 'SET_PARAMETER_SITE_EXCEPTION'; hostname: string; excepted: boolean }
  | { type: 'UPDATE_THREAT_FEED'; sourceId: string }
  | {
      type: 'REPORT_FALSE_POSITIVE';
      domain: string;
      note?: string;
      allowDomain?: boolean;
    }
  | { type: 'SET_ONBOARDING_COMPLETE'; complete: boolean }
  | { type: 'IMPORT_SETTINGS'; settings: SettingsSnapshot }
  | { type: 'RESET_SETTINGS' }
  | { type: 'CLEAR_DIAGNOSTICS' }
  | { type: 'ADD_SUBSCRIPTION_URL'; url: string; category: RuleCategory }
  | {
      type: 'IMPORT_SUBSCRIPTION_FILE';
      fileName: string;
      text: string;
      category: RuleCategory;
    }
  | { type: 'REMOVE_SUBSCRIPTION'; id: string }
  | { type: 'SET_SUBSCRIPTION_ENABLED'; id: string; enabled: boolean }
  | { type: 'REFRESH_SUBSCRIPTION'; id: string }
  | { type: 'RUN_FILTER_UPDATES' }
  | { type: 'SET_CATEGORY_ENABLED'; category: RuleCategory; enabled: boolean }
  | { type: 'SET_CUSTOM_RULES'; text: string }
  | { type: 'SET_COSMETIC_SITE_PAUSED'; hostname: string; paused: boolean }
  | { type: 'SET_TEMPORARY_COSMETIC_EXCEPTION'; hostname: string; minutes: number }
  | { type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION'; hostname: string }
  | {
      type: 'SET_COSMETIC_RULE_DISABLED';
      hostname: string;
      ruleKey: string;
      disabled: boolean;
    }
  | { type: 'YOUTUBE_RECOVER' };

export type ErrorCode =
  | 'INVALID_MESSAGE'
  | 'INVALID_HOSTNAME'
  | 'INVALID_SUBSCRIPTION'
  | 'STORAGE_FAILURE'
  | 'INTERNAL_ERROR'
  | 'RUNTIME_UNAVAILABLE'
  | 'INVALID_SENDER'
  | 'SUBSCRIPTION_FAILED'
  | 'DEPLOYMENT_FAILED'
  | 'THREAT_UPDATE_FAILED';

export interface BackgroundError {
  code: ErrorCode;
  message: string;
}

export type BackgroundResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: BackgroundError };

export interface ContentScriptReadyMessage {
  type: 'CONTENT_SCRIPT_READY';
  version: number;
}

export interface ContentScriptPingMessage {
  type: 'CONTENT_SCRIPT_PING';
}

export interface ContentScriptPong {
  ok: true;
  data: {
    version: number;
    url: string;
    cosmeticReport?: CosmeticPageReport;
    youtubeReport?: YoutubePageReport;
  };
}

export interface ContentScriptCosmeticReportMessage {
  type: 'CONTENT_SCRIPT_COSMETIC_REPORT';
  report: CosmeticPageReport;
}

export interface ContentScriptYoutubeReportMessage {
  type: 'CONTENT_SCRIPT_YOUTUBE_REPORT';
  report: YoutubePageReport;
}

export interface CosmeticConfigUpdateMessage {
  type: 'COSMETIC_CONFIG_UPDATE';
  config: CosmeticConfig;
}

export interface ContentScriptCosmeticReadyData {
  accepted: true;
  cosmeticConfig: CosmeticConfig | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(value);
  if (keys.length !== allowed.length) {
    return false;
  }
  return keys.every((key) => allowed.includes(key));
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'dark' || value === 'light';
}

export function isRuleCategory(value: unknown): value is RuleCategory {
  return typeof value === 'string' && (RULE_CATEGORIES as readonly string[]).includes(value);
}

function isHostnameInput(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 2048;
}

function isSecureOrLoopbackUrl(parsed: URL): boolean {
  if (parsed.protocol === 'https:') {
    return true;
  }
  if (parsed.protocol !== 'http:') {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function isUrlInput(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      isSecureOrLoopbackUrl(parsed) && parsed.username === '' && parsed.password === ''
    );
  } catch {
    return false;
  }
}

function isSubscriptionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function isFileName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 255 &&
    !/[\u0000-\u001f]/.test(value)
  );
}

function isRuleKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 2048 &&
    !/[\u0000-\u001f]/.test(value)
  );
}

const MAX_IMPORTED_TEXT_LENGTH = 2_000_000;

export function isClientRequest(value: unknown): value is ClientRequest {
  if (!isPlainObject(value) || typeof value.type !== 'string') {
    return false;
  }

  switch (value.type) {
    case 'GET_STATE':
      return (
        hasOnlyKeys(value, ['type']) ||
        (hasOnlyKeys(value, ['type', 'includeEvents']) &&
          typeof value.includeEvents === 'boolean')
      );
    case 'COMPLETE_ONBOARDING':
    case 'RESET_SETTINGS':
    case 'CLEAR_DIAGNOSTICS':
    case 'RUN_FILTER_UPDATES':
      return hasOnlyKeys(value, ['type']);
    case 'SET_NOTIFICATIONS_ENABLED':
    case 'SET_DIAGNOSTICS_ENABLED':
    case 'SET_SAFE_PARAMETER_REMOVAL_ENABLED':
    case 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED':
      return hasOnlyKeys(value, ['type', 'enabled']) && typeof value.enabled === 'boolean';
    case 'SET_PARAMETER_SITE_EXCEPTION':
      return (
        hasOnlyKeys(value, ['type', 'hostname', 'excepted']) &&
        isHostnameInput(value.hostname) &&
        typeof value.excepted === 'boolean'
      );
    case 'UPDATE_THREAT_FEED':
      return (
        hasOnlyKeys(value, ['type', 'sourceId']) &&
        typeof value.sourceId === 'string' &&
        value.sourceId.length > 0 &&
        value.sourceId.length <= 128
      );
    case 'REPORT_FALSE_POSITIVE':
      return (
        (hasOnlyKeys(value, ['type', 'domain']) ||
          hasOnlyKeys(value, ['type', 'domain', 'note']) ||
          hasOnlyKeys(value, ['type', 'domain', 'allowDomain']) ||
          hasOnlyKeys(value, ['type', 'domain', 'note', 'allowDomain'])) &&
        isHostnameInput(value.domain) &&
        (value.note === undefined ||
          (typeof value.note === 'string' &&
            value.note.length <= 1000 &&
            !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value.note))) &&
        (value.allowDomain === undefined || typeof value.allowDomain === 'boolean')
      );
    case 'SET_ONBOARDING_COMPLETE':
      return hasOnlyKeys(value, ['type', 'complete']) && typeof value.complete === 'boolean';
    case 'IMPORT_SETTINGS':
      return hasOnlyKeys(value, ['type', 'settings']) && isSettingsSnapshot(value.settings);
    case 'SET_GLOBAL_PROTECTION':
      return hasOnlyKeys(value, ['type', 'enabled']) && typeof value.enabled === 'boolean';
    case 'SET_SITE_PAUSED':
      return (
        hasOnlyKeys(value, ['type', 'hostname', 'paused']) &&
        isHostnameInput(value.hostname) &&
        typeof value.paused === 'boolean'
      );
    case 'ADD_ALLOWLIST_ENTRY':
    case 'REMOVE_ALLOWLIST_ENTRY':
      return hasOnlyKeys(value, ['type', 'hostname']) && isHostnameInput(value.hostname);
    case 'SET_THEME':
      return hasOnlyKeys(value, ['type', 'theme']) && isThemePreference(value.theme);
    case 'ADD_SUBSCRIPTION_URL':
      return (
        hasOnlyKeys(value, ['type', 'url', 'category']) &&
        isUrlInput(value.url) &&
        isRuleCategory(value.category)
      );
    case 'IMPORT_SUBSCRIPTION_FILE':
      return (
        hasOnlyKeys(value, ['type', 'fileName', 'text', 'category']) &&
        isFileName(value.fileName) &&
        typeof value.text === 'string' &&
        value.text.length > 0 &&
        value.text.length <= MAX_IMPORTED_TEXT_LENGTH &&
        isRuleCategory(value.category)
      );
    case 'REMOVE_SUBSCRIPTION':
      return hasOnlyKeys(value, ['type', 'id']) && isSubscriptionId(value.id);
    case 'SET_SUBSCRIPTION_ENABLED':
      return (
        hasOnlyKeys(value, ['type', 'id', 'enabled']) &&
        isSubscriptionId(value.id) &&
        typeof value.enabled === 'boolean'
      );
    case 'REFRESH_SUBSCRIPTION':
      return hasOnlyKeys(value, ['type', 'id']) && isSubscriptionId(value.id);
    case 'SET_CATEGORY_ENABLED':
      return (
        hasOnlyKeys(value, ['type', 'category', 'enabled']) &&
        isRuleCategory(value.category) &&
        typeof value.enabled === 'boolean'
      );
    case 'SET_CUSTOM_RULES':
      return (
        hasOnlyKeys(value, ['type', 'text']) &&
        typeof value.text === 'string' &&
        value.text.length <= MAX_IMPORTED_TEXT_LENGTH
      );
    case 'SET_COSMETIC_SITE_PAUSED':
      return (
        hasOnlyKeys(value, ['type', 'hostname', 'paused']) &&
        isHostnameInput(value.hostname) &&
        typeof value.paused === 'boolean'
      );
    case 'SET_TEMPORARY_COSMETIC_EXCEPTION':
      return (
        hasOnlyKeys(value, ['type', 'hostname', 'minutes']) &&
        isHostnameInput(value.hostname) &&
        typeof value.minutes === 'number' &&
        Number.isInteger(value.minutes) &&
        value.minutes >= 1 &&
        value.minutes <= MAX_TEMPORARY_EXCEPTION_MINUTES
      );
    case 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION':
      return hasOnlyKeys(value, ['type', 'hostname']) && isHostnameInput(value.hostname);
    case 'SET_COSMETIC_RULE_DISABLED':
      return (
        hasOnlyKeys(value, ['type', 'hostname', 'ruleKey', 'disabled']) &&
        isHostnameInput(value.hostname) &&
        isRuleKey(value.ruleKey) &&
        typeof value.disabled === 'boolean'
      );
    case 'YOUTUBE_RECOVER':
      return hasOnlyKeys(value, ['type']);
    default:
      return false;
  }
}

export function isContentScriptMessageCandidate(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    typeof value.type === 'string' &&
    value.type.startsWith('CONTENT_SCRIPT_')
  );
}

export function isContentScriptReadyMessage(value: unknown): value is ContentScriptReadyMessage {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['type', 'version']) &&
    value.type === 'CONTENT_SCRIPT_READY' &&
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version > 0
  );
}

export function isContentScriptPingMessage(value: unknown): value is ContentScriptPingMessage {
  return (
    isPlainObject(value) && hasOnlyKeys(value, ['type']) && value.type === 'CONTENT_SCRIPT_PING'
  );
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isCosmeticRuleSource(value: unknown): value is CosmeticRuleSource {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['listId', 'listTitle', 'lineNumber', 'rawText']) &&
    isNonEmptyString(value.listId, 256) &&
    typeof value.listTitle === 'string' &&
    value.listTitle.length <= 512 &&
    typeof value.lineNumber === 'number' &&
    Number.isInteger(value.lineNumber) &&
    value.lineNumber >= 0 &&
    typeof value.rawText === 'string' &&
    value.rawText.length <= 4096
  );
}

function isCosmeticAppliedRule(value: unknown): value is CosmeticAppliedRule {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['ruleKey', 'selector', 'category', 'generic', 'sources']) &&
    isNonEmptyString(value.ruleKey, 2048) &&
    isNonEmptyString(value.selector, 2048) &&
    isRuleCategory(value.category) &&
    typeof value.generic === 'boolean' &&
    Array.isArray(value.sources) &&
    value.sources.length > 0 &&
    value.sources.length <= 32 &&
    value.sources.every(isCosmeticRuleSource)
  );
}

const PAUSE_REASONS: readonly (CosmeticPauseReason | undefined)[] = [
  undefined,
  null,
  'global-protection-off',
  'site-paused',
  'cosmetic-site-paused',
  'temporary-exception',
];

function isCosmeticPauseReason(value: unknown): value is CosmeticPauseReason {
  return (PAUSE_REASONS as readonly unknown[]).includes(value);
}

export function isCosmeticConfig(value: unknown): value is CosmeticConfig {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, [
      'revision',
      'hostname',
      'enabled',
      'pauseReason',
      'temporaryExceptionExpiresAt',
      'rules',
      'disabledRuleKeys',
    ]) &&
    isNonEmptyString(value.revision, 128) &&
    isNonEmptyString(value.hostname, 253) &&
    typeof value.enabled === 'boolean' &&
    isCosmeticPauseReason(value.pauseReason) &&
    (value.temporaryExceptionExpiresAt === null ||
      isNonEmptyString(value.temporaryExceptionExpiresAt, 64)) &&
    Array.isArray(value.rules) &&
    value.rules.length <= 5000 &&
    value.rules.every(isCosmeticAppliedRule) &&
    Array.isArray(value.disabledRuleKeys) &&
    value.disabledRuleKeys.length <= 2000 &&
    value.disabledRuleKeys.every((key) => isNonEmptyString(key, 2048))
  );
}

export function isCosmeticConfigUpdateMessage(
  value: unknown,
): value is CosmeticConfigUpdateMessage {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['type', 'config']) &&
    value.type === 'COSMETIC_CONFIG_UPDATE' &&
    isCosmeticConfig(value.config)
  );
}

function isCosmeticPageReport(value: unknown): value is CosmeticPageReport {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'revision',
      'hostname',
      'url',
      'enabled',
      'pauseReason',
      'hiddenCount',
      'appliedRules',
      'skippedUnsafe',
      'metrics',
      'updatedAt',
    ])
  ) {
    return false;
  }
  if (
    !isNonEmptyString(value.revision, 128) ||
    !isNonEmptyString(value.hostname, 253) ||
    !isNonEmptyString(value.url, 2048) ||
    typeof value.enabled !== 'boolean' ||
    !isCosmeticPauseReason(value.pauseReason) ||
    typeof value.hiddenCount !== 'number' ||
    !Number.isInteger(value.hiddenCount) ||
    value.hiddenCount < 0 ||
    typeof value.skippedUnsafe !== 'number' ||
    !Number.isInteger(value.skippedUnsafe) ||
    value.skippedUnsafe < 0 ||
    !isNonEmptyString(value.updatedAt, 64) ||
    !Array.isArray(value.appliedRules) ||
    value.appliedRules.length > 5000 ||
    !isPlainObject(value.metrics)
  ) {
    return false;
  }
  for (const rule of value.appliedRules) {
    if (
      !isPlainObject(rule) ||
      !hasOnlyKeys(rule, [
        'ruleKey',
        'selector',
        'category',
        'generic',
        'sources',
        'hiddenCount',
        'skippedCount',
      ]) ||
      !isNonEmptyString(rule.ruleKey, 2048) ||
      !isNonEmptyString(rule.selector, 2048) ||
      !isRuleCategory(rule.category) ||
      typeof rule.generic !== 'boolean' ||
      !Array.isArray(rule.sources) ||
      rule.sources.length === 0 ||
      rule.sources.length > 32 ||
      !rule.sources.every(isCosmeticRuleSource) ||
      typeof rule.hiddenCount !== 'number' ||
      !Number.isInteger(rule.hiddenCount) ||
      rule.hiddenCount < 0 ||
      typeof rule.skippedCount !== 'number' ||
      !Number.isInteger(rule.skippedCount) ||
      rule.skippedCount < 0
    ) {
      return false;
    }
  }
  const metrics = value.metrics as Record<string, unknown>;
  const metricKeys = [
    'initialScanMs',
    'initialElementsScanned',
    'mutationBatches',
    'mutationRecords',
    'addedNodesProcessed',
    'attributeChangesProcessed',
    'selectorChecks',
    'hiddenElements',
    'restoredElements',
    'skippedUnsafe',
    'lastFlushMs',
    'totalProcessingMs',
    'pendingNodes',
  ];
  return (
    Object.keys(metrics).length === metricKeys.length + 1 &&
    metricKeys.every(
      (key) => key in metrics && isNonNegativeNumber(metrics[key]),
    ) &&
    typeof metrics.observerActive === 'boolean'
  );
}

function isYoutubePlayerSnapshot(value: unknown): value is YoutubePlayerSnapshot {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'playerPresent',
      'videoPresent',
      'playerState',
      'adState',
      'paused',
      'readyState',
      'currentTime',
      'duration',
      'fullscreen',
      'errorCode',
      'errorMessage',
      'controlsPresent',
    ])
  ) {
    return false;
  }
  const nullableNumber = (entry: unknown): boolean =>
    entry === null || (typeof entry === 'number' && Number.isFinite(entry));
  return (
    typeof value.playerPresent === 'boolean' &&
    typeof value.videoPresent === 'boolean' &&
    nullableNumber(value.playerState) &&
    nullableNumber(value.adState) &&
    (value.paused === null || typeof value.paused === 'boolean') &&
    nullableNumber(value.readyState) &&
    nullableNumber(value.currentTime) &&
    nullableNumber(value.duration) &&
    typeof value.fullscreen === 'boolean' &&
    nullableNumber(value.errorCode) &&
    (value.errorMessage === null || typeof value.errorMessage === 'string') &&
    typeof value.controlsPresent === 'boolean'
  );
}

const YOUTUBE_HEALTH_ISSUE_CODES = [
  'player-initialization-failure',
  'playback-startup-failure',
  'media-error',
  'missing-controls',
  'broken-spa-navigation',
  'unexpected-interruption',
  'rule-caused-failure',
] as const;

function isYoutubeHealthIssue(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['code', 'detail', 'detectedAt']) &&
    typeof value.code === 'string' &&
    (YOUTUBE_HEALTH_ISSUE_CODES as readonly string[]).includes(value.code) &&
    typeof value.detail === 'string' &&
    value.detail.length <= 1000 &&
    isNonEmptyString(value.detectedAt, 64)
  );
}

function isYoutubeHealthSnapshot(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'status',
      'startupComplete',
      'playbackStarted',
      'issues',
      'lastIssue',
    ])
  ) {
    return false;
  }
  return (
    (value.status === 'starting' ||
      value.status === 'healthy' ||
      value.status === 'degraded' ||
      value.status === 'failed') &&
    typeof value.startupComplete === 'boolean' &&
    typeof value.playbackStarted === 'boolean' &&
    Array.isArray(value.issues) &&
    value.issues.length <= 50 &&
    value.issues.every(isYoutubeHealthIssue) &&
    (value.lastIssue === null || isYoutubeHealthIssue(value.lastIssue))
  );
}

function isYoutubeAdvertisingClassification(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'networkDelivered',
      'cosmeticAdvertisingElements',
      'cosmeticPromotionalElements',
      'sponsoredLabels',
      'creatorSponsoredContent',
      'productPlacements',
      'promotionalContent',
      'removableAdvertising',
      'nonRemovablePromotional',
    ])
  ) {
    return false;
  }
  const nonNegativeInt = (entry: unknown): boolean =>
    typeof entry === 'number' && Number.isInteger(entry) && entry >= 0;
  return (
    (value.networkDelivered === null || nonNegativeInt(value.networkDelivered)) &&
    nonNegativeInt(value.cosmeticAdvertisingElements) &&
    nonNegativeInt(value.cosmeticPromotionalElements) &&
    nonNegativeInt(value.sponsoredLabels) &&
    nonNegativeInt(value.creatorSponsoredContent) &&
    nonNegativeInt(value.productPlacements) &&
    nonNegativeInt(value.promotionalContent) &&
    nonNegativeInt(value.removableAdvertising) &&
    nonNegativeInt(value.nonRemovablePromotional)
  );
}

function isYoutubeRuleAttribution(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['ruleId', 'rulesetId', 'sourceList', 'reason']) &&
    typeof value.ruleId === 'number' &&
    Number.isInteger(value.ruleId) &&
    value.ruleId > 0 &&
    isNonEmptyString(value.rulesetId, 128) &&
    (value.sourceList === null ||
      (typeof value.sourceList === 'string' && value.sourceList.length <= 256)) &&
    typeof value.reason === 'string' &&
    value.reason.length <= 1000
  );
}

function isYoutubePageReport(value: unknown): value is YoutubePageReport {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'isYoutubePage',
      'hostname',
      'url',
      'cosmeticElementsHidden',
      'hiddenSelectors',
      'advertisingCasesDetected',
      'advertisingCasesNotHandled',
      'detectedSelectors',
      'creatorSponsoredLabelsDetected',
      'playerErrors',
      'recoveryEvents',
      'player',
      'classification',
      'health',
      'ruleAttribution',
      'updatedAt',
    ])
  ) {
    return false;
  }
  const nonNegativeInt = (entry: unknown): boolean =>
    typeof entry === 'number' && Number.isInteger(entry) && entry >= 0;
  return (
    typeof value.isYoutubePage === 'boolean' &&
    isNonEmptyString(value.hostname, 253) &&
    isNonEmptyString(value.url, 2048) &&
    nonNegativeInt(value.cosmeticElementsHidden) &&
    Array.isArray(value.hiddenSelectors) &&
    value.hiddenSelectors.length <= 200 &&
    value.hiddenSelectors.every((item) => typeof item === 'string' && item.length <= 512) &&
    nonNegativeInt(value.advertisingCasesDetected) &&
    nonNegativeInt(value.advertisingCasesNotHandled) &&
    Array.isArray(value.detectedSelectors) &&
    value.detectedSelectors.length <= 200 &&
    value.detectedSelectors.every((item) => typeof item === 'string' && item.length <= 512) &&
    nonNegativeInt(value.creatorSponsoredLabelsDetected) &&
    nonNegativeInt(value.playerErrors) &&
    nonNegativeInt(value.recoveryEvents) &&
    isYoutubePlayerSnapshot(value.player) &&
    isYoutubeAdvertisingClassification(value.classification) &&
    isYoutubeHealthSnapshot(value.health) &&
    isYoutubeRuleAttribution(value.ruleAttribution) &&
    isNonEmptyString(value.updatedAt, 64)
  );
}

export function isContentScriptPong(value: unknown): value is ContentScriptPong {
  if (!isPlainObject(value) || value.ok !== true || !isPlainObject(value.data)) {
    return false;
  }
  const data = value.data;
  const keys = Object.keys(data);
  if (
    !hasOnlyKeys(value, ['ok', 'data']) ||
    typeof data.version !== 'number' ||
    !Number.isInteger(data.version) ||
    typeof data.url !== 'string' ||
    data.url.length > 2048
  ) {
    return false;
  }
  for (const key of keys) {
    if (key !== 'version' && key !== 'url' && key !== 'cosmeticReport' && key !== 'youtubeReport') {
      return false;
    }
  }
  if ('cosmeticReport' in data && !isCosmeticPageReport(data.cosmeticReport)) {
    return false;
  }
  if ('youtubeReport' in data && !isYoutubePageReport(data.youtubeReport)) {
    return false;
  }
  return true;
}

export function isContentScriptCosmeticReportMessage(
  value: unknown,
): value is ContentScriptCosmeticReportMessage {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['type', 'report']) &&
    value.type === 'CONTENT_SCRIPT_COSMETIC_REPORT' &&
    isCosmeticPageReport(value.report)
  );
}

export function isContentScriptYoutubeReportMessage(
  value: unknown,
): value is ContentScriptYoutubeReportMessage {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['type', 'report']) &&
    value.type === 'CONTENT_SCRIPT_YOUTUBE_REPORT' &&
    isYoutubePageReport(value.report)
  );
}

export function isBackgroundResponse(value: unknown): value is BackgroundResponse {
  if (!isPlainObject(value) || typeof value.ok !== 'boolean') {
    return false;
  }
  if (value.ok) {
    return 'data' in value && hasOnlyKeys(value, ['ok', 'data']);
  }
  if (!isPlainObject(value.error)) {
    return false;
  }
  const error = value.error;
  return (
    hasOnlyKeys(value, ['ok', 'error']) &&
    hasOnlyKeys(error, ['code', 'message']) &&
    typeof error.code === 'string' &&
    typeof error.message === 'string'
  );
}

export function isDiagnosticLevel(value: unknown): value is DiagnosticLevel {
  return value === 'info' || value === 'warn' || value === 'error';
}

export function isSettingsSnapshot(value: unknown): value is SettingsSnapshot {
  if (!isPlainObject(value)) {
    return false;
  }
  if (
    !hasOnlyKeys(value, [
      'schemaVersion',
      'protectionEnabled',
      'pausedSites',
      'cosmeticDisabledSites',
      'temporaryCosmeticExceptions',
      'disabledCosmeticRules',
      'theme',
      'onboardingComplete',
      'notificationsEnabled',
      'diagnosticsEnabled',
      'safeParameterRemovalEnabled',
      'maliciousDomainProtectionEnabled',
      'parameterExceptionSites',
    ])
  ) {
    return false;
  }
  return (
    typeof value.schemaVersion === 'number' &&
    typeof value.protectionEnabled === 'boolean' &&
    Array.isArray(value.pausedSites) &&
    value.pausedSites.length <= 500 &&
    value.pausedSites.every((site) => typeof site === 'string' && site.length <= 2048) &&
    Array.isArray(value.cosmeticDisabledSites) &&
    value.cosmeticDisabledSites.length <= 500 &&
    value.cosmeticDisabledSites.every((site) => typeof site === 'string' && site.length <= 2048) &&
    Array.isArray(value.temporaryCosmeticExceptions) &&
    value.temporaryCosmeticExceptions.length <= 200 &&
    value.temporaryCosmeticExceptions.every(
      (entry) =>
        isPlainObject(entry) &&
        typeof entry.hostname === 'string' &&
        entry.hostname.length <= 2048 &&
        typeof entry.expiresAt === 'string' &&
        entry.expiresAt.length <= 64,
    ) &&
    Array.isArray(value.disabledCosmeticRules) &&
    value.disabledCosmeticRules.length <= 2000 &&
    value.disabledCosmeticRules.every(
      (entry) =>
        isPlainObject(entry) &&
        typeof entry.hostname === 'string' &&
        entry.hostname.length <= 2048 &&
        typeof entry.ruleKey === 'string' &&
        entry.ruleKey.length <= 2048,
    ) &&
    isThemePreference(value.theme) &&
    typeof value.onboardingComplete === 'boolean' &&
    typeof value.notificationsEnabled === 'boolean' &&
    typeof value.diagnosticsEnabled === 'boolean' &&
    typeof value.safeParameterRemovalEnabled === 'boolean' &&
    typeof value.maliciousDomainProtectionEnabled === 'boolean' &&
    Array.isArray(value.parameterExceptionSites) &&
    value.parameterExceptionSites.length <= 500 &&
    value.parameterExceptionSites.every((site) => typeof site === 'string' && site.length <= 2048)
  );
}
