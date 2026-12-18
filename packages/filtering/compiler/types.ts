import type { SourceLocation } from '../parser/types';
import type { RuleCategory } from '../types';

export type DnrActionType = 'block' | 'allow' | 'allowAllRequests' | 'redirect';

export interface DnrQueryTransform {
  removeParams?: string[];
}

export interface DnrUrlTransform {
  queryTransform?: DnrQueryTransform;
}

export interface DnrRuleAction {
  type: DnrActionType;
  redirect?: {
    extensionPath?: string;
    transform?: DnrUrlTransform;
  };
}

export interface DnrRuleCondition {
  urlFilter?: string;
  regexFilter?: string;
  isUrlFilterCaseSensitive?: boolean;
  resourceTypes?: string[];
  excludedResourceTypes?: string[];
  domainType?: 'firstParty' | 'thirdParty';
  initiatorDomains?: string[];
  excludedInitiatorDomains?: string[];
  requestDomains?: string[];
  excludedRequestDomains?: string[];
  requestMethods?: string[];
  excludedRequestMethods?: string[];
}

export interface DnrRule {
  id: number;
  priority: number;
  action: DnrRuleAction;
  condition: DnrRuleCondition;
}

export interface DnrCompileLimits {
  maxRules: number;
  maxRegexRules: number;
  maxUnsafeRules: number;
}

export const DEFAULT_COMPILE_LIMITS: DnrCompileLimits = {
  maxRules: 30_000,
  maxRegexRules: 1_000,
  maxUnsafeRules: 5_000,
};

export const DNR_LIMITS = Object.freeze({
  MAX_NUMBER_OF_STATIC_RULESETS: 100,
  MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 50,
  GUARANTEED_MINIMUM_STATIC_RULES: 30_000,
  MAX_NUMBER_OF_DYNAMIC_RULES: 30_000,
  MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES: 5_000,
  MAX_NUMBER_OF_SESSION_RULES: 5_000,
  MAX_NUMBER_OF_UNSAFE_SESSION_RULES: 5_000,
  MAX_NUMBER_OF_REGEX_RULES: 1_000,
  MAX_RULE_REGEX_BYTES: 2048,
  PRIORITY_BASE: 10,
  PRIORITY_EXCEPTION_BONUS: 2,
  PRIORITY_IMPORTANT_BASE: 100,
  PRIORITY_BROAD_EXCEPTION: 5,
});

export type CompileDiagnosticCode =
  | 'compile-rejected'
  | 'invalid-url-filter'
  | 'invalid-regex'
  | 'unsupported-regex'
  | 'unsupported-action'
  | 'quota-exceeded'
  | 'cosmetic-not-deployed';

export interface CompileDiagnostic {
  code: CompileDiagnosticCode;
  severity: 'info' | 'warn' | 'error';
  listId: string;
  lineNumber: number;
  rawText: string;
  reason: string;
}

export interface CompiledRuleRecord {
  rule: DnrRule;
  canonicalKey: string;
  category: RuleCategory;
  listId: string;
  listIds: string[];
  source: SourceLocation;
  sources: SourceLocation[];
  isException: boolean;
  isRegex: boolean;
  isUnsafe: boolean;
  priority: number;
  specificity: number;
}

export interface CompileStats {
  inputRules: number;
  compiled: number;
  rejected: number;
  omitted: number;
  duplicatesRemoved: number;
  regexRules: number;
  unsafeRules: number;
  cosmeticRulesOmitted: number;
  quotaOmitted: number;
}

export interface DnrRulesetPartition {
  id: string;
  rules: DnrRule[];
}

export interface CompileResult {
  rules: DnrRule[];
  rulesets: DnrRulesetPartition[];
  records: CompiledRuleRecord[];
  rejected: CompileDiagnostic[];
  omitted: CompileDiagnostic[];
  stats: CompileStats;
}

export interface CompileNetworkRulesOptions {
  limits?: Partial<DnrCompileLimits>;
  maxRulesPerRuleset?: number;
}
