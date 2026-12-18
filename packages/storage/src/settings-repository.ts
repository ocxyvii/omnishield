import {
  addPausedSite,
  createDefaultSettings,
  normalizeHostname,
  removePausedSite,
  sanitizeSettings,
  type UserSettings,
} from '@omnishield/core';
import type { SettingsSnapshot, ThemePreference } from '@omnishield/shared';

export const SETTINGS_KEY = 'omnishield.settings';

/** Browser-neutral local key-value storage contract. */
export interface StorageArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export class StorageError extends Error {
  readonly code = 'STORAGE_FAILURE' as const;

  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StorageError';
  }
}

export class InvalidHostnameError extends Error {
  readonly code = 'INVALID_HOSTNAME' as const;

  constructor(input: string) {
    super(`"${input}" is not a valid website hostname.`);
    this.name = 'InvalidHostnameError';
  }
}

/**
 * Persistent settings repository.
 * All writes are serialized, and every write re-reads storage first so a
 * restarted service worker never depends on old in-memory state.
 */
export class SettingsRepository {
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly area: StorageArea) {}

  async load(): Promise<UserSettings> {
    let record: Record<string, unknown>;
    try {
      record = await this.area.get(SETTINGS_KEY);
    } catch (error) {
      throw new StorageError('Could not read local settings.', error);
    }
    return sanitizeSettings(record[SETTINGS_KEY]);
  }

  private async persist(settings: UserSettings): Promise<void> {
    try {
      await this.area.set({ [SETTINGS_KEY]: settings });
    } catch (error) {
      throw new StorageError('Could not save local settings.', error);
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(task, task);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  update(mutator: (current: UserSettings) => UserSettings): Promise<UserSettings> {
    return this.enqueue(async () => {
      const current = await this.load();
      const next = sanitizeSettings(mutator(current));
      await this.persist(next);
      return next;
    });
  }

  setProtectionEnabled(enabled: boolean): Promise<UserSettings> {
    return this.update((current) => ({ ...current, protectionEnabled: enabled }));
  }

  setSitePaused(hostname: string, paused: boolean): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    return this.update((current) => ({
      ...current,
      pausedSites: paused
        ? addPausedSite(current.pausedSites, normalized)
        : removePausedSite(current.pausedSites, normalized),
    }));
  }

  addAllowlistEntry(hostname: string): Promise<UserSettings> {
    return this.setSitePaused(hostname, true);
  }

  removeAllowlistEntry(hostname: string): Promise<UserSettings> {
    return this.setSitePaused(hostname, false);
  }

  setCosmeticSitePaused(hostname: string, paused: boolean): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    return this.update((current) => ({
      ...current,
      cosmeticDisabledSites: paused
        ? addPausedSite(current.cosmeticDisabledSites, normalized)
        : removePausedSite(current.cosmeticDisabledSites, normalized),
    }));
  }

  setTemporaryCosmeticException(
    hostname: string,
    minutes: number,
    now: Date = new Date(),
  ): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) {
      return Promise.reject(new Error('Temporary exception duration is not valid.'));
    }
    const expiresAt = new Date(now.getTime() + minutes * 60_000).toISOString();
    return this.update((current) => ({
      ...current,
      temporaryCosmeticExceptions: [
        ...current.temporaryCosmeticExceptions.filter(
          (entry) => entry.hostname !== normalized,
        ),
        { hostname: normalized, expiresAt },
      ],
    }));
  }

  clearTemporaryCosmeticException(hostname: string): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    return this.update((current) => ({
      ...current,
      temporaryCosmeticExceptions: current.temporaryCosmeticExceptions.filter(
        (entry) =>
          entry.hostname !== normalized && !normalized.endsWith(`.${entry.hostname}`),
      ),
    }));
  }

  setCosmeticRuleDisabled(
    hostname: string,
    ruleKey: string,
    disabled: boolean,
  ): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    return this.update((current) => ({
      ...current,
      disabledCosmeticRules: disabled
        ? [
            ...current.disabledCosmeticRules.filter(
              (entry) => !(entry.hostname === normalized && entry.ruleKey === ruleKey),
            ),
            { hostname: normalized, ruleKey },
          ]
        : current.disabledCosmeticRules.filter(
            (entry) => !(entry.hostname === normalized && entry.ruleKey === ruleKey),
          ),
    }));
  }

  setTheme(theme: ThemePreference): Promise<UserSettings> {
    return this.update((current) => ({ ...current, theme }));
  }

  completeOnboarding(): Promise<UserSettings> {
    return this.update((current) => ({ ...current, onboardingComplete: true }));
  }

  setOnboardingComplete(complete: boolean): Promise<UserSettings> {
    return this.update((current) => ({ ...current, onboardingComplete: complete }));
  }

  setNotificationsEnabled(enabled: boolean): Promise<UserSettings> {
    return this.update((current) => ({ ...current, notificationsEnabled: enabled }));
  }

  setDiagnosticsEnabled(enabled: boolean): Promise<UserSettings> {
    return this.update((current) => ({ ...current, diagnosticsEnabled: enabled }));
  }

  setSafeParameterRemovalEnabled(enabled: boolean): Promise<UserSettings> {
    return this.update((current) => ({ ...current, safeParameterRemovalEnabled: enabled }));
  }

  setMaliciousDomainProtectionEnabled(enabled: boolean): Promise<UserSettings> {
    return this.update((current) => ({
      ...current,
      maliciousDomainProtectionEnabled: enabled,
    }));
  }

  setParameterSiteException(hostname: string, excepted: boolean): Promise<UserSettings> {
    const normalized = normalizeHostname(hostname);
    if (!normalized) {
      return Promise.reject(new InvalidHostnameError(hostname));
    }
    return this.update((current) => ({
      ...current,
      parameterExceptionSites: excepted
        ? addPausedSite(current.parameterExceptionSites, normalized)
        : removePausedSite(current.parameterExceptionSites, normalized),
    }));
  }

  importSettings(snapshot: SettingsSnapshot): Promise<UserSettings> {
    return this.update(() => sanitizeSettings(snapshot));
  }

  resetToDefaults(): Promise<UserSettings> {
    return this.update(() => createDefaultSettings());
  }
}
