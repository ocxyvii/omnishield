import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '@omnishield/core';
import { validateDnrRules, type DnrRule } from '@omnishield/filtering';
import {
  isClientRequest,
  isSettingsSnapshot,
} from '@omnishield/shared';
import { ThreatManager } from '@omnishield/threat-intelligence';
import { MemoryStorageArea } from '../helpers/memory-storage';

function source(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

describe('security: request and settings boundaries', () => {
  it('accepts new privacy requests only in exact supported shapes', () => {
    const valid: unknown[] = [
      { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: true },
      { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED', enabled: false },
      { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'example.com', excepted: true },
      { type: 'UPDATE_THREAT_FEED', sourceId: 'urlhaus-filter-domains' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', note: 'Legitimate domain' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', allowDomain: true },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', note: 'Note', allowDomain: false },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'https://lists.example.test/filters.txt', category: 'advertising' },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'http://127.0.0.1:8080/filters.txt', category: 'advertising' },
    ];
    for (const request of valid) {
      expect(isClientRequest(request), JSON.stringify(request)).toBe(true);
    }

    const invalid: unknown[] = [
      { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: 'yes' },
      { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: true, extra: 1 },
      { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED' },
      { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'example.com', excepted: 'yes' },
      { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: '', excepted: true },
      { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'example.com', excepted: true, extra: 1 },
      { type: 'UPDATE_THREAT_FEED' },
      { type: 'UPDATE_THREAT_FEED', sourceId: '' },
      { type: 'UPDATE_THREAT_FEED', sourceId: 'x'.repeat(129) },
      { type: 'UPDATE_THREAT_FEED', sourceId: 'urlhaus-filter-domains', url: 'https://evil.example/feed' },
      { type: 'REPORT_FALSE_POSITIVE' },
      { type: 'REPORT_FALSE_POSITIVE', domain: '' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', note: 'bad\u0000note' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', note: 'x'.repeat(1001) },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', allowDomain: 'yes' },
      { type: 'REPORT_FALSE_POSITIVE', domain: 'example.com', extra: true },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'http://lists.example.test/filters.txt', category: 'advertising' },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'https://user:pass@lists.example.test/filters.txt', category: 'advertising' },
    ];
    for (const request of invalid) {
      expect(isClientRequest(request), JSON.stringify(request)).toBe(false);
    }
  });

  it('requires imported settings to include every privacy setting and rejects extra keys', () => {
    const defaults = createDefaultSettings();
    expect(isSettingsSnapshot(defaults)).toBe(true);
    const missing = { ...defaults } as Record<string, unknown>;
    delete missing.safeParameterRemovalEnabled;
    expect(isSettingsSnapshot(missing)).toBe(false);
    expect(isSettingsSnapshot({ ...defaults, extra: true })).toBe(false);
    expect(isSettingsSnapshot({ ...defaults, parameterExceptionSites: 'example.com' })).toBe(false);
    expect(
      isSettingsSnapshot({ ...defaults, maliciousDomainProtectionEnabled: 'yes' }),
    ).toBe(false);
  });
});

describe('security: redirect validation and update integrity', () => {
  it('rejects redirect transforms with extra URL changes or broad scopes', () => {
    const rules: DnrRule[] = [
      {
        id: 1,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: {
            transform: {
              queryTransform: { removeParams: ['utm_source'] },
              // @ts-expect-error intentionally malformed security test input
              host: 'evil.example',
            },
          },
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'], requestMethods: ['get'] },
      },
      {
        id: 2,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: { transform: { queryTransform: { removeParams: ['utm_source'] } } },
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'] },
      },
      {
        id: 3,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: { transform: { queryTransform: { removeParams: ['utm_source'] } } },
        },
        condition: {
          urlFilter: '*',
          regexFilter: '.*',
          resourceTypes: ['main_frame'],
          requestMethods: ['get'],
        },
      },
    ];
    const issues = validateDnrRules(rules);
    expect(issues.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the content script free of dynamic code execution and HTML injection sinks', () => {
    const contentSource = source('apps/extension/entrypoints/content.ts');
    expect(contentSource).not.toMatch(/\binnerHTML\b|\bouterHTML\b|\beval\s*\(|new Function|document\.write/);
    expect(contentSource).not.toMatch(/dangerouslySetInnerHTML/);
    expect(contentSource).toMatch(/sender as \{ id\?: unknown \}[\s\S]*!== runtimeApi\.id/);
  });

  it('never transmits false-positive reports or fetches feeds as executable content', async () => {
    const managerSource = source('packages/threat-intelligence/src/manager.ts');
    expect(managerSource).not.toMatch(/\beval\s*\(|new Function|innerHTML/);
    expect(managerSource).not.toMatch(/fetch\([^)]*report/i);
    expect(managerSource).toMatch(/credentials: 'omit'/);
    expect(managerSource).toMatch(/cache: 'no-store'/);
    const storage = new MemoryStorageArea();
    const manager = new ThreatManager({ storage, now: () => new Date('2026-12-16T10:00:00Z') });
    const report = await manager.addFalsePositiveReport({
      domain: '03teste.com',
      note: 'x'.repeat(800) + '\u0000\u0001',
    });
    expect(report?.note.length).toBeLessThanOrEqual(500);
    expect(report?.note).not.toContain('\u0000');
  });
});
