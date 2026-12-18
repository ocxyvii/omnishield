import type { ThreatFeedSourceDefinition } from './types';

export interface ParsedThreatFeed {
  ok: true;
  domains: string[];
  version: string;
  updatedAt: string;
  rejectedEntries: number;
  totalEntries: number;
}

export interface ThreatFeedParseFailure {
  ok: false;
  reason: string;
}

export type ThreatFeedParseOutcome = ParsedThreatFeed | ThreatFeedParseFailure;

export const MAX_THREAT_FEED_DOMAINS = 20_000;
export const MAX_THREAT_FEED_LINES = 40_000;

const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isValidHostname(value: string): boolean {
  if (value.length === 0 || value.length > 253) {
    return false;
  }
  const labels = value.split('.');
  if (labels.length < 2) {
    return false;
  }
  if (labels.some((label) => !LABEL_PATTERN.test(label))) {
    return false;
  }
  const tld = labels[labels.length - 1] ?? '';
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) {
    return false;
  }
  if (value === 'localhost' || value.endsWith('.localhost')) {
    return false;
  }
  return true;
}

function isIpv4(value: string): boolean {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value);
}

export function normalizeFeedDomain(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value || value.includes('/') || value.includes(':') || value.includes('*')) {
    return null;
  }
  const withoutTrailingDot = value.replace(/\.+$/, '');
  if (isIpv4(withoutTrailingDot) || !isValidHostname(withoutTrailingDot)) {
    return null;
  }
  return withoutTrailingDot;
}

function readHeaderDate(text: string): string | null {
  const match = /^#\s*Updated:\s*(.+)$/im.exec(text);
  if (!match) {
    return null;
  }
  const parsed = Date.parse((match[1] ?? '').trim());
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

/**
 * Strictly parse a plain malicious-domain list.
 * Reject binary or HTML content, oversized input and feeds where most entries
 * are malformed. A few unsupported entries (for example IPv4 entries) are
 * counted and skipped, but the feed is rejected when no valid domains remain.
 */
export function parseThreatFeed(
  text: string,
  source: ThreatFeedSourceDefinition,
  now: Date = new Date(),
): ThreatFeedParseOutcome {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return { ok: false, reason: 'The feed is empty.' };
  }
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > source.maxBytes) {
    return {
      ok: false,
      reason: `The feed is ${bytes} bytes, above the ${source.maxBytes}-byte limit.`,
    };
  }
  if (/[\u0000\u0001-\u0008\u000e-\u001f]/.test(text)) {
    return { ok: false, reason: 'The feed contains binary control characters.' };
  }
  if (/^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(text) || /<script[\s>]/i.test(text)) {
    return { ok: false, reason: 'The feed looks like HTML, not a domain list.' };
  }

  const lines = text.split(/\r?\n/);
  if (lines.length > MAX_THREAT_FEED_LINES) {
    return {
      ok: false,
      reason: `The feed has ${lines.length} lines, above the ${MAX_THREAT_FEED_LINES}-line limit.`,
    };
  }

  const domains: string[] = [];
  const seen = new Set<string>();
  let rejectedEntries = 0;
  let totalEntries = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    totalEntries += 1;
    if (totalEntries > MAX_THREAT_FEED_DOMAINS * 2) {
      return { ok: false, reason: 'The feed contains too many entries and was rejected.' };
    }
    const normalized = normalizeFeedDomain(line);
    if (!normalized) {
      rejectedEntries += 1;
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      domains.push(normalized);
    }
    if (domains.length > MAX_THREAT_FEED_DOMAINS) {
      return {
        ok: false,
        reason: `The feed has more than ${MAX_THREAT_FEED_DOMAINS} valid domains.`,
      };
    }
  }

  if (domains.length === 0) {
    return { ok: false, reason: 'The feed contains no valid domain entries.' };
  }
  if (rejectedEntries > Math.max(50, Math.floor(totalEntries * 0.25))) {
    return {
      ok: false,
      reason: `The feed has too many malformed entries (${rejectedEntries} of ${totalEntries}).`,
    };
  }

  const updatedAt = readHeaderDate(text) ?? now.toISOString();
  return {
    ok: true,
    domains,
    version: `${source.id}@${updatedAt}`,
    updatedAt,
    rejectedEntries,
    totalEntries,
  };
}
