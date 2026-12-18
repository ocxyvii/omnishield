import type { FilterCategoryMap, RuleCategory } from '@omnishield/shared';

export interface FilterCounters {
  updateFailures: number;
  installationFailures: number;
}

export interface StoredSubscriptionRecord {
  id: string;
  title: string;
  category: RuleCategory;
  sourceType: 'bundled' | 'url' | 'file';
  sourceUrl: string | null;
  fileName: string | null;
  description: string;
  license: string;
  homepage: string | null;
  version: string | null;
  updatedAt: string;
  enabled: boolean;
  isBundled: boolean;
  status: 'ok' | 'update-failed';
  lastError: string | null;
  lastAttemptAt: string | null;
  etag: string | null;
  lastModified: string | null;
}

export interface StoredFilterContent {
  text: string;
  fetchedAt: string;
  contentHash: string;
  etag: string | null;
  lastModified: string | null;
}

export interface SubscriptionStateData {
  schemaVersion: 1;
  order: string[];
  subscriptions: Record<string, StoredSubscriptionRecord>;
  categories: FilterCategoryMap;
  customRules: string;
  customRulesUpdatedAt: string | null;
  counters: FilterCounters;
}

export interface FilterFetchResponse {
  ok: boolean;
  status: number;
  url?: string;
  headers: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
}

export interface FilterFetchInit {
  method?: 'GET';
  headers?: Record<string, string>;
  credentials?: 'omit';
  cache?: 'no-store';
  redirect?: 'follow';
  signal?: AbortSignal;
}

export type FilterFetch = (
  input: string,
  init?: FilterFetchInit,
) => Promise<FilterFetchResponse>;

export interface RefreshSubscriptionResult {
  state: SubscriptionStateData;
  changed: boolean;
  previousText: string | null;
  previousVersion: string | null;
  newVersion: string | null;
  previousRecord: StoredSubscriptionRecord;
  previousContent: StoredFilterContent | null;
}

export type SubscriptionErrorCode = 'INVALID_SUBSCRIPTION' | 'SUBSCRIPTION_FAILED';

export class SubscriptionError extends Error {
  readonly code: SubscriptionErrorCode;

  constructor(code: SubscriptionErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SubscriptionError';
    this.code = code;
  }
}

export type ListValidationCode =
  | 'too-large'
  | 'binary'
  | 'malformed-html'
  | 'empty'
  | 'no-supported-rules'
  | 'truncated';

export interface ListValidationResult {
  ok: boolean;
  code?: ListValidationCode;
  reason?: string;
}
