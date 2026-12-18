import type { DnrRule } from './types';

export interface DnrRequest {
  url: string;
  initiator: string | null;
  type: string;
}

function escapeRegex(char: string): string {
  return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function urlFilterToRegExp(filter: string, caseSensitive: boolean): RegExp {
  let source = '';
  let index = 0;
  let end = filter.length;
  let endAnchor = false;

  if (filter.startsWith('||')) {
    source += '^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?';
    index = 2;
  } else if (filter.startsWith('|')) {
    source += '^';
    index = 1;
  }
  if (end > index && filter.endsWith('|')) {
    endAnchor = true;
    end -= 1;
  }

  for (; index < end; index += 1) {
    const char = filter[index];
    if (char === undefined) {
      continue;
    }
    if (char === '*') {
      source += '.*';
    } else if (char === '^') {
      source += '(?:[^A-Za-z0-9_.%-]|$)';
    } else {
      source += escapeRegex(char);
    }
  }
  if (endAnchor) {
    source += '$';
  }
  return new RegExp(source, caseSensitive ? '' : 'i');
}

function hostOf(value: string | null): string | null {
  if (!value) {
    return null;
  }
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    try {
      return new URL(`https://${value}`).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
}

export function domainListMatches(host: string, domains: readonly string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function matchesDnrRule(rule: DnrRule, request: DnrRequest): boolean {
  const condition = rule.condition;
  const requestHost = hostOf(request.url);
  const initiatorHost = hostOf(request.initiator);

  if (condition.resourceTypes && !condition.resourceTypes.includes(request.type)) {
    return false;
  }
  if (condition.excludedResourceTypes?.includes(request.type)) {
    return false;
  }

  if (condition.domainType === 'firstParty') {
    if (!requestHost || !initiatorHost || requestHost !== initiatorHost) {
      return false;
    }
  } else if (condition.domainType === 'thirdParty') {
    if (!requestHost || !initiatorHost || requestHost === initiatorHost) {
      return false;
    }
  }

  if (condition.initiatorDomains) {
    if (!initiatorHost || !domainListMatches(initiatorHost, condition.initiatorDomains)) {
      return false;
    }
  }
  if (condition.excludedInitiatorDomains) {
    if (initiatorHost && domainListMatches(initiatorHost, condition.excludedInitiatorDomains)) {
      return false;
    }
  }
  if (condition.excludedRequestDomains) {
    if (requestHost && domainListMatches(requestHost, condition.excludedRequestDomains)) {
      return false;
    }
  }

  if (condition.urlFilter !== undefined) {
    const regex = urlFilterToRegExp(
      condition.urlFilter,
      condition.isUrlFilterCaseSensitive === true,
    );
    if (!regex.test(request.url)) {
      return false;
    }
  }
  if (condition.regexFilter !== undefined) {
    const regex = new RegExp(
      condition.regexFilter,
      condition.isUrlFilterCaseSensitive === true ? '' : 'i',
    );
    if (!regex.test(request.url)) {
      return false;
    }
  }
  return true;
}

/**
 * Local deterministic priority matcher used by unit tests to check rule
 * semantics and precedence. Chrome itself performs the real request matching.
 */
export function selectMatchingRule(rules: readonly DnrRule[], request: DnrRequest): DnrRule | null {
  const matching = rules.filter((rule) => matchesDnrRule(rule, request));
  if (matching.length === 0) {
    return null;
  }
  matching.sort((left, right) => right.priority - left.priority || left.id - right.id);
  return matching[0] ?? null;
}
