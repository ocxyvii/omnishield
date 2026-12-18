import { TRACKING_PARAMETER_NAMES } from './parameter-policy';
import { TRACKER_DOMAIN_REGISTRY, TRACKER_SOURCE, type TrackingKind } from './tracker-registry';

export type PrivacyRuleKind = 'tracker' | 'fingerprinting' | 'tracking-parameter' | 'malicious-domain';

export interface PrivacyDnrRule {
  id: number;
  priority: number;
  action: {
    type: 'block' | 'redirect';
    redirect?: {
      transform?: {
        queryTransform?: {
          removeParams?: string[];
        };
      };
    };
  };
  condition: {
    urlFilter: string;
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
    domainType?: 'firstParty' | 'thirdParty';
    requestDomains?: string[];
    requestMethods?: string[];
    excludedInitiatorDomains?: string[];
    excludedRequestDomains?: string[];
  };
}

export interface PrivacyRuleMetadata {
  ruleId: number;
  kind: PrivacyRuleKind;
  category: 'tracking' | 'malvertising';
  sourceList: string;
  reason: string;
  trackerKind?: TrackingKind;
  removedParameters?: string[];
}

export interface MaliciousDomainEntry {
  domain: string;
  sourceTitle: string;
}

export interface BuildPrivacySessionRulesOptions {
  protectionEnabled: boolean;
  trackingProtectionEnabled: boolean;
  safeParameterRemovalEnabled: boolean;
  maliciousDomainProtectionEnabled: boolean;
  pausedSites: readonly string[];
  parameterExceptionSites: readonly string[];
  maliciousDomains: readonly MaliciousDomainEntry[];
}

export interface PrivacyRuleBuildResult {
  rules: PrivacyDnrRule[];
  metadata: PrivacyRuleMetadata[];
}

const PRIVACY_RULE_ID_BASE = 1_100_000_000;
const PRIVACY_RULE_ID_RANGE = 80_000_000;

function fnv1a32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/\.+$/, '');
}

function uniqueDomains(values: readonly string[]): string[] {
  return [...new Set(values.map(normalizeDomain).filter((value) => value.length > 0))].sort();
}

function domainLabelValid(domain: string): boolean {
  return (
    domain.length > 0 &&
    domain.length <= 253 &&
    /^[a-z0-9.-]+$/.test(domain) &&
    !domain.startsWith('.') &&
    !domain.endsWith('.') &&
    !domain.includes('..')
  );
}

function allocateId(canonicalKey: string, used: Set<number>): number {
  let offset = fnv1a32(canonicalKey) % PRIVACY_RULE_ID_RANGE;
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const id = PRIVACY_RULE_ID_BASE + ((offset + attempt) % PRIVACY_RULE_ID_RANGE);
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
  const fallback = PRIVACY_RULE_ID_BASE + used.size + 1;
  used.add(fallback);
  return fallback;
}

function buildExcludedInitiatorDomains(
  pausedSites: readonly string[],
  extra: readonly string[] = [],
): string[] | undefined {
  const excluded = uniqueDomains([...pausedSites, ...extra]).filter(domainLabelValid);
  return excluded.length > 0 ? excluded : undefined;
}

/**
 * Build safe session rules for privacy protection:
 * - third-party blocking for curated trackers (analytics, ad attribution,
 *   pixels, redirects, cross-site trackers and known fingerprinting hosts);
 * - main-frame GET parameter removal for curated tracking keys only;
 * - known malicious infrastructure from the active threat feed.
 *
 * The rules are session rules so a browser restart or disabled setting removes
 * them cleanly. No rule blocks first-party application requests.
 */
export function buildPrivacySessionRules(
  options: BuildPrivacySessionRulesOptions,
): PrivacyRuleBuildResult {
  const rules: PrivacyDnrRule[] = [];
  const metadata: PrivacyRuleMetadata[] = [];
  const usedIds = new Set<number>();

  if (!options.protectionEnabled) {
    return { rules, metadata };
  }

  const paused = uniqueDomains(options.pausedSites).filter(domainLabelValid);
  const parameterExceptions = [
    ...(options.trackingProtectionEnabled ? paused : []),
    ...uniqueDomains(options.parameterExceptionSites).filter(domainLabelValid),
  ];

  if (options.trackingProtectionEnabled) {
    for (const entry of TRACKER_DOMAIN_REGISTRY) {
      const domain = normalizeDomain(entry.domain);
      if (!domainLabelValid(domain)) {
        continue;
      }
      const id = allocateId(`omnishield:privacy:tracker:${domain}`, usedIds);
      const condition: PrivacyDnrRule['condition'] = {
        urlFilter: '*',
        requestDomains: [domain],
        domainType: 'thirdParty',
      };
      if (entry.kind !== 'tracking-redirect') {
        condition.excludedResourceTypes = ['main_frame'];
      }
      const excluded = buildExcludedInitiatorDomains(paused);
      if (excluded) {
        condition.excludedInitiatorDomains = excluded;
        condition.excludedRequestDomains = excluded;
      }
      rules.push({
        id,
        priority: entry.kind === 'tracking-redirect' ? 34 : 26,
        action: { type: 'block' },
        condition,
      });
      metadata.push({
        ruleId: id,
        kind: entry.kind === 'fingerprinting' ? 'fingerprinting' : 'tracker',
        category: 'tracking',
        sourceList:
          entry.kind === 'fingerprinting'
            ? `${TRACKER_SOURCE.title} (fingerprinting)`
            : `${TRACKER_SOURCE.title} (${entry.kind})`,
        reason:
          entry.kind === 'fingerprinting'
            ? `Blocked a known third-party fingerprinting host (${entry.label}). Browser APIs were not modified. Trackers are not labelled as malware.`
            : `Matched known third-party ${entry.kind} tracker (${entry.label}). Trackers are not labelled as malware.`,
        trackerKind: entry.kind,
      });
    }
  }

  if (options.safeParameterRemovalEnabled) {
    const id = allocateId('omnishield:privacy:parameter-removal', usedIds);
    const condition: PrivacyDnrRule['condition'] = {
      urlFilter: '|http',
      resourceTypes: ['main_frame'],
      requestMethods: ['get'],
    };
    const excluded = buildExcludedInitiatorDomains(parameterExceptions);
    if (excluded) {
      condition.excludedInitiatorDomains = excluded;
      condition.excludedRequestDomains = excluded;
    }
    rules.push({
      id,
      priority: 40,
      action: {
        type: 'redirect',
        redirect: {
          transform: {
            queryTransform: {
              removeParams: [...TRACKING_PARAMETER_NAMES],
            },
          },
        },
      },
      condition,
    });
    metadata.push({
      ruleId: id,
      kind: 'tracking-parameter',
      category: 'tracking',
      sourceList: 'OmniShield safe tracking-parameter policy',
      reason:
        'Removed curated tracking parameters from the main-frame URL. Functional, authentication, payment and search parameters are not in the removal list.',
      removedParameters: [...TRACKING_PARAMETER_NAMES],
    });
  }

  if (options.maliciousDomainProtectionEnabled) {
    const malicious = new Map<string, MaliciousDomainEntry>();
    for (const entry of options.maliciousDomains) {
      const domain = normalizeDomain(entry.domain);
      if (domainLabelValid(domain) && !malicious.has(domain)) {
        malicious.set(domain, {
          domain,
          sourceTitle: entry.sourceTitle,
        });
      }
    }
    for (const entry of [...malicious.values()].sort((a, b) => a.domain.localeCompare(b.domain))) {
      const id = allocateId(`omnishield:privacy:malicious:${entry.domain}`, usedIds);
      const condition: PrivacyDnrRule['condition'] = {
        urlFilter: '*',
        requestDomains: [entry.domain],
      };
      const excluded = buildExcludedInitiatorDomains(paused);
      if (excluded) {
        condition.excludedInitiatorDomains = excluded;
        condition.excludedRequestDomains = excluded;
      }
      rules.push({
        id,
        priority: 60,
        action: { type: 'block' },
        condition,
      });
      metadata.push({
        ruleId: id,
        kind: 'malicious-domain',
        category: 'malvertising',
        sourceList: `Threat feed: ${entry.sourceTitle}`,
        reason:
          'Blocked a request to known malicious infrastructure from the threat feed. This is a threat-feed match, not a judgement about the website itself.',
      });
    }
  }

  return { rules, metadata };
}
