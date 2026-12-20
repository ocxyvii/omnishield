import type { StorageArea } from '@omnishield/storage';
import {
  buildPrivacySessionRules,
  type PrivacyRuleKind,
  type PrivacyRuleMetadata,
} from '@omnishield/privacy';
import type {
  FilterCategoryMap,
  FilterEngineState,
  FilterUpdateCentreState,
  FilterUpdateHistoryEntry,
  FilterUpdateRetryState,
  RuleCategory,
  SubscriptionSummary,
  UpdateTrigger,
} from '@omnishield/shared';
import {
  YOUTUBE_COSMETIC_DOMAIN,
  YOUTUBE_COSMETIC_SELECTORS,
  YOUTUBE_NETWORK_RULE_ID_SET,
  YOUTUBE_NETWORK_RULES,
} from '@omnishield/youtube-protection';
import type { DnrRule, DnrRuleCondition } from './compiler/types';
import { compileNetworkRules, type CompileDiagnostic } from './compiler/index';
import {
  compileCosmeticRules,
  resolveCosmeticPageConfig,
  type CosmeticCatalog,
  type CosmeticCompileDiagnostic,
  type CosmeticSourceList,
  type ResolvedCosmeticConfig,
  type ResolveCosmeticConfigInput,
} from './cosmetic/index';
import {
  DeploymentManager,
  type DeploymentDiagnostic,
  type DeploymentResult,
  type DesiredDeploymentState,
  type DesiredStaticRuleset,
  type DnrPort,
} from './deployment/index';
import {
  canonicalCosmeticKey,
  normalizeParsedList,
  type NormalizeDiagnostic,
  type NormalizedCosmeticRule,
  type NormalizedFilterList,
} from './normalizer/index';
import {
  parseFilterList,
  type ParseDiagnostic,
  type ParsedFilterList,
} from './parser/index';
import {
  BUNDLED_FILTER_LISTS,
  BUNDLED_FILTER_LIST_TEXTS,
  BUNDLED_RULESET_RULES,
  CUSTOM_RULES_LIST_ID,
  SubscriptionError,
  SubscriptionManager,
  type FilterFetch,
  type StoredSubscriptionRecord,
  type SubscriptionStateData,
} from './subscriptions/index';
import {
  createUpdateSteps,
  FILTER_UPDATE_INTERVAL_HOURS,
  FILTER_UPDATE_MAX_CHANGELOG,
  FILTER_UPDATE_MAX_HISTORY,
  FILTER_UPDATE_RETRY_BASE_MINUTES,
  FILTER_UPDATE_RETRY_MAX_MINUTES,
  FILTER_UPDATE_STATE_KEY,
  sanitizeUpdateState,
  setUpdateStep,
  updateHistoryId,
  updateRetryDelayMinutes,
  type StoredUpdateState,
} from './update-state';

export {
  FILTER_UPDATE_INTERVAL_HOURS,
  FILTER_UPDATE_MAX_CHANGELOG,
  FILTER_UPDATE_MAX_HISTORY,
  FILTER_UPDATE_RETRY_BASE_MINUTES,
  FILTER_UPDATE_RETRY_MAX_MINUTES,
  FILTER_UPDATE_STATE_KEY,
} from './update-state';

export const ENGINE_SNAPSHOT_KEY = 'omnishield.filtering.engine.v1';
export const YOUTUBE_DISABLED_RULES_KEY = 'omnishield.youtube.disabled-rules.v1';

export interface EngineSnapshot {
  lastDeploymentStatus: 'not-run' | 'unchanged' | 'applied' | 'failed' | 'rolled-back';
  lastDeploymentMessage: string | null;
  lastDeploymentAt: string | null;
}

export interface FilterEngineDiagnostics {
  parse: ParseDiagnostic[];
  normalize: NormalizeDiagnostic[];
  compile: CompileDiagnostic[];
  cosmetic: CosmeticCompileDiagnostic[];
  deployment: DeploymentDiagnostic[];
}

export interface FilterEngineEvent {
  level: 'info' | 'warn' | 'error';
  code: string;
  message: string;
}

export interface RuleMatchDescription {
  ruleId: number;
  rulesetId: string;
  actionType: string;
  category: RuleCategory | null;
  sourceList: string | null;
  ruleText: string | null;
  reason: string;
  privacyKind?: PrivacyRuleKind;
  removedParameters?: string[];
  trackerKind?: string;
}

export interface PrivacyRuntimeContext {
  protectionEnabled: boolean;
  trackingProtectionEnabled: boolean;
  safeParameterRemovalEnabled: boolean;
  maliciousDomainProtectionEnabled: boolean;
  pausedSites: readonly string[];
  parameterExceptionSites: readonly string[];
  maliciousDomains: readonly { domain: string; sourceTitle: string }[];
}

export interface PrivacyRuleCounts {
  trackerRuleCount: number;
  fingerprintingRuleCount: number;
  parameterRuleCount: number;
  maliciousDomainRuleCount: number;
}

export interface FilterEngineDeps {
  storage: StorageArea;
  dnr: DnrPort;
  now?: () => Date;
  fetch?: FilterFetch;
  /** Optional online check. Offline scheduled checks skip network requests. */
  isOnline?: () => boolean;
  recordEvent?: (event: FilterEngineEvent) => Promise<void> | void;
  /** Privacy settings and active threat-feed domains used to build session rules. */
  getPrivacyContext?: () => Promise<PrivacyRuntimeContext> | PrivacyRuntimeContext;
}

export class FilteringDeploymentError extends Error {
  readonly code = 'DEPLOYMENT_FAILED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'FilteringDeploymentError';
  }
}

interface Analysis {
  desired: DesiredDeploymentState;
  summaries: SubscriptionSummary[];
  totals: {
    totalRulesLoaded: number;
    rulesParsed: number;
    rulesCompiled: number;
    rulesRejected: number;
    unsupportedRules: number;
    cosmeticRulesCompiled: number;
    cosmeticRulesRejected: number;
    duplicatesRemoved: number;
  };
  parseDiagnostics: ParseDiagnostic[];
  normalizeDiagnostics: NormalizeDiagnostic[];
  compileDiagnostics: CompileDiagnostic[];
  cosmeticCatalog: CosmeticCatalog;
  cosmeticDiagnostics: CosmeticCompileDiagnostic[];
}

const DEFAULT_SNAPSHOT: EngineSnapshot = {
  lastDeploymentStatus: 'not-run',
  lastDeploymentMessage: null,
  lastDeploymentAt: null,
};

/**
 * Filter engine orchestration:
 * subscription state -> parse -> normalize -> compile -> deploy -> verify.
 * Bundle static rulesets are built at build time from the same pipeline, and
 * user-controlled lists compile to dynamic rules at runtime.
 */
const DEFAULT_PRIVACY_CONTEXT: PrivacyRuntimeContext = {
  protectionEnabled: true,
  trackingProtectionEnabled: true,
  safeParameterRemovalEnabled: true,
  maliciousDomainProtectionEnabled: true,
  pausedSites: [],
  parameterExceptionSites: [],
  maliciousDomains: [],
};

const ALLOWLIST_RULE_ID_START = 2_100_000_000;
const ALLOWLIST_RULE_PRIORITY = 1_000_000;

function normalizeDnrDomain(value: string): string | null {
  const domain = value.trim().toLowerCase().replace(/\.+$/, '');
  if (!domain || domain.length > 253 || !/^[a-z0-9.-]+$/.test(domain)) {
    return null;
  }
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return null;
  }
  return domain;
}

/**
 * Allowlisted sites pause network rules too. Static rulesets cannot be edited
 * at runtime, so high-priority dynamic allow rules override matching static,
 * dynamic and session block/redirect rules for the paused site. The second
 * rule covers top-level and same-site requests by request domain.
 */
function buildAllowlistRules(
  pausedSites: readonly string[],
  usedIds: Set<number>,
): DnrRule[] {
  const sites = [
    ...new Set(
      pausedSites.map(normalizeDnrDomain).filter((value): value is string => value !== null),
    ),
  ].sort();
  const rules: DnrRule[] = [];
  let nextId = ALLOWLIST_RULE_ID_START;
  for (const site of sites) {
    const conditions: DnrRuleCondition[] = [
      { urlFilter: '*', initiatorDomains: [site] },
      { urlFilter: '*', requestDomains: [site] },
    ];
    for (const condition of conditions) {
      while (usedIds.has(nextId)) {
        nextId += 1;
      }
      if (nextId > 0x7fffffff) {
        return rules;
      }
      const id = nextId;
      nextId += 1;
      usedIds.add(id);
      rules.push({
        id,
        priority: ALLOWLIST_RULE_PRIORITY,
        action: { type: 'allow' },
        condition,
      });
    }
  }
  return rules;
}

export class FilterEngine {
  private readonly manager: SubscriptionManager;
  private readonly deployment: DeploymentManager;
  private readonly now: () => Date;
  private readonly isOnline: () => boolean;
  private readonly getPrivacyContext: () => Promise<PrivacyRuntimeContext> | PrivacyRuntimeContext;
  private lastDeployment: DeploymentResult | null = null;
  private staticRuleMetadata = new Map<string, RuleMatchDescription>();
  private dynamicRuleMetadata = new Map<number, RuleMatchDescription>();
  private sessionRuleMetadata = new Map<number, RuleMatchDescription>();
  private privacyRuleCounts: PrivacyRuleCounts = {
    trackerRuleCount: 0,
    fingerprintingRuleCount: 0,
    parameterRuleCount: 0,
    maliciousDomainRuleCount: 0,
  };
  private initialized = false;
  private operationQueue: Promise<void> = Promise.resolve();
  private diagnostics: FilterEngineDiagnostics = {
    parse: [],
    normalize: [],
    compile: [],
    cosmetic: [],
    deployment: [],
  };

  constructor(private readonly deps: FilterEngineDeps) {
    this.now = deps.now ?? (() => new Date());
    this.isOnline = deps.isOnline ?? (() => true);
    this.getPrivacyContext = deps.getPrivacyContext ?? (() => DEFAULT_PRIVACY_CONTEXT);
    this.manager = new SubscriptionManager(deps.storage, {
      now: deps.now,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });
    this.deployment = new DeploymentManager(deps.dnr);
  }

  private async loadSnapshot(): Promise<EngineSnapshot> {
    const record = await this.deps.storage.get(ENGINE_SNAPSHOT_KEY);
    const raw = record[ENGINE_SNAPSHOT_KEY];
    if (typeof raw !== 'object' || raw === null) {
      return { ...DEFAULT_SNAPSHOT };
    }
    const value = raw as Record<string, unknown>;
    const status = value.lastDeploymentStatus;
    const validStatus =
      status === 'not-run' ||
      status === 'unchanged' ||
      status === 'applied' ||
      status === 'failed' ||
      status === 'rolled-back';
    return {
      lastDeploymentStatus: validStatus ? status : 'not-run',
      lastDeploymentMessage:
        typeof value.lastDeploymentMessage === 'string' ? value.lastDeploymentMessage : null,
      lastDeploymentAt:
        typeof value.lastDeploymentAt === 'string' ? value.lastDeploymentAt : null,
    };
  }

  private async persistSnapshot(snapshot: EngineSnapshot): Promise<void> {
    await this.deps.storage.set({ [ENGINE_SNAPSHOT_KEY]: snapshot });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(task, task);
    this.operationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async emit(event: FilterEngineEvent): Promise<void> {
    try {
      await this.deps.recordEvent?.(event);
    } catch {
      // Diagnostic logging must never break the filtering pipeline.
    }
  }

  private buildListSummary(
    record: StoredSubscriptionRecord,
    parsed: ParsedFilterList | null,
    rulesCompiled: number,
  ): SubscriptionSummary {
    const rulesParsed = parsed?.stats.rulesParsed ?? 0;
    const rulesRejected = parsed?.stats.rejectedRules ?? 0;
    return {
      id: record.id,
      title: record.title,
      category: record.category,
      sourceType: record.sourceType,
      sourceUrl: record.sourceUrl,
      fileName: record.fileName,
      license: record.license,
      version: record.version,
      updatedAt: record.updatedAt,
      enabled: record.enabled,
      isBundled: record.isBundled,
      status: record.status,
      lastError: record.lastError,
      lastAttemptAt: record.lastAttemptAt,
      rulesLoaded: rulesParsed + rulesRejected,
      rulesParsed,
      rulesCompiled,
      rulesRejected,
      unsupportedRules: parsed?.stats.unsupportedRules ?? 0,
    };
  }

  private async analyze(state: SubscriptionStateData): Promise<Analysis> {
    const parseDiagnostics: ParseDiagnostic[] = [];
    const normalizeDiagnostics: NormalizeDiagnostic[] = [];
    const compileDiagnostics: CompileDiagnostic[] = [];
    const parsedById = new Map<string, ParsedFilterList>();
    const normalizedById = new Map<string, NormalizedFilterList>();
    const missingContentIds = new Set<string>();

    let totalRulesLoaded = 0;
    let rulesParsed = 0;
    let rulesRejected = 0;
    let unsupportedRules = 0;
    let duplicatesRemoved = 0;
    const privacyContext = await this.getPrivacyContext();
    const protectionOn = privacyContext.protectionEnabled !== false;

    const staticRulesets: DesiredStaticRuleset[] = [];
    const staticRuleMetadata = new Map<string, RuleMatchDescription>();
    const activeCosmeticLists: CosmeticSourceList[] = [];
    let activeStaticCompiled = 0;
    let advertisingActive = false;

    for (const definition of BUNDLED_FILTER_LISTS) {
      const record = state.subscriptions[definition.id];
      const text = BUNDLED_FILTER_LIST_TEXTS[definition.id] ?? '';
      const parsed = parseFilterList({
        listId: definition.id,
        category: definition.category,
        text,
      });
      const normalized = normalizeParsedList(parsed);
      parsedById.set(definition.id, parsed);
      normalizedById.set(definition.id, normalized);
      parseDiagnostics.push(...parsed.diagnostics);
      normalizeDiagnostics.push(...normalized.diagnostics);

      const localCompile = compileNetworkRules([normalized]);
      compileDiagnostics.push(...localCompile.rejected, ...localCompile.omitted);

      const rulesForRuleset = BUNDLED_RULESET_RULES[definition.rulesetId] ?? localCompile.rules;
      for (const rule of rulesForRuleset) {
        const isYoutubeRule =
          definition.rulesetId === 'advertising' && YOUTUBE_NETWORK_RULE_ID_SET.has(rule.id);
        staticRuleMetadata.set(`${definition.rulesetId}:${rule.id}`, {
          ruleId: rule.id,
          rulesetId: definition.rulesetId,
          actionType: rule.action.type,
          category: definition.category,
          sourceList: isYoutubeRule ? 'OmniShield YouTube protection' : definition.title,
          ruleText: isYoutubeRule
            ? `YouTube ad-request rule ${rule.id}`
            : `Static ${definition.rulesetId} rule ${rule.id}`,
          reason: isYoutubeRule
            ? 'Matched YouTube ad-request rule'
            : `Matched static ${definition.category} rule`,
        });
      }
      const active =
        protectionOn && Boolean(record && record.enabled && state.categories[definition.category]);
      staticRulesets.push({
        id: definition.rulesetId,
        enabled: active,
        rules: rulesForRuleset,
      });
      if (active) {
        activeStaticCompiled += rulesForRuleset.length;
        if (definition.category === 'advertising') {
          advertisingActive = true;
        }
        if (normalized.cosmeticRules.length > 0) {
          activeCosmeticLists.push({
            listId: definition.id,
            listTitle: definition.title,
            category: definition.category,
            rules: normalized.cosmeticRules,
          });
        }
      }

      totalRulesLoaded += parsed.stats.rulesParsed + parsed.stats.rejectedRules;
      rulesParsed += parsed.stats.rulesParsed;
      rulesRejected += parsed.stats.rejectedRules;
      unsupportedRules += parsed.stats.unsupportedRules;
      duplicatesRemoved += normalized.stats.duplicatesRemoved;
    }

    const activeDynamicLists: NormalizedFilterList[] = [];

    for (const id of state.order) {
      const record = state.subscriptions[id];
      if (!record || record.isBundled) {
        continue;
      }
      const text = await this.manager.getListText(id);
      if (text === null) {
        missingContentIds.add(id);
        parseDiagnostics.push({
          code: 'unsupported-syntax',
          severity: 'error',
          listId: id,
          lineNumber: 0,
          rawText: '',
          reason: 'Stored filter-list content is missing and the list was not compiled.',
        });
        continue;
      }
      const parsed = parseFilterList({
        listId: id,
        category: record.category,
        text,
      });
      const normalized = normalizeParsedList(parsed);
      parsedById.set(id, parsed);
      normalizedById.set(id, normalized);
      parseDiagnostics.push(...parsed.diagnostics);
      normalizeDiagnostics.push(...normalized.diagnostics);

      totalRulesLoaded += parsed.stats.rulesParsed + parsed.stats.rejectedRules;
      rulesParsed += parsed.stats.rulesParsed;
      rulesRejected += parsed.stats.rejectedRules;
      unsupportedRules += parsed.stats.unsupportedRules;
      duplicatesRemoved += normalized.stats.duplicatesRemoved;

      if (protectionOn && record.enabled && state.categories[record.category]) {
        activeDynamicLists.push(normalized);
        if (normalized.cosmeticRules.length > 0) {
          activeCosmeticLists.push({
            listId: record.id,
            listTitle: record.title,
            category: record.category,
            rules: normalized.cosmeticRules,
          });
        }
      }
    }

    const customRulesText = state.customRules;
    if (customRulesText.trim()) {
      const parsed = parseFilterList({
        listId: CUSTOM_RULES_LIST_ID,
        category: 'custom',
        text: customRulesText,
      });
      const normalized = normalizeParsedList(parsed);
      parseDiagnostics.push(...parsed.diagnostics);
      normalizeDiagnostics.push(...normalized.diagnostics);
      totalRulesLoaded += parsed.stats.rulesParsed + parsed.stats.rejectedRules;
      rulesParsed += parsed.stats.rulesParsed;
      rulesRejected += parsed.stats.rejectedRules;
      unsupportedRules += parsed.stats.unsupportedRules;
      duplicatesRemoved += normalized.stats.duplicatesRemoved;
      if (protectionOn && state.categories.custom) {
        activeDynamicLists.push(normalized);
        if (normalized.cosmeticRules.length > 0) {
          activeCosmeticLists.push({
            listId: CUSTOM_RULES_LIST_ID,
            listTitle: 'User custom rules',
            category: 'custom',
            rules: normalized.cosmeticRules,
          });
        }
      }
    }

    if (advertisingActive) {
      const youtubeRules: NormalizedCosmeticRule[] = YOUTUBE_COSMETIC_SELECTORS.map(
        (selector, index) => {
          const lineNumber = index + 1;
          const rawText = `${YOUTUBE_COSMETIC_DOMAIN}##${selector}`;
          const source = { listId: 'youtube-protection', lineNumber, rawText };
          return {
            kind: 'cosmetic',
            source,
            category: 'advertising',
            isException: false,
            selector,
            includeDomains: [YOUTUBE_COSMETIC_DOMAIN],
            excludeDomains: [],
            canonicalKey: canonicalCosmeticKey({
              isException: false,
              selector,
              includeDomains: [YOUTUBE_COSMETIC_DOMAIN],
              excludeDomains: [],
            }),
            sources: [source],
          };
        },
      );
      activeCosmeticLists.push({
        listId: 'youtube-protection',
        listTitle: 'OmniShield YouTube protection',
        category: 'advertising',
        rules: youtubeRules,
      });
    }

    const cosmeticCatalog = compileCosmeticRules(activeCosmeticLists);

    const dynamicCompile = compileNetworkRules(activeDynamicLists);
    compileDiagnostics.push(...dynamicCompile.rejected, ...dynamicCompile.omitted);
    duplicatesRemoved += dynamicCompile.stats.duplicatesRemoved;

    const dynamicCompiledByList = new Map<string, number>();
    const dynamicRuleMetadata = new Map<number, RuleMatchDescription>();
    for (const compiled of dynamicCompile.records) {
      for (const listId of compiled.listIds) {
        dynamicCompiledByList.set(listId, (dynamicCompiledByList.get(listId) ?? 0) + 1);
      }
      const listId = compiled.listIds[0] ?? compiled.listId;
      const listTitle =
        listId === CUSTOM_RULES_LIST_ID
          ? 'User custom rules'
          : (state.subscriptions[listId]?.title ?? listId);
      dynamicRuleMetadata.set(compiled.rule.id, {
        ruleId: compiled.rule.id,
        rulesetId: '_dynamic',
        actionType: compiled.rule.action.type,
        category: compiled.category,
        sourceList: listTitle,
        ruleText: compiled.source.rawText,
        reason: `Matched dynamic ${compiled.category} rule`,
      });
    }
    const usedDynamicIds = new Set(dynamicCompile.rules.map((rule) => rule.id));
    const allowlistRules =
      privacyContext.protectionEnabled !== false
        ? buildAllowlistRules(privacyContext.pausedSites, usedDynamicIds)
        : [];
    for (const rule of allowlistRules) {
      const site = rule.condition.initiatorDomains?.[0] ?? rule.condition.requestDomains?.[0] ?? '';
      dynamicRuleMetadata.set(rule.id, {
        ruleId: rule.id,
        rulesetId: '_dynamic',
        actionType: 'allow',
        category: 'custom',
        sourceList: 'Allowlisted sites',
        ruleText: `Pause protection for ${site}`,
        reason: `Protection is paused on ${site}, so OmniShield allows requests matched by its rules for this site.`,
      });
    }
    const disabledYoutubeRuleIds = protectionOn
      ? await this.loadDisabledYoutubeRules()
      : new Set<number>();
    const youtubeExceptionRules: DnrRule[] = [];
    let nextYoutubeExceptionId = 2_099_000_000;
    for (const rule of YOUTUBE_NETWORK_RULES) {
      if (!disabledYoutubeRuleIds.has(rule.id)) {
        continue;
      }
      while (usedDynamicIds.has(nextYoutubeExceptionId)) {
        nextYoutubeExceptionId += 1;
      }
      if (nextYoutubeExceptionId > 0x7fffffff) {
        break;
      }
      const id = nextYoutubeExceptionId;
      nextYoutubeExceptionId += 1;
      usedDynamicIds.add(id);
      youtubeExceptionRules.push({
        id,
        priority: 1_000_001,
        action: { type: 'allow' },
        condition: { ...(rule.condition as DnrRuleCondition) },
      });
      dynamicRuleMetadata.set(id, {
        ruleId: id,
        rulesetId: '_dynamic',
        actionType: 'allow',
        category: 'advertising',
        sourceList: 'OmniShield YouTube protection',
        ruleText: `Disabled YouTube rule ${rule.id}`,
        reason: `YouTube rule ${rule.id} was disabled after a player health issue. Other protection rules remain active.`,
      });
    }
    this.staticRuleMetadata = staticRuleMetadata;
    this.dynamicRuleMetadata = dynamicRuleMetadata;

    const summaries: SubscriptionSummary[] = [];
    for (const id of state.order) {
      const record = state.subscriptions[id];
      if (!record) {
        continue;
      }
      const parsed = parsedById.get(id) ?? null;
      let rulesCompiled = 0;
      if (missingContentIds.has(id)) {
        rulesCompiled = 0;
      } else if (record.isBundled) {
        const definition = BUNDLED_FILTER_LISTS.find((item) => item.id === id);
        const active =
          Boolean(definition) && record.enabled && state.categories[record.category];
        rulesCompiled = active ? (BUNDLED_RULESET_RULES[definition?.rulesetId ?? '']?.length ?? 0) : 0;
      } else if (record.enabled && state.categories[record.category]) {
        rulesCompiled = dynamicCompiledByList.get(id) ?? 0;
      }
      summaries.push(this.buildListSummary(record, parsed, rulesCompiled));
    }

    const dynamicRules: DnrRule[] = [
      ...dynamicCompile.rules,
      ...allowlistRules,
      ...youtubeExceptionRules,
    ];
    const rulesCompiled = activeStaticCompiled + dynamicCompile.stats.compiled;

    const privacyResult = buildPrivacySessionRules({
      protectionEnabled: privacyContext.protectionEnabled,
      trackingProtectionEnabled:
        privacyContext.trackingProtectionEnabled && state.categories.tracking,
      safeParameterRemovalEnabled: privacyContext.safeParameterRemovalEnabled,
      maliciousDomainProtectionEnabled: privacyContext.maliciousDomainProtectionEnabled,
      pausedSites: privacyContext.pausedSites,
      parameterExceptionSites: privacyContext.parameterExceptionSites,
      maliciousDomains: privacyContext.maliciousDomains,
    });
    const sessionRules = privacyResult.rules as unknown as DnrRule[];
    const sessionRuleMetadata = new Map<number, RuleMatchDescription>();
    const counts: PrivacyRuleCounts = {
      trackerRuleCount: 0,
      fingerprintingRuleCount: 0,
      parameterRuleCount: 0,
      maliciousDomainRuleCount: 0,
    };
    for (const meta of privacyResult.metadata as PrivacyRuleMetadata[]) {
      if (meta.kind === 'tracker') {
        counts.trackerRuleCount += 1;
      } else if (meta.kind === 'fingerprinting') {
        counts.fingerprintingRuleCount += 1;
      } else if (meta.kind === 'tracking-parameter') {
        counts.parameterRuleCount += 1;
      } else if (meta.kind === 'malicious-domain') {
        counts.maliciousDomainRuleCount += 1;
      }
      sessionRuleMetadata.set(meta.ruleId, {
        ruleId: meta.ruleId,
        rulesetId: '_session',
        actionType: meta.kind === 'tracking-parameter' ? 'redirect' : 'block',
        category: meta.category,
        sourceList: meta.sourceList,
        ruleText: `Session ${meta.kind} privacy rule ${meta.ruleId}`,
        reason: meta.reason,
        privacyKind: meta.kind,
        ...(meta.removedParameters ? { removedParameters: [...meta.removedParameters] } : {}),
        ...(meta.trackerKind ? { trackerKind: meta.trackerKind } : {}),
      });
    }
    this.sessionRuleMetadata = sessionRuleMetadata;
    this.privacyRuleCounts = counts;

    return {
      desired: {
        staticRulesets,
        dynamicRules,
        sessionRules,
      },
      summaries,
      totals: {
        totalRulesLoaded,
        rulesParsed,
        rulesCompiled,
        rulesRejected,
        unsupportedRules,
        cosmeticRulesCompiled: cosmeticCatalog.stats.hideRules,
        cosmeticRulesRejected: cosmeticCatalog.stats.rejectedRules,
        duplicatesRemoved,
      },
      parseDiagnostics,
      normalizeDiagnostics,
      compileDiagnostics,
      cosmeticCatalog,
      cosmeticDiagnostics: cosmeticCatalog.diagnostics,
    };
  }

  private async installedCounts(): Promise<{
    activeRulesets: string[];
    staticRuleCount: number;
    dynamicRuleCount: number;
  }> {
    try {
      const [enabled, dynamicRules] = await Promise.all([
        this.deps.dnr.getEnabledRulesets(),
        this.deps.dnr.getDynamicRules(),
      ]);
      const activeRulesets = [...enabled].sort();
      const staticRuleCount = activeRulesets.reduce(
        (total, id) => total + (BUNDLED_RULESET_RULES[id]?.length ?? 0),
        0,
      );
      return { activeRulesets, staticRuleCount, dynamicRuleCount: dynamicRules.length };
    } catch {
      return { activeRulesets: [], staticRuleCount: 0, dynamicRuleCount: 0 };
    }
  }

  getState(): Promise<FilterEngineState> {
    return this.enqueue(() => this.getStateInternal());
  }

  private async getStateInternal(): Promise<FilterEngineState> {
    const state = await this.manager.getState();
    const analysis = await this.analyze(state);
    const installed = await this.installedCounts();
    const snapshot = await this.loadSnapshot();

    this.diagnostics = {
      parse: analysis.parseDiagnostics,
      normalize: analysis.normalizeDiagnostics,
      compile: analysis.compileDiagnostics,
      cosmetic: analysis.cosmeticDiagnostics,
      deployment: this.lastDeployment?.diagnostics ?? [],
    };

    return {
      categories: { ...state.categories } as FilterCategoryMap,
      subscriptions: analysis.summaries,
      customRules: state.customRules,
      stats: {
        ...analysis.totals,
        activeRulesets: installed.activeRulesets,
        staticRuleCount: installed.staticRuleCount,
        dynamicRuleCount: installed.dynamicRuleCount,
        updateFailures: state.counters.updateFailures,
        installationFailures: state.counters.installationFailures,
        lastDeploymentStatus: snapshot.lastDeploymentStatus,
        lastDeploymentMessage: snapshot.lastDeploymentMessage,
        lastDeploymentAt: snapshot.lastDeploymentAt,
      },
    };
  }

  synchronize(): Promise<DeploymentResult> {
    return this.enqueue(() => this.synchronizeInternal());
  }

  private async synchronizeInternal(): Promise<DeploymentResult> {
    const state = await this.manager.getState();
    const analysis = await this.analyze(state);
    const result = await this.deployment.deploy(analysis.desired);
    this.lastDeployment = result;
    this.diagnostics = {
      parse: analysis.parseDiagnostics,
      normalize: analysis.normalizeDiagnostics,
      compile: analysis.compileDiagnostics,
      cosmetic: analysis.cosmeticDiagnostics,
      deployment: result.diagnostics,
    };

    await this.persistSnapshot({
      lastDeploymentStatus: result.status,
      lastDeploymentMessage: result.message,
      lastDeploymentAt: this.now().toISOString(),
    });

    if (result.status === 'failed' || result.status === 'rolled-back') {
      await this.manager.recordInstallationFailure();
      await this.emit({
        level: 'error',
        code: 'RULE_INSTALLATION_FAILED',
        message: result.message,
      });
    } else if (result.status === 'applied') {
      await this.emit({
        level: 'info',
        code: 'RULES_DEPLOYED',
        message: result.message,
      });
    }

    return result;
  }

  private async deployAfterMutation(): Promise<void> {
    const result = await this.synchronizeInternal();
    if (result.status === 'failed' || result.status === 'rolled-back') {
      throw new FilteringDeploymentError(result.message);
    }
  }

  initialize(): Promise<void> {
    return this.enqueue(async () => {
      if (this.initialized) {
        return;
      }
      await this.manager.getState();
      try {
        const result = await this.synchronizeInternal();
        // Repeated wake-up/install callbacks do not overwrite a good status
        // with "unchanged" or deploy twice.
        this.initialized = result.status === 'applied' || result.status === 'unchanged';
      } catch (error) {
        await this.manager.recordInstallationFailure();
        await this.emit({
          level: 'error',
          code: 'RULE_INSTALLATION_FAILED',
          message:
            error instanceof Error ? error.message : 'Initial rule deployment failed.',
        });
      }
    });
  }

  private async loadUpdateState(): Promise<StoredUpdateState> {
    const record = await this.deps.storage.get(FILTER_UPDATE_STATE_KEY);
    return sanitizeUpdateState(record[FILTER_UPDATE_STATE_KEY]);
  }

  private async persistUpdateState(state: StoredUpdateState): Promise<void> {
    await this.deps.storage.set({ [FILTER_UPDATE_STATE_KEY]: state });
  }

  private listIsDue(
    record: StoredSubscriptionRecord,
    retry: { attempts: number; nextRetryAt: string | null } | undefined,
    nowMs: number,
    trigger: UpdateTrigger,
  ): boolean {
    if (trigger === 'manual') return true;
    if (retry?.nextRetryAt) {
      const due = Date.parse(retry.nextRetryAt);
      return Number.isFinite(due) && nowMs >= due;
    }
    const last = Date.parse(record.lastAttemptAt ?? record.updatedAt ?? '');
    if (!Number.isFinite(last)) return true;
    return nowMs >= last + FILTER_UPDATE_INTERVAL_HOURS * 3_600_000;
  }

  private async computeNextScheduledCheck(
    updateState: StoredUpdateState,
    nowMs: number,
  ): Promise<string> {
    const subscriptionState = await this.manager.getState();
    const intervalMs = FILTER_UPDATE_INTERVAL_HOURS * 3_600_000;
    let earliest = nowMs + intervalMs;
    for (const id of subscriptionState.order) {
      const record = subscriptionState.subscriptions[id];
      if (!record || record.isBundled || record.sourceType !== 'url' || !record.sourceUrl || !record.enabled) {
        continue;
      }
      const retry = updateState.retry[id];
      if (retry?.nextRetryAt) {
        const retryAt = Date.parse(retry.nextRetryAt);
        if (Number.isFinite(retryAt)) earliest = Math.min(earliest, Math.max(nowMs, retryAt));
        continue;
      }
      const last = Date.parse(record.lastAttemptAt ?? record.updatedAt ?? '');
      if (Number.isFinite(last)) earliest = Math.min(earliest, last + intervalMs);
    }
    return new Date(earliest).toISOString();
  }

  private async runUpdatesInternal(trigger: UpdateTrigger): Promise<void> {
    const now = this.now();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const updateState = await this.loadUpdateState();
    const subscriptionState = await this.manager.getState();
    const urlLists = subscriptionState.order
      .map((id) => subscriptionState.subscriptions[id])
      .filter(
        (record): record is StoredSubscriptionRecord =>
          Boolean(record && !record.isBundled && record.sourceType === 'url' && record.sourceUrl && record.enabled),
      );

    if (trigger === 'scheduled') {
      updateState.lastScheduledCheckAt = nowIso;
    } else {
      updateState.lastManualCheckAt = nowIso;
    }

    const pushHistory = (entry: FilterUpdateHistoryEntry): void => {
      updateState.history.unshift(entry);
      updateState.history = updateState.history.slice(0, FILTER_UPDATE_MAX_HISTORY);
    };

    if (urlLists.length === 0) {
      const steps = createUpdateSteps();
      setUpdateStep(steps, 'schedule', 'ok', `Schedule checked (${trigger}).`);
      setUpdateStep(steps, 'retrieve', 'skipped', 'No enabled URL filter lists are installed.');
      setUpdateStep(steps, 'preserve-last-good', 'ok', 'Bundled lists and custom rules remain active.');
      setUpdateStep(steps, 'record-result', 'ok', 'Recorded that there were no URL lists to update.');
      pushHistory({
        id: updateHistoryId(nowMs, 'all'),
        listId: 'all',
        listTitle: 'URL filter lists',
        trigger,
        startedAt: nowIso,
        finishedAt: nowIso,
        outcome: 'skipped-no-url-lists',
        versionBefore: null,
        versionAfter: null,
        changed: false,
        steps,
        error: null,
      });
      updateState.nextScheduledCheckAt = new Date(nowMs + FILTER_UPDATE_INTERVAL_HOURS * 3_600_000).toISOString();
      await this.persistUpdateState(updateState);
      await this.emit({
        level: 'info',
        code: 'FILTER_UPDATE_CHECK',
        message: 'Update check finished: no enabled URL filter lists are installed.',
      });
      return;
    }

    if (!this.isOnline()) {
      const steps = createUpdateSteps();
      setUpdateStep(steps, 'schedule', 'ok', `Schedule checked (${trigger}).`);
      setUpdateStep(steps, 'retrieve', 'skipped', 'The browser reports that it is offline. No network request was made.');
      setUpdateStep(steps, 'preserve-last-good', 'ok', 'Last-known-good filter lists and installed rules stay active.');
      setUpdateStep(steps, 'record-result', 'ok', 'Recorded the offline skip.');
      pushHistory({
        id: updateHistoryId(nowMs, 'offline'),
        listId: 'all',
        listTitle: 'URL filter lists',
        trigger,
        startedAt: nowIso,
        finishedAt: nowIso,
        outcome: 'skipped-offline',
        versionBefore: null,
        versionAfter: null,
        changed: false,
        steps,
        error: null,
      });
      updateState.nextScheduledCheckAt = new Date(
        nowMs + FILTER_UPDATE_RETRY_BASE_MINUTES * 60_000,
      ).toISOString();
      await this.persistUpdateState(updateState);
      await this.emit({
        level: 'warn',
        code: 'FILTER_UPDATE_OFFLINE',
        message: 'Filter update check skipped because the browser reports it is offline. Core blocking remains active.',
      });
      return;
    }

    let updatedCount = 0;
    let unchangedCount = 0;
    let failedCount = 0;

    for (const initialRecord of urlLists) {
      const id = initialRecord.id;
      const retryInfo = updateState.retry[id];
      if (!this.listIsDue(initialRecord, retryInfo, nowMs, trigger)) {
        continue;
      }
      const startedAt = this.now().toISOString();
      const steps = createUpdateSteps();
      setUpdateStep(
        steps,
        'schedule',
        'ok',
        trigger === 'manual'
          ? 'Manual update requested; schedule and retry backoff bypassed.'
          : 'Scheduled check was due.',
      );
      setUpdateStep(steps, 'retrieve', 'skipped', 'Not completed.');
      setUpdateStep(steps, 'preserve-last-good', 'skipped', 'Not needed.');
      setUpdateStep(steps, 'record-result', 'ok', 'Recorded the update result.');

      const recordFailure = async (
        message: string,
        failureStep: 'retrieve' | 'validate-response' | 'deploy',
      ): Promise<void> => {
        const attempts = (retryInfo?.attempts ?? 0) + 1;
        const delayMinutes = updateRetryDelayMinutes(attempts);
        const nextRetryAt = new Date(this.now().getTime() + delayMinutes * 60_000).toISOString();
        setUpdateStep(steps, failureStep, 'failed', message);
        setUpdateStep(
          steps,
          'preserve-last-good',
          'ok',
          failureStep === 'deploy'
            ? 'Previous list content restored after deployment failure. Last-known-good rules remain active.'
            : 'Last-known-good list content and installed rules stay active.',
        );
        updateState.retry[id] = { attempts, nextRetryAt, lastError: message.slice(0, 500) };
        pushHistory({
          id: updateHistoryId(this.now().getTime(), id),
          listId: id,
          listTitle: initialRecord.title,
          trigger,
          startedAt,
          finishedAt: this.now().toISOString(),
          outcome: 'failed',
          versionBefore: initialRecord.version,
          versionAfter: initialRecord.version,
          changed: false,
          steps,
          error: message.slice(0, 500),
        });
        failedCount += 1;
        await this.emit({
          level: 'warn',
          code: 'FILTER_UPDATE_FAILED',
          message: `Filter list update failed for ${initialRecord.title}. The last-known-good list stays active. Next retry in ${delayMinutes} minutes.`,
        });
      };

      try {
        const refresh = await this.manager.refreshSubscriptionDetailed(id);
        setUpdateStep(steps, 'retrieve', 'ok', 'Filter list downloaded with credentials omitted and a 15-second timeout.');
        setUpdateStep(steps, 'validate-response', 'ok', 'Response size, text type and basic format passed validation.');
        setUpdateStep(steps, 'integrity-format', 'ok', 'List integrity and expected filter-list format passed validation.');
        setUpdateStep(steps, 'parse-rules', 'ok', 'Rules parsed as data only. No downloaded code was executed.');
        setUpdateStep(steps, 'duplicates-unsupported', 'ok', 'Duplicates, conflicts and unsupported rules recorded by the parser and normalizer.');

        if (!refresh.changed) {
          setUpdateStep(steps, 'compile-rules', 'skipped', 'Content is identical to the last-known-good list.');
          setUpdateStep(steps, 'validate-capacity', 'skipped', 'No configuration change was needed.');
          setUpdateStep(steps, 'deploy', 'skipped', 'No deployment was needed.');
          setUpdateStep(steps, 'verify-deployment', 'skipped', 'No deployment was needed.');
          setUpdateStep(steps, 'preserve-last-good', 'ok', 'Last-known-good list content stays active.');
          delete updateState.retry[id];
          unchangedCount += 1;
          pushHistory({
            id: updateHistoryId(this.now().getTime(), id),
            listId: id,
            listTitle: refresh.state.subscriptions[id]?.title ?? initialRecord.title,
            trigger,
            startedAt,
            finishedAt: this.now().toISOString(),
            outcome: 'unchanged',
            versionBefore: refresh.previousVersion,
            versionAfter: refresh.newVersion,
            changed: false,
            steps,
            error: null,
          });
          await this.persistUpdateState(updateState);
          continue;
        }

        let deploymentMessage = 'Deployment did not run.';
        let deploymentStatus: 'applied' | 'unchanged' | 'failed' | 'rolled-back' = 'failed';
        try {
          const deployment = await this.synchronizeInternal();
          deploymentStatus = deployment.status;
          deploymentMessage = deployment.message;
          setUpdateStep(
            steps,
            'compile-rules',
            'ok',
            `Rules compiled with ${this.diagnostics.compile.length} compile diagnostic(s). Unsupported rules were skipped safely.`,
          );
          setUpdateStep(
            steps,
            'duplicates-unsupported',
            'ok',
            `Normalization and duplicate checks finished with ${this.diagnostics.normalize.length} diagnostic(s).`,
          );
          setUpdateStep(
            steps,
            'validate-capacity',
            deploymentStatus === 'failed' && /limit|capacity|quota/i.test(deploymentMessage)
              ? 'failed'
              : 'ok',
            deploymentStatus === 'failed' && /limit|capacity|quota/i.test(deploymentMessage)
              ? deploymentMessage
              : 'Static, dynamic, session, regex and unsafe-rule limits were checked.',
          );
        } catch (error) {
          deploymentMessage = error instanceof Error ? error.message : 'Deployment failed.';
        }

        if (deploymentStatus === 'applied' || deploymentStatus === 'unchanged') {
          setUpdateStep(steps, 'deploy', 'ok', `New rules deployed (${deploymentStatus}).`);
          setUpdateStep(steps, 'verify-deployment', 'ok', deploymentMessage);
          setUpdateStep(steps, 'preserve-last-good', 'ok', 'New rules verified before the update was recorded as successful.');
          delete updateState.retry[id];
          updatedCount += 1;
          const versionAfter = refresh.newVersion; 
          const title = refresh.state.subscriptions[id]?.title ?? initialRecord.title;
          pushHistory({
            id: updateHistoryId(this.now().getTime(), id),
            listId: id,
            listTitle: title,
            trigger,
            startedAt,
            finishedAt: this.now().toISOString(),
            outcome: 'updated',
            versionBefore: refresh.previousVersion,
            versionAfter,
            changed: true,
            steps,
            error: null,
          });
          const changedSummary =
            refresh.previousVersion === versionAfter
              ? 'List content changed; version metadata stayed the same.'
              : `Updated from ${refresh.previousVersion ?? 'unversioned'} to ${versionAfter ?? 'unversioned'}.`;
          updateState.changelog.unshift({
            timestamp: this.now().toISOString(),
            listId: id,
            listTitle: title,
            versionBefore: refresh.previousVersion,
            versionAfter,
            summary: `${changedSummary} ${deploymentMessage}`.slice(0, 500),
          });
          updateState.changelog = updateState.changelog.slice(0, FILTER_UPDATE_MAX_CHANGELOG);
          await this.persistUpdateState(updateState);
          continue;
        }

        await this.manager.rollbackSubscriptionRefresh(
          id,
          refresh.previousRecord,
          refresh.previousContent,
          deploymentMessage,
        );
        setUpdateStep(steps, 'deploy', 'failed', deploymentMessage);
        setUpdateStep(
          steps,
          'verify-deployment',
          'failed',
          deploymentStatus === 'rolled-back'
            ? 'Verification failed; previous installed rules were restored.'
            : 'Deployment failed; previous installed rules remain active.',
        );
        setUpdateStep(steps, 'preserve-last-good', 'ok', 'Previous list content restored after deployment failure. Last-known-good rules remain active.');
        await recordFailure(deploymentMessage, 'deploy');
        await this.persistUpdateState(updateState);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The filter list could not be updated.';
        const networkStep = /could not be downloaded|timed out|insecure URL|HTTP \d/i.test(message);
        if (!networkStep) {
          setUpdateStep(steps, 'retrieve', 'ok', 'Filter list downloaded.');
        }
        await recordFailure(message, networkStep ? 'retrieve' : 'validate-response');
        await this.persistUpdateState(updateState);
      }
    }

    updateState.nextScheduledCheckAt = await this.computeNextScheduledCheck(updateState, nowMs);
    await this.persistUpdateState(updateState);
    await this.emit({
      level: failedCount > 0 ? 'warn' : 'info',
      code: 'FILTER_UPDATE_CHECK',
      message: `Filter update check finished: ${updatedCount} updated, ${unchangedCount} unchanged, ${failedCount} failed. Last-known-good data remains active.`,
    });
  }

  runScheduledUpdates(): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadUpdateState();
      const nowMs = this.now().getTime();
      if (state.nextScheduledCheckAt) {
        const next = Date.parse(state.nextScheduledCheckAt);
        if (Number.isFinite(next) && nowMs < next) {
          return;
        }
      }
      await this.runUpdatesInternal('scheduled');
    });
  }

  runFilterUpdates(trigger: UpdateTrigger = 'manual'): Promise<void> {
    return this.enqueue(() => this.runUpdatesInternal(trigger));
  }

  async getUpdateCentreState(): Promise<FilterUpdateCentreState> {
    const state = await this.loadUpdateState();
    const subscriptionState = await this.manager.getState();
    const retry: FilterUpdateRetryState[] = Object.entries(state.retry).map(([listId, entry]) => ({
      listId,
      listTitle: subscriptionState.subscriptions[listId]?.title ?? listId,
      attempts: entry.attempts,
      nextRetryAt: entry.nextRetryAt,
      lastError: entry.lastError,
    }));
    return {
      schedule: {
        intervalHours: FILTER_UPDATE_INTERVAL_HOURS,
        retryBaseMinutes: FILTER_UPDATE_RETRY_BASE_MINUTES,
        retryMaxMinutes: FILTER_UPDATE_RETRY_MAX_MINUTES,
        lastScheduledCheckAt: state.lastScheduledCheckAt,
        lastManualCheckAt: state.lastManualCheckAt,
        nextScheduledCheckAt:
          state.nextScheduledCheckAt ??
          new Date(this.now().getTime() + FILTER_UPDATE_INTERVAL_HOURS * 3_600_000).toISOString(),
      },
      history: state.history.map((entry) => ({ ...entry, steps: entry.steps.map((step) => ({ ...step })) })),
      changelog: state.changelog.map((entry) => ({ ...entry })),
      retry,
    };
  }

  private async mutate(task: () => Promise<void>): Promise<void> {
    await task();
    await this.deployAfterMutation();
  }

  addSubscriptionUrl(url: string, category: RuleCategory): Promise<void> {
    return this.enqueue(() => this.mutate(() => this.manager.addFromUrl(url, category).then(() => undefined)));
  }

  importSubscriptionFile(
    fileName: string,
    text: string,
    category: RuleCategory,
  ): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.importFile(fileName, text, category).then(() => undefined)),
    );
  }

  refreshSubscription(id: string): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.refreshSubscription(id).then(() => undefined)),
    );
  }

  removeSubscription(id: string): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.removeSubscription(id).then(() => undefined)),
    );
  }

  setSubscriptionEnabled(id: string, enabled: boolean): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.setSubscriptionEnabled(id, enabled).then(() => undefined)),
    );
  }

  setCategoryEnabled(category: RuleCategory, enabled: boolean): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.setCategoryEnabled(category, enabled).then(() => undefined)),
    );
  }

  setCustomRules(text: string): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.setCustomRules(text).then(() => undefined)),
    );
  }

  resetToDefaults(): Promise<void> {
    return this.enqueue(() =>
      this.mutate(() => this.manager.resetToDefaults().then(() => undefined)),
    );
  }

  describeRuleMatch(ruleId: number, rulesetId: string): RuleMatchDescription | null {
    if (rulesetId && rulesetId !== '_dynamic' && rulesetId !== '_session') {
      const staticInfo = this.staticRuleMetadata.get(`${rulesetId}:${ruleId}`);
      if (staticInfo) {
        return staticInfo;
      }
    }
    if (rulesetId === '_session') {
      return this.sessionRuleMetadata.get(ruleId) ?? null;
    }
    return this.dynamicRuleMetadata.get(ruleId) ?? null;
  }

  private async loadDisabledYoutubeRules(): Promise<Set<number>> {
    try {
      const record = await this.deps.storage.get(YOUTUBE_DISABLED_RULES_KEY);
      const raw = record[YOUTUBE_DISABLED_RULES_KEY];
      if (!Array.isArray(raw)) {
        return new Set();
      }
      return new Set(
        raw.filter(
          (id): id is number => typeof id === 'number' && YOUTUBE_NETWORK_RULE_ID_SET.has(id),
        ),
      );
    } catch {
      return new Set();
    }
  }

  async getDisabledYoutubeRules(): Promise<number[]> {
    return [...(await this.loadDisabledYoutubeRules())].sort((a, b) => a - b);
  }

  /**
   * Disable one narrow YouTube network rule after a player health issue.
   * A high-priority dynamic allow rule overrides only that rule; all other
   * protection rules stay active. The choice persists in local storage.
   */
  disableYoutubeRule(ruleId: number): Promise<boolean> {
    return this.enqueue(async () => {
      if (!YOUTUBE_NETWORK_RULE_ID_SET.has(ruleId)) {
        return false;
      }
      const current = await this.loadDisabledYoutubeRules();
      if (current.has(ruleId)) {
        return false;
      }
      const next = new Set(current);
      next.add(ruleId);
      const stored = [...next].sort((a, b) => a - b);
      const previous = [...current].sort((a, b) => a - b);
      await this.deps.storage.set({ [YOUTUBE_DISABLED_RULES_KEY]: stored });
      const result = await this.synchronizeInternal();
      if (result.status === 'failed' || result.status === 'rolled-back') {
        await this.deps.storage.set({ [YOUTUBE_DISABLED_RULES_KEY]: previous });
        return false;
      }
      return true;
    });
  }

  getPrivacyRuleCounts(): PrivacyRuleCounts {
    return { ...this.privacyRuleCounts };
  }

  getDiagnostics(): FilterEngineDiagnostics {
    return this.diagnostics;
  }

  /** Return the number of session rules installed by the browser for privacy protection. */
  async getInstalledPrivacySessionRuleCount(): Promise<number> {
    try {
      return (await this.deps.dnr.getSessionRules()).length;
    } catch {
      return 0;
    }
  }

  getCosmeticConfig(input: ResolveCosmeticConfigInput): Promise<ResolvedCosmeticConfig> {
    return this.enqueue(async () => {
      const state = await this.manager.getState();
      const analysis = await this.analyze(state);
      this.diagnostics = {
        ...this.diagnostics,
        cosmetic: analysis.cosmeticDiagnostics,
      };
      return resolveCosmeticPageConfig(analysis.cosmeticCatalog, input);
    });
  }

  getLastDeployment(): DeploymentResult | null {
    return this.lastDeployment;
  }

  isSubscriptionError(error: unknown): error is SubscriptionError {
    return error instanceof SubscriptionError;
  }
}
