import { normalizeHostname } from '@omnishield/core';
import {
  NETWORK_RESOURCE_TYPES,
  SAFE_REDIRECT_TOKENS,
  type NetworkResourceType,
  type SafeRedirectToken,
} from '../types';
import type {
  NetworkRuleOptions,
  ParseDiagnosticCode,
  PartyCondition,
} from './types';

export interface OptionIssue {
  code: ParseDiagnosticCode;
  reason: string;
  option?: string;
}

export interface ParsedOptionsResult {
  options: NetworkRuleOptions;
  issues: OptionIssue[];
}

export function createDefaultNetworkOptions(): NetworkRuleOptions {
  return {
    includedTypes: [],
    excludedTypes: [],
    party: 'any',
    includeDomains: [],
    excludeDomains: [],
    excludedRequestDomains: [],
    matchCase: false,
    important: false,
    redirect: null,
    documentException: false,
  };
}

export function sortResourceTypes(types: readonly NetworkResourceType[]): NetworkResourceType[] {
  return [...new Set(types)].sort(
    (left, right) => NETWORK_RESOURCE_TYPES.indexOf(left) - NETWORK_RESOURCE_TYPES.indexOf(right),
  );
}

function pushUnique(target: string[], value: string): void {
  if (!target.includes(value)) {
    target.push(value);
  }
}

function parseDomainEntries(
  value: string,
  allowNegation: boolean,
  optionName: string,
  issues: OptionIssue[],
): { included: string[]; excluded: string[] } {
  const included: string[] = [];
  const excluded: string[] = [];

  if (value.trim() === '') {
    issues.push({
      code: 'invalid-domain',
      reason: `The ${optionName} option needs at least one domain.`,
      option: optionName,
    });
    return { included, excluded };
  }

  const rawEntries = value.split('|');
  if (rawEntries.length > 1000) {
    issues.push({
      code: 'too-long',
      reason: `The ${optionName} option has more than 1000 domain entries.`,
      option: optionName,
    });
    return { included, excluded };
  }

  for (const rawEntry of rawEntries) {
    const entry = rawEntry.trim();
    if (!entry) {
      issues.push({
        code: 'invalid-domain',
        reason: `The ${optionName} option contains an empty domain entry.`,
        option: optionName,
      });
      continue;
    }

    let negated = false;
    let domainText = entry;
    if (entry.startsWith('~')) {
      if (!allowNegation) {
        issues.push({
          code: 'unsupported-option',
          reason: `Negated domains are not supported in the ${optionName} option.`,
          option: optionName,
        });
        continue;
      }
      negated = true;
      domainText = entry.slice(1);
    }

    if (!domainText) {
      issues.push({
        code: 'invalid-domain',
        reason: `The ${optionName} option contains an empty domain entry.`,
        option: optionName,
      });
      continue;
    }

    if (domainText.startsWith('/') || domainText.includes('*')) {
      issues.push({
        code: 'unsupported-domain',
        reason: `Entity and regular-expression domain values are not supported in ${optionName}.`,
        option: optionName,
      });
      continue;
    }

    const hostname = normalizeHostname(domainText);
    if (!hostname) {
      issues.push({
        code: 'invalid-domain',
        reason: `"${domainText}" is not a valid domain in the ${optionName} option.`,
        option: optionName,
      });
      continue;
    }

    if (negated) {
      pushUnique(excluded, hostname);
    } else {
      pushUnique(included, hostname);
    }
  }

  for (const domain of included) {
    if (excluded.includes(domain)) {
      issues.push({
        code: 'invalid-domain',
        reason: `"${domain}" is listed as both included and excluded in the ${optionName} option.`,
        option: optionName,
      });
    }
  }

  return { included, excluded };
}

const TYPE_ALIASES: Record<string, NetworkResourceType> = {
  xhr: 'xmlhttprequest',
  css: 'stylesheet',
  frame: 'subdocument',
};

const UNSUPPORTED_TYPE_OPTIONS = new Set([
  'popup',
  'popunder',
  'webrtc',
  'webbundle',
  'inline-script',
  'inline-font',
  'all',
]);

const UNSUPPORTED_VALUE_OPTIONS = new Set([
  'csp',
  'header',
  'rewrite',
  'removeparam',
  'replace',
  'uritransform',
  'urlskip',
  'method',
  'to',
  'ipaddress',
  'permissions',
  'sitekey',
  'redirect-rule',
  'cookie',
  'condition',
]);

const UNSUPPORTED_FLAG_OPTIONS = new Set([
  'badfilter',
  'cname',
  'strict1p',
  'strict3p',
  'genericblock',
  'generichide',
  'ghide',
  'elemhide',
  'ehide',
  'specifichide',
  'shide',
]);

function resolveResourceType(name: string): NetworkResourceType | null {
  const aliased = TYPE_ALIASES[name] ?? name;
  return (NETWORK_RESOURCE_TYPES as readonly string[]).includes(aliased)
    ? (aliased as NetworkResourceType)
    : null;
}

/**
 * Parse ABP/uBO style comma-separated options. Unsupported options return
 * structured issues instead of being dropped silently.
 */
export function parseNetworkOptions(raw: string, isException: boolean): ParsedOptionsResult {
  const options = createDefaultNetworkOptions();
  const issues: OptionIssue[] = [];
  const trimmed = raw.trim();
  if (!trimmed) {
    return { options, issues };
  }

  let partyWasSet = false;

  for (const rawToken of trimmed.split(',')) {
    const token = rawToken.trim();
    if (!token) {
      issues.push({
        code: 'invalid-syntax',
        reason: 'An option entry is empty.',
      });
      continue;
    }

    const equalsIndex = token.indexOf('=');
    const rawName = (equalsIndex >= 0 ? token.slice(0, equalsIndex) : token).trim();
    const name = rawName.toLowerCase();
    const value = equalsIndex >= 0 ? token.slice(equalsIndex + 1).trim() : '';

    if (equalsIndex >= 0) {
      switch (name) {
        case 'domain':
        case 'from': {
          const parsed = parseDomainEntries(value, true, name, issues);
          options.includeDomains.push(...parsed.included);
          options.excludeDomains.push(...parsed.excluded);
          break;
        }
        case 'denyallow': {
          const parsed = parseDomainEntries(value, false, 'denyallow', issues);
          options.excludedRequestDomains.push(...parsed.included);
          break;
        }
        case 'redirect': {
          if (isException) {
            issues.push({
              code: 'unsupported-option',
              reason: 'The redirect option is supported only on blocking rules.',
              option: 'redirect',
            });
            break;
          }
          if (value.includes(':')) {
            issues.push({
              code: 'unsupported-option',
              reason: 'Redirect priority suffixes are not supported.',
              option: 'redirect',
            });
            break;
          }
          const tokenValue = value.toLowerCase();
          if (!(SAFE_REDIRECT_TOKENS as readonly string[]).includes(tokenValue)) {
            issues.push({
              code: 'unsupported-option',
              reason: `Redirect resource "${value}" is not in the safe local redirect allowlist.`,
              option: 'redirect',
            });
            break;
          }
          options.redirect = tokenValue as SafeRedirectToken;
          break;
        }
        default: {
          issues.push({
            code: 'unsupported-option',
            reason: UNSUPPORTED_VALUE_OPTIONS.has(name)
              ? `The "${name}=" option is not supported by this engine.`
              : `The "${name}=" option is not recognized or supported.`,
            option: name,
          });
        }
      }
      continue;
    }

    const negated = name.startsWith('~');
    const baseName = negated ? name.slice(1) : name;

    const resourceType = resolveResourceType(baseName);
    if (resourceType) {
      if (negated) {
        pushUnique(options.excludedTypes, resourceType);
      } else {
        pushUnique(options.includedTypes, resourceType);
      }
      continue;
    }

    if (UNSUPPORTED_TYPE_OPTIONS.has(baseName) || (negated && UNSUPPORTED_TYPE_OPTIONS.has(name))) {
      issues.push({
        code: 'unsupported-option',
        reason: `The "${name}" resource type is not supported.`,
        option: name,
      });
      continue;
    }

    if (baseName === 'document') {
      if (negated) {
        issues.push({
          code: 'unsupported-option',
          reason: 'Negated document type is not supported.',
          option: name,
        });
      } else if (!isException) {
        issues.push({
          code: 'unsupported-option',
          reason: 'The document option is supported only on exception rules.',
          option: 'document',
        });
      } else {
        options.documentException = true;
      }
      continue;
    }

    if (name === 'third-party' || name === '3p') {
      if (partyWasSet && options.party !== 'third-party') {
        issues.push({
          code: 'invalid-syntax',
          reason: 'Conflicting first-party and third-party options.',
        });
      }
      options.party = 'third-party';
      partyWasSet = true;
      continue;
    }

    if (name === 'first-party' || name === '1p' || name === '~third-party') {
      const party: PartyCondition = 'first-party';
      if (partyWasSet && options.party !== party) {
        issues.push({
          code: 'invalid-syntax',
          reason: 'Conflicting first-party and third-party options.',
        });
      }
      options.party = party;
      partyWasSet = true;
      continue;
    }

    if (name === 'match-case') {
      options.matchCase = true;
      continue;
    }

    if (name === 'important') {
      if (isException) {
        issues.push({
          code: 'unsupported-option',
          reason: 'The important option is supported only on blocking rules.',
          option: 'important',
        });
      } else {
        options.important = true;
      }
      continue;
    }

    if (UNSUPPORTED_FLAG_OPTIONS.has(name)) {
      issues.push({
        code: 'unsupported-option',
        reason: `The "${name}" option is not supported by this engine.`,
        option: name,
      });
      continue;
    }

    issues.push({
      code: 'unsupported-option',
      reason: `The "${name}" option is not recognized or supported.`,
      option: name,
    });
  }

  for (const type of options.includedTypes) {
    if (options.excludedTypes.includes(type)) {
      issues.push({
        code: 'invalid-syntax',
        reason: `Resource type "${type}" is both included and excluded.`,
      });
    }
  }

  if (options.documentException && (options.includedTypes.length > 0 || options.excludedTypes.length > 0)) {
    issues.push({
      code: 'invalid-syntax',
      reason: 'The document option cannot be combined with other resource type options.',
    });
  }

  options.includedTypes = sortResourceTypes(options.includedTypes);
  options.excludedTypes = sortResourceTypes(options.excludedTypes);
  options.includeDomains = [...new Set(options.includeDomains)].sort();
  options.excludeDomains = [...new Set(options.excludeDomains)].sort();
  options.excludedRequestDomains = [...new Set(options.excludedRequestDomains)].sort();

  return { options, issues };
}
