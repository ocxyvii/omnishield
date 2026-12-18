import {
  findActiveTemporaryCosmeticException,
  isHostPaused,
  normalizeHostname,
} from '@omnishield/core';
import type { CosmeticPauseReason } from '@omnishield/shared';
import { fnv1a32 } from '../compiler/compiler';
import type {
  CompiledCosmeticRule,
  CosmeticCatalog,
  ResolvedCosmeticConfig,
  ResolveCosmeticConfigInput,
} from './types';

function hostnameMatches(hostname: string, domain: string): boolean {
  const normalized = normalizeHostname(domain);
  if (!normalized) {
    return false;
  }
  return hostname === normalized || hostname.endsWith(`.${normalized}`);
}

function domainScopeMatches(
  hostname: string,
  includeDomains: readonly string[],
  excludeDomains: readonly string[],
): boolean {
  if (excludeDomains.some((domain) => hostnameMatches(hostname, domain))) {
    return false;
  }
  if (includeDomains.length === 0) {
    return true;
  }
  return includeDomains.some((domain) => hostnameMatches(hostname, domain));
}

function exceptionApplies(
  exceptions: readonly CompiledCosmeticRule[],
  selector: string,
  hostname: string,
): boolean {
  return exceptions.some(
    (exception) =>
      exception.selector === selector &&
      domainScopeMatches(hostname, exception.includeDomains, exception.excludeDomains),
  );
}

function revisionFor(input: {
  enabled: boolean;
  pauseReason: CosmeticPauseReason;
  temporaryExceptionExpiresAt: string | null;
  rules: { ruleKey: string; selector: string }[];
  disabledRuleKeys: string[];
}): string {
  const payload = JSON.stringify([
    input.enabled,
    input.pauseReason,
    input.temporaryExceptionExpiresAt,
    input.rules.map((rule) => [rule.ruleKey, rule.selector]),
    input.disabledRuleKeys,
  ]);
  const first = fnv1a32(payload).toString(16).padStart(8, '0');
  const second = fnv1a32(`${payload}#salt`).toString(16).padStart(8, '0');
  return `cosmetic-v1-${first}${second}`;
}

/**
 * Resolve the exact cosmetic rules that may run on one hostname.
 * Domain-specific rules only reach intended hosts, exceptions win, disabled
 * rules are omitted, and paused sites receive no rules at all.
 */
export function resolveCosmeticPageConfig(
  catalog: CosmeticCatalog,
  input: ResolveCosmeticConfigInput,
): ResolvedCosmeticConfig {
  const hostname = normalizeHostname(input.hostname) ?? input.hostname.trim().toLowerCase();
  const now = input.now ?? new Date();

  let pauseReason: CosmeticPauseReason = null;
  let temporaryExceptionExpiresAt: string | null = null;
  if (!input.protectionEnabled) {
    pauseReason = 'global-protection-off';
  } else if (isHostPaused(hostname, input.pausedSites)) {
    pauseReason = 'site-paused';
  } else if (isHostPaused(hostname, input.cosmeticDisabledSites)) {
    pauseReason = 'cosmetic-site-paused';
  } else {
    const temporary = findActiveTemporaryCosmeticException(
      hostname,
      input.temporaryCosmeticExceptions,
      now,
    );
    if (temporary) {
      pauseReason = 'temporary-exception';
      temporaryExceptionExpiresAt = temporary.expiresAt;
    }
  }

  const disabledRuleKeys = [
    ...new Set(
      input.disabledCosmeticRules
        .filter((entry) => isHostPaused(hostname, [entry.hostname]))
        .map((entry) => entry.ruleKey),
    ),
  ].sort();

  if (pauseReason !== null) {
    return {
      revision: revisionFor({
        enabled: false,
        pauseReason,
        temporaryExceptionExpiresAt,
        rules: [],
        disabledRuleKeys,
      }),
      hostname,
      enabled: false,
      pauseReason,
      temporaryExceptionExpiresAt,
      rules: [],
      disabledRuleKeys,
    };
  }

  const disabledSet = new Set(disabledRuleKeys);
  const rules: ResolvedCosmeticConfig['rules'] = [];
  for (const rule of catalog.hideRules) {
    if (disabledSet.has(rule.ruleKey)) {
      continue;
    }
    if (!domainScopeMatches(hostname, rule.includeDomains, rule.excludeDomains)) {
      continue;
    }
    if (exceptionApplies(catalog.exceptionRules, rule.selector, hostname)) {
      continue;
    }
    rules.push({
      ruleKey: rule.ruleKey,
      selector: rule.selector,
      category: rule.category,
      generic: rule.generic,
      sources: rule.sources.map((source) => ({ ...source })),
    });
  }

  return {
    revision: revisionFor({
      enabled: true,
      pauseReason: null,
      temporaryExceptionExpiresAt: null,
      rules,
      disabledRuleKeys,
    }),
    hostname,
    enabled: true,
    pauseReason: null,
    temporaryExceptionExpiresAt: null,
    rules,
    disabledRuleKeys,
  };
}
