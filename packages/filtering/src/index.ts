import type { BlockingActivity, EngineStatus } from '@omnishield/shared';

/**
 * Truthful engine status for this build.
 * Network filtering uses declarativeNetRequest rules. Supported cosmetic
 * selectors are applied by the page runtime with safety guards. YouTube gets
 * narrow network rules and platform ad-container hiding; in-stream video ads
 * are not reliably removable with these extension APIs.
 */
export const FILTERING_ENGINE_STATUS: EngineStatus = Object.freeze({
  stage: 'Stage 4 YouTube protection and page DOM engine',
  networkFilteringImplemented: true,
  cosmeticFilteringImplemented: true,
  youtubeProtectionImplemented: true,
  summary:
    'Network filtering runs through declarativeNetRequest. Supported cosmetic selectors are applied on pages with safety guards and can be controlled per site. YouTube uses narrow ad-request rules and platform ad-container hiding; in-stream video ads are reported as not handled.',
});

/**
 * Neutral blocking activity used before the background service builds a live
 * snapshot. Real counters come from declarativeNetRequest debug feedback and
 * page reports; unavailable values stay null.
 */
export const EMPTY_BLOCKING_ACTIVITY: BlockingActivity = Object.freeze({
  networkBlocked: 0,
  cosmeticHidden: 0,
  implemented: false,
  scope: 'session',
  note: 'No live blocking counters are available yet.',
  feedbackAvailable: false,
  currentTabId: null,
  currentTabNetworkBlocked: null,
  sessionNetworkBlocked: null,
  currentTabTrackersBlocked: null,
  sessionTrackersBlocked: null,
  currentTabMalvertisingMatches: null,
  sessionMalvertisingMatches: null,
  currentTabCosmeticHidden: null,
  currentTabYoutubeNetworkBlocked: null,
  currentTabThreatFeedMatches: null,
  sessionThreatFeedMatches: null,
  currentTabParameterRemovals: null,
  sessionParameterRemovals: null,
});

export {
  FilterEngine,
  FilteringDeploymentError,
  ENGINE_SNAPSHOT_KEY,
  FILTER_UPDATE_STATE_KEY,
  FILTER_UPDATE_INTERVAL_HOURS,
  FILTER_UPDATE_RETRY_BASE_MINUTES,
  FILTER_UPDATE_RETRY_MAX_MINUTES,
  FILTER_UPDATE_MAX_HISTORY,
  FILTER_UPDATE_MAX_CHANGELOG,
  type EngineSnapshot,
  type FilterEngineDeps,
  type FilterEngineDiagnostics,
  type FilterEngineEvent,
  type RuleMatchDescription,
} from '../engine';
export {
  compileCosmeticRules,
  resolveCosmeticPageConfig,
  assessCosmeticSelector,
  selectorHasAdSpecificHook,
  type CompiledCosmeticRule,
  type CosmeticCatalog,
  type CosmeticCompileDiagnostic,
  type CosmeticCompileDiagnosticCode,
  type CosmeticCompileStats,
  type CosmeticSourceList,
  type CosmeticSelectorAssessment,
  type ResolvedCosmeticConfig,
  type ResolveCosmeticConfigInput,
} from '../cosmetic/index';
export {
  parseFilterList,
  parseNetworkOptions,
  createDefaultNetworkOptions,
  sortResourceTypes,
  type CosmeticRule,
  type FilterListMetadata,
  type NetworkPattern,
  type NetworkRule,
  type NetworkRuleOptions,
  type ParseDiagnostic,
  type ParseDiagnosticCode,
  type ParseFilterListInput,
  type ParseStats,
  type ParsedFilterList,
  type ParsedRule,
  type PartyCondition,
  type SourceLocation,
} from '../parser/index';
export {
  canonicalCosmeticKey,
  canonicalNetworkKey,
  computeSpecificity,
  normalizeParsedList,
  type NormalizedCosmeticRule,
  type NormalizedFilterList,
  type NormalizedNetworkRule,
  type NormalizeDiagnostic,
  type NormalizeDiagnosticCode,
  type NormalizeStats,
} from '../normalizer/index';
export type {
  PrivacyRuleCounts,
  PrivacyRuntimeContext,
} from '../engine';
export {
  compileNetworkRules,
  domainListMatches,
  matchesDnrRule,
  selectMatchingRule,
  urlFilterToRegExp,
  type DnrRequest,
  fnv1a32,
  mapResourceTypeToDnr,
  partitionRules,
  stableRuleId,
  validateDnrRules,
  validateRegexForDnr,
  DEFAULT_COMPILE_LIMITS,
  DNR_LIMITS,
  type CompileDiagnostic,
  type CompileDiagnosticCode,
  type CompileNetworkRulesOptions,
  type CompileResult,
  type CompileStats,
  type CompiledRuleRecord,
  type DnrActionType,
  type DnrCompileLimits,
  type DnrRule,
  type DnrRuleAction,
  type DnrRuleCondition,
  type DnrRulesetPartition,
} from '../compiler/index';
export {
  BUNDLED_FILTER_LISTS,
  BUNDLED_FILTER_LIST_TEXTS,
  BUNDLED_RULESET_RULES,
  CUSTOM_RULES_LIST_ID,
  SUBSCRIPTION_CONTENT_PREFIX,
  SUBSCRIPTION_MAX_BYTES,
  SUBSCRIPTION_STATE_KEY,
  SubscriptionError,
  SubscriptionManager,
  contentKey,
  getBundledDefinition,
  getBundledRulesetIdForList,
  getBundledRulesetRules,
  getBundledText,
  hashContent,
  validateFilterListContent,
  type BundledFilterListDefinition,
  type FilterCounters,
  type FilterFetch,
  type FilterFetchInit,
  type FilterFetchResponse,
  type RefreshSubscriptionResult,
  type ListValidationCode,
  type ListValidationResult,
  type StoredFilterContent,
  type StoredSubscriptionRecord,
  type SubscriptionErrorCode,
  type SubscriptionManagerOptions,
  type SubscriptionStateData,
} from '../subscriptions/index';
export {
  DeploymentManager,
  stableStringify,
  type DeploymentDiagnostic,
  type DeploymentDiagnosticCode,
  type DeploymentManagerOptions,
  type DeploymentResult,
  type DeploymentStatus,
  type DesiredDeploymentState,
  type DesiredStaticRuleset,
  type DnrMatchedRuleDebug,
  type DnrPort,
  type DnrUpdateRulesOptions,
  type DnrUpdateRulesetsOptions,
  type InstalledDeploymentState,
  type RegexSupportResult,
} from '../deployment/index';
