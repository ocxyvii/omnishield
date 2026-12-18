export type ThreatFeedFormat = 'domain-list';

export interface ThreatFeedSourceDefinition {
  id: string;
  title: string;
  description: string;
  homepage: string;
  feedUrl: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  format: ThreatFeedFormat;
  maxBytes: number;
  refreshIntervalHours: number;
  staleAfterHours: number;
  bundled: {
    version: string;
    updatedAt: string;
    domains: readonly string[];
  };
}

export type ThreatFeedStatus = 'bundled' | 'updated' | 'stale' | 'update-failed' | 'rejected';

export interface ThreatFeedSummary {
  sourceId: string;
  title: string;
  description: string;
  homepage: string;
  feedUrl: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  refreshIntervalHours: number;
  staleAfterHours: number;
  status: ThreatFeedStatus;
  stale: boolean;
  version: string;
  updatedAt: string;
  lastKnownGoodVersion: string;
  lastKnownGoodUpdatedAt: string;
  lastAttemptAt: string | null;
  lastError: string | null;
  domainCount: number;
  excludedDomainCount: number;
}

export interface FalsePositiveReport {
  id: string;
  domain: string;
  note: string;
  sourceId: string | null;
  createdAt: string;
  allowDomain: boolean;
}

export interface ActiveMaliciousDomain {
  domain: string;
  sourceId: string;
  sourceTitle: string;
}

export interface StoredThreatFeedRecord {
  domains: string[];
  version: string;
  updatedAt: string;
  lastAttemptAt: string | null;
  lastAttemptStatus: 'ok' | 'failed' | 'rejected' | null;
  lastError: string | null;
}

export interface StoredThreatState {
  schemaVersion: number;
  feeds: Record<string, StoredThreatFeedRecord>;
  falsePositiveReports: FalsePositiveReport[];
  excludedDomains: string[];
}

export type ThreatUpdateResult =
  | {
      ok: true;
      sourceId: string;
      version: string;
      updatedAt: string;
      domainCount: number;
      rejectedEntries: number;
    }
  | {
      ok: false;
      sourceId: string;
      reason: string;
      keptVersion: string;
      keptUpdatedAt: string;
      keptDomainCount: number;
    };

export interface ThreatFetchResponse {
  ok: boolean;
  status: number;
  url?: string;
  text(): Promise<string>;
}

export interface ThreatFetchInit {
  method: 'GET';
  credentials: 'omit';
  cache: 'no-store';
  redirect: 'follow';
  signal?: AbortSignal;
}

export type ThreatFetch = (
  url: string,
  init?: ThreatFetchInit,
) => Promise<ThreatFetchResponse>;

export interface ThreatStorageArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}
