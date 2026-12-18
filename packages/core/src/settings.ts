import type {
  DisabledCosmeticRule,
  SettingsSnapshot,
  TemporaryCosmeticException,
  ThemePreference,
} from '@omnishield/shared';
import { THEME_PREFERENCES } from '@omnishield/shared';
import { isHostPaused, normalizeHostname, normalizePausedSites } from './protection';

export const SETTINGS_SCHEMA_VERSION = 1 as const;
export const MAX_COSMETIC_RULE_DISABLE_ENTRIES = 2000;

export interface UserSettings extends SettingsSnapshot {
  schemaVersion: number;
}

export function createDefaultSettings(): UserSettings {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    protectionEnabled: true,
    pausedSites: [],
    cosmeticDisabledSites: [],
    temporaryCosmeticExceptions: [],
    disabledCosmeticRules: [],
    theme: 'system',
    onboardingComplete: false,
    notificationsEnabled: true,
    diagnosticsEnabled: true,
    safeParameterRemovalEnabled: true,
    maliciousDomainProtectionEnabled: true,
    parameterExceptionSites: [],
  };
}

function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && THEME_PREFERENCES.includes(value as ThemePreference);
}

function normalizeRuleKey(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 2048 ||
    /[\u0000-\u001f]/.test(raw)
  ) {
    return null;
  }
  return raw;
}

function normalizeTemporaryCosmeticExceptions(raw: unknown): TemporaryCosmeticException[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const byHostname = new Map<string, string>();
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.hostname !== 'string' || typeof record.expiresAt !== 'string') {
      continue;
    }
    const hostname = normalizeHostname(record.hostname);
    if (!hostname) {
      continue;
    }
    const timestamp = Date.parse(record.expiresAt);
    if (!Number.isFinite(timestamp)) {
      continue;
    }
    const previous = byHostname.get(hostname);
    if (previous === undefined || Date.parse(previous) < timestamp) {
      byHostname.set(hostname, new Date(timestamp).toISOString());
    }
    if (byHostname.size >= 200) {
      break;
    }
  }
  return [...byHostname.entries()]
    .map(([hostname, expiresAt]) => ({ hostname, expiresAt }))
    .sort((a, b) => (a.hostname < b.hostname ? -1 : a.hostname > b.hostname ? 1 : 0));
}

function normalizeDisabledCosmeticRules(raw: unknown): DisabledCosmeticRule[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const entries = new Map<string, DisabledCosmeticRule>();
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.hostname !== 'string') {
      continue;
    }
    const hostname = normalizeHostname(record.hostname);
    const ruleKey = normalizeRuleKey(record.ruleKey);
    if (!hostname || !ruleKey) {
      continue;
    }
    entries.set(`${hostname}\u0000${ruleKey}`, { hostname, ruleKey });
    if (entries.size >= MAX_COSMETIC_RULE_DISABLE_ENTRIES) {
      break;
    }
  }
  return [...entries.values()].sort((a, b) => {
    if (a.hostname !== b.hostname) {
      return a.hostname < b.hostname ? -1 : 1;
    }
    return a.ruleKey < b.ruleKey ? -1 : a.ruleKey > b.ruleKey ? 1 : 0;
  });
}

/**
 * Convert untrusted stored data into valid settings.
 * Invalid fields fall back to defaults. Valid fields are kept.
 */
export function sanitizeSettings(raw: unknown): UserSettings {
  const defaults = createDefaultSettings();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return defaults;
  }

  const record = raw as Record<string, unknown>;
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    protectionEnabled:
      typeof record.protectionEnabled === 'boolean'
        ? record.protectionEnabled
        : defaults.protectionEnabled,
    pausedSites: normalizePausedSites(record.pausedSites),
    cosmeticDisabledSites: normalizePausedSites(record.cosmeticDisabledSites),
    temporaryCosmeticExceptions: normalizeTemporaryCosmeticExceptions(
      record.temporaryCosmeticExceptions,
    ),
    disabledCosmeticRules: normalizeDisabledCosmeticRules(record.disabledCosmeticRules),
    theme: isThemePreference(record.theme) ? record.theme : defaults.theme,
    onboardingComplete:
      typeof record.onboardingComplete === 'boolean'
        ? record.onboardingComplete
        : defaults.onboardingComplete,
    notificationsEnabled:
      typeof record.notificationsEnabled === 'boolean'
        ? record.notificationsEnabled
        : defaults.notificationsEnabled,
    diagnosticsEnabled:
      typeof record.diagnosticsEnabled === 'boolean'
        ? record.diagnosticsEnabled
        : defaults.diagnosticsEnabled,
    safeParameterRemovalEnabled:
      typeof record.safeParameterRemovalEnabled === 'boolean'
        ? record.safeParameterRemovalEnabled
        : defaults.safeParameterRemovalEnabled,
    maliciousDomainProtectionEnabled:
      typeof record.maliciousDomainProtectionEnabled === 'boolean'
        ? record.maliciousDomainProtectionEnabled
        : defaults.maliciousDomainProtectionEnabled,
    parameterExceptionSites: normalizePausedSites(record.parameterExceptionSites),
  };
}

export function toSettingsSnapshot(settings: UserSettings): SettingsSnapshot {
  return {
    schemaVersion: settings.schemaVersion,
    protectionEnabled: settings.protectionEnabled,
    pausedSites: [...settings.pausedSites],
    cosmeticDisabledSites: [...settings.cosmeticDisabledSites],
    temporaryCosmeticExceptions: settings.temporaryCosmeticExceptions.map((entry) => ({
      ...entry,
    })),
    disabledCosmeticRules: settings.disabledCosmeticRules.map((entry) => ({ ...entry })),
    theme: settings.theme,
    onboardingComplete: settings.onboardingComplete,
    notificationsEnabled: settings.notificationsEnabled,
    diagnosticsEnabled: settings.diagnosticsEnabled,
    safeParameterRemovalEnabled: settings.safeParameterRemovalEnabled,
    maliciousDomainProtectionEnabled: settings.maliciousDomainProtectionEnabled,
    parameterExceptionSites: [...settings.parameterExceptionSites],
  };
}

/**
 * Find the active temporary cosmetic exception that covers a hostname.
 * Expired entries are ignored. When more than one matches, the latest expiry wins.
 */
export function findActiveTemporaryCosmeticException(
  hostname: string,
  exceptions: readonly TemporaryCosmeticException[],
  now: Date = new Date(),
): TemporaryCosmeticException | null {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return null;
  }
  let active: TemporaryCosmeticException | null = null;
  let activeUntil = 0;
  for (const entry of exceptions) {
    if (Date.parse(entry.expiresAt) <= now.getTime()) {
      continue;
    }
    if (!isHostPaused(normalized, [entry.hostname])) {
      continue;
    }
    const until = Date.parse(entry.expiresAt);
    if (active === null || until > activeUntil) {
      active = entry;
      activeUntil = until;
    }
  }
  return active;
}
