import { normalizeFeedDomain, parseThreatFeed } from './parser';
import { getThreatSource, THREAT_SOURCES, THREAT_STATE_KEY } from './sources';
import type {
  ActiveMaliciousDomain,
  FalsePositiveReport,
  StoredThreatFeedRecord,
  StoredThreatState,
  ThreatFeedSourceDefinition,
  ThreatFeedSummary,
  ThreatFetch,
  ThreatStorageArea,
  ThreatUpdateResult,
} from './types';

const THREAT_STATE_SCHEMA_VERSION = 1 as const;
const MAX_FALSE_POSITIVE_REPORTS = 200;
const MAX_EXCLUDED_DOMAINS = 500;
const MAX_NOTE_LENGTH = 500;
const FETCH_TIMEOUT_MS = 15_000;

interface LimitedStreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
}

function isHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

async function readFeedTextWithLimit(
  response: { body?: unknown; text(): Promise<string> },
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
      throw new Error('The feed response could not be read as text.');
    }
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { tooLarge: true };
  }
  return { text };
}

export interface ThreatManagerOptions {
  storage: ThreatStorageArea;
  now?: () => Date;
  fetch?: ThreatFetch;
}

function bundledRecord(source: ThreatFeedSourceDefinition): StoredThreatFeedRecord {
  return {
    domains: [...source.bundled.domains],
    version: source.bundled.version,
    updatedAt: source.bundled.updatedAt,
    lastAttemptAt: null,
    lastAttemptStatus: null,
    lastError: null,
  };
}

function cleanNote(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code === 9 || code === 10 || code >= 32;
    })
    .join('')
    .trim()
    .slice(0, MAX_NOTE_LENGTH);
}

function parseIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function sanitizeFeedRecord(
  raw: unknown,
  source: ThreatFeedSourceDefinition,
): StoredThreatFeedRecord {
  const fallback = bundledRecord(source);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return fallback;
  }
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.domains)) {
    return fallback;
  }
  const domains: string[] = [];
  const seen = new Set<string>();
  for (const entry of record.domains) {
    if (typeof entry !== 'string') {
      continue;
    }
    const normalized = normalizeFeedDomain(entry);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      domains.push(normalized);
    }
    if (domains.length >= 20_000) {
      break;
    }
  }
  const updatedAt = parseIsoDate(record.updatedAt);
  const version =
    typeof record.version === 'string' && record.version.length > 0 && record.version.length <= 256
      ? record.version
      : null;
  if (domains.length === 0 || !updatedAt || !version) {
    return fallback;
  }
  const lastAttemptStatus =
    record.lastAttemptStatus === 'ok' ||
    record.lastAttemptStatus === 'failed' ||
    record.lastAttemptStatus === 'rejected'
      ? record.lastAttemptStatus
      : null;
  const lastAttemptAt = parseIsoDate(record.lastAttemptAt);
  const lastError =
    typeof record.lastError === 'string' && record.lastError.length > 0
      ? record.lastError.slice(0, 500)
      : null;
  return {
    domains,
    version,
    updatedAt,
    lastAttemptAt,
    lastAttemptStatus,
    lastError,
  };
}

/**
 * Threat intelligence manager.
 * - Validates every update before replacing data.
 * - Keeps the last known-good record when an update fails or is rejected.
 * - Stores update time, version, source and licence metadata locally.
 * - Stores false-positive reports locally and can exclude a domain from feeds.
 * - Never transmits reports or browsing data.
 */
export class ThreatManager {
  private readonly now: () => Date;
  private readonly fetchImpl: ThreatFetch | null;
  private operationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly options: ThreatManagerOptions) {
    this.now = options.now ?? (() => new Date());
    this.fetchImpl = options.fetch ?? null;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(task, task);
    this.operationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private defaultState(): StoredThreatState {
    const feeds: Record<string, StoredThreatFeedRecord> = {};
    for (const source of THREAT_SOURCES) {
      feeds[source.id] = bundledRecord(source);
    }
    return {
      schemaVersion: THREAT_STATE_SCHEMA_VERSION,
      feeds,
      falsePositiveReports: [],
      excludedDomains: [],
    };
  }

  private sanitizeState(raw: unknown): StoredThreatState {
    const defaults = this.defaultState();
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return defaults;
    }
    const record = raw as Record<string, unknown>;
    const feeds: Record<string, StoredThreatFeedRecord> = {};
    const rawFeeds =
      typeof record.feeds === 'object' && record.feeds !== null && !Array.isArray(record.feeds)
        ? (record.feeds as Record<string, unknown>)
        : {};
    for (const source of THREAT_SOURCES) {
      feeds[source.id] = sanitizeFeedRecord(rawFeeds[source.id], source);
    }

    const excludedDomains: string[] = [];
    if (Array.isArray(record.excludedDomains)) {
      const seen = new Set<string>();
      for (const entry of record.excludedDomains) {
        if (typeof entry !== 'string') {
          continue;
        }
        const normalized = normalizeFeedDomain(entry);
        if (normalized && !seen.has(normalized)) {
          seen.add(normalized);
          excludedDomains.push(normalized);
        }
        if (excludedDomains.length >= MAX_EXCLUDED_DOMAINS) {
          break;
        }
      }
    }
    const excludedSet = new Set(excludedDomains);

    const reports: FalsePositiveReport[] = [];
    if (Array.isArray(record.falsePositiveReports)) {
      for (const entry of record.falsePositiveReports) {
        if (reports.length >= MAX_FALSE_POSITIVE_REPORTS) {
          break;
        }
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
          continue;
        }
        const item = entry as Record<string, unknown>;
        const domain = typeof item.domain === 'string' ? normalizeFeedDomain(item.domain) : null;
        const createdAt = parseIsoDate(item.createdAt);
        const id =
          typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 128
            ? item.id
            : null;
        if (!domain || !createdAt || !id) {
          continue;
        }
        reports.push({
          id,
          domain,
          note: cleanNote(item.note),
          sourceId:
            typeof item.sourceId === 'string' && getThreatSource(item.sourceId)
              ? item.sourceId
              : null,
          createdAt,
          allowDomain: item.allowDomain === true && excludedSet.has(domain),
        });
      }
    }

    return {
      schemaVersion: THREAT_STATE_SCHEMA_VERSION,
      feeds,
      falsePositiveReports: reports,
      excludedDomains,
    };
  }

  private async loadState(): Promise<StoredThreatState> {
    try {
      const record = await this.options.storage.get(THREAT_STATE_KEY);
      return this.sanitizeState(record[THREAT_STATE_KEY]);
    } catch {
      // If local state cannot be read, fall back to the bundled snapshot.
      return this.defaultState();
    }
  }

  private async persist(state: StoredThreatState): Promise<void> {
    await this.options.storage.set({ [THREAT_STATE_KEY]: state });
  }

  async getFeeds(): Promise<ThreatFeedSummary[]> {
    const state = await this.loadState();
    const now = this.now().getTime();
    const excluded = new Set(state.excludedDomains);
    return THREAT_SOURCES.map((source) => {
      const record = state.feeds[source.id] ?? bundledRecord(source);
      const updatedMs = Date.parse(record.updatedAt);
      const stale =
        !Number.isFinite(updatedMs) || now - updatedMs > source.staleAfterHours * 3_600_000;
      let status: ThreatFeedSummary['status'];
      if (record.lastAttemptStatus === 'failed') {
        status = 'update-failed';
      } else if (record.lastAttemptStatus === 'rejected') {
        status = 'rejected';
      } else if (stale) {
        status = 'stale';
      } else if (record.lastAttemptStatus === 'ok') {
        status = 'updated';
      } else {
        status = 'bundled';
      }
      return {
        sourceId: source.id,
        title: source.title,
        description: source.description,
        homepage: source.homepage,
        feedUrl: source.feedUrl,
        license: source.license,
        licenseUrl: source.licenseUrl,
        attribution: source.attribution,
        refreshIntervalHours: source.refreshIntervalHours,
        staleAfterHours: source.staleAfterHours,
        status,
        stale,
        version: record.version,
        updatedAt: record.updatedAt,
        lastKnownGoodVersion: record.version,
        lastKnownGoodUpdatedAt: record.updatedAt,
        lastAttemptAt: record.lastAttemptAt,
        lastError: record.lastError,
        domainCount: record.domains.length,
        excludedDomainCount: record.domains.filter((domain) => excluded.has(domain)).length,
      };
    });
  }

  async getActiveDomains(): Promise<ActiveMaliciousDomain[]> {
    const state = await this.loadState();
    const excluded = new Set(state.excludedDomains);
    const active: ActiveMaliciousDomain[] = [];
    const seen = new Set<string>();
    for (const source of THREAT_SOURCES) {
      const record = state.feeds[source.id] ?? bundledRecord(source);
      for (const domain of record.domains) {
        if (excluded.has(domain) || seen.has(domain)) {
          continue;
        }
        seen.add(domain);
        active.push({ domain, sourceId: source.id, sourceTitle: source.title });
      }
    }
    return active;
  }

  async getReports(): Promise<FalsePositiveReport[]> {
    return (await this.loadState()).falsePositiveReports;
  }

  async getExcludedDomains(): Promise<string[]> {
    return (await this.loadState()).excludedDomains;
  }

  private async recordAttemptFailure(
    sourceId: string,
    status: 'failed' | 'rejected',
    reason: string,
  ): Promise<ThreatUpdateResult> {
    return this.enqueue(async () => {
      const source = getThreatSource(sourceId);
      if (!source) {
        throw new Error('Unknown threat feed source.');
      }
      const state = await this.loadState();
      const current = state.feeds[source.id] ?? bundledRecord(source);
      const next: StoredThreatFeedRecord = {
        ...current,
        lastAttemptAt: this.now().toISOString(),
        lastAttemptStatus: status,
        lastError: reason.slice(0, 500),
      };
      await this.persist({ ...state, feeds: { ...state.feeds, [source.id]: next } });
      return {
        ok: false,
        sourceId,
        reason: next.lastError ?? reason,
        keptVersion: current.version,
        keptUpdatedAt: current.updatedAt,
        keptDomainCount: current.domains.length,
      };
    });
  }

  async updateFromText(sourceId: string, text: string): Promise<ThreatUpdateResult> {
    const source = getThreatSource(sourceId);
    if (!source) {
      return {
        ok: false,
        sourceId,
        reason: 'Unknown threat feed source.',
        keptVersion: '',
        keptUpdatedAt: '',
        keptDomainCount: 0,
      };
    }
    const parsed = parseThreatFeed(text, source, this.now());
    if (!parsed.ok) {
      return this.recordAttemptFailure(sourceId, 'rejected', parsed.reason);
    }
    return this.enqueue(async () => {
      const state = await this.loadState();
      const next: StoredThreatFeedRecord = {
        domains: parsed.domains,
        version: parsed.version,
        updatedAt: parsed.updatedAt,
        lastAttemptAt: this.now().toISOString(),
        lastAttemptStatus: 'ok',
        lastError: null,
      };
      await this.persist({ ...state, feeds: { ...state.feeds, [source.id]: next } });
      return {
        ok: true,
        sourceId,
        version: parsed.version,
        updatedAt: parsed.updatedAt,
        domainCount: parsed.domains.length,
        rejectedEntries: parsed.rejectedEntries,
      };
    });
  }

  async updateFromUrl(sourceId: string): Promise<ThreatUpdateResult> {
    const source = getThreatSource(sourceId);
    if (!source) {
      return {
        ok: false,
        sourceId,
        reason: 'Unknown threat feed source.',
        keptVersion: '',
        keptUpdatedAt: '',
        keptDomainCount: 0,
      };
    }
    if (!this.fetchImpl) {
      return this.recordAttemptFailure(
        sourceId,
        'failed',
        'No network fetch implementation is available.',
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(source.feedUrl, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok) {
        return await this.recordAttemptFailure(
          sourceId,
          'failed',
          `The feed server returned HTTP ${response.status}.`,
        );
      }
      if (typeof response.url === 'string' && response.url.length > 0 && !isHttpsUrl(response.url)) {
        return await this.recordAttemptFailure(
          sourceId,
          'rejected',
          'The feed redirected to an insecure URL. The update was rejected.',
        );
      }
      const limited = await readFeedTextWithLimit(response, source.maxBytes);
      if ('tooLarge' in limited) {
        return await this.recordAttemptFailure(
          sourceId,
          'rejected',
          `The feed is above the ${source.maxBytes}-byte limit.`,
        );
      }
      return await this.updateFromText(sourceId, limited.text);
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'AbortError'
          ? 'The feed request timed out.'
          : 'The feed could not be downloaded. The last known-good data is still active.';
      return this.recordAttemptFailure(sourceId, 'failed', reason);
    } finally {
      clearTimeout(timer);
    }
  }

  async addFalsePositiveReport(input: {
    domain: string;
    note?: string;
    allowDomain?: boolean;
  }): Promise<FalsePositiveReport | null> {
    const domain = normalizeFeedDomain(input.domain);
    if (!domain) {
      return null;
    }
    return this.enqueue(async () => {
      const state = await this.loadState();
      const nowIso = this.now().toISOString();
      const allowDomain = input.allowDomain === true;
      const matchingFeed =
        THREAT_SOURCES.find((source) =>
          (state.feeds[source.id] ?? bundledRecord(source)).domains.includes(domain),
        )?.id ?? null;
      const report: FalsePositiveReport = {
        id: `fp-${Date.parse(nowIso).toString(36)}-${state.falsePositiveReports.length + 1}`,
        domain,
        note: cleanNote(input.note),
        sourceId: matchingFeed,
        createdAt: nowIso,
        allowDomain,
      };
      const existing = state.falsePositiveReports.filter(
        (item) => !(item.domain === domain && item.id === report.id),
      );
      const reports = [report, ...existing].slice(0, MAX_FALSE_POSITIVE_REPORTS);
      const excludedDomains = allowDomain
        ? [...new Set([...state.excludedDomains, domain])].slice(0, MAX_EXCLUDED_DOMAINS)
        : state.excludedDomains;
      await this.persist({ ...state, falsePositiveReports: reports, excludedDomains });
      return report;
    });
  }

  /** Restore bundled feed data while keeping local false-positive reports. */
  async resetFeedsToBundled(): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadState();
      const feeds: Record<string, StoredThreatFeedRecord> = {};
      for (const source of THREAT_SOURCES) {
        feeds[source.id] = bundledRecord(source);
      }
      await this.persist({
        ...state,
        feeds,
        falsePositiveReports: [],
        excludedDomains: [],
      });
    });
  }
}
