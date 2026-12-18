import { describe, expect, it } from 'vitest';
import {
  addPausedSite,
  classifyUrl,
  evaluateProtection,
  isHostPaused,
  normalizeHostname,
  removePausedSite,
} from '@omnishield/core';

describe('classifyUrl', () => {
  it('accepts regular http and https pages', () => {
    expect(classifyUrl('https://Example.com/path?x=1#frag')).toMatchObject({
      supported: true,
      hostname: 'example.com',
      url: 'https://example.com/path?x=1#frag',
      reason: null,
    });
    expect(classifyUrl('http://localhost:3000/')).toMatchObject({
      supported: true,
      hostname: 'localhost',
      reason: null,
    });
  });

  it('rejects browser-internal and non-web schemes', () => {
    for (const url of [
      'chrome://extensions',
      'chrome-extension://abcdef/popup.html',
      'edge://settings',
      'about:blank',
      'file:///tmp/page.html',
      'view-source:https://example.com',
      'data:text/html,<h1>hi</h1>',
    ]) {
      expect(classifyUrl(url), url).toMatchObject({
        supported: false,
        hostname: null,
        reason: 'unsupported-scheme',
      });
    }
  });

  it('rejects restricted extension store hosts', () => {
    expect(classifyUrl('https://chromewebstore.google.com/detail/abc')).toMatchObject({
      supported: false,
      reason: 'restricted-host',
    });
    expect(classifyUrl('https://chrome.google.com/webstore/category/extensions')).toMatchObject({
      supported: false,
      reason: 'restricted-host',
    });
    expect(classifyUrl('https://chrome.google.com/other')).toMatchObject({
      supported: true,
      reason: null,
    });
  });

  it('reports missing or invalid URLs', () => {
    expect(classifyUrl('')).toMatchObject({ supported: false, reason: 'invalid-url' });
    expect(classifyUrl(null)).toMatchObject({ supported: false, reason: 'invalid-url' });
    expect(classifyUrl('not a url')).toMatchObject({ supported: false, reason: 'invalid-url' });
  });
});

describe('normalizeHostname', () => {
  it('normalizes case, whitespace, URLs, ports and trailing dots', () => {
    expect(normalizeHostname('  Example.COM. ')).toBe('example.com');
    expect(normalizeHostname('https://News.Example.com/article')).toBe('news.example.com');
    expect(normalizeHostname('example.com:8080')).toBe('example.com');
    expect(normalizeHostname('sub.example.co.za')).toBe('sub.example.co.za');
  });

  it('rejects invalid input and non-web schemes', () => {
    for (const input of [
      '',
      '   ',
      'exa mple.com',
      'foo_bar.com',
      'example..com',
      'ftp://example.com',
      'chrome://extensions',
      'https://user:pass@example.com',
      'http://',
    ]) {
      expect(normalizeHostname(input), input).toBeNull();
    }
  });
});

describe('allowlist matching', () => {
  it('matches exact hosts and subdomains only', () => {
    expect(isHostPaused('example.com', ['example.com'])).toBe(true);
    expect(isHostPaused('news.example.com', ['example.com'])).toBe(true);
    expect(isHostPaused('notexample.com', ['example.com'])).toBe(false);
    expect(isHostPaused('example.com', ['news.example.com'])).toBe(false);
    expect(isHostPaused('NEWS.Example.com', ['Example.COM'])).toBe(true);
  });

  it('adds, normalizes, deduplicates and sorts allowlist entries', () => {
    expect(addPausedSite(['b.com'], 'A.com')).toEqual(['a.com', 'b.com']);
    expect(addPausedSite(['example.com'], 'https://EXAMPLE.com/path')).toEqual(['example.com']);
    expect(addPausedSite([], 'not a host')).toEqual([]);
    expect(removePausedSite(['a.com', 'b.com'], 'A.COM')).toEqual(['b.com']);
    expect(removePausedSite(['news.example.com'], 'example.com')).toEqual(['news.example.com']);
  });
});

describe('evaluateProtection', () => {
  it('protects a regular site when global protection is on and the site is not paused', () => {
    expect(evaluateProtection('https://example.com', true, [])).toMatchObject({
      hostname: 'example.com',
      status: 'protected',
      protected: true,
      sitePaused: false,
    });
  });

  it('pauses a site on the allowlist, including subdomains', () => {
    expect(evaluateProtection('https://news.example.com', true, ['example.com'])).toMatchObject({
      hostname: 'news.example.com',
      status: 'paused-site',
      protected: false,
      sitePaused: true,
    });
  });

  it('pauses every site when global protection is off', () => {
    expect(evaluateProtection('https://example.com', false, [])).toMatchObject({
      status: 'paused-global',
      protected: false,
      sitePaused: false,
    });
    expect(evaluateProtection('https://example.com', false, ['example.com'])).toMatchObject({
      status: 'paused-global',
      protected: false,
      sitePaused: true,
    });
  });

  it('marks unsupported pages as not protected', () => {
    expect(evaluateProtection('chrome://extensions', true, [])).toMatchObject({
      hostname: null,
      status: 'unsupported',
      protected: false,
      sitePaused: false,
    });
  });
});
