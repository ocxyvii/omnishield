import type {
  CosmeticPauseReason,
  CosmeticRuleSource,
  DisabledCosmeticRule,
  RuleCategory,
  TemporaryCosmeticException,
} from '@omnishield/shared';
import type { NormalizedCosmeticRule } from '../normalizer/index';

export interface CosmeticSourceList {
  listId: string;
  listTitle: string;
  category: RuleCategory;
  rules: NormalizedCosmeticRule[];
}

export interface CompiledCosmeticRule {
  ruleKey: string;
  selector: string;
  category: RuleCategory;
  generic: boolean;
  isException: boolean;
  includeDomains: string[];
  excludeDomains: string[];
  sources: CosmeticRuleSource[];
}

export type CosmeticCompileDiagnosticCode = 'unsafe-selector' | 'rule-limit';
export const MAX_COMPILED_COSMETIC_RULES = 5000;

export interface CosmeticCompileDiagnostic {
  code: CosmeticCompileDiagnosticCode;
  severity: 'warn' | 'error';
  listId: string;
  listTitle: string;
  lineNumber: number;
  rawText: string;
  selector: string;
  ruleKey: string;
  reason: string;
}

export interface CosmeticCompileStats {
  hideRules: number;
  exceptionRules: number;
  genericRules: number;
  domainRules: number;
  rejectedRules: number;
}

export interface CosmeticCatalog {
  hideRules: CompiledCosmeticRule[];
  exceptionRules: CompiledCosmeticRule[];
  diagnostics: CosmeticCompileDiagnostic[];
  stats: CosmeticCompileStats;
}

export interface ResolveCosmeticConfigInput {
  hostname: string;
  protectionEnabled: boolean;
  pausedSites: readonly string[];
  cosmeticDisabledSites: readonly string[];
  temporaryCosmeticExceptions: readonly TemporaryCosmeticException[];
  disabledCosmeticRules: readonly DisabledCosmeticRule[];
  now?: Date;
}

export interface ResolvedCosmeticConfig {
  revision: string;
  hostname: string;
  enabled: boolean;
  pauseReason: CosmeticPauseReason;
  temporaryExceptionExpiresAt: string | null;
  rules: {
    ruleKey: string;
    selector: string;
    category: RuleCategory;
    generic: boolean;
    sources: CosmeticRuleSource[];
  }[];
  disabledRuleKeys: string[];
}
