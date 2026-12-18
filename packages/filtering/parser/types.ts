import type { NetworkResourceType, RuleCategory, SafeRedirectToken } from '../types';

export interface SourceLocation {
  listId: string;
  lineNumber: number;
  rawText: string;
}

export type ParseDiagnosticCode =
  | 'invalid-syntax'
  | 'invalid-domain'
  | 'invalid-regex'
  | 'invalid-selector'
  | 'unsupported-option'
  | 'unsupported-cosmetic'
  | 'unsupported-directive'
  | 'unsupported-syntax'
  | 'unsupported-domain'
  | 'too-long';

export interface ParseDiagnostic {
  code: ParseDiagnosticCode;
  severity: 'warn' | 'error';
  listId: string;
  lineNumber: number;
  rawText: string;
  reason: string;
  option?: string;
}

export interface NetworkPattern {
  raw: string;
  kind: 'url-pattern' | 'regex';
  value: string;
  anchors: {
    domain: boolean;
    start: boolean;
    end: boolean;
  };
}

export type PartyCondition = 'any' | 'first-party' | 'third-party';

export interface NetworkRuleOptions {
  includedTypes: NetworkResourceType[];
  excludedTypes: NetworkResourceType[];
  party: PartyCondition;
  includeDomains: string[];
  excludeDomains: string[];
  excludedRequestDomains: string[];
  matchCase: boolean;
  important: boolean;
  redirect: SafeRedirectToken | null;
  documentException: boolean;
}

export interface NetworkRule {
  kind: 'network';
  source: SourceLocation;
  category: RuleCategory;
  isException: boolean;
  pattern: NetworkPattern;
  options: NetworkRuleOptions;
}

export interface CosmeticRule {
  kind: 'cosmetic';
  source: SourceLocation;
  category: RuleCategory;
  isException: boolean;
  selector: string;
  includeDomains: string[];
  excludeDomains: string[];
}

export type ParsedRule = NetworkRule | CosmeticRule;

export interface FilterListMetadata {
  title?: string;
  homepage?: string;
  licence?: string;
  version?: string;
  expires?: string;
  redirect?: string;
  lastModified?: string;
}

export interface ParseStats {
  totalLines: number;
  blankLines: number;
  comments: number;
  rulesParsed: number;
  networkRules: number;
  networkExceptions: number;
  cosmeticRules: number;
  cosmeticExceptions: number;
  rejectedRules: number;
  unsupportedRules: number;
}

export interface ParsedFilterList {
  listId: string;
  category: RuleCategory;
  metadata: FilterListMetadata;
  rules: ParsedRule[];
  diagnostics: ParseDiagnostic[];
  stats: ParseStats;
}

export interface ParseFilterListInput {
  listId: string;
  category: RuleCategory;
  text: string;
}
