import type { ProtectionStatus, UnsupportedReason } from '@omnishield/shared';

export interface UrlClassification {
  rawUrl: string | null;
  url: string | null;
  hostname: string | null;
  supported: boolean;
  reason: UnsupportedReason | null;
}

export interface ProtectionDecision {
  classification: UrlClassification;
  hostname: string | null;
  status: ProtectionStatus;
  protected: boolean;
  sitePaused: boolean;
}

const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com']);

function invalidUrl(rawUrl: string | null): UrlClassification {
  return {
    rawUrl,
    url: rawUrl,
    hostname: null,
    supported: false,
    reason: 'invalid-url',
  };
}

/**
 * Classify a tab URL. Only regular web pages can be filtered.
 * Browser-internal pages, extension pages and store pages are reported as unsupported.
 */
export function classifyUrl(rawUrl: string | null | undefined): UrlClassification {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    return invalidUrl(typeof rawUrl === 'string' ? rawUrl : null);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return invalidUrl(rawUrl);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      rawUrl,
      url: parsed.href,
      hostname: null,
      supported: false,
      reason: 'unsupported-scheme',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!hostname) {
    return invalidUrl(rawUrl);
  }

  if (
    RESTRICTED_HOSTS.has(hostname) ||
    (hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore'))
  ) {
    return {
      rawUrl,
      url: parsed.href,
      hostname,
      supported: false,
      reason: 'restricted-host',
    };
  }

  return {
    rawUrl,
    url: parsed.href,
    hostname,
    supported: true,
    reason: null,
  };
}

/**
 * Normalize a user-entered site or URL to a lowercase hostname.
 * Returns null when the input is not a valid web hostname.
 */
export function normalizeHostname(input: string): string | null {
  if (typeof input !== 'string') {
    return null;
  }
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed.length > 2048 || /\s/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!hostname || hostname.length > 253) {
    return null;
  }
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname;
  }
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(hostname) || hostname.includes('..')) {
    return null;
  }
  return hostname;
}

export const MAX_PAUSED_SITES = 500;

export function normalizePausedSites(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const sites = new Set<string>();
  const limit = Math.min(raw.length, MAX_PAUSED_SITES * 4);
  for (let index = 0; index < limit; index += 1) {
    const entry = raw[index];
    if (typeof entry !== 'string') {
      continue;
    }
    const hostname = normalizeHostname(entry);
    if (hostname) {
      sites.add(hostname);
      if (sites.size >= MAX_PAUSED_SITES) {
        break;
      }
    }
  }
  return [...sites].sort();
}

/**
 * Allowlist matching includes subdomains: "example.com" covers "news.example.com".
 */
export function isHostPaused(hostname: string, pausedSites: readonly string[]): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return false;
  }
  for (const entry of pausedSites) {
    const site = normalizeHostname(entry);
    if (!site) {
      continue;
    }
    if (normalized === site || normalized.endsWith(`.${site}`)) {
      return true;
    }
  }
  return false;
}

export function addPausedSite(pausedSites: readonly string[], hostname: string): string[] {
  const normalized = normalizeHostname(hostname);
  const sites = new Set(normalizePausedSites(pausedSites));
  if (normalized) {
    sites.add(normalized);
  }
  return [...sites].sort();
}

export function removePausedSite(pausedSites: readonly string[], hostname: string): string[] {
  const normalized = normalizeHostname(hostname);
  const sites = new Set(normalizePausedSites(pausedSites));
  if (normalized) {
    sites.delete(normalized);
  }
  return [...sites].sort();
}

export function evaluateProtection(
  rawUrl: string | null | undefined,
  protectionEnabled: boolean,
  pausedSites: readonly string[],
): ProtectionDecision {
  const classification = classifyUrl(rawUrl);

  if (!classification.supported || !classification.hostname) {
    return {
      classification,
      hostname: null,
      status: 'unsupported',
      protected: false,
      sitePaused: false,
    };
  }

  const sitePaused = isHostPaused(classification.hostname, pausedSites);

  if (!protectionEnabled) {
    return {
      classification,
      hostname: classification.hostname,
      status: 'paused-global',
      protected: false,
      sitePaused,
    };
  }

  if (sitePaused) {
    return {
      classification,
      hostname: classification.hostname,
      status: 'paused-site',
      protected: false,
      sitePaused: true,
    };
  }

  return {
    classification,
    hostname: classification.hostname,
    status: 'protected',
    protected: true,
    sitePaused: false,
  };
}
