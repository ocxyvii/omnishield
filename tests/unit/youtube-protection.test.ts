import { describe, expect, it } from 'vitest';
import {
  YOUTUBE_COSMETIC_SELECTORS,
  YOUTUBE_NETWORK_RULES,
  YOUTUBE_NETWORK_RULE_IDS,
  YoutubeDiagnosticsTracker,
  isYoutubePageUrl,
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

  it('page selectors target platform ad containers, not player controls or creator content', () => {
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('ytd-ad-slot-renderer');
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('#player-ads');
    expect(YOUTUBE_COSMETIC_SELECTORS).toContain('#masthead-ad');
    for (const selector of YOUTUBE_COSMETIC_SELECTORS) {
      expect(selector).not.toMatch(/#movie_player|html5-video-player|ytp-chrome|video\.html5|video-stream|#description|ytd-watch-metadata/i);
      expect(selector).not.toMatch(/:has-text|:contains|advertising|sponsored/i);
    }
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
