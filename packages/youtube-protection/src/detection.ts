import type {
  YoutubeAdvertisingClassification,
  YoutubePlayerSnapshot,
} from '@omnishield/shared';
import {
  YOUTUBE_AD_SELECTORS,
  YOUTUBE_COSMETIC_SELECTORS,
  YOUTUBE_PROMO_SELECTORS,
} from './rules';

export interface YoutubePageDetection {
  advertisingCasesDetected: number;
  advertisingCasesNotHandled: number;
  detectedSelectors: string[];
  notHandledReasons: string[];
  creatorSponsoredLabelsDetected: number;
  inStreamAdsDetected: number;
  classification: YoutubeAdvertisingClassification;
}

interface PlayerElement extends HTMLElement {
  getPlayerState?: () => number;
  getAdState?: () => number;
}

const SPONSORED_LABEL_PATTERN =
  /\b(?:includes paid promotion|paid promotion|sponsored by|sponsored content|#ad\b|#sponsored\b|sponsored)\b/i;
const CREATOR_SPONSORSHIP_PATTERN =
  /\b(?:includes paid promotion|paid promotion|sponsored by|sponsored content|#ad\b|#sponsored\b)\b/i;
const PRODUCT_PLACEMENT_PATTERN =
  /\b(?:product placement|gifted|product was provided|products were provided|affiliate link|commission earned)\b/i;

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

function collectMatches(
  doc: Document,
  selectors: readonly string[],
): { elements: Set<Element>; selectors: string[] } {
  const elements = new Set<Element>();
  const matchedSelectors: string[] = [];
  for (const selector of selectors) {
    let matches: NodeListOf<Element>;
    try {
      matches = doc.querySelectorAll(selector);
    } catch {
      continue;
    }
    if (matches.length > 0) {
      matchedSelectors.push(selector);
      for (const element of Array.from(matches)) {
        elements.add(element);
      }
    }
  }
  return { elements, selectors: matchedSelectors };
}

/**
 * Classify YouTube advertising and promotional signals without hiding or
 * altering creator content. Only platform ad containers are counted as
 * removable advertising. Creator sponsorship disclosures, product placements
 * and platform promotional containers are reported separately.
 */
export function detectYoutubeAdvertising(doc: Document): YoutubePageDetection {
  const adMatches = collectMatches(doc, YOUTUBE_AD_SELECTORS);
  const promoMatches = collectMatches(doc, YOUTUBE_PROMO_SELECTORS);
  const detectedSelectors = [...adMatches.selectors, ...promoMatches.selectors];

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
  const inStreamAdsDetected = playerAdElements;
  const advertisingCasesDetected = adMatches.elements.size + playerAdElements;

  // Read only the description area and metadata badges, not the whole page.
  // These are label detectors. They must not hide or alter creator content.
  const descriptionText = [
    doc.querySelector('#description')?.textContent ?? '',
    doc.querySelector('#description-inline-expander')?.textContent ?? '',
  ]
    .join(' ')
    .slice(0, 12_000);
  const badgeTexts = Array.from(doc.querySelectorAll('ytd-watch-metadata .badge')).map(
    (badge) => badge.textContent ?? '',
  );
  const sponsoredLabels = badgeTexts.filter((text) => SPONSORED_LABEL_PATTERN.test(text)).length;
  const creatorSponsoredContent = CREATOR_SPONSORSHIP_PATTERN.test(descriptionText) ? 1 : 0;
  const productPlacements = PRODUCT_PLACEMENT_PATTERN.test(descriptionText) ? 1 : 0;
  const creatorSponsoredLabelsDetected =
    creatorSponsoredContent > 0 || sponsoredLabels > 0 ? 1 : 0;

  const classification: YoutubeAdvertisingClassification = {
    networkDelivered: null,
    cosmeticAdvertisingElements: adMatches.elements.size,
    cosmeticPromotionalElements: promoMatches.elements.size,
    sponsoredLabels,
    creatorSponsoredContent,
    productPlacements,
    promotionalContent: promoMatches.elements.size,
    removableAdvertising: adMatches.elements.size,
    nonRemovablePromotional: sponsoredLabels + creatorSponsoredContent + productPlacements,
  };

  return {
    advertisingCasesDetected,
    advertisingCasesNotHandled: notHandledReasons.length,
    detectedSelectors,
    notHandledReasons,
    creatorSponsoredLabelsDetected,
    inStreamAdsDetected,
    classification,
  };
}

export { YOUTUBE_COSMETIC_SELECTORS };
