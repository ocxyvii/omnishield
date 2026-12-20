import type { NetworkRule, ParsedFilterList } from '../parser/types';
import {
  MAX_RULE_SOURCES,
  type NormalizedCosmeticRule,
  type NormalizedFilterList,
  type NormalizedNetworkRule,
  type NormalizeDiagnostic,
  type NormalizeStats,
} from './types';

/**
 * Stable canonical representation of a network rule. Equivalent rules with
 * different option order or domain order produce the same key.
 */
export function canonicalNetworkKey(rule: NetworkRule): string {
  const patternPart =
    rule.pattern.kind === 'regex'
      ? `regex:${rule.pattern.value}`
      : `pattern:${rule.pattern.anchors.domain ? 'd' : ''}:${rule.pattern.anchors.start ? 's' : ''}:${
          rule.pattern.anchors.end ? 'e' : ''
        }:${rule.pattern.value}`;

  return [
    rule.isException ? 'exception' : 'block',
    patternPart,
    `party=${rule.options.party}`,
    `types=${rule.options.includedTypes.join(',')}`,
    `excludeTypes=${rule.options.excludedTypes.join(',')}`,
    `domains=${rule.options.includeDomains.join(',')}`,
    `excludeDomains=${rule.options.excludeDomains.join(',')}`,
    `denyallow=${rule.options.excludedRequestDomains.join(',')}`,
    `case=${rule.options.matchCase ? 1 : 0}`,
    `important=${rule.options.important ? 1 : 0}`,
    `redirect=${rule.options.redirect ?? ''}`,
    `document=${rule.options.documentException ? 1 : 0}`,
  ].join('|');
}

export function canonicalCosmeticKey(rule: {
  isException: boolean;
  selector: string;
  includeDomains: readonly string[];
  excludeDomains: readonly string[];
}): string {
  return [
    rule.isException ? '#@#' : '##',
    `domains=${rule.includeDomains.join(',')}`,
    `exclude=${rule.excludeDomains.join(',')}`,
    `selector=${rule.selector}`,
  ].join('|');
}

/**
 * Deterministic specificity score from 0 to 15.
 * It drives declarativeNetRequest priority so a specific block rule can
 * outrank an overly broad exception while matching exceptions still win.
 */
export function computeSpecificity(rule: NetworkRule): number {
  let score = 0;
  if (rule.pattern.kind === 'regex') {
    score += 3;
  } else {
    if (rule.pattern.anchors.domain) {
      score += 3;
    }
    if (rule.pattern.value.includes('/')) {
      score += 3;
    }
    if (rule.pattern.anchors.start || rule.pattern.anchors.end) {
      score += 2;
    }
    if (rule.pattern.value.length >= 16) {
      score += 1;
    }
    if (rule.pattern.value.length >= 32) {
      score += 1;
    }
  }
  score += Math.min(rule.options.includeDomains.length, 4);
  score += Math.min(rule.options.excludeDomains.length, 2);
  if (rule.options.party !== 'any') {
    score += 1;
  }
  if (rule.options.includedTypes.length > 0 || rule.options.excludedTypes.length > 0) {
    score += 1;
  }
  if (rule.options.excludedRequestDomains.length > 0) {
    score += 1;
  }
  return Math.min(score, 15);
}

function conflictSignature(rule: NormalizedNetworkRule): string {
  return canonicalNetworkKey({
    ...rule,
    isException: false,
    options: {
      ...rule.options,
      important: false,
      redirect: null,
    },
  });
}

function isBroadException(rule: NormalizedNetworkRule): boolean {
  return (
    rule.isException &&
    rule.pattern.kind === 'url-pattern' &&
    rule.pattern.value === '*' &&
    rule.options.includeDomains.length === 0
  );
}

export function normalizeParsedList(parsed: ParsedFilterList): NormalizedFilterList {
  const diagnostics: NormalizeDiagnostic[] = [];
  const networkByKey = new Map<string, NormalizedNetworkRule>();
  const cosmeticByKey = new Map<string, NormalizedCosmeticRule>();
  let duplicatesRemoved = 0;

  for (const rule of parsed.rules) {
    if (rule.kind === 'network') {
      const key = canonicalNetworkKey(rule);
      const existing = networkByKey.get(key);
      if (existing) {
        if (existing.sources.length < MAX_RULE_SOURCES) {
          existing.sources.push(rule.source);
        }
        duplicatesRemoved += 1;
        diagnostics.push({
          code: 'duplicate-rule',
          severity: 'info',
          listId: rule.source.listId,
          lineNumber: rule.source.lineNumber,
          rawText: rule.source.rawText,
          reason: 'Duplicate rule removed during normalization.',
          related: {
            listId: existing.source.listId,
            lineNumber: existing.source.lineNumber,
            rawText: existing.source.rawText,
          },
        });
        continue;
      }
      networkByKey.set(key, {
        ...rule,
        canonicalKey: key,
        specificity: computeSpecificity(rule),
        sources: [rule.source],
      });
    } else {
      const key = canonicalCosmeticKey(rule);
      const existing = cosmeticByKey.get(key);
      if (existing) {
        if (existing.sources.length < MAX_RULE_SOURCES) {
          existing.sources.push(rule.source);
        }
        duplicatesRemoved += 1;
        diagnostics.push({
          code: 'duplicate-rule',
          severity: 'info',
          listId: rule.source.listId,
          lineNumber: rule.source.lineNumber,
          rawText: rule.source.rawText,
          reason: 'Duplicate cosmetic rule removed during normalization.',
          related: {
            listId: existing.source.listId,
            lineNumber: existing.source.lineNumber,
            rawText: existing.source.rawText,
          },
        });
        continue;
      }
      cosmeticByKey.set(key, {
        ...rule,
        canonicalKey: key,
        sources: [rule.source],
      });
    }
  }

  const compareKeys = (left: string, right: string): number =>
    left < right ? -1 : left > right ? 1 : 0;
  const networkRules = [...networkByKey.values()].sort(
    (left, right) =>
      compareKeys(left.canonicalKey, right.canonicalKey) ||
      left.source.lineNumber - right.source.lineNumber,
  );
  const cosmeticRules = [...cosmeticByKey.values()].sort(
    (left, right) =>
      compareKeys(left.canonicalKey, right.canonicalKey) ||
      left.source.lineNumber - right.source.lineNumber,
  );

  const blockingBySignature = new Map<string, NormalizedNetworkRule>();
  for (const rule of networkRules) {
    if (!rule.isException) {
      const signature = conflictSignature(rule);
      if (!blockingBySignature.has(signature)) {
        blockingBySignature.set(signature, rule);
      }
    }
  }

  let conflicts = 0;
  let broadExceptions = 0;

  for (const rule of networkRules) {
    if (!rule.isException) {
      continue;
    }
    const blocking = blockingBySignature.get(conflictSignature(rule));
    if (blocking) {
      conflicts += 1;
      diagnostics.push({
        code: 'conflicting-rules',
        severity: 'info',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason:
          'Exception rule conflicts with a blocking rule for the same pattern and conditions. Exception precedence is preserved.',
        related: {
          listId: blocking.source.listId,
          lineNumber: blocking.source.lineNumber,
          rawText: blocking.source.rawText,
        },
      });
    }
    if (isBroadException(rule)) {
      broadExceptions += 1;
      diagnostics.push({
        code: 'broad-exception',
        severity: 'warn',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason:
          'Broad exception rule. It receives the lowest exception priority so more specific block rules can still protect a site.',
      });
    }
  }

  const stats: NormalizeStats = {
    inputRules: parsed.rules.length,
    networkRules: networkRules.filter((rule) => !rule.isException).length,
    networkExceptions: networkRules.filter((rule) => rule.isException).length,
    cosmeticRules: cosmeticRules.filter((rule) => !rule.isException).length,
    cosmeticExceptions: cosmeticRules.filter((rule) => rule.isException).length,
    duplicatesRemoved,
    conflicts,
    broadExceptions,
  };

  return {
    listId: parsed.listId,
    category: parsed.category,
    metadata: parsed.metadata,
    networkRules,
    cosmeticRules,
    diagnostics,
    stats,
  };
}
