import { describe, expect, it } from 'vitest';
import {
  MAX_THREAT_FEED_DOMAINS,
  ThreatManager,
  getThreatSource,
  normalizeFeedDomain,
  parseThreatFeed,
  type ThreatFetch,
} from '@omnishield/threat-intelligence';
import { MemoryStorageArea } from '../helpers/memory-storage';

const NOW = new Date('2026-12-16T10:00:00.000Z');
const SOURCE = getThreatSource('urlhaus-filter-domains');

function sourceOrThrow() {
  if (!SOURCE) {
    throw new Error('missing source');
  }
  return SOURCE;
}

function createManager(options: { storage?: MemoryStorageArea; fetch?: ThreatFetch; now?: Date } = {}) {
  const storage = options.storage ?? new MemoryStorageArea();
  const manager = new ThreatManager({
    storage,
    now: () => options.now ?? NOW,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  return { storage, manager };
}

function validFeed(updated = '2026-12-17T01:02:03Z', domains = ['fresh-malware.example', 'second.example']) {
  return [
    '# Title: Test feed',
    `# Updated: ${updated}`,
    '# comment',
    '',
    ...domains,
  ].join('\n');
}

describe('threat feed parser validation', () => {
  it('parses a valid documented domain list with header version and update time', () => {
    const parsed = parseThreatFeed(validFeed(), sourceOrThrow(), NOW);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.domains).toEqual(['fresh-malware.example', 'second.example']);
    expect(parsed.updatedAt).toBe('2026-12-17T01:02:03.000Z');
    expect(parsed.version).toBe('urlhaus-filter-domains@2026-12-17T01:02:03.000Z');
    expect(parsed.rejectedEntries).toBe(0);
  });

  it('normalizes domains and ignores unsupported IPv4 entries within tolerance', () => {
    const text = ['# Updated: 2026-12-17T00:00:00Z', 'Example.COM', 'example.com.', '1.2.3.4', 'ok.example'].join('\n');
    const parsed = parseThreatFeed(text, sourceOrThrow(), NOW);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.domains).toEqual(['example.com', 'ok.example']);
    expect(parsed.rejectedEntries).toBe(1);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '  \n# only comment\n'],
    ['HTML', '<!doctype html><html><body>not a feed</body></html>'],
    ['binary', 'abc\u0000def'],
    ['all malformed', 'not a domain\nhttp://example.com/path\n*.wildcard.example\nlocalhost'],
    ['oversized line count', Array.from({ length: 40_001 }, () => '# comment').join('\n')],
  ])('rejects malformed %s feeds', (_label, text) => {
    const parsed = parseThreatFeed(text, sourceOrThrow(), NOW);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason.length).toBeGreaterThan(0);
    }
  });

  it('rejects oversized feeds and feeds with too many malformed entries', () => {
    const source = sourceOrThrow();
    const oversized = '# Updated: 2026-12-17T00:00:00Z\n' + 'a.example\n'.repeat(Math.ceil(source.maxBytes / 10) + 10);
    expect(parseThreatFeed(oversized, source, NOW).ok).toBe(false);

    const malformedLines = Array.from({ length: 400 }, () => 'bad host entry');
    const mixed = ['ok.example', ...malformedLines].join('\n');
    expect(parseThreatFeed(mixed, source, NOW).ok).toBe(false);
  });

  it('rejects too many valid domains over the safety cap', () => {
    const lines = Array.from({ length: MAX_THREAT_FEED_DOMAINS + 1 }, (_, index) => `d${index}.example`);
    const parsed = parseThreatFeed(lines.join('\n'), sourceOrThrow(), NOW);
    expect(parsed.ok).toBe(false);
  });

  it('normalizes only valid hostname inputs', () => {
    expect(normalizeFeedDomain('Example.COM.')).toBe('example.com');
    expect(normalizeFeedDomain('https://example.com/path')).toBeNull();
    expect(normalizeFeedDomain('1.2.3.4')).toBeNull();
    expect(normalizeFeedDomain('bad_host.example')).toBeNull();
  });
});

describe('threat source manager updates, staleness and recovery', () => {
  it('starts with the bundled snapshot and records source metadata', async () => {
    const { manager } = createManager();
    const feeds = await manager.getFeeds();
    expect(feeds).toHaveLength(1);
    expect(feeds[0]).toMatchObject({
      sourceId: 'urlhaus-filter-domains',
      status: 'bundled',
      stale: false,
      license: 'CC0-1.0',
      domainCount: SOURCE?.bundled.domains.length,
      version: SOURCE?.bundled.version,
    });
    const active = await manager.getActiveDomains();
    expect(active.length).toBe(SOURCE?.bundled.domains.length);
    expect(active[0]?.sourceTitle).toBe('URLhaus Malicious Domains Blocklist');
  });

  it('accepts a valid update and replaces the last-known-good version', async () => {
    const { manager } = createManager();
    const result = await manager.updateFromText('urlhaus-filter-domains', validFeed());
    expect(result.ok).toBe(true);
    const feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({
      status: 'updated',
      stale: false,
      version: 'urlhaus-filter-domains@2026-12-17T01:02:03.000Z',
      updatedAt: '2026-12-17T01:02:03.000Z',
      lastKnownGoodUpdatedAt: '2026-12-17T01:02:03.000Z',
      lastAttemptAt: NOW.toISOString(),
      lastError: null,
      domainCount: 2,
    });
    expect((await manager.getActiveDomains()).map((item) => item.domain)).toEqual([
      'fresh-malware.example',
      'second.example',
    ]);
  });

  it('rejects a malformed update and keeps the last known-good feed', async () => {
    const { manager } = createManager();
    await manager.updateFromText('urlhaus-filter-domains', validFeed());
    const goodBefore = await manager.getActiveDomains();

    const rejected = await manager.updateFromText('urlhaus-filter-domains', '<html><script>bad()</script></html>');
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.keptVersion).toBe('urlhaus-filter-domains@2026-12-17T01:02:03.000Z');
      expect(rejected.keptDomainCount).toBe(2);
    }

    const feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({
      status: 'rejected',
      version: 'urlhaus-filter-domains@2026-12-17T01:02:03.000Z',
      lastKnownGoodVersion: 'urlhaus-filter-domains@2026-12-17T01:02:03.000Z',
      domainCount: 2,
      stale: false,
    });
    expect(feeds[0]?.lastError).toContain('HTML');
    expect(await manager.getActiveDomains()).toEqual(goodBefore);
  });

  it('records a failed download and keeps last-known-good data, then recovers', async () => {
    let fail = true;
    const fetchImpl: ThreatFetch = async () => {
      if (fail) {
        throw new Error('network down');
      }
      return {
        ok: true,
        status: 200,
        text: async () => validFeed('2026-12-18T05:00:00Z', ['recovered.example']),
      };
    };
    const { manager } = createManager({ fetch: fetchImpl });
    await manager.updateFromText('urlhaus-filter-domains', validFeed());

    const failed = await manager.updateFromUrl('urlhaus-filter-domains');
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.keptDomainCount).toBe(2);
    }
    let feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({ status: 'update-failed', domainCount: 2 });
    expect(feeds[0]?.lastError).toContain('last known-good');

    fail = false;
    const recovered = await manager.updateFromUrl('urlhaus-filter-domains');
    expect(recovered.ok).toBe(true);
    feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({
      status: 'updated',
      lastError: null,
      domainCount: 1,
      version: 'urlhaus-filter-domains@2026-12-18T05:00:00.000Z',
    });
  });

  it('rejects insecure feed redirects and oversized feed bodies while keeping last-known-good data', async () => {
    let mode: 'insecure' | 'oversized' = 'insecure';
    const fetchImpl: ThreatFetch = async () => {
      if (mode === 'insecure') {
        return {
          ok: true,
          status: 200,
          url: 'http://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt',
          text: async () => validFeed(),
        };
      }
      return {
        ok: true,
        status: 200,
        url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt',
        text: async () => 'a'.repeat((SOURCE?.maxBytes ?? 500_000) + 1),
      };
    };
    const { manager } = createManager({ fetch: fetchImpl });
    await manager.updateFromText('urlhaus-filter-domains', validFeed());
    const before = await manager.getActiveDomains();

    const insecure = await manager.updateFromUrl('urlhaus-filter-domains');
    expect(insecure.ok).toBe(false);
    let feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({ status: 'rejected' });
    expect(feeds[0]?.lastError).toContain('insecure URL');
    expect(await manager.getActiveDomains()).toEqual(before);

    mode = 'oversized';
    const oversized = await manager.updateFromUrl('urlhaus-filter-domains');
    expect(oversized.ok).toBe(false);
    feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({ status: 'rejected' });
    expect(feeds[0]?.lastError).toContain('above');
    expect(await manager.getActiveDomains()).toEqual(before);
  });

  it('records HTTP failures without discarding last-known-good data', async () => {
    const fetchImpl: ThreatFetch = async () => ({
      ok: false,
      status: 503,
      text: async () => 'unavailable',
    });
    const { manager } = createManager({ fetch: fetchImpl });
    const result = await manager.updateFromUrl('urlhaus-filter-domains');
    expect(result.ok).toBe(false);
    const feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({
      status: 'update-failed',
      domainCount: SOURCE?.bundled.domains.length,
    });
    expect(feeds[0]?.lastError).toContain('HTTP 503');
  });

  it('marks old feeds as stale while still using the last known-good domains', async () => {
    const { manager } = createManager({ now: new Date('2026-12-20T10:00:00.000Z') });
    const feeds = await manager.getFeeds();
    expect(feeds[0]).toMatchObject({ status: 'stale', stale: true });
    expect(feeds[0]?.lastKnownGoodUpdatedAt).toBe(SOURCE?.bundled.updatedAt);
    expect((await manager.getActiveDomains()).length).toBe(SOURCE?.bundled.domains.length);
  });

  it('falls back to bundled data when stored threat state is corrupted', async () => {
    const storage = new MemoryStorageArea();
    storage.setRaw('omnishield.threat.state.v1', {
      schemaVersion: 99,
      feeds: { 'urlhaus-filter-domains': { domains: ['not valid host'], version: '', updatedAt: 'bad' } },
      falsePositiveReports: 'broken',
      excludedDomains: ['bad host', 7],
    });
    const { manager } = createManager({ storage });
    const feeds = await manager.getFeeds();
    expect(feeds[0]?.domainCount).toBe(SOURCE?.bundled.domains.length);
    expect(await manager.getReports()).toEqual([]);
    expect(await manager.getExcludedDomains()).toEqual([]);
  });

  it('stores false-positive reports locally and can allow a domain out of threat rules', async () => {
    const { manager } = createManager();
    const bundledDomain = SOURCE?.bundled.domains[0] ?? '';
    const invalid = await manager.addFalsePositiveReport({ domain: 'not a domain', note: 'x' });
    expect(invalid).toBeNull();

    const report = await manager.addFalsePositiveReport({
      domain: bundledDomain,
      note: 'This is my company domain.\u0000',
      allowDomain: true,
    });
    expect(report).toMatchObject({
      domain: bundledDomain,
      note: 'This is my company domain.',
      allowDomain: true,
      sourceId: 'urlhaus-filter-domains',
      createdAt: NOW.toISOString(),
    });
    expect((await manager.getReports())).toHaveLength(1);
    expect(await manager.getExcludedDomains()).toContain(bundledDomain);
    expect((await manager.getActiveDomains()).some((item) => item.domain === bundledDomain)).toBe(
      false,
    );
    const feeds = await manager.getFeeds();
    expect(feeds[0]?.excludedDomainCount).toBe(1);

    const kept = await manager.addFalsePositiveReport({ domain: bundledDomain, note: 'Keep blocking' });
    expect(kept?.allowDomain).toBe(false);
    expect(await manager.getExcludedDomains()).toContain(bundledDomain);
  });
});
