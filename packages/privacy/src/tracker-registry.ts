export type TrackingKind =
  | 'analytics'
  | 'ad-attribution'
  | 'tracking-pixel'
  | 'tracking-redirect'
  | 'fingerprinting'
  | 'cross-site-tracker';

export interface TrackerDomainEntry {
  domain: string;
  kind: TrackingKind;
  label: string;
}

/**
 * Curated tracker intelligence.
 *
 * The registry is project-owned (CC0-1.0) and was selected from categories
 * documented by EasyPrivacy (GPL-3.0-or-later OR CC-BY-SA-3.0-or-later) and
 * the AdGuard Tracking Protection filter (GPL-3.0). It intentionally stores
 * domain names and a category, not copied filter syntax, so OmniShield can
 * apply conservative third-party-only rules with its own engine.
 *
 * See docs/security/threat-source-policy.md for provenance and review rules.
 */
export const TRACKER_SOURCE = {
  title: 'OmniShield curated tracker registry',
  license: 'CC0-1.0',
  derivedFrom: [
    {
      title: 'EasyPrivacy',
      homepage: 'https://easylist.to/',
      license: 'GPL-3.0-or-later OR CC-BY-SA-3.0-or-later',
    },
    {
      title: 'AdGuard Tracking Protection filter',
      homepage: 'https://github.com/AdguardTeam/AdguardFilters',
      license: 'GPL-3.0',
    },
  ],
  reviewedAt: '2026-12-16',
} as const;

export const TRACKER_DOMAIN_REGISTRY: readonly TrackerDomainEntry[] = Object.freeze([
  // Analytics endpoints.
  { domain: 'google-analytics.com', kind: 'analytics', label: 'Google Analytics collection endpoint' },
  { domain: 'analytics.google.com', kind: 'analytics', label: 'Google Analytics endpoint' },
  { domain: 'googletagmanager.com', kind: 'analytics', label: 'Google Tag Manager container' },
  { domain: 'mixpanel.com', kind: 'analytics', label: 'Mixpanel analytics' },
  { domain: 'api.mixpanel.com', kind: 'analytics', label: 'Mixpanel collection endpoint' },
  { domain: 'segment.io', kind: 'analytics', label: 'Segment analytics' },
  { domain: 'api.segment.io', kind: 'analytics', label: 'Segment collection endpoint' },
  { domain: 'amplitude.com', kind: 'analytics', label: 'Amplitude analytics' },
  { domain: 'api.amplitude.com', kind: 'analytics', label: 'Amplitude collection endpoint' },
  { domain: 'hotjar.com', kind: 'analytics', label: 'Hotjar session analytics' },
  { domain: 'static.hotjar.com', kind: 'analytics', label: 'Hotjar script' },
  { domain: 'fullstory.com', kind: 'analytics', label: 'FullStory session analytics' },
  { domain: 'clarity.ms', kind: 'analytics', label: 'Microsoft Clarity analytics' },
  { domain: 'www.clarity.ms', kind: 'analytics', label: 'Microsoft Clarity collection endpoint' },
  { domain: 'chartbeat.com', kind: 'analytics', label: 'Chartbeat analytics' },
  { domain: 'quantserve.com', kind: 'analytics', label: 'Quantcast measurement' },
  { domain: 'scorecardresearch.com', kind: 'analytics', label: 'Comscore measurement' },
  { domain: 'comscore.com', kind: 'analytics', label: 'Comscore measurement' },

  // Advertising attribution and click identifiers.
  { domain: 'doubleclick.net', kind: 'ad-attribution', label: 'Google advertising attribution' },
  { domain: 'googleadservices.com', kind: 'ad-attribution', label: 'Google ad click attribution' },
  { domain: 'criteo.com', kind: 'ad-attribution', label: 'Criteo retargeting' },
  { domain: 'branch.io', kind: 'ad-attribution', label: 'Branch mobile attribution' },
  { domain: 'appsflyer.com', kind: 'ad-attribution', label: 'AppsFlyer attribution' },
  { domain: 'adjust.com', kind: 'ad-attribution', label: 'Adjust attribution' },
  { domain: 'kochava.com', kind: 'ad-attribution', label: 'Kochava attribution' },
  { domain: 'facebook.net', kind: 'ad-attribution', label: 'Meta pixel and social plugins' },
  { domain: 'px.ads.linkedin.com', kind: 'tracking-pixel', label: 'LinkedIn advertising pixel' },
  { domain: 'analytics.tiktok.com', kind: 'tracking-pixel', label: 'TikTok advertising and event pixel' },

  // Known tracking pixels and beacons.
  { domain: 'pixel.facebook.com', kind: 'tracking-pixel', label: 'Meta conversion pixel' },
  { domain: 'tr.snapchat.com', kind: 'tracking-pixel', label: 'Snapchat conversion pixel' },
  { domain: 'pixel.wp.com', kind: 'tracking-pixel', label: 'WordPress.com statistics pixel' },
  { domain: 'stats.wp.com', kind: 'tracking-pixel', label: 'WordPress.com statistics pixel' },

  // Known tracking redirects used for click attribution.
  { domain: 'clickserve.dartsearch.net', kind: 'tracking-redirect', label: 'Advertising click redirect' },
  { domain: 'anrdoezrs.net', kind: 'tracking-redirect', label: 'Affiliate tracking redirect' },
  { domain: 'dpbolvw.net', kind: 'tracking-redirect', label: 'Affiliate tracking redirect' },
  { domain: 'jdoqocy.com', kind: 'tracking-redirect', label: 'Affiliate tracking redirect' },
  { domain: 'kqzyfj.com', kind: 'tracking-redirect', label: 'Affiliate tracking redirect' },
  { domain: 'linksynergy.com', kind: 'tracking-redirect', label: 'Affiliate tracking redirect' },

  // Cross-site trackers and session recording.
  { domain: 'taboola.com', kind: 'cross-site-tracker', label: 'Taboola content recommendation tracker' },
  { domain: 'outbrain.com', kind: 'cross-site-tracker', label: 'Outbrain content recommendation tracker' },
  { domain: 'addthis.com', kind: 'cross-site-tracker', label: 'AddThis social tracking' },
  { domain: 'sharethis.com', kind: 'cross-site-tracker', label: 'ShareThis social tracking' },

  // Known fingerprinting script and service hosts.
  { domain: 'fingerprintjs.com', kind: 'fingerprinting', label: 'Browser fingerprinting script' },
  { domain: 'fpjs.io', kind: 'fingerprinting', label: 'Browser fingerprinting script and API' },
  { domain: 'fingerprint.com', kind: 'fingerprinting', label: 'Device fingerprinting service' },
] satisfies TrackerDomainEntry[]);

export const FINGERPRINTING_TRACKER_DOMAINS: readonly string[] = Object.freeze(
  TRACKER_DOMAIN_REGISTRY.filter((entry) => entry.kind === 'fingerprinting').map(
    (entry) => entry.domain,
  ),
);

export function getTrackerEntry(domain: string): TrackerDomainEntry | null {
  return TRACKER_DOMAIN_REGISTRY.find((entry) => entry.domain === domain) ?? null;
}
