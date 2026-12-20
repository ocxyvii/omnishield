/**
 * Narrow YouTube protection definitions.
 *
 * Network rules are based on requests observed on live youtube.com sessions
 * (see docs/testing/youtube-compatibility-matrix.md). They target only ad
 * request paths with a youtube.com initiator and never core playback hosts.
 * Page rules target platform ad containers only, not the video player, its
 * controls, creator content or creator sponsorship labels.
 */
export const YOUTUBE_ONLY_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'] as const;

export const YOUTUBE_COSMETIC_DOMAIN = 'youtube.com';

/** Platform advertising containers. These are counted as advertising. */
export const YOUTUBE_AD_SELECTORS: readonly string[] = [
  '#player-ads',
  '#masthead-ad',
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-display-ad-renderer',
  'ytd-companion-slot-renderer',
  'ytd-action-companion-ad-renderer',
  '.ytd-ad-slot-renderer',
];

/** Platform promotional containers. These are not counted as advertising. */
export const YOUTUBE_PROMO_SELECTORS: readonly string[] = [
  'ytd-promoted-sparkles-web-renderer',
  'ytd-promoted-video-renderer',
  'ytd-banner-promo-renderer',
  'ytd-brand-video-shelf-renderer',
  'ytd-brand-video-singleton-renderer',
];

/** Combined page selectors used by the cosmetic engine. */
export const YOUTUBE_COSMETIC_SELECTORS: readonly string[] = [
  ...YOUTUBE_AD_SELECTORS,
  ...YOUTUBE_PROMO_SELECTORS,
];

export interface YoutubeDnrRule {
  id: number;
  priority: number;
  action: {
    type: 'block' | 'allow';
  };
  condition: {
    urlFilter?: string;
    regexFilter?: string;
    initiatorDomains?: string[];
    excludedInitiatorDomains?: string[];
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
  };
}

export const YOUTUBE_NETWORK_RULE_IDS = [1770000001, 1770000002] as const;

/**
 * Two narrowly scoped rules:
 * 1. Google Ads/DoubleClick pagead/id request observed on live YouTube pages.
 * 2. static.doubleclick.net instream/ad_status.js observed on live pages.
 * Both initiator conditions limit the rules to YouTube pages. Core video,
 * captions, thumbnails, player configuration and playback hosts are excluded.
 */
export const YOUTUBE_NETWORK_RULES: readonly YoutubeDnrRule[] = [
  {
    id: YOUTUBE_NETWORK_RULE_IDS[0],
    priority: 30,
    action: { type: 'block' },
    condition: {
      urlFilter: '||googleads.g.doubleclick.net/pagead/',
      initiatorDomains: ['youtube.com'],
      resourceTypes: ['script', 'xmlhttprequest', 'image', 'sub_frame', 'other'],
    },
  },
  {
    id: YOUTUBE_NETWORK_RULE_IDS[1],
    priority: 30,
    action: { type: 'block' },
    condition: {
      urlFilter: '||static.doubleclick.net/instream/ad_status.js',
      initiatorDomains: ['youtube.com'],
      resourceTypes: ['script'],
    },
  },
];

export const YOUTUBE_NETWORK_RULE_ID_SET = new Set<number>(YOUTUBE_NETWORK_RULE_IDS);

export function isYoutubePageUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    return (YOUTUBE_ONLY_HOSTS as readonly string[]).includes(hostname);
  } catch {
    return false;
  }
}

/** Pages where a YouTube player is expected to initialize. */
export function isYoutubePlayerPageUrl(rawUrl: string | null | undefined): boolean {
  if (!isYoutubePageUrl(rawUrl)) {
    return false;
  }
  try {
    const pathname = new URL(rawUrl as string).pathname.toLowerCase();
    return (
      pathname === '/watch' ||
      pathname.startsWith('/shorts/') ||
      pathname.startsWith('/embed/') ||
      pathname.startsWith('/live/')
    );
  } catch {
    return false;
  }
}
