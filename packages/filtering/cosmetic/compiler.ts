import type { CosmeticRuleSource, RuleCategory } from '@omnishield/shared';
import type { NormalizedCosmeticRule } from '../normalizer/index';
import { assessCosmeticSelector } from './safety';
import {
  MAX_COMPILED_COSMETIC_RULES,
  type CompiledCosmeticRule,
  type CosmeticCatalog,
  type CosmeticCompileDiagnostic,
  type CosmeticSourceList,
  type CosmeticCompileStats,
} from './types';

const MAX_SOURCES_PER_RULE = 32;

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function toSourceLocation(
  listId: string,
  listTitle: string,
  rule: NormalizedCosmeticRule,
): CosmeticRuleSource[] {
  const locations: CosmeticRuleSource[] = [];
  for (const source of rule.sources) {
    locations.push({
      listId,
      listTitle,
      lineNumber: source.lineNumber,
      rawText: source.rawText,
    });
  }
  if (locations.length === 0) {
    locations.push({
      listId,
      listTitle,
      lineNumber: rule.source.lineNumber,
      rawText: rule.source.rawText,
    });
  }
  return locations.slice(0, MAX_SOURCES_PER_RULE);
}

/**
 * Compile normalized cosmetic rules from active lists into a deterministic
 * catalog. Rules with the same canonical key are merged across lists while
 * retaining every origin location.
 */
export function compileCosmeticRules(lists: readonly CosmeticSourceList[]): CosmeticCatalog {
  const byKey = new Map<
    string,
    {
      ruleKey: string;
      selector: string;
      category: RuleCategory;
      generic: boolean;
      isException: boolean;
      includeDomains: string[];
      excludeDomains: string[];
      sources: CosmeticRuleSource[];
      sourceKeys: Set<string>;
    }
  >();

  for (const list of lists) {
    for (const rule of list.rules) {
      const existing = byKey.get(rule.canonicalKey);
      const locations = toSourceLocation(list.listId, list.listTitle, rule);
      if (existing) {
        for (const location of locations) {
          const key = `${location.listId}:${location.lineNumber}`;
          if (!existing.sourceKeys.has(key) && existing.sources.length < MAX_SOURCES_PER_RULE) {
            existing.sourceKeys.add(key);
            existing.sources.push(location);
          }
        }
        continue;
      }
      const generic = rule.includeDomains.length === 0;
      byKey.set(rule.canonicalKey, {
        ruleKey: rule.canonicalKey,
        selector: rule.selector,
        category: rule.category ?? list.category,
        generic,
        isException: rule.isException,
        includeDomains: [...rule.includeDomains],
        excludeDomains: [...rule.excludeDomains],
        sources: locations,
        sourceKeys: new Set(locations.map((location) => `${location.listId}:${location.lineNumber}`)),
      });
    }
  }

  const sorted = [...byKey.values()].sort((left, right) =>
    compareStrings(left.ruleKey, right.ruleKey),
  );
  const hideRules: CompiledCosmeticRule[] = [];
  const exceptionRules: CompiledCosmeticRule[] = [];
  const diagnostics: CosmeticCompileDiagnostic[] = [];

  for (const entry of sorted) {
    if (entry.isException && exceptionRules.length >= MAX_COMPILED_COSMETIC_RULES) {
      for (const source of entry.sources) {
        diagnostics.push({
          code: 'rule-limit',
          severity: 'warn',
          listId: source.listId,
          listTitle: source.listTitle,
          lineNumber: source.lineNumber,
          rawText: source.rawText,
          selector: entry.selector,
          ruleKey: entry.ruleKey,
          reason: `The cosmetic rule limit of ${MAX_COMPILED_COSMETIC_RULES} was reached.`,
        });
      }
      continue;
    }
    if (!entry.isException && hideRules.length >= MAX_COMPILED_COSMETIC_RULES) {
      for (const source of entry.sources) {
        diagnostics.push({
          code: 'rule-limit',
          severity: 'warn',
          listId: source.listId,
          listTitle: source.listTitle,
          lineNumber: source.lineNumber,
          rawText: source.rawText,
          selector: entry.selector,
          ruleKey: entry.ruleKey,
          reason: `The cosmetic rule limit of ${MAX_COMPILED_COSMETIC_RULES} was reached.`,
        });
      }
      continue;
    }
    if (!entry.isException) {
      const assessment = assessCosmeticSelector({
        selector: entry.selector,
        includeDomains: entry.includeDomains,
        isException: false,
      });
      if (!assessment.safe) {
        for (const source of entry.sources) {
          diagnostics.push({
            code: 'unsafe-selector',
            severity: 'warn',
            listId: source.listId,
            listTitle: source.listTitle,
            lineNumber: source.lineNumber,
            rawText: source.rawText,
            selector: entry.selector,
            ruleKey: entry.ruleKey,
            reason: assessment.reason ?? 'The cosmetic selector did not pass the safety check.',
          });
        }
        continue;
      }
    } else {
      const assessment = assessCosmeticSelector({
        selector: entry.selector,
        includeDomains: entry.includeDomains,
        isException: true,
      });
      if (!assessment.safe) {
        for (const source of entry.sources) {
          diagnostics.push({
            code: 'unsafe-selector',
            severity: 'warn',
            listId: source.listId,
            listTitle: source.listTitle,
            lineNumber: source.lineNumber,
            rawText: source.rawText,
            selector: entry.selector,
            ruleKey: entry.ruleKey,
            reason: assessment.reason ?? 'The cosmetic exception selector is not valid.',
          });
        }
        continue;
      }
    }

    const compiled: CompiledCosmeticRule = {
      ruleKey: entry.ruleKey,
      selector: entry.selector,
      category: entry.category,
      generic: entry.generic,
      isException: entry.isException,
      includeDomains: entry.includeDomains,
      excludeDomains: entry.excludeDomains,
      sources: entry.sources,
    };
    if (entry.isException) {
      exceptionRules.push(compiled);
    } else {
      hideRules.push(compiled);
    }
  }

  const stats: CosmeticCompileStats = {
    hideRules: hideRules.length,
    exceptionRules: exceptionRules.length,
    genericRules: hideRules.filter((rule) => rule.generic).length,
    domainRules: hideRules.filter((rule) => !rule.generic).length,
    rejectedRules: diagnostics.length,
  };

  return { hideRules, exceptionRules, diagnostics, stats };
}
