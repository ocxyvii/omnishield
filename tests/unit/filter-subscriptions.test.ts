import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_FILTER_LISTS,
  SUBSCRIPTION_STATE_KEY,
  SubscriptionError,
  SubscriptionManager,
  contentKey,
  validateFilterListContent,
  type FilterFetch,
  type FilterFetchResponse,
} from '@omnishield/filtering';
import { MemoryStorageArea } from '../helpers/memory-storage';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/filter-lists/${name}`, import.meta.url), 'utf8');
}

function makeResponse(
  body: string,
  options: { status?: number; headers?: Record<string, string> } = {},
): FilterFetchResponse {
  const status = options.status ?? 200;
  const headers = new Map(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: async () => body,
  };
}

async function expectSubscriptionError(
  task: Promise<unknown>,
  code: 'INVALID_SUBSCRIPTION' | 'SUBSCRIPTION_FAILED',
): Promise<SubscriptionError> {
  try {
    await task;
  } catch (error) {
    expect(error).toBeInstanceOf(SubscriptionError);
    expect((error as SubscriptionError).code).toBe(code);
    return error as SubscriptionError;
  }
  throw new Error('Expected a SubscriptionError.');
}

describe('subscription manager: bundled lists and imports', () => {
  it('seeds bundled lists with source, version, date and licence metadata', async () => {
    const storage = new MemoryStorageArea();
    const manager = new SubscriptionManager(storage);
    const state = await manager.getState();

    expect(state.order).toEqual(BUNDLED_FILTER_LISTS.map((item) => item.id));
    expect(state.order).toHaveLength(6);
    expect(state.categories).toEqual({
      advertising: true,
      tracking: true,
      analytics: true,
      malvertising: true,
      annoyances: true,
      social: true,
      custom: true,
    });
    expect(state.counters).toEqual({ updateFailures: 0, installationFailures: 0 });
    for (const definition of BUNDLED_FILTER_LISTS) {
      const record = state.subscriptions[definition.id];
      expect(record).toMatchObject({
        id: definition.id,
        sourceType: 'bundled',
        category: definition.category,
        license: 'CC0-1.0',
        version: '2026.12.1',
        updatedAt: '2026-12-15T00:00:00.000Z',
        enabled: true,
        isBundled: true,
        status: 'ok',
        lastError: null,
      });
    }
    expect(await manager.getListText('omnishield-advertising')).toContain(
      '/ads/banner.js$script',
    );
    expect(await manager.getListText('missing')).toBeNull();

    await expectSubscriptionError(
      manager.removeSubscription('omnishield-advertising'),
      'INVALID_SUBSCRIPTION',
    );
  });

  it('imports, disables, removes and rejects duplicate local files', async () => {
    const storage = new MemoryStorageArea();
    let now = '2026-12-15T11:00:00.000Z';
    const manager = new SubscriptionManager(storage, { now: () => new Date(now) });
    const text = fixture('valid-comprehensive.txt');
    const state = await manager.importFile('my-list.txt', text, 'custom');
    const record = Object.values(state.subscriptions).find((item) => item.fileName === 'my-list.txt');
    expect(record).toMatchObject({
      sourceType: 'file',
      category: 'custom',
      title: 'OmniShield Comprehensive Test List',
      license: 'CC0-1.0',
      version: '2.0.0',
      updatedAt: now,
      enabled: true,
      isBundled: false,
      status: 'ok',
    });
    expect(record?.id).toBeDefined();
    expect(await manager.getListText(record!.id)).toBe(text);

    await expectSubscriptionError(
      manager.importFile('my-list.txt', text, 'custom'),
      'INVALID_SUBSCRIPTION',
    );

    const disabled = await manager.setSubscriptionEnabled(record!.id, false);
    expect(disabled.subscriptions[record!.id]?.enabled).toBe(false);

    const removed = await manager.removeSubscription(record!.id);
    expect(removed.subscriptions[record!.id]).toBeUndefined();
    expect(storage.raw(contentKey(record!.id))).toBeUndefined();
    expect(await manager.getListText(record!.id)).toBeNull();
  });

  it('rejects malformed, empty, binary, oversized and unsupported imports and counts failures', async () => {
    const storage = new MemoryStorageArea();
    const manager = new SubscriptionManager(storage);

    await expectSubscriptionError(
      manager.importFile('page.html', fixture('malformed.html'), 'custom'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.importFile('empty-notes.txt', fixture('empty.txt'), 'custom'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.importFile('binary.txt', 'abc\u0000def', 'custom'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.importFile('huge.txt', 'a'.repeat(2_000_001), 'custom'),
      'INVALID_SUBSCRIPTION',
    );

    const state = await manager.getState();
    expect(Object.keys(state.subscriptions)).toHaveLength(6);
    expect(state.counters.updateFailures).toBe(4);
    expect(state.order).toHaveLength(6);
  });
});

describe('subscription manager: URL lists, updates and last-good preservation', () => {
  it('downloads a URL list with safe fetch options and stores metadata', async () => {
    const storage = new MemoryStorageArea();
    const calls: Array<{ url: string; init: Parameters<FilterFetch>[1] }> = [];
    const manager = new SubscriptionManager(storage, {
      now: () => new Date('2026-12-15T12:00:00.000Z'),
      fetch: async (url, init) => {
        calls.push({ url, init });
        return makeResponse(fixture('valid-comprehensive.txt'), {
          headers: { etag: '"v1"', 'last-modified': 'Mon, 14 Dec 2026 10:00:00 GMT' },
        });
      },
    });

    const state = await manager.addFromUrl(
      'https://lists.example.test/filters.txt#section',
      'advertising',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://lists.example.test/filters.txt');
    expect(calls[0]?.init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
      headers: { Accept: expect.stringContaining('text/plain') },
    });

    const record = Object.values(state.subscriptions).find(
      (item) => item.sourceType === 'url',
    );
    expect(record).toMatchObject({
      title: 'OmniShield Comprehensive Test List',
      sourceUrl: 'https://lists.example.test/filters.txt',
      category: 'advertising',
      license: 'CC0-1.0',
      homepage: 'https://omnishield.example/fixtures/comprehensive',
      version: '2.0.0',
      updatedAt: '2026-12-15T12:00:00.000Z',
      enabled: true,
      isBundled: false,
      status: 'ok',
      etag: '"v1"',
      lastModified: 'Mon, 14 Dec 2026 10:00:00 GMT',
    });
    expect(await manager.getListText(record!.id)).toBe(fixture('valid-comprehensive.txt'));

    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/filters.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.addFromUrl('ftp://lists.example.test/filters.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.addFromUrl('http://lists.example.test/filters.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.addFromUrl('https://user:pass@lists.example.test/filters.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );
    expect(calls).toHaveLength(1);
  });

  it('rejects insecure redirects and oversized streamed responses without replacing a list', async () => {
    const storage = new MemoryStorageArea();
    let response: FilterFetchResponse = {
      ok: true,
      status: 200,
      url: 'https://lists.example.test/filters.txt',
      headers: { get: () => null },
      text: async () => fixture('valid-comprehensive.txt'),
    };
    const manager = new SubscriptionManager(storage, {
      now: () => new Date('2026-12-15T12:00:00.000Z'),
      fetch: async () => response,
    });
    const added = await manager.addFromUrl('https://lists.example.test/filters.txt', 'advertising');
    const record = Object.values(added.subscriptions).find((item) => item.sourceType === 'url');

    response = {
      ok: true,
      status: 200,
      url: 'http://lists.example.test/filters.txt',
      headers: { get: () => null },
      text: async () => fixture('large-update-source.txt'),
    };
    await expectSubscriptionError(
      manager.refreshSubscription(record!.id),
      'SUBSCRIPTION_FAILED',
    );
    let state = await manager.getState();
    expect(state.subscriptions[record!.id]).toMatchObject({ status: 'update-failed' });
    expect(await manager.getListText(record!.id)).toBe(fixture('valid-comprehensive.txt'));

    response = {
      ok: true,
      status: 200,
      url: 'https://lists.example.test/filters.txt',
      headers: { get: (name) => (name.toLowerCase() === 'content-length' ? '3000000' : null) },
      text: async () => 'never read',
    };
    await expectSubscriptionError(
      manager.refreshSubscription(record!.id),
      'INVALID_SUBSCRIPTION',
    );
    state = await manager.getState();
    expect(state.subscriptions[record!.id]).toMatchObject({ status: 'update-failed' });
    expect(await manager.getListText(record!.id)).toBe(fixture('valid-comprehensive.txt'));
  });

  it('rejects prototype-like subscription ids and corrupt stored maps safely', async () => {
    const storage = new MemoryStorageArea();
    storage.setRaw(SUBSCRIPTION_STATE_KEY, {
      schemaVersion: 1,
      order: ['__proto__', 'constructor', 'not an id'],
      subscriptions: {
        __proto__: { sourceType: 'url', category: 'advertising' },
        constructor: { sourceType: 'url', category: 'advertising' },
        'not an id': { sourceType: 'url', category: 'advertising' },
      },
    });
    const manager = new SubscriptionManager(storage);
    const state = await manager.getState();
    expect(Object.keys(state.subscriptions).sort()).toEqual(
      BUNDLED_FILTER_LISTS.map((item) => item.id).sort(),
    );
    await expectSubscriptionError(manager.removeSubscription('__proto__'), 'INVALID_SUBSCRIPTION');
    await expectSubscriptionError(
      manager.setSubscriptionEnabled('__proto__', false),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(manager.refreshSubscription('constructor'), 'INVALID_SUBSCRIPTION');
    expect(({} as Record<string, unknown>).enabled).toBeUndefined();
  });

  it('handles conditional refresh, content updates and preserves last-good content on failure', async () => {
    const storage = new MemoryStorageArea();
    let now = '2026-12-15T12:00:00.000Z';
    const calls: Array<{ url: string; init: Parameters<FilterFetch>[1] }> = [];
    let next: () => FilterFetchResponse | Promise<FilterFetchResponse> = () =>
      makeResponse(fixture('large-update-source.txt'), {
        headers: { etag: '"v1"', 'last-modified': 'Mon, 14 Dec 2026 10:00:00 GMT' },
      });

    const manager = new SubscriptionManager(storage, {
      now: () => new Date(now),
      fetch: async (url, init) => {
        calls.push({ url, init });
        return next();
      },
    });

    const added = await manager.addFromUrl('https://lists.example.test/stable.txt', 'tracking');
    const id = Object.values(added.subscriptions).find((item) => item.sourceType === 'url')!.id;
    const originalText = fixture('large-update-source.txt');

    now = '2026-12-15T13:00:00.000Z';
    calls.length = 0;
    next = () => makeResponse('', { status: 304, headers: { etag: '"v1"' } });
    const notModified = await manager.refreshSubscription(id);
    expect(calls[0]?.init?.headers).toMatchObject({
      'If-None-Match': '"v1"',
      'If-Modified-Since': 'Mon, 14 Dec 2026 10:00:00 GMT',
    });
    expect(notModified.subscriptions[id]).toMatchObject({
      status: 'ok',
      lastError: null,
      updatedAt: '2026-12-15T12:00:00.000Z',
      lastAttemptAt: '2026-12-15T13:00:00.000Z',
    });
    expect(await manager.getListText(id)).toBe(originalText);

    // Truncated update is rejected and old content stays installed/available.
    now = '2026-12-15T14:00:00.000Z';
    next = () => makeResponse(fixture('truncated-update.txt'), { headers: { etag: '"v2"' } });
    const truncatedError = await expectSubscriptionError(
      manager.refreshSubscription(id),
      'INVALID_SUBSCRIPTION',
    );
    expect(truncatedError.message).toContain('50%');
    let state = await manager.getState();
    expect(state.subscriptions[id]).toMatchObject({
      status: 'update-failed',
      lastAttemptAt: '2026-12-15T14:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    });
    expect(state.subscriptions[id]?.lastError).toContain('50%');
    expect(state.counters.updateFailures).toBe(1);
    expect(await manager.getListText(id)).toBe(originalText);

    // Malformed HTML response also preserves last-good content.
    now = '2026-12-15T15:00:00.000Z';
    next = () =>
      makeResponse(fixture('malformed.html'), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    const htmlError = await expectSubscriptionError(
      manager.refreshSubscription(id),
      'INVALID_SUBSCRIPTION',
    );
    expect(htmlError.message).toMatch(/HTML/);
    state = await manager.getState();
    expect(state.counters.updateFailures).toBe(2);
    expect(await manager.getListText(id)).toBe(originalText);

    // Network failure marks the list failed but keeps the old content.
    now = '2026-12-15T16:00:00.000Z';
    next = () => Promise.reject(new Error('network down'));
    const networkError = await expectSubscriptionError(
      manager.refreshSubscription(id),
      'SUBSCRIPTION_FAILED',
    );
    expect(networkError.message).toContain('could not be downloaded');
    state = await manager.getState();
    expect(state.counters.updateFailures).toBe(3);
    expect(state.subscriptions[id]?.status).toBe('update-failed');
    expect(await manager.getListText(id)).toBe(originalText);

    // A good update replaces content and metadata, clears lastError, keeps failure count.
    now = '2026-12-15T17:00:00.000Z';
    const updatedText = [
      '[Adblock Plus 2.0]',
      '! Title: Updated Stable List',
      '! Licence: MIT',
      '! Version: 2.1.0',
      ...Array.from({ length: 12 }, (_, index) => `/new/block-${index + 1}.js$script`),
    ].join('\n');
    next = () => makeResponse(updatedText, { headers: { etag: '"v3"' } });
    const updated = await manager.refreshSubscription(id);
    expect(updated.subscriptions[id]).toMatchObject({
      title: 'Updated Stable List',
      license: 'MIT',
      version: '2.1.0',
      status: 'ok',
      lastError: null,
      updatedAt: '2026-12-15T17:00:00.000Z',
      lastAttemptAt: '2026-12-15T17:00:00.000Z',
      etag: '"v3"',
    });
    expect(await manager.getListText(id)).toBe(updatedText);
    expect(updated.counters.updateFailures).toBe(3);
  });

  it('rejects malformed URL list additions and increments update failures', async () => {
    const storage = new MemoryStorageArea();
    let fetchImpl: () => Promise<FilterFetchResponse> = () => Promise.resolve(makeResponse(''));
    const manager = new SubscriptionManager(storage, { fetch: () => fetchImpl() });

    fetchImpl = () =>
      Promise.resolve(
        makeResponse(fixture('malformed.html'), {
          headers: { 'content-type': 'text/html' },
        }),
      );
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/html.txt', 'advertising'),
      'SUBSCRIPTION_FAILED',
    );

    fetchImpl = () => Promise.resolve(makeResponse('binary\u0000content'));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/binary.txt', 'advertising'),
      'SUBSCRIPTION_FAILED',
    );

    fetchImpl = () => Promise.resolve(makeResponse(''));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/empty.txt', 'advertising'),
      'SUBSCRIPTION_FAILED',
    );

    fetchImpl = () => Promise.resolve(makeResponse(fixture('empty.txt')));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/comments.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );

    fetchImpl = () => Promise.resolve(makeResponse('server error', { status: 500 }));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/error.txt', 'advertising'),
      'SUBSCRIPTION_FAILED',
    );

    fetchImpl = () => Promise.reject(new Error('offline'));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/offline.txt', 'advertising'),
      'SUBSCRIPTION_FAILED',
    );

    fetchImpl = () => Promise.resolve(makeResponse('a'.repeat(2_000_001)));
    await expectSubscriptionError(
      manager.addFromUrl('https://lists.example.test/large.txt', 'advertising'),
      'INVALID_SUBSCRIPTION',
    );

    const state = await manager.getState();
    expect(Object.values(state.subscriptions).filter((item) => item.sourceType === 'url')).toEqual(
      [],
    );
    expect(state.counters.updateFailures).toBe(7);
  });

  it('validates content directly for truncation, empty custom rules and HTML', () => {
    expect(validateFilterListContent({ text: fixture('valid-comprehensive.txt') })).toEqual({
      ok: true,
    });
    expect(validateFilterListContent({ text: fixture('malformed.html') })).toMatchObject({
      ok: false,
      code: 'malformed-html',
    });
    expect(
      validateFilterListContent({
        text: fixture('valid-comprehensive.txt'),
        contentType: 'text/html; charset=utf-8',
      }),
    ).toMatchObject({ ok: false, code: 'malformed-html' });
    expect(validateFilterListContent({ text: fixture('empty.txt') })).toMatchObject({
      ok: false,
      code: 'no-supported-rules',
    });
    expect(validateFilterListContent({ text: '', allowEmpty: true })).toEqual({ ok: true });
    expect(validateFilterListContent({ text: '' })).toMatchObject({ ok: false, code: 'empty' });
    expect(validateFilterListContent({ text: 'abc\uFFFD' })).toMatchObject({
      ok: false,
      code: 'binary',
    });
    expect(
      validateFilterListContent({
        text: fixture('truncated-update.txt'),
        previousText: fixture('large-update-source.txt'),
      }),
    ).toMatchObject({ ok: false, code: 'truncated' });
    expect(
      validateFilterListContent({
        text: fixture('large-update-source.txt'),
        previousText: fixture('truncated-update.txt'),
      }),
    ).toMatchObject({ ok: true });
  });
});

describe('subscription manager: categories, custom rules and counters', () => {
  it('stores categories, custom rules and installation failure counters', async () => {
    const storage = new MemoryStorageArea();
    const manager = new SubscriptionManager(storage, {
      now: () => new Date('2026-12-15T12:00:00.000Z'),
    });

    const disabled = await manager.setCategoryEnabled('advertising', false);
    expect(disabled.categories.advertising).toBe(false);
    expect(disabled.categories.tracking).toBe(true);

    const custom = await manager.setCustomRules('/custom/blocked.js$script');
    expect(custom.customRules).toBe('/custom/blocked.js$script');
    expect(custom.customRulesUpdatedAt).toBe('2026-12-15T12:00:00.000Z');

    await expectSubscriptionError(
      manager.setCustomRules(fixture('malformed.html')),
      'INVALID_SUBSCRIPTION',
    );
    await expectSubscriptionError(
      manager.setCustomRules('! only comments'),
      'INVALID_SUBSCRIPTION',
    );
    expect((await manager.getState()).customRules).toBe('/custom/blocked.js$script');

    // Mixed supported and unsupported lines are stored; the engine reports diagnostics.
    const mixed = '/allowed.js$script\n/unsupported.js$csp=script-src none';
    expect((await manager.setCustomRules(mixed)).customRules).toBe(mixed);

    const cleared = await manager.setCustomRules('');
    expect(cleared.customRules).toBe('');
    expect(cleared.customRulesUpdatedAt).toBeNull();

    await manager.recordInstallationFailure();
    const state = await manager.getState();
    expect(state.counters.installationFailures).toBe(1);

    // A restarted manager reads the persisted state instead of reseeding over it.
    const restarted = new SubscriptionManager(storage);
    const recovered = await restarted.getState();
    expect(recovered.categories.advertising).toBe(false);
    expect(recovered.counters.installationFailures).toBe(1);
    expect(recovered.order).toHaveLength(6);
  });
});
