import type { ThreatFeedSourceDefinition } from './types';

export const THREAT_STATE_KEY = 'omnishield.threat.state.v1';

/**
 * Supported malicious-domain feed sources.
 *
 * The bundled URLhaus snapshot is a small, clearly dated subset of the
 * maintained urlhaus-filter domain feed. The full feed is CC0-1.0 (filter
 * project) and is generated from URLhaus data (CC0). OmniShield stores only
 * domain names and metadata; it never executes feed content.
 */
export const THREAT_SOURCES: readonly ThreatFeedSourceDefinition[] = Object.freeze([
  {
    id: 'urlhaus-filter-domains',
    title: 'URLhaus Malicious Domains Blocklist',
    description:
      'Known malware distribution domains from the malware-filter urlhaus-filter project, generated from abuse.ch URLhaus data. This is malicious infrastructure intelligence, not an advertising category.',
    homepage: 'https://gitlab.com/malware-filter/urlhaus-filter',
    feedUrl: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt',
    license: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attribution: 'URLhaus by abuse.ch, compiled by the malware-filter project (curbengh).',
    format: 'domain-list',
    maxBytes: 2_000_000,
    refreshIntervalHours: 12,
    staleAfterHours: 24,
    bundled: {
      version: 'urlhaus-filter@2026-12-16T00:09:33Z',
      updatedAt: '2026-12-16T00:09:33.000Z',
      domains: [
        '0.232.205.92.host.secureserver.net',
        '035bc-ff4b-4cab-bca6-2b633b15def0.gorsefield.cc',
        '03teste.com',
        '0807.st',
        '0gceg2w8jb4hkgq.s3.ap-south-1.amazonaws.com',
        '10.185.202.64.host.secureserver.net',
        '10xmac.com',
        '11111111111111111111111111111111.solosquad.cfd',
        '1117kkllj.oss-cn-hongkong.aliyuncs.com',
        '114514shit.top',
        '120fps.pages.dev',
        '1215a197.dlt961go.top',
        '123.ywxww.net',
        '1628394.xyz',
        '1717.1000uc.com',
      ],
    },
  },
] satisfies ThreatFeedSourceDefinition[]);

export function getThreatSource(sourceId: string): ThreatFeedSourceDefinition | null {
  return THREAT_SOURCES.find((source) => source.id === sourceId) ?? null;
}
