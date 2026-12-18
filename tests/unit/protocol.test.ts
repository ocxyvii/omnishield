import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '@omnishield/core';
import {
  isBackgroundResponse,
  isClientRequest,
  isContentScriptMessageCandidate,
  isContentScriptPingMessage,
  isContentScriptPong,
  isContentScriptReadyMessage,
  isDiagnosticLevel,
} from '@omnishield/shared';

describe('isClientRequest', () => {
  it('accepts every valid request shape', () => {
    const requests = [
      { type: 'GET_STATE' },
      { type: 'GET_STATE', includeEvents: false },
      { type: 'SET_GLOBAL_PROTECTION', enabled: true },
      { type: 'SET_NOTIFICATIONS_ENABLED', enabled: false },
      { type: 'SET_DIAGNOSTICS_ENABLED', enabled: false },
      { type: 'SET_ONBOARDING_COMPLETE', complete: false },
      { type: 'IMPORT_SETTINGS', settings: createDefaultSettings() },
      { type: 'SET_SITE_PAUSED', hostname: 'example.com', paused: false },
      { type: 'ADD_ALLOWLIST_ENTRY', hostname: 'example.com' },
      { type: 'REMOVE_ALLOWLIST_ENTRY', hostname: 'example.com' },
      { type: 'COMPLETE_ONBOARDING' },
      { type: 'SET_THEME', theme: 'system' },
      { type: 'RESET_SETTINGS' },
      { type: 'CLEAR_DIAGNOSTICS' },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'https://example.org/list.txt', category: 'advertising' },
      { type: 'IMPORT_SUBSCRIPTION_FILE', fileName: 'my-list.txt', text: '||ads.example.test^', category: 'custom' },
      { type: 'REMOVE_SUBSCRIPTION', id: 'url-1' },
      { type: 'SET_SUBSCRIPTION_ENABLED', id: 'url-1', enabled: false },
      { type: 'REFRESH_SUBSCRIPTION', id: 'url-1' },
      { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false },
      { type: 'SET_CUSTOM_RULES', text: '/ads/banner.js$script' },
    ];
    for (const request of requests) {
      expect(isClientRequest(request), JSON.stringify(request)).toBe(true);
    }
  });

  it('rejects unknown, malformed and extra fields', () => {
    const invalid: unknown[] = [
      null,
      undefined,
      'GET_STATE',
      [],
      {},
      { type: 'UNKNOWN' },
      { type: 'GET_STATE', extra: true },
      { type: 'GET_STATE', includeEvents: 'no' },
      { type: 'SET_NOTIFICATIONS_ENABLED', enabled: 'no' },
      { type: 'SET_DIAGNOSTICS_ENABLED', enabled: true, extra: 1 },
      { type: 'SET_ONBOARDING_COMPLETE' },
      { type: 'IMPORT_SETTINGS', settings: { protectionEnabled: true } },
      { type: 'IMPORT_SETTINGS', settings: { ...createDefaultSettings(), extra: true } },
      { type: 'IMPORT_SETTINGS', settings: { ...createDefaultSettings(), notificationsEnabled: 'yes' } },
      { type: 'SET_GLOBAL_PROTECTION' },
      { type: 'SET_GLOBAL_PROTECTION', enabled: 'yes' },
      { type: 'SET_GLOBAL_PROTECTION', enabled: true, extra: 1 },
      { type: 'SET_SITE_PAUSED', hostname: 'example.com', paused: 'no' },
      { type: 'SET_SITE_PAUSED', hostname: '   ', paused: true },
      { type: 'SET_SITE_PAUSED', hostname: 42, paused: true },
      { type: 'SET_SITE_PAUSED', hostname: 'a'.repeat(2049), paused: true },
      { type: 'ADD_ALLOWLIST_ENTRY', hostname: '' },
      { type: 'REMOVE_ALLOWLIST_ENTRY' },
      { type: 'SET_THEME', theme: 'neon' },
      { type: 'COMPLETE_ONBOARDING', extra: true },
      { type: 'CONTENT_SCRIPT_READY', version: 1 },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'ftp://example.org/list.txt', category: 'advertising' },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'https://user:pass@example.org/list.txt', category: 'advertising' },
      { type: 'ADD_SUBSCRIPTION_URL', url: 'https://example.org/list.txt', category: 'unknown' },
      { type: 'IMPORT_SUBSCRIPTION_FILE', fileName: '', text: '||ads.example.test^', category: 'custom' },
      { type: 'IMPORT_SUBSCRIPTION_FILE', fileName: 'list.txt', text: '', category: 'custom' },
      { type: 'REMOVE_SUBSCRIPTION', id: '' },
      { type: 'SET_CATEGORY_ENABLED', category: 'advertising', enabled: 'no' },
      { type: 'SET_CUSTOM_RULES', text: 'x', extra: true },
    ];
    for (const request of invalid) {
      expect(isClientRequest(request), JSON.stringify(request)).toBe(false);
    }
  });
});

describe('content-script protocol guards', () => {
  it('detects content-script candidates', () => {
    expect(isContentScriptMessageCandidate({ type: 'CONTENT_SCRIPT_READY', version: 1 })).toBe(true);
    expect(isContentScriptMessageCandidate({ type: 'CONTENT_SCRIPT_PING' })).toBe(true);
    expect(isContentScriptMessageCandidate({ type: 'GET_STATE' })).toBe(false);
    expect(isContentScriptMessageCandidate(null)).toBe(false);
    expect(isContentScriptMessageCandidate({ type: 42 })).toBe(false);
  });

  it('validates ready messages', () => {
    expect(isContentScriptReadyMessage({ type: 'CONTENT_SCRIPT_READY', version: 1 })).toBe(true);
    expect(isContentScriptReadyMessage({ type: 'CONTENT_SCRIPT_READY', version: 0 })).toBe(false);
    expect(isContentScriptReadyMessage({ type: 'CONTENT_SCRIPT_READY', version: 1.5 })).toBe(false);
    expect(isContentScriptReadyMessage({ type: 'CONTENT_SCRIPT_READY' })).toBe(false);
    expect(
      isContentScriptReadyMessage({ type: 'CONTENT_SCRIPT_READY', version: 1, extra: true }),
    ).toBe(false);
  });

  it('validates ping messages', () => {
    expect(isContentScriptPingMessage({ type: 'CONTENT_SCRIPT_PING' })).toBe(true);
    expect(isContentScriptPingMessage({ type: 'CONTENT_SCRIPT_PING', extra: 1 })).toBe(false);
    expect(isContentScriptPingMessage({ type: 'CONTENT_SCRIPT_READY', version: 1 })).toBe(false);
  });

  it('validates pong responses', () => {
    expect(
      isContentScriptPong({
        ok: true,
        data: { version: 1, url: 'https://example.com/' },
      }),
    ).toBe(true);
    expect(isContentScriptPong({ ok: false, error: 'no' })).toBe(false);
    expect(isContentScriptPong({ ok: true, data: { version: '1', url: 'x' } })).toBe(false);
    expect(isContentScriptPong({ ok: true, data: { version: 1 } })).toBe(false);
    expect(
      isContentScriptPong({ ok: true, data: { version: 1, url: 'x' }, extra: true }),
    ).toBe(false);
  });
});

describe('response and level guards', () => {
  it('validates background responses', () => {
    expect(isBackgroundResponse({ ok: true, data: { any: 'thing' } })).toBe(true);
    expect(
      isBackgroundResponse({ ok: false, error: { code: 'INVALID_MESSAGE', message: 'Bad.' } }),
    ).toBe(true);
    expect(isBackgroundResponse({ ok: true })).toBe(false);
    expect(isBackgroundResponse({ ok: false, error: { code: 1 } })).toBe(false);
    expect(isBackgroundResponse(null)).toBe(false);
    expect(isBackgroundResponse({ ok: true, data: 1, extra: true })).toBe(false);
  });

  it('validates diagnostic levels', () => {
    expect(isDiagnosticLevel('info')).toBe(true);
    expect(isDiagnosticLevel('warn')).toBe(true);
    expect(isDiagnosticLevel('error')).toBe(true);
    expect(isDiagnosticLevel('debug')).toBe(false);
  });
});
