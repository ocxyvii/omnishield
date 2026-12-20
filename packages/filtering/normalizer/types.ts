import type {
  CosmeticRule,
  FilterListMetadata,
  NetworkRule,
  SourceLocation,
} from '../parser/types';
import type { RuleCategory } from '../types';

export const MAX_RULE_SOURCES = 32;

export interface NormalizedNetworkRule extends NetworkRule {
  canonicalKey: string;
  specificity: number;
  sources: SourceLocation[];
}

export interface NormalizedCosmeticRule extends CosmeticRule {
  canonicalKey: string;
  sources: SourceLocation[];
}

export type NormalizeDiagnosticCode =
  | 'duplicate-rule'
  | 'conflicting-rules'
  | 'broad-exception';

export interface NormalizeDiagnostic {
  code: NormalizeDiagnosticCode;
  severity: 'info' | 'warn';
  listId: string;
  lineNumber: number;
  rawText: string;
  reason: string;
  related?: {
    listId: string;
    lineNumber: number;
    rawText: string;
  };
}

export interface NormalizeStats {
  inputRules: number;
  networkRules: number;
  networkExceptions: number;
  cosmeticRules: number;
  cosmeticExceptions: number;
  duplicatesRemoved: number;
  conflicts: number;
  broadExceptions: number;
}

export interface NormalizedFilterList {
  listId: string;
  category: RuleCategory;
  metadata: FilterListMetadata;
  networkRules: NormalizedNetworkRule[];
  cosmeticRules: NormalizedCosmeticRule[];
  diagnostics: NormalizeDiagnostic[];
  stats: NormalizeStats;
}
