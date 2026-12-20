import type { FilterCategoryMap, RuleCategory } from '@omnishield/shared';
import { RULE_CATEGORIES } from '@omnishield/shared';
import type { StorageArea } from '@omnishield/storage';
import { fnv1a32 } from '../compiler/compiler';
import { parseFilterList } from '../parser/index';
import {
  BUNDLED_FILTER_LISTS,
  getBundledText,
  hashContent,
} from './bundled';
import {
  SubscriptionError,
  type FilterFetch,
  type RefreshSubscriptionResult,
  type StoredFilterContent,
  type StoredSubscriptionRecord,
  type SubscriptionStateData,
} from './types';
import { validateFilterListContent } from './validation';
import { FILTER_LIST_MAX_BYTES } from '../types';

export const SUBSCRIPTION_STATE_KEY = 'omnishield.filtering.state.v1';
export const SUBSCRIPTION_CONTENT_PREFIX = 'omnishield.filtering.content.v1.';
export const SUBSCRIPTION_MAX_BYTES = 2_000_000;
export const CUSTOM_RULES_LIST_ID = 'custom-rules';
const FETCH_TIMEOUT_MS = 15_000;
const BUNDLED_EPOCH = '2026-12-15T00:00:00.000Z';
const DANGEROUS_SUBSCRIPTION_IDS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);
const SUBSCRIPTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function ownSubscription(
  state: SubscriptionStateData,
  id: string,
): StoredSubscriptionRecord | undefined {
  return Object.prototype.hasOwnProperty.call(state.subscriptions, id)
    ? state.subscriptions[id]
    : undefined;
}

function isSecureOrLoopbackUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      return false;
    }
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (parsed.protocol !== 'http:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  } catch {
    return false;
  }
}

interface LimitedStreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
}

async function readLimitedText(
  response: {
    body?: unknown;
    text(): Promise<string>;
  },
  maxBytes: number,
): Promise<{ text: string } | { tooLarge: true }> {
  const body = response.body as { getReader?: () => LimitedStreamReader } | null | undefined;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let text = '';
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        if (chunk.value) {
          total += chunk.value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return { tooLarge: true };
          }
          text += decoder.decode(chunk.value, { stream: true });
        }
      }
      text += decoder.decode();
      return { text };
    } catch {
      await reader.cancel().catch(() => undefined);
      throw new SubscriptionError('SUBSCRIPTION_FAILED', 'The filter list response could not be read as text.');
    }
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { tooLarge: true };
  }
  return { text };
}

export function contentKey(listId: string): string {
  return `${SUBSCRIPTION_CONTENT_PREFIX}${listId}`;
}

function defaultCategories(): FilterCategoryMap {
  return {
    advertising: true,
    tracking: true,
    analytics: true,
    malvertising: true,
    annoyances: true,
    social: true,
    custom: true,
  };
}

function createEmptyState(): SubscriptionStateData {
  return {
    schemaVersion: 1,
    order: [],
    subscriptions: {},
    categories: defaultCategories(),
    customRules: '',
    customRulesUpdatedAt: null,
    counters: { updateFailures: 0, installationFailures: 0 },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

function sanitizeState(raw: unknown): SubscriptionStateData {
  const base = createEmptyState();
  if (!isRecord(raw)) {
    return base;
  }

  const categories = defaultCategories();
  if (isRecord(raw.categories)) {
    for (const category of RULE_CATEGORIES) {
      if (typeof raw.categories[category] === 'boolean') {
        categories[category] = raw.categories[category] as boolean;
      }
    }
  }

  const subscriptions: Record<string, StoredSubscriptionRecord> = {};
  if (isRecord(raw.subscriptions)) {
    for (const [id, value] of Object.entries(raw.subscriptions)) {
      if (
        !SUBSCRIPTION_ID_PATTERN.test(id) ||
        DANGEROUS_SUBSCRIPTION_IDS.has(id) ||
        id in Object.prototype ||
        !isRecord(value)
      ) {
        continue;
      }
      const sourceType = value.sourceType;
      const category = value.category;
      if (
        (sourceType !== 'bundled' && sourceType !== 'url' && sourceType !== 'file') ||
        typeof category !== 'string' ||
        !(RULE_CATEGORIES as readonly string[]).includes(category)
      ) {
        continue;
      }
      subscriptions[id] = {
        id,
        title: typeof value.title === 'string' ? value.title : id,
        category: category as RuleCategory,
        sourceType,
        sourceUrl: typeof value.sourceUrl === 'string' ? value.sourceUrl : null,
        fileName: typeof value.fileName === 'string' ? value.fileName : null,
        description: typeof value.description === 'string' ? value.description : '',
        license: typeof value.license === 'string' ? value.license : 'Unknown',
        homepage: typeof value.homepage === 'string' ? value.homepage : null,
        version: typeof value.version === 'string' ? value.version : null,
        updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : BUNDLED_EPOCH,
        enabled: value.enabled !== false,
        isBundled: value.isBundled === true,
        status: value.status === 'update-failed' ? 'update-failed' : 'ok',
        lastError: typeof value.lastError === 'string' ? value.lastError : null,
        lastAttemptAt: typeof value.lastAttemptAt === 'string' ? value.lastAttemptAt : null,
        etag: typeof value.etag === 'string' ? value.etag : null,
        lastModified: typeof value.lastModified === 'string' ? value.lastModified : null,
      };
    }
  }

  const order: string[] = [];
  if (Array.isArray(raw.order)) {
    for (const id of raw.order) {
      if (
        typeof id === 'string' &&
        Object.prototype.hasOwnProperty.call(subscriptions, id) &&
        !order.includes(id)
      ) {
        order.push(id);
      }
    }
  }
  for (const id of Object.keys(subscriptions)) {
    if (!order.includes(id)) {
      order.push(id);
    }
  }

  const counters = isRecord(raw.counters) ? raw.counters : {};
  return {
    schemaVersion: 1,
    order,
    subscriptions,
    categories,
    customRules:
      typeof raw.customRules === 'string' && raw.customRules.length <= SUBSCRIPTION_MAX_BYTES
        ? raw.customRules
        : '',
    customRulesUpdatedAt:
      typeof raw.customRulesUpdatedAt === 'string' ? raw.customRulesUpdatedAt : null,
    counters: {
      updateFailures: nonNegativeInteger(counters.updateFailures),
      installationFailures: nonNegativeInteger(counters.installationFailures),
    },
  };
}

function normalizeUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new SubscriptionError('INVALID_SUBSCRIPTION', 'Enter a valid HTTPS filter-list URL.');
  }
  if (parsed.username || parsed.password) {
    throw new SubscriptionError('INVALID_SUBSCRIPTION', 'Filter-list URLs cannot include credentials.');
  }
  if (!isSecureOrLoopbackUrl(parsed.toString())) {
    throw new SubscriptionError(
      'INVALID_SUBSCRIPTION',
      'Only HTTPS filter-list URLs are supported. Local loopback HTTP URLs are allowed for local lists.',
    );
  }
  parsed.hash = '';
  return parsed.toString();
}

export interface SubscriptionManagerOptions {
  now?: () => Date;
  fetch?: FilterFetch;
}

/**
 * Owns subscription metadata, downloaded list content, category switches,
 * custom rules and update/installation counters. Downloaded text is only
 * parsed as data and never executed.
 */
export class SubscriptionManager {
  private writeQueue: Promise<void> = Promise.resolve();
  private readonly now: () => Date;
  private readonly fetcher: FilterFetch;

  constructor(
    private readonly area: StorageArea,
    options: SubscriptionManagerOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.fetcher =
      options.fetch ??
      ((input, init) =>
        (globalThis.fetch as unknown as FilterFetch)(input, init));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(task, task);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async loadSanitized(): Promise<SubscriptionStateData> {
    const record = await this.area.get(SUBSCRIPTION_STATE_KEY);
    return sanitizeState(record[SUBSCRIPTION_STATE_KEY]);
  }

  private async persist(state: SubscriptionStateData): Promise<void> {
    await this.area.set({ [SUBSCRIPTION_STATE_KEY]: state });
  }

  private seedBundled(state: SubscriptionStateData): boolean {
    let changed = false;
    const bundledIds = new Set(BUNDLED_FILTER_LISTS.map((definition) => definition.id));

    for (const id of Object.keys(state.subscriptions)) {
      if (state.subscriptions[id]?.isBundled && !bundledIds.has(id)) {
        delete state.subscriptions[id];
        changed = true;
      }
    }

    const previousOrder = [...state.order];
    const order = BUNDLED_FILTER_LISTS.map((definition) => definition.id);
    for (const id of previousOrder) {
      if (!order.includes(id) && state.subscriptions[id]) {
        order.push(id);
      }
    }
    for (const id of Object.keys(state.subscriptions)) {
      if (!order.includes(id)) {
        order.push(id);
      }
    }
    if (order.join('|') !== previousOrder.join('|')) {
      state.order = order;
      changed = true;
    }

    for (const definition of BUNDLED_FILTER_LISTS) {
      const existing = state.subscriptions[definition.id];
      if (!existing) {
        state.subscriptions[definition.id] = {
          id: definition.id,
          title: definition.title,
          category: definition.category,
          sourceType: 'bundled',
          sourceUrl: null,
          fileName: definition.fileName,
          description: definition.description,
          license: definition.license,
          homepage: definition.homepage,
          version: definition.version,
          updatedAt: BUNDLED_EPOCH,
          enabled: true,
          isBundled: true,
          status: 'ok',
          lastError: null,
          lastAttemptAt: null,
          etag: null,
          lastModified: null,
        };
        changed = true;
      } else {
        const next = {
          ...existing,
          title: definition.title,
          category: definition.category,
          sourceType: 'bundled' as const,
          fileName: definition.fileName,
          description: definition.description,
          license: definition.license,
          homepage: definition.homepage,
          version: definition.version,
          updatedAt: BUNDLED_EPOCH,
          isBundled: true,
        };
        if (JSON.stringify(next) !== JSON.stringify(existing)) {
          state.subscriptions[definition.id] = next;
          changed = true;
        }
      }
    }
    return changed;
  }

  private async loadReadyState(): Promise<SubscriptionStateData> {
    const state = await this.loadSanitized();
    if (this.seedBundled(state)) {
      await this.persist(state);
    }
    return state;
  }

  getState(): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadSanitized();
      if (this.seedBundled(state)) {
        // Reads should still work when storage is temporarily read-only or full.
        await this.persist(state).catch(() => undefined);
      }
      return state;
    });
  }

  async getListText(listId: string): Promise<string | null> {
    const bundled = getBundledText(listId);
    if (bundled !== undefined) {
      return bundled;
    }
    const record = await this.area.get(contentKey(listId));
    const content = record[contentKey(listId)];
    if (!isRecord(content) || typeof content.text !== 'string') {
      return null;
    }
    if (content.text.length > FILTER_LIST_MAX_BYTES) {
      return null;
    }
    return content.text;
  }

  private async storeContent(listId: string, content: StoredFilterContent): Promise<void> {
    await this.area.set({ [contentKey(listId)]: content });
  }

  private async fetchText(
    url: string,
    conditional: { etag?: string | null; lastModified?: string | null } = {},
  ): Promise<{
    status: number;
    text: string;
    etag: string | null;
    lastModified: string | null;
    contentType: string | null;
  }> {
    const headers: Record<string, string> = {
      Accept: 'text/plain, text/*;q=0.9, */*;q=0.1',
    };
    if (conditional.etag) {
      headers['If-None-Match'] = conditional.etag;
    }
    if (conditional.lastModified) {
      headers['If-Modified-Since'] = conditional.lastModified;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      let response;
      try {
        response = await this.fetcher(url, {
          method: 'GET',
          headers,
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'follow',
          signal: controller.signal,
        });
      } catch (error) {
        throw new SubscriptionError(
          'SUBSCRIPTION_FAILED',
          'The filter list could not be downloaded.',
          { cause: error },
        );
      }

      const finalUrl = typeof response.url === 'string' && response.url.length > 0 ? response.url : url;
      if (!isSecureOrLoopbackUrl(finalUrl)) {
        throw new SubscriptionError(
          'SUBSCRIPTION_FAILED',
          'The filter list server redirected to an insecure URL. The update was rejected.',
        );
      }

      const contentType = response.headers.get('content-type');
      if (response.status === 304) {
        return {
          status: 304,
          text: '',
          etag: response.headers.get('etag') ?? conditional.etag ?? null,
          lastModified:
            response.headers.get('last-modified') ?? conditional.lastModified ?? null,
          contentType,
        };
      }
      if (!response.ok) {
        throw new SubscriptionError(
          'SUBSCRIPTION_FAILED',
          `The filter list server returned HTTP ${response.status}.`,
        );
      }

      const declaredLength = response.headers.get('content-length');
      if (declaredLength !== null && Number.isFinite(Number(declaredLength)) && Number(declaredLength) > SUBSCRIPTION_MAX_BYTES) {
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          'The filter list exceeds the 2 MB size limit.',
        );
      }
      let limited;
      try {
        limited = await readLimitedText(response, SUBSCRIPTION_MAX_BYTES);
      } catch (error) {
        throw error instanceof SubscriptionError
          ? error
          : new SubscriptionError(
              'SUBSCRIPTION_FAILED',
              'The filter list response could not be read as text.',
              { cause: error },
            );
      }
      if ('tooLarge' in limited) {
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          'The filter list exceeds the 2 MB size limit.',
        );
      }
      const text = limited.text;
      return {
        status: response.status,
        text,
        etag: response.headers.get('etag'),
        lastModified: response.headers.get('last-modified'),
        contentType,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async recordUpdateFailure(state: SubscriptionStateData): Promise<void> {
    state.counters.updateFailures += 1;
  }

  private uniqueId(state: SubscriptionStateData, base: string): string {
    let id = base;
    let suffix = 1;
    while (ownSubscription(state, id)) {
      suffix += 1;
      id = `${base}-${suffix}`;
    }
    return id;
  }

  addFromUrl(url: string, category: RuleCategory): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      const normalized = normalizeUrl(url);
      if (normalized.length > 2048) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'The filter-list URL is too long.');
      }
      for (const existing of Object.values(state.subscriptions)) {
        if (existing?.sourceUrl === normalized) {
          throw new SubscriptionError(
            'INVALID_SUBSCRIPTION',
            'This filter-list URL is already added.',
          );
        }
      }

      let fetched;
      try {
        fetched = await this.fetchText(normalized);
      } catch (error) {
        await this.recordUpdateFailure(state);
        await this.persist(state);
        throw error;
      }

      const validation = validateFilterListContent({
        text: fetched.text,
        contentType: fetched.contentType,
      });
      if (!validation.ok) {
        await this.recordUpdateFailure(state);
        await this.persist(state);
        throw new SubscriptionError(
          validation.code === 'too-large' || validation.code === 'malformed-html' ||
            validation.code === 'binary' || validation.code === 'empty'
            ? 'SUBSCRIPTION_FAILED'
            : 'INVALID_SUBSCRIPTION',
          validation.reason ?? 'The filter list content is not valid.',
        );
      }

      const parsed = parseFilterList({
        listId: this.uniqueId(state, `url-${fnv1a32(normalized).toString(16).padStart(8, '0')}`),
        category,
        text: fetched.text,
      });
      const id = this.uniqueId(state, `url-${fnv1a32(normalized).toString(16).padStart(8, '0')}`);
      const now = this.now().toISOString();
      let title = normalized;
      try {
        const parsedUrl = new URL(normalized);
        title = `${parsedUrl.hostname}${parsedUrl.pathname}`;
      } catch {
        // Keep the full URL as title.
      }
      if (parsed.metadata.title) {
        title = parsed.metadata.title;
      }

      await this.storeContent(id, {
        text: fetched.text,
        fetchedAt: now,
        contentHash: hashContent(fetched.text),
        etag: fetched.etag,
        lastModified: fetched.lastModified,
      });

      state.subscriptions[id] = {
        id,
        title,
        category,
        sourceType: 'url',
        sourceUrl: normalized,
        fileName: null,
        description: 'User-provided filter list loaded from a URL.',
        license: parsed.metadata.licence ?? 'Unknown (user-provided URL list)',
        homepage: parsed.metadata.homepage ?? null,
        version: parsed.metadata.version ?? null,
        updatedAt: now,
        enabled: true,
        isBundled: false,
        status: 'ok',
        lastError: null,
        lastAttemptAt: now,
        etag: fetched.etag,
        lastModified: fetched.lastModified,
      };
      state.order.push(id);
      await this.persist(state);
      return state;
    });
  }

  importFile(
    fileName: string,
    text: string,
    category: RuleCategory,
  ): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      const trimmedName = fileName.trim();
      const base = `file-${fnv1a32(trimmedName).toString(16).padStart(8, '0')}`;
      if (state.subscriptions[base]) {
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          'A filter list with this file name is already imported. Remove it before importing again.',
        );
      }
      const validation = validateFilterListContent({ text });
      if (!validation.ok) {
        await this.recordUpdateFailure(state);
        await this.persist(state);
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          validation.reason ?? 'The imported filter list is not valid.',
        );
      }
      const parsed = parseFilterList({ listId: base, category, text });
      const id = this.uniqueId(state, base);
      const now = this.now().toISOString();
      await this.storeContent(id, {
        text,
        fetchedAt: now,
        contentHash: hashContent(text),
        etag: null,
        lastModified: null,
      });
      state.subscriptions[id] = {
        id,
        title: parsed.metadata.title ?? trimmedName,
        category,
        sourceType: 'file',
        sourceUrl: null,
        fileName: trimmedName,
        description: 'User-imported local filter-list file.',
        license: parsed.metadata.licence ?? 'Unknown (user-imported file)',
        homepage: parsed.metadata.homepage ?? null,
        version: parsed.metadata.version ?? null,
        updatedAt: now,
        enabled: true,
        isBundled: false,
        status: 'ok',
        lastError: null,
        lastAttemptAt: now,
        etag: null,
        lastModified: null,
      };
      state.order.push(id);
      await this.persist(state);
      return state;
    });
  }

  refreshSubscription(id: string): Promise<SubscriptionStateData> {
    return this.refreshSubscriptionDetailed(id).then((result) => result.state);
  }

  private async readStoredContent(id: string): Promise<StoredFilterContent | null> {
    const record = await this.area.get(contentKey(id));
    const content = record[contentKey(id)];
    if (!isRecord(content) || typeof content.text !== 'string') {
      return null;
    }
    if (content.text.length > FILTER_LIST_MAX_BYTES) {
      return null;
    }
    return {
      text: content.text,
      fetchedAt: typeof content.fetchedAt === 'string' ? content.fetchedAt : '',
      contentHash: typeof content.contentHash === 'string' ? content.contentHash : hashContent(content.text),
      etag: typeof content.etag === 'string' ? content.etag : null,
      lastModified: typeof content.lastModified === 'string' ? content.lastModified : null,
    };
  }

  refreshSubscriptionDetailed(id: string): Promise<RefreshSubscriptionResult> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      const record = ownSubscription(state, id);
      if (!record) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'The filter list was not found.');
      }
      if (record.isBundled || record.sourceType !== 'url' || !record.sourceUrl) {
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          'Only URL filter lists can be refreshed from a server.',
        );
      }
      const previousRecord: StoredSubscriptionRecord = { ...record };
      const previousText = await this.getListText(id);
      const previousContent = await this.readStoredContent(id);
      const now = this.now().toISOString();
      const unchangedResult = (): RefreshSubscriptionResult => ({
        state,
        changed: false,
        previousText,
        previousVersion: previousRecord.version,
        newVersion: record.version,
        previousRecord,
        previousContent,
      });

      let fetched;
      try {
        fetched = await this.fetchText(record.sourceUrl, {
          etag: record.etag,
          lastModified: record.lastModified,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The filter list could not be updated.';
        record.status = 'update-failed';
        record.lastError = message;
        record.lastAttemptAt = now;
        await this.recordUpdateFailure(state);
        await this.persist(state);
        throw error instanceof SubscriptionError
          ? error
          : new SubscriptionError('SUBSCRIPTION_FAILED', message, { cause: error });
      }

      if (fetched.status === 304) {
        record.lastAttemptAt = now;
        record.status = 'ok';
        record.lastError = null;
        await this.persist(state);
        return unchangedResult();
      }

      const validation = validateFilterListContent({
        text: fetched.text,
        contentType: fetched.contentType,
        previousText,
      });
      if (!validation.ok) {
        const message = validation.reason ?? 'The updated filter list is not valid.';
        record.status = 'update-failed';
        record.lastError = message;
        record.lastAttemptAt = now;
        await this.recordUpdateFailure(state);
        await this.persist(state);
        throw new SubscriptionError('INVALID_SUBSCRIPTION', message);
      }

      const parsed = parseFilterList({
        listId: id,
        category: record.category,
        text: fetched.text,
      });
      const changed = previousText !== fetched.text;
      await this.storeContent(id, {
        text: fetched.text,
        fetchedAt: now,
        contentHash: hashContent(fetched.text),
        etag: fetched.etag,
        lastModified: fetched.lastModified,
      });
      record.title = parsed.metadata.title ?? record.title;
      record.license = parsed.metadata.licence ?? record.license;
      record.homepage = parsed.metadata.homepage ?? record.homepage;
      record.version = parsed.metadata.version ?? record.version;
      record.updatedAt = now;
      record.lastAttemptAt = now;
      record.status = 'ok';
      record.lastError = null;
      record.etag = fetched.etag;
      record.lastModified = fetched.lastModified;
      await this.persist(state);
      return {
        state,
        changed,
        previousText,
        previousVersion: previousRecord.version,
        newVersion: record.version,
        previousRecord,
        previousContent,
      };
    });
  }

  /** Restore the last-known-good list after a deployment failure. */
  rollbackSubscriptionRefresh(
    id: string,
    previousRecord: StoredSubscriptionRecord,
    previousContent: StoredFilterContent | null,
    error: string,
  ): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      if (!ownSubscription(state, id)) {
        return;
      }
      const now = this.now().toISOString();
      state.subscriptions[id] = {
        ...previousRecord,
        status: 'update-failed',
        lastError: error.slice(0, 500),
        lastAttemptAt: now,
      };
      if (previousContent) {
        await this.storeContent(id, previousContent);
      } else {
        await this.area.remove(contentKey(id));
      }
      await this.persist(state);
    });
  }

  removeSubscription(id: string): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      const record = ownSubscription(state, id);
      if (!record) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'The filter list was not found.');
      }
      if (record.isBundled) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'Bundled filter lists cannot be removed.');
      }
      delete state.subscriptions[id];
      state.order = state.order.filter((item) => item !== id);
      await this.persist(state);
      await this.area.remove(contentKey(id));
      return state;
    });
  }

  setSubscriptionEnabled(id: string, enabled: boolean): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      const record = ownSubscription(state, id);
      if (!record) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'The filter list was not found.');
      }
      record.enabled = enabled;
      await this.persist(state);
      return state;
    });
  }

  setCategoryEnabled(category: RuleCategory, enabled: boolean): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      state.categories[category] = enabled;
      await this.persist(state);
      return state;
    });
  }

  setCustomRules(text: string): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      if (new TextEncoder().encode(text).length > SUBSCRIPTION_MAX_BYTES) {
        throw new SubscriptionError('INVALID_SUBSCRIPTION', 'Custom rules exceed the 2 MB size limit.');
      }
      const validation = validateFilterListContent({ text, allowEmpty: true });
      if (!validation.ok) {
        throw new SubscriptionError(
          'INVALID_SUBSCRIPTION',
          validation.reason ?? 'Custom rules are not valid.',
        );
      }
      const now = this.now().toISOString();
      if (state.customRules !== text) {
        state.customRules = text;
        state.customRulesUpdatedAt = text.trim() ? now : null;
      }
      await this.persist(state);
      return state;
    });
  }

  resetToDefaults(): Promise<SubscriptionStateData> {
    return this.enqueue(async () => {
      const current = await this.loadReadyState();
      for (const id of current.order) {
        const record = current.subscriptions[id];
        if (record && !record.isBundled) {
          await this.area.remove(contentKey(id));
        }
      }
      const state = createEmptyState();
      this.seedBundled(state);
      await this.persist(state);
      return state;
    });
  }

  recordInstallationFailure(): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadReadyState();
      state.counters.installationFailures += 1;
      await this.persist(state);
    });
  }
}
