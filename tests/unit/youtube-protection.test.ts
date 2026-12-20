import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  YOUTUBE_AD_SELECTORS,
  YOUTUBE_COSMETIC_SELECTORS,
  YOUTUBE_NETWORK_RULES,
  YOUTUBE_NETWORK_RULE_IDS,
  YOUTUBE_PROMO_SELECTORS,
  YoutubeDiagnosticsTracker,
  YoutubePlayerMonitor,
  detectYoutubeAdvertising,
  isYoutubePageUrl,
  isYoutubePlayerPageUrl,
  readYoutubePlayerSnapshot,
} from '@omnishield/youtube-protection';

describe('YouTube protection rule definitions', () => {
  it('recognizes only YouTube page hosts', () => {
    expect(isYoutubePageUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isYoutubePageUrl('https://youtube.com/')).toBe(true);
    expect(isYoutubePageUrl('https://m.youtube.com/watch?v=abc')).toBe(true);
    expect(isYoutubePageUrl('https://www.youtube.com.evil.test/')).toBe(false);
    expect(isYoutubePageUrl('https://notyoutube.com/')).toBe(false);
    expect(isYoutubePageUrl('chrome://extensions/')).toBe(false);
    expect(isYoutubePageUrl(null)).toBe(false);
  });

  it('uses narrow ad-request rules that cannot match core playback hosts', () => {
    expect(YOUTUBE_NETWORK_RULES.map((rule) => rule.id)).toEqual([
      YOUTUBE_NETWORK_RULE_IDS[0],
      YOUTUBE_NETWORK_RULE_IDS[1],
    ]);
    for (const rule of YOUTUBE_NETWORK_RULES) {
      expect(rule.action.type).toBe('block');
      expect(rule.condition.initiatorDomains).toEqual(['youtube.com']);
      const filter = rule.condition.urlFilter ?? '';
      expect(filter).not.toMatch(/googlevideo|videoplayback|youtubei|player|thumbnail|timedtext|caption/i);
      expect(filter).toMatch(/doubleclick\.net/);
    }
    expect(
      YOUTUBE_NETWORK_RULES.some((rule) =>
        (rule.condition.urlFilter ?? '').includes('pagead/'),
      ),
    ).toBe(true);
    expect(
      YOUTUBE_NETWORK_RULES.some((rule) =>
        (rule.condition.urlFilter ?? '').includes('instream/ad_status.js'),
      ),
    ).toBe(true);
  });

  it('recognizes watch, shorts, embed and home player pages separately from search and channel pages', () => {
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/shorts/abc')).toBe(true);
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/embed/abc')).toBe(true);
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/')).toBe(false);
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/results?search_query=test')).toBe(false);
    expect(isYoutubePlayerPageUrl('https://www.youtube.com/@channel')).toBe(false);
  });

  it('page selectors target platform ad containers, not player controls or creator content', () => {
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('ytd-ad-slot-renderer');
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('#player-ads');
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('#masthead-ad');
    expect(YOUTUBE_AD_SELECTORS).not.toContain('ytd-promoted-video-renderer');
    expect(YOUTUBE_PROMO_SELECTORS).toContain('ytd-promoted-video-renderer');
    for (const selector of YOUTUBE_COSMETIC_SELECTORS) {
      expect(selector).not.toMatch(/#movie_player|html5-video-player|ytp-chrome|video\.html5|video-stream|#description|ytd-watch-metadata/i);
      expect(selector).not.toMatch(/:has-text|:contains|advertising|sponsored/i);
    }
  });
});

interface FakeElement {
  textContent: string;
}

function fakeDocument(options: {
  player?: boolean;
  controls?: boolean;
  video?: Record<string, unknown> | null;
  adSelectors?: string[];
  promoSelectors?: string[];
  badges?: string[];
  description?: string;
  inStreamOverlay?: boolean;
  url?: string;
}): { doc: Document; video: HTMLVideoElement | null; location: { href: string }; options: typeof options } {
  const matches = new Map<string, FakeElement[]>();
  for (const selector of options.adSelectors ?? []) {
    matches.set(selector, [{ textContent: 'ad' }]);
  }
  for (const selector of options.promoSelectors ?? []) {
    matches.set(selector, [{ textContent: 'promo' }]);
  }
  const location = { href: options.url ?? 'https://www.youtube.com/watch?v=abc' };
  const doc = {
    location,
    fullscreenElement: null,
    querySelector(selector: string): unknown {
      if (selector === '#movie_player') {
        return options.player === false
          ? null
          : { getAdState: () => (options.inStreamOverlay ? 1 : -1) };
      }
      if (selector.includes('.ytp-ad-player-overlay')) {
        return options.inStreamOverlay ? { textContent: 'ad' } : null;
      }
      if (selector.includes('.ytp-chrome')) {
        return options.controls === false ? null : { textContent: 'controls' };
      }
      if (selector.includes('video')) return options.video ?? null;
      if (selector === '#description') {
        return options.description ? { textContent: options.description } : null;
      }
      if (selector === '#description-inline-expander') return null;
      return null;
    },
    querySelectorAll(selector: string): unknown {
      if (selector === 'ytd-watch-metadata .badge') {
        return (options.badges ?? []).map((textContent) => ({ textContent }));
      }
      if (selector.includes('.ytp-ad-player-overlay')) {
        return options.inStreamOverlay ? [{ textContent: 'ad' }] : [];
      }
      return matches.get(selector) ?? [];
    },
  };
  return {
    doc: doc as unknown as Document,
    video: (options.video ?? null) as HTMLVideoElement | null,
    location,
    options,
  };
}

describe('YouTube advertising classification', () => {
  it('separates platform ads, promotional containers, creator labels, product placements and in-stream ads', () => {
    const { doc } = fakeDocument({
      adSelectors: ['#player-ads', 'ytd-ad-slot-renderer'],
      promoSelectors: ['ytd-promoted-video-renderer', 'ytd-banner-promo-renderer'],
      badges: ['Includes paid promotion'],
      description: 'This video includes paid promotion and a product placement for Acme.',
      inStreamOverlay: true,
    });
    const detection = detectYoutubeAdvertising(doc);
    expect(detection.classification).toEqual({
      networkDelivered: null,
      cosmeticAdvertisingElements: 2,
      cosmeticPromotionalElements: 2,
      sponsoredLabels: 1,
      creatorSponsoredContent: 1,
      productPlacements: 1,
      promotionalContent: 2,
      removableAdvertising: 2,
      nonRemovablePromotional: 3,
    });
    expect(detection.advertisingCasesDetected).toBe(3);
    expect(detection.advertisingCasesNotHandled).toBe(1);
    expect(detection.inStreamAdsDetected).toBe(1);
    expect(detection.creatorSponsoredLabelsDetected).toBe(1);
    expect(detection.detectedSelectors).toEqual(
      expect.arrayContaining(['#player-ads', 'ytd-ad-slot-renderer', 'ytd-promoted-video-renderer']),
    );
  });

  it('does not classify ordinary content or promotional language as removable advertising', () => {
    const { doc } = fakeDocument({
      description:
        'This article explains advertising, promotion and sponsored stories in journalism. It contains no disclosure.',
      badges: ['Advertising policy'],
    });
    const detection = detectYoutubeAdvertising(doc);
    expect(detection.classification).toEqual({
      networkDelivered: null,
      cosmeticAdvertisingElements: 0,
      cosmeticPromotionalElements: 0,
      sponsoredLabels: 0,
      creatorSponsoredContent: 0,
      productPlacements: 0,
      promotionalContent: 0,
      removableAdvertising: 0,
      nonRemovablePromotional: 0,
    });
    expect(detection.advertisingCasesDetected).toBe(0);
    expect(detection.advertisingCasesNotHandled).toBe(0);
    expect(detection.creatorSponsoredLabelsDetected).toBe(0);
  });
});

describe('YouTube player health monitor', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function mediaState(overrides: Record<string, unknown> = {}) {
    const listeners = new Map<string, Set<() => void>>();
    const state: Record<string, unknown> = {
      paused: false,
      readyState: 4,
      currentTime: 5,
      duration: 120,
      error: null,
      ...overrides,
    };
    const video = {
      get paused() {
        return state.paused as boolean;
      },
      get readyState() {
        return state.readyState as number;
      },
      get currentTime() {
        return state.currentTime as number;
      },
      duration: 120,
      ended: false,
      get error() {
        return state.error as { code: number; message: string } | null;
      },
      addEventListener(type: string, listener: () => void) {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener(type: string, listener: () => void) {
        listeners.get(type)?.delete(listener);
      },
      load() {
        state.loadCalls = ((state.loadCalls as number) ?? 0) + 1;
      },
      play() {
        state.paused = false;
        return Promise.resolve();
      },
    };
    const fake = fakeDocument({
      player: true,
      controls: true,
      video,
    });
    return { ...fake, state, video, listeners };
  }

  it('reports initialization failure and missing controls after grace periods', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
    const empty = fakeDocument({ player: false, video: null });
    const initMonitor = new YoutubePlayerMonitor({
      document: empty.doc,
      pollIntervalMs: 50,
      initializationGraceMs: 1000,
      expectPlayer: () => true,
    });
    initMonitor.start();
    vi.advanceTimersByTime(1100);
    expect(initMonitor.getHealth()).toMatchObject({
      status: 'failed',
      playbackStarted: false,
      issues: [expect.objectContaining({ code: 'player-initialization-failure' })],
    });
    initMonitor.stop();

    const noControls = mediaState({ paused: true });
    const noControlsDoc = fakeDocument({
      player: true,
      controls: false,
      video: noControls.video,
    });
    const controlsMonitor = new YoutubePlayerMonitor({
      document: noControlsDoc.doc,
      pollIntervalMs: 50,
      controlsGraceMs: 1000,
      expectPlayer: () => true,
    });
    controlsMonitor.start();
    vi.advanceTimersByTime(1100);
    expect(controlsMonitor.getHealth().issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'missing-controls' })]),
    );
    controlsMonitor.stop();
  });

  it('tracks healthy playback, startup failure, media errors and interruptions', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
    const healthy = mediaState();
    const monitor = new YoutubePlayerMonitor({
      document: healthy.doc,
      pollIntervalMs: 50,
      expectPlayer: () => true,
    });
    monitor.start();
    expect(monitor.getHealth()).toMatchObject({
      status: 'healthy',
      startupComplete: true,
      playbackStarted: true,
      issues: [],
    });
    healthy.state.error = { code: 4, message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' };
    healthy.state.paused = true;
    vi.advanceTimersByTime(100);
    const failed = monitor.getHealth();
    expect(failed.status).toBe('failed');
    expect(failed.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['media-error', 'unexpected-interruption']),
    );
    expect(monitor.getObservedErrors()).toBe(1);
    expect(monitor.recoverPlayback()).toEqual({ action: 'media-reload', ok: true });
    monitor.stop();

    const stalled = mediaState({ paused: false, currentTime: 0, readyState: 1 });
    const startupMonitor = new YoutubePlayerMonitor({
      document: stalled.doc,
      pollIntervalMs: 50,
      startupGraceMs: 1000,
      expectPlayer: () => true,
    });
    startupMonitor.start();
    vi.advanceTimersByTime(1100);
    expect(startupMonitor.getHealth()).toMatchObject({
      status: 'degraded',
      issues: [expect.objectContaining({ code: 'playback-startup-failure' })],
    });
    startupMonitor.stop();
  });

  it('detects a broken SPA navigation and reads a paused media snapshot', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
    const state = mediaState();
    const monitor = new YoutubePlayerMonitor({
      document: state.doc,
      pollIntervalMs: 50,
      navigationGraceMs: 1000,
      expectPlayer: () => true,
    });
    monitor.start();
    monitor.noteNavigation('https://www.youtube.com/watch?v=one', 'https://www.youtube.com/watch?v=two');
    state.location.href = 'https://www.youtube.com/watch?v=two';
    state.options.player = false;
    state.options.video = null;
    vi.advanceTimersByTime(1100);
    expect(monitor.getHealth()).toMatchObject({
      status: 'failed',
      issues: [expect.objectContaining({ code: 'broken-spa-navigation' })],
    });
    monitor.stop();

    const paused = mediaState({ paused: true, readyState: 4, currentTime: 3 });
    expect(readYoutubePlayerSnapshot(paused.doc)).toMatchObject({
      playerPresent: true,
      videoPresent: true,
      paused: true,
      playerState: 2,
      controlsPresent: true,
      errorCode: null,
    });
  });
});

describe('YouTube diagnostic counters', () => {
  it('keeps network, cosmetic, detection, error and test counters separate', () => {
    const tracker = new YoutubeDiagnosticsTracker();
    tracker.recordNetworkBlocked(2);
    tracker.observePage({
      cosmeticElementsHidden: 3,
      advertisingCasesDetected: 4,
      advertisingCasesNotHandled: 1,
      creatorSponsoredLabelsDetected: 1,
    });
    tracker.recordPlayerError();
    tracker.recordRecovery();
    tracker.recordTestCase(true);
    tracker.recordTestCase(true);
    tracker.recordTestCase(false);

    expect(tracker.snapshot()).toEqual({
      networkRequestsBlockedByYoutubeRules: 2,
      cosmeticElementsHidden: 3,
      advertisingCasesDetected: 4,
      advertisingCasesNotHandled: 1,
      creatorSponsoredLabelsDetected: 1,
      playerErrors: 1,
      recoveryEvents: 1,
      testCasesPassed: 2,
      testCasesFailed: 1,
    });
  });
});
