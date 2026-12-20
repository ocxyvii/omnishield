import { normalizeHostname } from '@omnishield/core';
import type {
  CosmeticRule,
  FilterListMetadata,
  NetworkPattern,
  NetworkRule,
  ParseDiagnostic,
  ParseFilterListInput,
  ParseStats,
  ParsedFilterList,
  ParsedRule,
  SourceLocation,
} from './types';
import { parseNetworkOptions, type OptionIssue } from './options';

interface CosmeticSeparator {
  index: number;
  separator: string;
  supported: boolean;
  reason?: string;
}

function findCosmeticSeparator(line: string): CosmeticSeparator | null {
  const index = line.indexOf('#');
  if (index < 0) {
    return null;
  }
  const rest = line.slice(index);
  if (rest.startsWith('#@$#')) {
    return { index, separator: '#@$#', supported: false, reason: 'Snippet exception filters are not supported.' };
  }
  if (rest.startsWith('#@%#')) {
    return { index, separator: '#@%#', supported: false, reason: 'Scriptlet exception filters are not supported.' };
  }
  if (rest.startsWith('#@#')) {
    return { index, separator: '#@#', supported: true };
  }
  if (rest.startsWith('##')) {
    return { index, separator: '##', supported: true };
  }
  if (rest.startsWith('#?#')) {
    return { index, separator: '#?#', supported: false, reason: 'Extended CSS cosmetic filters are not supported.' };
  }
  if (rest.startsWith('#$#')) {
    return { index, separator: '#$#', supported: false, reason: 'Snippet filters are not supported.' };
  }
  if (rest.startsWith('#%#')) {
    return { index, separator: '#%#', supported: false, reason: 'Scriptlet filters are not supported.' };
  }
  return null;
}

function metadataKey(rawKey: string): string {
  return rawKey.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function sanitizeMetadataValue(raw: string, maxLength: number): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function parseMetadataLine(line: string, metadata: FilterListMetadata): void {
  const match = /^!\s*([A-Za-z][A-Za-z0-9 _-]*):\s*(.*)$/.exec(line);
  if (!match) {
    return;
  }
  const key = metadataKey(match[1] ?? '');
  const value = sanitizeMetadataValue(match[2] ?? '', 1024);
  if (!value) {
    return;
  }
  switch (key) {
    case 'title':
      metadata.title = sanitizeMetadataValue(value, 256);
      break;
    case 'homepage':
      metadata.homepage = sanitizeMetadataValue(value, 1024);
      break;
    case 'licence':
    case 'license':
      metadata.licence = sanitizeMetadataValue(value, 256);
      break;
    case 'version':
      metadata.version = sanitizeMetadataValue(value, 128);
      break;
    case 'expires':
      metadata.expires = sanitizeMetadataValue(value, 128);
      break;
    case 'redirect':
      metadata.redirect = sanitizeMetadataValue(value, 1024);
      break;
    case 'lastmodified':
      metadata.lastModified = sanitizeMetadataValue(value, 128);
      break;
    default:
      break;
  }
}

function validateRegexSource(source: string): string | null {
  if (!source) {
    return 'The regular expression is empty.';
  }
  if (new TextEncoder().encode(source).length > 2048) {
    return 'The regular expression exceeds the 2048-byte declarativeNetRequest limit.';
  }
  if (/[^\x20-\x7e]/.test(source)) {
    return 'The regular expression must use ASCII characters for declarativeNetRequest.';
  }
  if (/\(\?[=!]/.test(source) || /\(\?</.test(source)) {
    return 'Lookaround assertions and named groups are not supported by declarativeNetRequest regex rules.';
  }
  if (/\\[1-9]/.test(source)) {
    return 'Backreferences are not supported by declarativeNetRequest regex rules.';
  }
  try {
    new RegExp(source);
  } catch {
    return 'The regular expression has a syntax error.';
  }
  return null;
}

function issueToDiagnostic(
  issue: OptionIssue,
  source: SourceLocation,
): ParseDiagnostic {
  return {
    code: issue.code,
    severity: issue.code.startsWith('unsupported') ? 'warn' : 'error',
    listId: source.listId,
    lineNumber: source.lineNumber,
    rawText: source.rawText,
    reason: issue.reason,
    ...(issue.option === undefined ? {} : { option: issue.option }),
  };
}

type LineParseResult =
  | { rule: ParsedRule; diagnostics?: undefined }
  | { rule?: undefined; diagnostics: ParseDiagnostic[] };

function invalidLine(
  source: SourceLocation,
  code: ParseDiagnostic['code'],
  reason: string,
  option?: string,
): LineParseResult {
  return {
    diagnostics: [
      {
        code,
        severity: code.startsWith('unsupported') ? 'warn' : 'error',
        listId: source.listId,
        lineNumber: source.lineNumber,
        rawText: source.rawText,
        reason,
        ...(option === undefined ? {} : { option }),
      },
    ],
  };
}

function parseCosmeticLine(
  line: string,
  separator: CosmeticSeparator,
  source: SourceLocation,
  category: ParsedFilterList['category'],
): LineParseResult {
  if (!separator.supported) {
    return invalidLine(
      source,
      'unsupported-cosmetic',
      separator.reason ?? 'This cosmetic filter syntax is not supported.',
    );
  }

  const isException = separator.separator === '#@#';
  const domainPart = line.slice(0, separator.index);
  const selector = line.slice(separator.index + separator.separator.length).trim();

  if (!selector) {
    return invalidLine(source, 'invalid-selector', 'The cosmetic filter has an empty selector.');
  }
  if (selector.includes('{') || selector.includes('}')) {
    return invalidLine(
      source,
      'unsupported-cosmetic',
      'Inline CSS style actions in cosmetic filters are not supported.',
    );
  }
  const proceduralMarkers = [
    '+js(',
    ':has-text(',
    ':matches-',
    ':upward(',
    ':xpath(',
    ':style(',
    ':remove(',
    ':others(',
    ':watch-attr(',
    ':min-text-length(',
    ':-abp-',
  ];
  if (proceduralMarkers.some((marker) => selector.includes(marker))) {
    return invalidLine(
      source,
      'unsupported-cosmetic',
      'Scriptlet, procedural and extended cosmetic selectors are not supported.',
    );
  }
  if (!/^[A-Za-z0-9_#.\-:[\]()="'*~>+,\s^$|]+$/.test(selector)) {
    return invalidLine(
      source,
      'invalid-selector',
      'The cosmetic selector contains characters outside the supported CSS selector subset.',
    );
  }

  const includeDomains: string[] = [];
  const excludeDomains: string[] = [];

  if (domainPart.trim()) {
    const rawEntries = domainPart.split(',');
    if (rawEntries.length > 1000) {
      return invalidLine(
        source,
        'too-long',
        'The cosmetic filter has more than 1000 domain entries.',
      );
    }
    for (const rawEntry of rawEntries) {
      const entry = rawEntry.trim();
      if (!entry) {
        return invalidLine(
          source,
          'invalid-domain',
          'The cosmetic filter has an empty domain entry.',
        );
      }
      const negated = entry.startsWith('~');
      const domainText = negated ? entry.slice(1) : entry;
      if (domainText === '*') {
        continue;
      }
      if (domainText.includes('*') || domainText.startsWith('/')) {
        return invalidLine(
          source,
          'unsupported-domain',
          'Entity wildcard and regular-expression cosmetic domains are not supported.',
        );
      }
      const hostname = normalizeHostname(domainText);
      if (!hostname) {
        return invalidLine(
          source,
          'invalid-domain',
          `"${domainText}" is not a valid cosmetic filter domain.`,
        );
      }
      const list = negated ? excludeDomains : includeDomains;
      if (!list.includes(hostname)) {
        list.push(hostname);
      }
    }
  }

  for (const domain of includeDomains) {
    if (excludeDomains.includes(domain)) {
      return invalidLine(
        source,
        'invalid-domain',
        `"${domain}" is listed as both included and excluded in the cosmetic filter.`,
      );
    }
  }

  const rule: CosmeticRule = {
    kind: 'cosmetic',
    source,
    category,
    isException,
    selector,
    includeDomains: includeDomains.sort(),
    excludeDomains: excludeDomains.sort(),
  };
  return { rule };
}

function parseNetworkLine(
  line: string,
  source: SourceLocation,
  category: ParsedFilterList['category'],
): LineParseResult {
  let body = line;
  const isException = body.startsWith('@@');
  if (isException) {
    body = body.slice(2);
  }
  if (!body) {
    return invalidLine(source, 'invalid-syntax', 'The network filter has an empty pattern.');
  }

  let regexEnd = -1;
  if (body.startsWith('/')) {
    let escaped = false;
    for (let index = 1; index < body.length; index += 1) {
      const char = body[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (char === '/' && (index === body.length - 1 || body[index + 1] === '$')) {
        regexEnd = index;
        break;
      }
    }
  }

  let pattern: NetworkPattern;
  let optionsRaw: string;

  if (regexEnd >= 1) {
    const regexSource = body.slice(1, regexEnd);
    optionsRaw = body.slice(regexEnd + 1);
    if (optionsRaw.startsWith('$')) {
      optionsRaw = optionsRaw.slice(1);
    }
    const regexError = validateRegexSource(regexSource);
    if (regexError) {
      return invalidLine(source, 'invalid-regex', regexError, 'regex');
    }
    pattern = {
      raw: body.slice(0, regexEnd + 1),
      kind: 'regex',
      value: regexSource,
      anchors: { domain: false, start: false, end: false },
    };
  } else {
    const dollarIndex = body.indexOf('$');
    const patternPart = dollarIndex >= 0 ? body.slice(0, dollarIndex) : body;
    optionsRaw = dollarIndex >= 0 ? body.slice(dollarIndex + 1) : '';
    let value = patternPart;
    let domain = false;
    let start = false;
    let end = false;

    if (value.startsWith('||')) {
      domain = true;
      value = value.slice(2);
    } else if (value.startsWith('|')) {
      start = true;
      value = value.slice(1);
    }
    if (value.endsWith('|')) {
      end = true;
      value = value.slice(0, -1);
    }

    if (!value) {
      return invalidLine(source, 'invalid-syntax', 'The network filter has an empty pattern.');
    }
    if (/\s/.test(value)) {
      return invalidLine(source, 'invalid-syntax', 'Network filter patterns cannot contain whitespace.');
    }
    if (/[^\x20-\x7e]/.test(value)) {
      return invalidLine(
        source,
        'unsupported-syntax',
        'Non-ASCII network filter patterns are not supported.',
      );
    }
    if (domain && value.startsWith('*')) {
      return invalidLine(
        source,
        'invalid-syntax',
        'Patterns beginning with ||* are not valid declarativeNetRequest urlFilter values.',
      );
    }
    if (domain) {
      const hostPart = value.split(/[/^?$]/)[0] ?? '';
      if (hostPart.includes('*')) {
        return invalidLine(
          source,
          'unsupported-domain',
          'Entity wildcard domains such as example.* are not supported.',
        );
      }
    }
    if (value.length > 2048) {
      return invalidLine(
        source,
        'too-long',
        'The network filter pattern exceeds the 2048-byte limit.',
      );
    }

    pattern = {
      raw: patternPart,
      kind: 'url-pattern',
      value,
      anchors: { domain, start, end },
    };
  }

  const parsedOptions = parseNetworkOptions(optionsRaw, isException);
  if (parsedOptions.issues.length > 0) {
    return { diagnostics: parsedOptions.issues.map((issue) => issueToDiagnostic(issue, source)) };
  }

  const rule: NetworkRule = {
    kind: 'network',
    source,
    category,
    isException,
    pattern,
    options: parsedOptions.options,
  };
  return { rule };
}

/**
 * Parse a filter list into typed rules and structured diagnostics.
 * Unsupported or invalid lines remain visible as diagnostics with source text.
 */
export function parseFilterList(input: ParseFilterListInput): ParsedFilterList {
  const metadata: FilterListMetadata = {};
  const rules: ParsedRule[] = [];
  const diagnostics: ParseDiagnostic[] = [];
  const text = typeof input.text === 'string' ? input.text : '';
  const lines = text.split(/\r?\n/);

  const stats: ParseStats = {
    totalLines: 0,
    blankLines: 0,
    comments: 0,
    rulesParsed: 0,
    networkRules: 0,
    networkExceptions: 0,
    cosmeticRules: 0,
    cosmeticExceptions: 0,
    rejectedRules: 0,
    unsupportedRules: 0,
  };

  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index] ?? '';
    const line = rawLine.trim();
    stats.totalLines += 1;

    if (!line) {
      stats.blankLines += 1;
      continue;
    }

    if (/^\[Adblock[^\]]*\]$/i.test(line)) {
      stats.comments += 1;
      continue;
    }

    if (line.startsWith('!')) {
      stats.comments += 1;
      if (/^!#\s*(if|else|endif|include|exclude)\b/i.test(line)) {
        diagnostics.push({
          code: 'unsupported-directive',
          severity: 'warn',
          listId: input.listId,
          lineNumber: index + 1,
          rawText: rawLine,
          reason: 'Pre-parsing directives such as !#if and !#include are not supported.',
        });
      } else {
        parseMetadataLine(line, metadata);
      }
      continue;
    }

    const source: SourceLocation = {
      listId: input.listId,
      lineNumber: index + 1,
      rawText: rawLine,
    };

    const separator = findCosmeticSeparator(line);
    if (separator) {
      const result = parseCosmeticLine(line, separator, source, input.category);
      if (result.rule) {
        rules.push(result.rule);
      } else {
        diagnostics.push(...result.diagnostics);
      }
      continue;
    }

    if (line.startsWith('#')) {
      stats.comments += 1;
      continue;
    }

    const result = parseNetworkLine(line, source, input.category);
    if (result.rule) {
      rules.push(result.rule);
    } else {
      diagnostics.push(...result.diagnostics);
    }
  }

  stats.rulesParsed = rules.length;
  for (const rule of rules) {
    if (rule.kind === 'network') {
      if (rule.isException) {
        stats.networkExceptions += 1;
      } else {
        stats.networkRules += 1;
      }
    } else if (rule.isException) {
      stats.cosmeticExceptions += 1;
    } else {
      stats.cosmeticRules += 1;
    }
  }
  stats.rejectedRules = diagnostics.length;
  stats.unsupportedRules = diagnostics.filter((item) => item.code.startsWith('unsupported')).length;

  return {
    listId: input.listId,
    category: input.category,
    metadata,
    rules,
    diagnostics,
    stats,
  };
}
