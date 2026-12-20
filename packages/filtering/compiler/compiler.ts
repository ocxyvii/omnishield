import { MAX_RULE_SOURCES, type NormalizedFilterList, type NormalizedNetworkRule } from '../normalizer/types';
import type { SourceLocation } from '../parser/types';
import type { NetworkResourceType, RuleCategory } from '../types';
import { SAFE_REDIRECT_PATHS } from '../types';
import {
  DEFAULT_COMPILE_LIMITS,
  DNR_LIMITS,
  type CompileDiagnostic,
  type CompileNetworkRulesOptions,
  type CompileResult,
  type CompiledRuleRecord,
  type DnrCompileLimits,
  type DnrRule,
  type DnrRuleAction,
  type DnrRuleCondition,
  type DnrRulesetPartition,
} from './types';

const DNR_RESOURCE_TYPE_MAP: Record<NetworkResourceType, string> = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  font: 'font',
  media: 'media',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  subdocument: 'sub_frame',
  ping: 'ping',
  websocket: 'websocket',
  other: 'other',
};

export function mapResourceTypeToDnr(type: NetworkResourceType): string {
  return DNR_RESOURCE_TYPE_MAP[type];
}

/**
 * Local RE2 compatibility guard. Chrome's own isRegexSupported() check is also
 * called during deployment.
 */
export function validateRegexForDnr(source: string): string | null {
  if (!source) {
    return 'The regular expression is empty.';
  }
  if (new TextEncoder().encode(source).length > DNR_LIMITS.MAX_RULE_REGEX_BYTES) {
    return 'The regular expression exceeds the 2048-byte declarativeNetRequest limit.';
  }
  if (/[^\x20-\x7e]/.test(source)) {
    return 'Regular expressions must use ASCII characters for declarativeNetRequest.';
  }
  if (/\(\?[=!]/.test(source) || /\(\?</.test(source)) {
    return 'Lookaround assertions and named groups are not supported by RE2 declarativeNetRequest regex rules.';
  }
  if (/\\[1-9]/.test(source)) {
    return 'Backreferences are not supported by RE2 declarativeNetRequest regex rules.';
  }
  try {
    new RegExp(source);
  } catch {
    return 'The regular expression has a syntax error.';
  }
  return null;
}

export function fnv1a32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function stableRuleId(canonicalKey: string, usedIds: Set<number>): number {
  const maxId = 0x7fffffff;
  let id = fnv1a32(canonicalKey) % maxId;
  if (id === 0) {
    id = 1;
  }
  while (usedIds.has(id)) {
    id = (id % maxId) + 1;
  }
  usedIds.add(id);
  return id;
}

function buildUrlFilter(rule: NormalizedNetworkRule): string | null {
  if (rule.pattern.kind === 'regex') {
    return null;
  }
  const value = rule.pattern.value;
  if (!value || /\s/.test(value) || /[^\x20-\x7e]/.test(value) || value.length > 2048) {
    return null;
  }
  let filter = value;
  if (rule.pattern.anchors.domain) {
    filter = `||${filter}`;
  } else if (rule.pattern.anchors.start) {
    filter = `|${filter}`;
  }
  if (rule.pattern.anchors.end) {
    filter = `${filter}|`;
  }
  if (!filter || filter === '||*' || filter.startsWith('||*') || filter.includes('||') && !rule.pattern.anchors.domain) {
    return null;
  }
  return filter;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function compileRule(
  rule: NormalizedNetworkRule,
): { action: DnrRuleAction; condition: DnrRuleCondition; priority: number; isRegex: boolean; isUnsafe: boolean } | { diagnostic: CompileDiagnostic } {
  const reject = (reason: string, code: CompileDiagnostic['code'] = 'compile-rejected') => ({
    diagnostic: {
      code,
      severity: 'error' as const,
      listId: rule.source.listId,
      lineNumber: rule.source.lineNumber,
      rawText: rule.source.rawText,
      reason,
    },
  });

  if (rule.isException && rule.options.important) {
    return reject('The important option cannot be used on exception rules.', 'unsupported-action');
  }
  if (rule.options.documentException && !rule.isException) {
    return reject('The document option is supported only on exception rules.', 'unsupported-action');
  }
  if (rule.options.redirect && rule.pattern.kind === 'regex') {
    return reject('Redirect rules with regular-expression conditions are not supported.', 'unsupported-action');
  }

  const condition: DnrRuleCondition = {};

  if (rule.pattern.kind === 'regex') {
    const regexError = validateRegexForDnr(rule.pattern.value);
    if (regexError) {
      return reject(
        regexError,
        regexError.includes('not supported') ? 'unsupported-regex' : 'invalid-regex',
      );
    }
    condition.regexFilter = rule.pattern.value;
  } else {
    const urlFilter = buildUrlFilter(rule);
    if (!urlFilter) {
      return reject('The URL pattern cannot be converted to a valid urlFilter.', 'invalid-url-filter');
    }
    condition.urlFilter = urlFilter;
  }

  if (rule.options.matchCase) {
    condition.isUrlFilterCaseSensitive = true;
  }

  if (rule.options.party === 'third-party') {
    condition.domainType = 'thirdParty';
  } else if (rule.options.party === 'first-party') {
    condition.domainType = 'firstParty';
  }

  if (rule.options.includeDomains.length > 0) {
    condition.initiatorDomains = sortedUnique(rule.options.includeDomains);
  }
  if (rule.options.excludeDomains.length > 0) {
    condition.excludedInitiatorDomains = sortedUnique(rule.options.excludeDomains);
  }
  if (rule.options.excludedRequestDomains.length > 0) {
    condition.excludedRequestDomains = sortedUnique(rule.options.excludedRequestDomains);
  }

  let action: DnrRuleAction;
  let isUnsafe = false;

  if (rule.isException && rule.options.documentException) {
    action = { type: 'allowAllRequests' };
    condition.resourceTypes = ['main_frame'];
  } else {
    if (rule.options.includedTypes.length > 0) {
      condition.resourceTypes = sortedUnique(
        rule.options.includedTypes.map((type) => mapResourceTypeToDnr(type)),
      );
    } else if (rule.options.excludedTypes.length > 0) {
      condition.excludedResourceTypes = sortedUnique(
        rule.options.excludedTypes.map((type) => mapResourceTypeToDnr(type)),
      );
    }

    if (rule.isException) {
      action = { type: 'allow' };
    } else if (rule.options.redirect) {
      const extensionPath = SAFE_REDIRECT_PATHS[rule.options.redirect];
      if (!extensionPath || !extensionPath.startsWith('/')) {
        return reject('The redirect target is not a safe local extension path.', 'unsupported-action');
      }
      action = { type: 'redirect', redirect: { extensionPath } };
      isUnsafe = true;
    } else {
      action = { type: 'block' };
    }
  }

  // Broad catch-all exceptions such as @@* receive the lowest priority so
  // they can only allow requests that no specific blocking rule matches.
  const isBroadException =
    rule.isException &&
    rule.pattern.kind === 'url-pattern' &&
    rule.pattern.value === '*' &&
    rule.options.includeDomains.length === 0;
  const priority = rule.options.important
    ? DNR_LIMITS.PRIORITY_IMPORTANT_BASE + rule.specificity
    : isBroadException
      ? DNR_LIMITS.PRIORITY_BROAD_EXCEPTION
      : rule.isException
        ? DNR_LIMITS.PRIORITY_BASE + rule.specificity + DNR_LIMITS.PRIORITY_EXCEPTION_BONUS
        : DNR_LIMITS.PRIORITY_BASE + rule.specificity;

  return {
    action,
    condition,
    priority,
    isRegex: rule.pattern.kind === 'regex',
    isUnsafe,
  };
}

interface Candidate {
  rule: NormalizedNetworkRule;
  key: string;
  sources: SourceLocation[];
  listIds: string[];
  categories: RuleCategory[];
}

function mergeSources(target: Candidate, source: NormalizedNetworkRule): void {
  if (target.sources.length < MAX_RULE_SOURCES) {
    for (const location of source.sources) {
      if (target.sources.length >= MAX_RULE_SOURCES) {
        break;
      }
      const exists = target.sources.some(
        (item) => item.listId === location.listId && item.lineNumber === location.lineNumber,
      );
      if (!exists) {
        target.sources.push(location);
      }
    }
  }
  if (!target.listIds.includes(source.source.listId)) {
    target.listIds.push(source.source.listId);
  }
  if (!target.categories.includes(source.category)) {
    target.categories.push(source.category);
  }
}

/**
 * Compile normalized network rules into deterministic declarativeNetRequest
 * rules. Cosmetic rules and quota-excess rules are reported as omitted.
 */
export function compileNetworkRules(
  lists: readonly NormalizedFilterList[],
  options: CompileNetworkRulesOptions = {},
): CompileResult {
  const limits: DnrCompileLimits = {
    ...DEFAULT_COMPILE_LIMITS,
    ...options.limits,
  };
  const rejected: CompileDiagnostic[] = [];
  const omitted: CompileDiagnostic[] = [];
  const records: CompiledRuleRecord[] = [];

  for (const list of lists) {
    for (const rule of list.cosmeticRules) {
      omitted.push({
        code: 'cosmetic-not-deployed',
        severity: 'info',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason: 'Cosmetic rules are handled by the cosmetic page engine, not by declarativeNetRequest.',
      });
    }
  }

  const candidatesByKey = new Map<string, Candidate>();
  let inputRules = 0;

  for (const list of lists) {
    for (const rule of list.networkRules) {
      inputRules += 1;
      const existing = candidatesByKey.get(rule.canonicalKey);
      if (existing) {
        mergeSources(existing, rule);
      } else {
        candidatesByKey.set(rule.canonicalKey, {
          rule,
          key: rule.canonicalKey,
          sources: rule.sources.slice(0, MAX_RULE_SOURCES),
          listIds: [rule.source.listId],
          categories: [rule.category],
        });
      }
    }
  }

  const candidates = [...candidatesByKey.values()].sort((left, right) =>
    left.key < right.key ? -1 : left.key > right.key ? 1 : 0,
  );
  const duplicatesRemoved = Math.max(0, inputRules - candidates.length);
  const usedIds = new Set<number>();
  const rules: DnrRule[] = [];
  let regexRules = 0;
  let unsafeRules = 0;
  let quotaOmitted = 0;

  for (const candidate of candidates) {
    const rule = candidate.rule;
    const compiled = compileRule(rule);
    if ('diagnostic' in compiled) {
      rejected.push(compiled.diagnostic);
      continue;
    }

    if (rules.length >= limits.maxRules) {
      quotaOmitted += 1;
      omitted.push({
        code: 'quota-exceeded',
        severity: 'warn',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason: `The compiled rule limit of ${limits.maxRules} rules was reached.`,
      });
      continue;
    }
    if (compiled.isRegex && regexRules >= limits.maxRegexRules) {
      quotaOmitted += 1;
      omitted.push({
        code: 'quota-exceeded',
        severity: 'warn',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason: `The regular-expression rule limit of ${limits.maxRegexRules} rules was reached.`,
      });
      continue;
    }
    if (compiled.isUnsafe && unsafeRules >= limits.maxUnsafeRules) {
      quotaOmitted += 1;
      omitted.push({
        code: 'quota-exceeded',
        severity: 'warn',
        listId: rule.source.listId,
        lineNumber: rule.source.lineNumber,
        rawText: rule.source.rawText,
        reason: `The unsafe rule limit of ${limits.maxUnsafeRules} rules was reached.`,
      });
      continue;
    }

    const id = stableRuleId(candidate.key, usedIds);
    const dnrRule: DnrRule = {
      id,
      priority: compiled.priority,
      action: compiled.action,
      condition: compiled.condition,
    };
    const record: CompiledRuleRecord = {
      rule: dnrRule,
      canonicalKey: candidate.key,
      category: candidate.categories[0] ?? rule.category,
      listId: candidate.listIds[0] ?? rule.source.listId,
      listIds: [...candidate.listIds].sort(),
      source: candidate.sources[0] ?? rule.source,
      sources: candidate.sources,
      isException: rule.isException,
      isRegex: compiled.isRegex,
      isUnsafe: compiled.isUnsafe,
      priority: compiled.priority,
      specificity: rule.specificity,
    };
    rules.push(dnrRule);
    records.push(record);
    if (compiled.isRegex) {
      regexRules += 1;
    }
    if (compiled.isUnsafe) {
      unsafeRules += 1;
    }
  }

  const partitionSize = Math.max(1, options.maxRulesPerRuleset ?? 5_000);
  const rulesSorted = [...rules].sort((left, right) => left.id - right.id);

  return {
    rules: rulesSorted,
    rulesets: partitionRules(rulesSorted, { maxRulesPerRuleset: partitionSize }),
    records: records.sort((left, right) => left.rule.id - right.rule.id),
    rejected,
    omitted,
    stats: {
      inputRules,
      compiled: rulesSorted.length,
      rejected: rejected.length,
      omitted: omitted.length,
      duplicatesRemoved,
      regexRules,
      unsafeRules,
      cosmeticRulesOmitted: omitted.filter((item) => item.code === 'cosmetic-not-deployed').length,
      quotaOmitted,
    },
  };
}

export function partitionRules(
  rules: readonly DnrRule[],
  options: { maxRulesPerRuleset?: number; prefix?: string } = {},
): DnrRulesetPartition[] {
  const maxRules = Math.max(1, options.maxRulesPerRuleset ?? 5_000);
  const prefix = options.prefix ?? 'ruleset';
  const partitions: DnrRulesetPartition[] = [];
  for (let start = 0; start < rules.length; start += maxRules) {
    partitions.push({
      id: `${prefix}_${Math.floor(start / maxRules) + 1}`,
      rules: rules.slice(start, start + maxRules),
    });
  }
  return partitions;
}

export interface DnrRuleValidationIssue {
  ruleId: number | null;
  message: string;
}

/** Validate DNR rules against local structural and Chrome capacity constraints. */
export function validateDnrRules(
  rules: readonly DnrRule[],
  limits: Partial<DnrCompileLimits> = {},
): DnrRuleValidationIssue[] {
  const resolved = { ...DEFAULT_COMPILE_LIMITS, ...limits };
  const issues: DnrRuleValidationIssue[] = [];
  const ids = new Set<number>();
  let regexCount = 0;
  let unsafeCount = 0;

  if (rules.length > resolved.maxRules) {
    issues.push({
      ruleId: null,
      message: `Rule count ${rules.length} exceeds limit ${resolved.maxRules}.`,
    });
  }

  for (const rule of rules) {
    const id = typeof rule.id === 'number' ? rule.id : null;
    if (id === null || !Number.isInteger(id) || id < 1) {
      issues.push({ ruleId: id, message: 'Rule id must be a positive integer.' });
    } else if (ids.has(id)) {
      issues.push({ ruleId: id, message: 'Duplicate rule id.' });
    } else {
      ids.add(id);
    }

    if (!Number.isInteger(rule.priority) || rule.priority < 1) {
      issues.push({ ruleId: id, message: 'Priority must be an integer of at least 1.' });
    }

    if (rule.condition.urlFilter && rule.condition.regexFilter) {
      issues.push({ ruleId: id, message: 'Only one of urlFilter or regexFilter is allowed.' });
    }
    if (!rule.condition.urlFilter && !rule.condition.regexFilter) {
      issues.push({ ruleId: id, message: 'A urlFilter or regexFilter is required.' });
    }
    if (rule.condition.urlFilter) {
      if (!rule.condition.urlFilter || /[^\x20-\x7e]/.test(rule.condition.urlFilter)) {
        issues.push({ ruleId: id, message: 'urlFilter must be non-empty ASCII.' });
      }
      if (rule.condition.urlFilter.startsWith('||*')) {
        issues.push({ ruleId: id, message: 'urlFilter cannot begin with ||*.' });
      }
    }
    if (rule.condition.regexFilter) {
      regexCount += 1;
      const regexError = validateRegexForDnr(rule.condition.regexFilter);
      if (regexError) {
        issues.push({ ruleId: id, message: regexError });
      }
    }

    if (rule.action.type === 'redirect') {
      unsafeCount += 1;
      const path = rule.action.redirect?.extensionPath;
      const transform = rule.action.redirect?.transform;
      if (transform) {
        if (path) {
          issues.push({
            ruleId: id,
            message: 'A redirect rule cannot combine extensionPath with transform.',
          });
        }
        const queryTransform = transform.queryTransform;
        const removeParams = queryTransform?.removeParams;
        const onlyQueryTransform =
          Boolean(queryTransform) &&
          Object.keys(queryTransform ?? {}).every((key) => key === 'removeParams') &&
          Object.keys(transform).every((key) => key === 'queryTransform');
        if (!onlyQueryTransform) {
          issues.push({
            ruleId: id,
            message: 'Only queryTransform.removeParams is allowed in a safe redirect transform.',
          });
        }
        if (
          !Array.isArray(removeParams) ||
          removeParams.length === 0 ||
          removeParams.some((param) => !/^[A-Za-z0-9_.-]{1,128}$/.test(param))
        ) {
          issues.push({
            ruleId: id,
            message: 'Redirect queryTransform.removeParams must contain safe parameter names.',
          });
        }
        const types = rule.condition.resourceTypes;
        if (!types || types.length !== 1 || types[0] !== 'main_frame') {
          issues.push({
            ruleId: id,
            message: 'Parameter-removal redirects must apply to main_frame requests only.',
          });
        }
        const methods = rule.condition.requestMethods;
        if (!methods || methods.length !== 1 || methods[0] !== 'get') {
          issues.push({
            ruleId: id,
            message: 'Parameter-removal redirects must apply to GET requests only.',
          });
        }
        if (rule.condition.regexFilter) {
          issues.push({
            ruleId: id,
            message: 'Parameter-removal redirects cannot use regexFilter.',
          });
        }
      } else {
        if (
          !path ||
          !/^\/(?!\/)[A-Za-z0-9._/-]*$/.test(path) ||
          path.includes('..')
        ) {
          issues.push({ ruleId: id, message: 'Redirect target must be a local extension path.' });
        }
        if (rule.condition.regexFilter) {
          issues.push({
            ruleId: id,
            message: 'Redirect rules with regexFilter are not emitted by this compiler.',
          });
        }
      }
    }

    if (rule.action.type === 'allowAllRequests') {
      const types = rule.condition.resourceTypes;
      if (!types || types.length === 0 || types.some((type) => type !== 'main_frame' && type !== 'sub_frame')) {
        issues.push({
          ruleId: id,
          message: 'allowAllRequests rules must only use main_frame or sub_frame resource types.',
        });
      }
    }

    for (const key of ['resourceTypes', 'excludedResourceTypes'] as const) {
      const value = rule.condition[key];
      if (value && value.length === 0) {
        issues.push({ ruleId: id, message: `${key} cannot be an empty array.` });
      }
    }
    if (rule.condition.resourceTypes && rule.condition.excludedResourceTypes) {
      issues.push({
        ruleId: id,
        message: 'Only one of resourceTypes or excludedResourceTypes can be set.',
      });
    }
    for (const key of [
      'initiatorDomains',
      'excludedInitiatorDomains',
      'requestDomains',
      'excludedRequestDomains',
    ] as const) {
      const value = rule.condition[key];
      if (value) {
        if (value.length === 0) {
          issues.push({ ruleId: id, message: `${key} cannot be an empty array.` });
        }
        if (
          value.some(
            (domain) =>
              !domain || /[^\x20-\x7e]/.test(domain) || !/^[a-z0-9.-]+$/.test(domain),
          )
        ) {
          issues.push({ ruleId: id, message: `${key} must contain lowercase ASCII domains.` });
        }
      }
    }
    for (const key of ['requestMethods', 'excludedRequestMethods'] as const) {
      const value = rule.condition[key];
      if (value) {
        if (value.length === 0) {
          issues.push({ ruleId: id, message: `${key} cannot be an empty array.` });
        }
        if (
          value.some(
            (method) =>
              !method ||
              !['get', 'post', 'put', 'delete', 'head', 'patch', 'options'].includes(method),
          )
        ) {
          issues.push({ ruleId: id, message: `${key} must contain valid lowercase HTTP methods.` });
        }
      }
    }
  }

  if (regexCount > resolved.maxRegexRules) {
    issues.push({
      ruleId: null,
      message: `Regex rule count ${regexCount} exceeds limit ${resolved.maxRegexRules}.`,
    });
  }
  if (unsafeCount > resolved.maxUnsafeRules) {
    issues.push({
      ruleId: null,
      message: `Unsafe rule count ${unsafeCount} exceeds limit ${resolved.maxUnsafeRules}.`,
    });
  }
  return issues;
}
