import { describe, expect, it } from 'vitest';
import { createDefaultSettings, sanitizeSettings } from '@omnishield/core';

describe('sanitizeSettings', () => {
  it('returns defaults for missing or non-object data', () => {
    for (const raw of [undefined, null, 'text', 42, [], true]) {
      expect(sanitizeSettings(raw)).toEqual(createDefaultSettings());
    }
  });

  it('keeps valid fields and repairs invalid ones', () => {
    expect(
      sanitizeSettings({
        schemaVersion: 99,
        protectionEnabled: false,
        pausedSites: ['Example.com', 'example.com', 'news.example.com', 'bad host', 7],
        theme: 'light',
        onboardingComplete: true,
      }),
    ).toEqual({
      schemaVersion: 1,
      protectionEnabled: false,
      pausedSites: ['example.com', 'news.example.com'],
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

    expect(
      sanitizeSettings({
        protectionEnabled: 'no',
        pausedSites: 'example.com',
        theme: 'neon',
        onboardingComplete: 1,
        notificationsEnabled: 'yes',
        diagnosticsEnabled: 0,
      }),
    ).toEqual(createDefaultSettings());
  });

  it('keeps explicit notification and diagnostic recording choices', () => {
    expect(
      sanitizeSettings({ notificationsEnabled: false, diagnosticsEnabled: false }),
    ).toMatchObject({ notificationsEnabled: false, diagnosticsEnabled: false });
  });

  it('returns independent default objects', () => {
    const first = createDefaultSettings();
    const second = createDefaultSettings();
    first.pausedSites.push('example.com');
    expect(second.pausedSites).toEqual([]);
  });
});
