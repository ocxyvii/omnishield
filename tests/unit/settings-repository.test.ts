import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '@omnishield/core';
import {
  InvalidHostnameError,
  SETTINGS_KEY,
  SettingsRepository,
  StorageError,
} from '@omnishield/storage';
import { MemoryStorageArea } from '../helpers/memory-storage';

describe('SettingsRepository', () => {
  it('loads defaults when nothing is stored', async () => {
    const area = new MemoryStorageArea();
    const repo = new SettingsRepository(area);
    await expect(repo.load()).resolves.toEqual(createDefaultSettings());
  });

  it('persists settings across repository instances', async () => {
    const area = new MemoryStorageArea();
    const first = new SettingsRepository(area);
    await first.setProtectionEnabled(false);
    await first.addAllowlistEntry('https://Example.com/path');
    await first.setTheme('light');
    await first.completeOnboarding();

    const second = new SettingsRepository(area);
    await expect(second.load()).resolves.toEqual({
      schemaVersion: 1,
      protectionEnabled: false,
      pausedSites: ['example.com'],
      cosmeticDisabledSites: [],
      temporaryCosmeticExceptions: [],
      disabledCosmeticRules: [],
      theme: 'light',
      onboardingComplete: true,
      notificationsEnabled: true,
      diagnosticsEnabled: true,
      safeParameterRemovalEnabled: true,
      maliciousDomainProtectionEnabled: true,
      parameterExceptionSites: [],
    });
  });

  it('updates per-site exceptions and allowlist entries', async () => {
    const repo = new SettingsRepository(new MemoryStorageArea());
    await repo.setSitePaused('News.Example.com', true);
    await repo.setSitePaused('example.com', true);
    expect((await repo.load()).pausedSites).toEqual(['example.com', 'news.example.com']);

    await repo.removeAllowlistEntry('EXAMPLE.COM');
    expect((await repo.load()).pausedSites).toEqual(['news.example.com']);
  });

  it('rejects invalid hostnames without writing', async () => {
    const area = new MemoryStorageArea();
    const repo = new SettingsRepository(area);
    await expect(repo.setSitePaused('not a host', true)).rejects.toBeInstanceOf(
      InvalidHostnameError,
    );
    expect(area.raw(SETTINGS_KEY)).toBeUndefined();
  });

  it('resets to defaults', async () => {
    const repo = new SettingsRepository(new MemoryStorageArea());
    await repo.setProtectionEnabled(false);
    await repo.addAllowlistEntry('example.com');
    await repo.setTheme('dark');
    await repo.completeOnboarding();
    await expect(repo.resetToDefaults()).resolves.toEqual(createDefaultSettings());
    await expect(repo.load()).resolves.toEqual(createDefaultSettings());
  });

  it('sanitizes corrupted stored data on load', async () => {
    const area = new MemoryStorageArea();
    area.setRaw(SETTINGS_KEY, {
      protectionEnabled: 'broken',
      pausedSites: ['Example.COM', 3, 'bad host'],
      theme: 'neon',
      onboardingComplete: true,
    });
    const repo = new SettingsRepository(area);
    await expect(repo.load()).resolves.toEqual({
      schemaVersion: 1,
      protectionEnabled: true,
      pausedSites: ['example.com'],
      cosmeticDisabledSites: [],
      temporaryCosmeticExceptions: [],
      disabledCosmeticRules: [],
      theme: 'system',
      onboardingComplete: true,
      notificationsEnabled: true,
      diagnosticsEnabled: true,
      safeParameterRemovalEnabled: true,
      maliciousDomainProtectionEnabled: true,
      parameterExceptionSites: [],
    });
  });

  it('turns storage read failures into StorageError', async () => {
    const area = new MemoryStorageArea();
    area.failAllGets = true;
    const repo = new SettingsRepository(area);
    await expect(repo.load()).rejects.toBeInstanceOf(StorageError);
    await expect(repo.setProtectionEnabled(false)).rejects.toBeInstanceOf(StorageError);
  });

  it('turns storage write failures into StorageError and keeps old state', async () => {
    const area = new MemoryStorageArea();
    const repo = new SettingsRepository(area);
    await repo.setTheme('light');
    area.failAllSets = true;
    await expect(repo.setProtectionEnabled(false)).rejects.toBeInstanceOf(StorageError);
    area.failAllSets = false;
    expect((await repo.load()).protectionEnabled).toBe(true);
    expect((await repo.load()).theme).toBe('light');
  });

  it('serializes concurrent updates without losing changes', async () => {
    const area = new MemoryStorageArea();
    const repo = new SettingsRepository(area);
    await Promise.all([
      repo.setProtectionEnabled(false),
      repo.addAllowlistEntry('example.com'),
      repo.setTheme('light'),
      repo.completeOnboarding(),
    ]);
    await expect(repo.load()).resolves.toEqual({
      schemaVersion: 1,
      protectionEnabled: false,
      pausedSites: ['example.com'],
      cosmeticDisabledSites: [],
      temporaryCosmeticExceptions: [],
      disabledCosmeticRules: [],
      theme: 'light',
      onboardingComplete: true,
      notificationsEnabled: true,
      diagnosticsEnabled: true,
      safeParameterRemovalEnabled: true,
      maliciousDomainProtectionEnabled: true,
      parameterExceptionSites: [],
    });
  });

  it('stores notification, diagnostic recording and onboarding choices', async () => {
    const repo = new SettingsRepository(new MemoryStorageArea());
    await repo.setNotificationsEnabled(false);
    await repo.setDiagnosticsEnabled(false);
    await repo.completeOnboarding();
    await repo.setOnboardingComplete(false);
    const settings = await repo.load();
    expect(settings).toMatchObject({
      notificationsEnabled: false,
      diagnosticsEnabled: false,
      onboardingComplete: false,
    });
  });

  it('imports a validated settings snapshot and sanitizes it', async () => {
    const repo = new SettingsRepository(new MemoryStorageArea());
    await repo.setProtectionEnabled(false);
    const imported = await repo.importSettings({
      ...createDefaultSettings(),
      protectionEnabled: false,
      pausedSites: ['Example.com'],
      theme: 'dark',
      notificationsEnabled: false,
      diagnosticsEnabled: false,
    });
    expect(imported).toMatchObject({
      protectionEnabled: false,
      pausedSites: ['example.com'],
      theme: 'dark',
      notificationsEnabled: false,
      diagnosticsEnabled: false,
    });
    await expect(repo.load()).resolves.toEqual(imported);
  });

  it('stores cosmetic site pauses, temporary exceptions and disabled rules', async () => {
    const repo = new SettingsRepository(new MemoryStorageArea());
    await repo.setCosmeticSitePaused('Example.com', true);
    await repo.setTemporaryCosmeticException(
      'example.com',
      60,
      new Date('2026-12-15T10:00:00.000Z'),
    );
    await repo.setCosmeticRuleDisabled('example.com', '##|domains=|exclude=|selector=.ad-slot', true);
    let settings = await repo.load();
    expect(settings.cosmeticDisabledSites).toEqual(['example.com']);
    expect(settings.temporaryCosmeticExceptions).toEqual([
      { hostname: 'example.com', expiresAt: '2026-12-15T11:00:00.000Z' },
    ]);
    expect(settings.disabledCosmeticRules).toEqual([
      { hostname: 'example.com', ruleKey: '##|domains=|exclude=|selector=.ad-slot' },
    ]);

    await repo.clearTemporaryCosmeticException('www.example.com');
    settings = await repo.load();
    expect(settings.temporaryCosmeticExceptions).toEqual([]);
    await repo.setCosmeticSitePaused('example.com', false);
    await repo.setCosmeticRuleDisabled('example.com', '##|domains=|exclude=|selector=.ad-slot', false);
    settings = await repo.load();
    expect(settings.cosmeticDisabledSites).toEqual([]);
    expect(settings.disabledCosmeticRules).toEqual([]);
  });
});
