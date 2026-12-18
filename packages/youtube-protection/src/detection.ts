import type { YoutubePlayerSnapshot } from '@omnishield/shared';
import { YOUTUBE_COSMETIC_SELECTORS } from './rules';

export interface YoutubePageDetection {
  advertisingCasesDetected: number;
  advertisingCasesNotHandled: number;
  detectedSelectors: string[];
  notHandledReasons: string[];
  creatorSponsoredLabelsDetected: number;
}

interface PlayerElement extends HTMLElement {
  getPlayerState?: () => number;
  getAdState?: () => number;
}

export function readYoutubePlayerSnapshot(doc: Document): YoutubePlayerSnapshot {
  const player = doc.querySelector('#movie_player') as PlayerElement | null;
  const video = doc.querySelector(
    'video.html5-main-video, video.video-stream, #movie_player video',
  ) as HTMLVideoElement | null;
  const readNumber = (reader: (() => number) | undefined): number | null => {
    if (typeof reader !== 'function') {
      return null;
    }
    try {
      const value = reader();
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  };
  const controls = doc.querySelector('.ytp-chrome-bottom, .ytp-chrome-controls');
  const fullscreenElement = doc.fullscreenElement ?? null;
  // Content scripts run in an isolated world: YouTube's own JavaScript
  // methods on #movie_player may not be visible there. Fall back to the media
  // element state (YouTube states: -1 unstarted, 0 ended, 1 playing,
  // 2 paused, 3 buffering, 5 cued) when the player API is unavailable.
  let playerState = readNumber(player?.getPlayerState?.bind(player));
  if (playerState === null && player && video) {
    if (video.error) {
      playerState = null;
    } else if (video.ended) {
      playerState = 0;
    } else if (video.paused) {
      playerState = 2;
    } else if (video.readyState <= 2) {
      playerState = 3;
    } else {
      playerState = 1;
    }
  }
  let adState = readNumber(player?.getAdState?.bind(player));
  if (adState === null && player) {
    adState = doc.querySelector(
      '.ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-module .ytp-ad-overlay-slot',
    )
      ? 1
      : null;
  }
  return {
    playerPresent: player !== null,
    videoPresent: video !== null,
    playerState,
    adState,
    paused: video ? video.paused : null,
    readyState: video ? video.readyState : null,
    currentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
    duration: video && Number.isFinite(video.duration) ? video.duration : null,
    fullscreen:
      fullscreenElement !== null &&
      (fullscreenElement === player || (player !== null && player.contains(fullscreenElement))),
    errorCode: video?.error?.code ?? null,
    errorMessage: video?.error?.message ?? null,
    controlsPresent: controls !== null,
  };
}

/**
 * Count platform-delivered advertising containers and distinguish them from
 * creator sponsorship labels. Creator labels are detected separately and are
 * never hidden by OmniShield page rules.
 */
export function detectYoutubeAdvertising(doc: Document): YoutubePageDetection {
  const matchedElements = new Set<Element>();
  const detectedSelectors: string[] = [];
  for (const selector of YOUTUBE_COSMETIC_SELECTORS) {
    let matches: NodeListOf<Element>;
    try {
      matches = doc.querySelectorAll(selector);
    } catch {
      continue;
    }
    if (matches.length > 0) {
      detectedSelectors.push(selector);
      for (const element of matches) {
        matchedElements.add(element);
      }
    }
  }

  const notHandledReasons: string[] = [];
  const player = doc.querySelector('#movie_player') as PlayerElement | null;
  let adState: number | null = null;
  if (player && typeof player.getAdState === 'function') {
    try {
      adState = player.getAdState();
    } catch {
      adState = null;
    }
  }
  const playerAdOverlay = doc.querySelector(
    '.ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-module .ytp-ad-overlay-slot',
  );
  if (adState === 1 || playerAdOverlay !== null) {
    notHandledReasons.push('in-stream-video-ad');
  }
  const playerAdElements = doc.querySelectorAll(
    '.ytp-ad-player-overlay, .ytp-ad-preview-container, .ytp-ad-overlay-slot',
  ).length;
  const advertisingCasesDetected = matchedElements.size + playerAdElements;

  // Read only the description area, not the whole page, and keep this as a
  // label detector. It must not hide or alter ordinary creator content.
  const descriptionText = [
    doc.querySelector('#description')?.textContent ?? '',
    doc.querySelector('#description-inline-expander')?.textContent ?? '',
    ...Array.from(doc.querySelectorAll('ytd-watch-metadata .badge')).map(
      (badge) => badge.textContent ?? '',
    ),
  ].join(' ');
  const creatorSponsoredLabelsDetected =
    /\b(?:includes paid promotion|paid promotion|sponsored by|sponsored content|#ad\b|#sponsored\b)/i.test(
      descriptionText.slice(0, 12_000),
    )
      ? 1
      : 0;

  return {
    advertisingCasesDetected,
    advertisingCasesNotHandled: notHandledReasons.length,
    detectedSelectors,
    notHandledReasons,
    creatorSponsoredLabelsDetected,
  };
}

export { YOUTUBE_COSMETIC_SELECTORS };
