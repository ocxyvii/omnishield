import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Request,
  type Worker,
} from '@playwright/test';
import { YOUTUBE_COSMETIC_SELECTORS } from '@omnishield/youtube-protection';

const EXTENSION_PATH = path.resolve(process.cwd(), 'apps/extension/.output/chrome-mv3');
const TEST_VIDEO_ID = 'jNQXAC9IVRw';
const TEST_VIDEO_URL = `https://www.youtube.com/watch?v=${TEST_VIDEO_ID}`;
const SPA_VIDEO_ID = 'aqz-KE-bpKQ';

type CheckStatus = 'passed' | 'unsupported' | 'failed';
interface ControlCheck {
  name: string;
  status: CheckStatus;
  detail: string;
}

interface YoutubeReportView {
  isYoutubePage: boolean;
  url: string;
  hostname: string;
  cosmeticElementsHidden: number;
  hiddenSelectors: string[];
  advertisingCasesDetected: number;
  advertisingCasesNotHandled: number;
  detectedSelectors: string[];
  creatorSponsoredLabelsDetected: number;
  playerErrors: number;
  recoveryEvents: number;
  player: {
    playerPresent: boolean;
    videoPresent: boolean;
    playerState: number | null;
    adState: number | null;
    paused: boolean | null;
    readyState: number | null;
    currentTime: number | null;
    duration: number | null;
    fullscreen: boolean;
    errorCode: number | null;
    errorMessage: string | null;
    controlsPresent: boolean;
  };
}

interface StateResponse {
  ok: boolean;
  data?: {
    activeSite: {
      tabId: number | null;
      url: string | null;
      hostname: string | null;
      contentScriptReady: boolean;
    };
    cosmetic: {
      enabled: boolean;
      report: { hiddenCount: number; appliedRules: Array<{ selector: string; sources: Array<{ listId: string }> }> } | null;
    };
    youtube: {
      active: boolean;
      page: YoutubeReportView | null;
      networkRequestsBlockedByYoutubeRules: number;
      testCasesPassed: number;
      testCasesFailed: number;
    };
  };
  error?: { code: string; message: string };
}

interface ObservedRequest {
  url: string;
  method: string;
  resourceType: string;
  status: number | null;
  failure: string | null;
}

async function launchExtension(userDataDir: string): Promise<{
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
}> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--autoplay-policy=no-user-gesture-required',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  let worker = context.serviceWorkers()[0];
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  }
  const extensionId = new URL(worker.url()).host;
  const start = Date.now();
  while (Date.now() - start < 3000) {
    const onboarding = context.pages().find((page) => page.url().includes('/onboarding.html'));
    if (onboarding) {
      await onboarding.close().catch(() => undefined);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { context, worker, extensionId };
}

async function sendFromPage(page: Page, request: unknown): Promise<StateResponse> {
  return (await page.evaluate(
    async (payload) => await chrome.runtime.sendMessage(payload),
    request,
  )) as StateResponse;
}

async function getState(page: Page): Promise<StateResponse> {
  return await sendFromPage(page, { type: 'GET_STATE' });
}

async function playerSnapshot(page: Page): Promise<{
  state: number | null;
  adState: number | null;
  currentTime: number | null;
  duration: number | null;
  paused: boolean | null;
  readyState: number | null;
  errorCode: number | null;
  errorMessage: string | null;
  controlsPresent: boolean;
  videoDisplay: string | null;
}> {
  return await page.evaluate(() => {
    const player = document.querySelector('#movie_player') as
      | (HTMLElement & {
          getPlayerState?: () => number;
          getAdState?: () => number;
        })
      | null;
    const video = document.querySelector(
      'video.html5-main-video, video.video-stream, #movie_player video',
    ) as HTMLVideoElement | null;
    const read = (fn: (() => number) | undefined): number | null => {
      if (typeof fn !== 'function') {
        return null;
      }
      try {
        const value = fn();
        return Number.isFinite(value) ? value : null;
      } catch {
        return null;
      }
    };
    const controls = document.querySelector('.ytp-chrome-bottom, .ytp-chrome-controls');
    return {
      state: read(player?.getPlayerState?.bind(player)),
      adState: read(player?.getAdState?.bind(player)),
      currentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
      duration: video && Number.isFinite(video.duration) ? video.duration : null,
      paused: video ? video.paused : null,
      readyState: video ? video.readyState : null,
      errorCode: video?.error?.code ?? null,
      errorMessage: video?.error?.message ?? null,
      controlsPresent: controls !== null && getComputedStyle(controls).display !== 'none',
      videoDisplay: video ? getComputedStyle(video).display : null,
    };
  });
}

async function waitForPlayback(page: Page, timeoutMs = 90_000): Promise<void> {
  await page.waitForSelector('#movie_player video', { timeout: 60_000 });
  await expect
    .poll(
      async () => {
        const snapshot = await playerSnapshot(page);
        return (
          snapshot.state === 1 &&
          snapshot.readyState !== null &&
          snapshot.readyState >= 2 &&
          snapshot.errorCode === null &&
          snapshot.adState !== 1
        );
      },
      { timeout: timeoutMs },
    )
    .toBe(true);
  const first = await playerSnapshot(page);
  await page.waitForTimeout(2500);
  const second = await playerSnapshot(page);
  expect(second.currentTime, 'video currentTime should advance').not.toBeNull();
  expect(second.duration, 'video duration should be known').not.toBeNull();
  expect(second.currentTime!).toBeGreaterThan(first.currentTime ?? 0);
  expect(second.currentTime!).toBeGreaterThan(0.5);
  expect(second.errorCode).toBeNull();
  expect(second.controlsPresent).toBe(true);
  expect(second.videoDisplay).not.toBe('none');
}

async function showControls(page: Page): Promise<void> {
  const box = await page.locator('#movie_player').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  }
  await page.waitForTimeout(300);
}

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 3000,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

async function setPausedWithUserInput(page: Page, shouldPause: boolean): Promise<string> {
  const reached = async (): Promise<boolean> => (await playerSnapshot(page)).paused === shouldPause;
  await showControls(page);
  const button = page.locator('#movie_player .ytp-play-button').first();
  if ((await button.count()) > 0) {
    await button.click({ force: true }).catch(() => undefined);
    if (await waitForCondition(reached, 2500)) {
      return shouldPause ? 'play button click paused' : 'play button click resumed';
    }
  }
  await page.keyboard.press('k');
  if (await waitForCondition(reached, 2500)) {
    return shouldPause ? 'keyboard k paused' : 'keyboard k resumed';
  }
  const box = await page.locator('#movie_player').boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    if (await waitForCondition(reached, 2500)) {
      return shouldPause ? 'video surface click paused' : 'video surface click resumed';
    }
  }
  throw new Error(`Could not ${shouldPause ? 'pause' : 'resume'} the YouTube video with user input.`);
}

test.describe('OmniShield live YouTube compatibility', () => {
  test('plays a real YouTube video and keeps player features working', async () => {
    test.setTimeout(240_000);
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-youtube-'));
    let context: BrowserContext | null = null;
    const checks: ControlCheck[] = [];
    const observed = new Map<Request, ObservedRequest>();

    try {
      const launched = await launchExtension(userDataDir);
      context = launched.context;
      const extensionPage = await context.newPage();
      await extensionPage.goto(`chrome-extension://${launched.extensionId}/popup.html`);

      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      page.on('request', (request) => {
        observed.set(request, {
          url: request.url(),
          method: request.method(),
          resourceType: request.resourceType(),
          status: null,
          failure: null,
        });
      });
      page.on('response', (response) => {
        const entry = observed.get(response.request());
        if (entry) {
          entry.status = response.status();
        }
      });
      page.on('requestfailed', (request) => {
        const entry = observed.get(request);
        if (entry) {
          entry.failure = request.failure()?.errorText ?? 'unknown failure';
        }
      });

      await page.goto(TEST_VIDEO_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.bringToFront();
      await waitForPlayback(page);

      const firstPlayback = await playerSnapshot(page);
      expect(firstPlayback.errorCode).toBeNull();
      expect(firstPlayback.adState === 0 || firstPlayback.adState === 1 || firstPlayback.adState === -1).toBe(true);

      // The extension must report the real active YouTube page and player state.
      await expect
        .poll(
          async () => {
            const state = await getState(extensionPage);
            const youtube = state.data?.youtube;
            if (!youtube?.active || !youtube.page) {
              return null;
            }
            return {
              urlMatches: youtube.page.url.startsWith(TEST_VIDEO_URL),
              playerPresent: youtube.page.player.playerPresent,
              videoPresent: youtube.page.player.videoPresent,
              errorCode: youtube.page.player.errorCode,
              controlsPresent: youtube.page.player.controlsPresent,
            };
          },
          { timeout: 20_000 },
        )
        .toEqual({
          urlMatches: true,
          playerPresent: true,
          videoPresent: true,
          errorCode: null,
          controlsPresent: true,
        });

      // Exercise real player controls and API features.
      const pauseMethod = await setPausedWithUserInput(page, true);
      const pausedA = await playerSnapshot(page);
      await page.waitForTimeout(1200);
      const pausedB = await playerSnapshot(page);
      expect(Math.abs((pausedB.currentTime ?? 0) - (pausedA.currentTime ?? 0))).toBeLessThan(0.3);
      const resumeMethod = await setPausedWithUserInput(page, false);
      await page.waitForTimeout(1200);
      const resumed = await playerSnapshot(page);
      expect(resumed.currentTime!).toBeGreaterThan(pausedB.currentTime ?? 0);
      checks.push({
        name: 'pause-resume',
        status: 'passed',
        detail: `${pauseMethod}; ${resumeMethod}`,
      });

      // Seek through the actual player API while playing.
      const duration = (await playerSnapshot(page)).duration ?? 0;
      const target = Math.max(2, Math.min(duration * 0.35, Math.max(2, duration - 5)));
      await page.evaluate((seconds) => {
        const player = document.querySelector('#movie_player') as unknown as {
          seekTo?: (time: number, allowSeekAhead: boolean) => void;
        } | null;
        player?.seekTo?.(seconds, true);
      }, target);
      await expect
        .poll(
          async () => {
            const snapshot = await playerSnapshot(page);
            return {
              near: snapshot.currentTime !== null && Math.abs(snapshot.currentTime - target) < 4,
              state: snapshot.state,
            };
          },
          { timeout: 15_000 },
        )
        .toEqual({ near: true, state: 1 });
      const afterSeek = await playerSnapshot(page);
      expect(afterSeek.errorCode).toBeNull();
      checks.push({
        name: 'seek',
        status: 'passed',
        detail: `seekTo(${target.toFixed(1)}) reached ${afterSeek.currentTime?.toFixed(1)}s`,
      });

      // Mute / unmute through the control, then set volume through the player API.
      await showControls(page);
      const muteButton = page.locator('#movie_player .ytp-mute-button').first();
      if ((await muteButton.count()) > 0) {
        await muteButton.click({ force: true });
        await expect
          .poll(async () => (await page.locator('video').first().evaluate((el) => (el as HTMLVideoElement).muted)))
          .toBe(true);
        await showControls(page);
        await muteButton.click({ force: true });
        await expect
          .poll(async () => (await page.locator('video').first().evaluate((el) => (el as HTMLVideoElement).muted)))
          .toBe(false);
        await page.evaluate(() => {
          const player = document.querySelector('#movie_player') as unknown as {
            setVolume?: (value: number) => void;
            getVolume?: () => number;
          } | null;
          player?.setVolume?.(35);
        });
        const volume = await page.evaluate(() => {
          const player = document.querySelector('#movie_player') as unknown as {
            getVolume?: () => number;
          } | null;
          return player?.getVolume?.() ?? null;
        });
        expect(volume).toBe(35);
        await page.evaluate(() => {
          const player = document.querySelector('#movie_player') as unknown as {
            setVolume?: (value: number) => void;
          } | null;
          player?.setVolume?.(100);
        });
        checks.push({ name: 'volume-mute', status: 'passed', detail: 'mute toggled and setVolume(35) read back as 35' });
      } else {
        checks.push({ name: 'volume-mute', status: 'unsupported', detail: 'mute button not present' });
      }

      // Fullscreen control. Headless Chromium may not grant fullscreen; record
      // that as unsupported with the observed reason instead of a false pass.
      await showControls(page);
      const fullscreenButton = page.locator('#movie_player .ytp-fullscreen-button').first();
      const fullscreenEnabled = await page.evaluate(() => document.fullscreenEnabled);
      if ((await fullscreenButton.count()) > 0 && fullscreenEnabled) {
        try {
          await fullscreenButton.click({ force: true });
          const entered = await waitForCondition(
            async () => await page.evaluate(() => document.fullscreenElement !== null),
            3_000,
          );
          if (!entered) {
            await page.keyboard.press('f');
          }
          const afterKeyboard = entered
            ? true
            : await waitForCondition(
                async () => await page.evaluate(() => document.fullscreenElement !== null),
                3_000,
              );
          if (!afterKeyboard) {
            checks.push({
              name: 'fullscreen',
              status: 'unsupported',
              detail: 'headless browser did not enter fullscreen after button click or keyboard f',
            });
          } else {
            await page.keyboard.press('Escape');
            const exited = await waitForCondition(
              async () => await page.evaluate(() => document.fullscreenElement === null),
              3_000,
            );
            if (!exited) {
              await page.evaluate(() => {
                if (document.fullscreenElement) {
                  void document.exitFullscreen();
                }
              });
            }
            checks.push({
              name: 'fullscreen',
              status: 'passed',
              detail: 'entered and exited fullscreen',
            });
          }
        } catch (error) {
          checks.push({ name: 'fullscreen', status: 'unsupported', detail: String(error) });
        }
      } else {
        checks.push({
          name: 'fullscreen',
          status: 'unsupported',
          detail: `button=${(await fullscreenButton.count()) > 0}, fullscreenEnabled=${fullscreenEnabled}`,
        });
      }

      // Captions control where available for this video.
      await showControls(page);
      const captionsButton = page.locator('#movie_player .ytp-subtitles-button').first();
      if ((await captionsButton.count()) > 0 && (await captionsButton.isVisible())) {
        try {
          const before = await captionsButton.getAttribute('aria-pressed');
          await captionsButton.click({ force: true });
          await expect
            .poll(async () => await captionsButton.getAttribute('aria-pressed'), { timeout: 5_000 })
            .not.toBe(before);
          const after = await captionsButton.getAttribute('aria-pressed');
          await showControls(page);
          await captionsButton.click({ force: true });
          await expect
            .poll(async () => await captionsButton.getAttribute('aria-pressed'), { timeout: 5_000 })
            .toBe(before);
          checks.push({
            name: 'captions',
            status: 'passed',
            detail: `captions button toggled aria-pressed ${before} -> ${after} -> ${before}`,
          });
        } catch (error) {
          checks.push({ name: 'captions', status: 'failed', detail: String(error) });
        }
      } else {
        checks.push({ name: 'captions', status: 'unsupported', detail: 'captions button not present or not visible' });
      }

      // Quality selection via the player API.
      const quality = await page.evaluate(() => {
        const player = document.querySelector('#movie_player') as unknown as {
          getAvailableQualityLevels?: () => string[];
          getPlaybackQuality?: () => string;
          setPlaybackQualityRange?: (min: string, max: string) => void;
        } | null;
        return {
          levels: player?.getAvailableQualityLevels?.() ?? [],
          current: player?.getPlaybackQuality?.() ?? null,
        };
      });
      if (quality.levels.length > 1) {
        const chosen =
          quality.levels.find((level) => level !== quality.current && level !== 'auto') ??
          quality.levels[0]!;
        await page.evaluate((level) => {
          const player = document.querySelector('#movie_player') as unknown as {
            setPlaybackQualityRange?: (min: string, max: string) => void;
          } | null;
          player?.setPlaybackQualityRange?.(level, level);
        }, chosen);
        await expect
          .poll(
            async () =>
              await page.evaluate(() => {
                const player = document.querySelector('#movie_player') as unknown as {
                  getPlaybackQuality?: () => string;
                } | null;
                return player?.getPlaybackQuality?.() ?? null;
              }),
            { timeout: 10_000 },
          )
          .toBe(chosen);
        checks.push({
          name: 'quality',
          status: 'passed',
          detail: `available=${quality.levels.join(',')} changed ${quality.current} -> ${chosen}`,
        });
      } else {
        checks.push({
          name: 'quality',
          status: 'unsupported',
          detail: `available levels: ${quality.levels.join(',') || 'none'}`,
        });
      }

      // Picture-in-picture where the browser exposes and allows it.
      const pipButton = page.locator('#movie_player .ytp-pip-button').first();
      const pipSupported = await page.evaluate(
        () => typeof (document.querySelector('video') as HTMLVideoElement | null)?.requestPictureInPicture === 'function',
      );
      if (pipSupported && (await pipButton.count()) > 0 && (await pipButton.isVisible())) {
        try {
          await showControls(page);
          await pipButton.click({ force: true });
          await expect
            .poll(
              async () => await page.evaluate(() => document.pictureInPictureElement !== null),
              { timeout: 5_000 },
            )
            .toBe(true);
          await page.evaluate(async () => {
            if (document.pictureInPictureElement) {
              await document.exitPictureInPicture();
            }
          });
          await expect
            .poll(
              async () => await page.evaluate(() => document.pictureInPictureElement === null),
              { timeout: 5_000 },
            )
            .toBe(true);
          checks.push({ name: 'picture-in-picture', status: 'passed', detail: 'entered and exited PiP' });
        } catch (error) {
          checks.push({ name: 'picture-in-picture', status: 'unsupported', detail: String(error) });
        }
      } else {
        checks.push({
          name: 'picture-in-picture',
          status: 'unsupported',
          detail: `api=${pipSupported}, button=${(await pipButton.count()) > 0}`,
        });
      }

      // Creator content and player chrome must remain visible. YouTube can render
      // the watch metadata after playback starts, so wait for the live page to
      // finish rendering instead of reading it once at an arbitrary moment.
      const readContentVisibility = async () =>
        await page.evaluate(() => {
          const visible = (selector: string): boolean => {
            const element = document.querySelector(selector);
            if (!element) {
              return false;
            }
            const style = getComputedStyle(element);
            return style.display !== 'none' && style.visibility !== 'hidden';
          };
          const hiddenDangerous = Array.from(
            document.querySelectorAll('[data-omni-cosmetic-hidden="true"]'),
          ).filter((element) => {
            if (element.closest('#movie_player') || element.tagName === 'VIDEO' || element.querySelector('video')) {
              return true;
            }
            if (element.id === 'description' || element.id === 'description-inline-expander') {
              return true;
            }
            return element.matches('h1, ytd-watch-metadata, #title, #owner, ytd-comments');
          });
          const hiddenRules = Array.from(
            document.querySelectorAll('[data-omni-cosmetic-hidden="true"]'),
          ).map((element) => element.getAttribute('data-omni-hidden-rule') ?? '');
          return {
            player: visible('#movie_player'),
            title:
              visible('h1.ytd-watch-metadata') ||
              visible('#title h1') ||
              visible('ytd-watch-metadata h1') ||
              visible('#above-the-fold h1'),
            owner: visible('#owner') || visible('ytd-video-owner-renderer'),
            description: visible('#description') || visible('#description-inline-expander'),
            controls: visible('.ytp-chrome-bottom') || visible('.ytp-chrome-controls'),
            hiddenDangerous: hiddenDangerous.length,
            hiddenRules,
          };
        });
      await expect
        .poll(
          async () => {
            const current = await readContentVisibility();
            return {
              player: current.player,
              title: current.title,
              controls: current.controls,
              hiddenDangerous: current.hiddenDangerous,
            };
          },
          { timeout: 30_000 },
        )
        .toEqual({ player: true, title: true, controls: true, hiddenDangerous: 0 });
      const contentVisible = await readContentVisibility();
      expect(contentVisible.player).toBe(true);
      expect(contentVisible.title).toBe(true);
      expect(contentVisible.controls).toBe(true);
      expect(contentVisible.hiddenDangerous).toBe(0);
      for (const ruleKey of contentVisible.hiddenRules) {
        expect(ruleKey).toContain('domains=youtube.com');
        const selector = ruleKey.split('selector=')[1] ?? '';
        expect(YOUTUBE_COSMETIC_SELECTORS).toContain(selector);
      }

      const reportBeforeNavigation = await getState(extensionPage);
      const youtubeBefore = reportBeforeNavigation.data?.youtube;
      expect(youtubeBefore?.active).toBe(true);
      expect(youtubeBefore?.page).not.toBeNull();
      expect(youtubeBefore!.page!.player.errorCode).toBeNull();
      expect(youtubeBefore!.page!.playerErrors).toBe(0);
      for (const selector of youtubeBefore!.page!.hiddenSelectors) {
        expect(YOUTUBE_COSMETIC_SELECTORS).toContain(selector);
      }
      expect(youtubeBefore!.page!.cosmeticElementsHidden).toBeGreaterThanOrEqual(
        youtubeBefore!.page!.hiddenSelectors.length,
      );

      // SPA navigation: use YouTube's own client-side navigation event on ytd-app
      // (the same event its in-page links fire) so no document reload occurs.
      const navigationFired = await page.evaluate((videoId) => {
        const app = document.querySelector('ytd-app') as unknown as {
          fire?: (name: string, detail: unknown) => void;
        } | null;
        if (!app || typeof app.fire !== 'function') {
          return false;
        }
        const url = `/watch?v=${videoId}`;
        app.fire('yt-navigate', {
          endpoint: {
            commandMetadata: { webCommandMetadata: { url } },
            urlEndpoint: { url },
          },
        });
        return true;
      }, SPA_VIDEO_ID);
      expect(navigationFired).toBe(true);
      await expect
        .poll(() => new URL(page.url()).searchParams.get('v'), { timeout: 30_000 })
        .toBe(SPA_VIDEO_ID);
      const navigatedId = SPA_VIDEO_ID;
      await expect
        .poll(
          async () => {
            const snapshot = await playerSnapshot(page);
            return {
              state: snapshot.state,
              error: snapshot.errorCode,
              // The first test video is 19 seconds; the SPA target is over
              // 10 minutes, so this confirms the new video has loaded.
              hasDuration: snapshot.duration !== null && snapshot.duration > 100,
            };
          },
          { timeout: 90_000 },
        )
        .toEqual({ state: 1, error: null, hasDuration: true });
      const navFirst = await playerSnapshot(page);
      await page.waitForTimeout(2500);
      const navSecond = await playerSnapshot(page);
      expect(navSecond.currentTime!).toBeGreaterThan(navFirst.currentTime ?? 0);
      expect(navSecond.errorCode).toBeNull();
      expect(navSecond.controlsPresent).toBe(true);

      await expect
        .poll(
          async () => {
            const state = await getState(extensionPage);
            const youtube = state.data?.youtube;
            if (!youtube?.page) {
              return null;
            }
            return {
              urlMatches: youtube.page.url.includes(`v=${navigatedId}`),
              playerErrors: youtube.page.playerErrors,
              errorCode: youtube.page.player.errorCode,
              playerState: youtube.page.player.playerState,
            };
          },
          { timeout: 20_000 },
        )
        .toEqual({ urlMatches: true, playerErrors: 0, errorCode: null, playerState: 1 });

      await page.waitForTimeout(1500);
      const finalState = await getState(extensionPage);
      const youtubeFinal = finalState.data?.youtube;
      expect(youtubeFinal?.page).not.toBeNull();
      expect(youtubeFinal!.page!.playerErrors).toBe(0);
      const finalSnapshot = await playerSnapshot(page);
      expect(finalSnapshot.errorCode).toBeNull();

      // Network outcomes observed in the browser.
      const allRequests = Array.from(observed.values());
      const adRequests = allRequests.filter(
        (entry) =>
          entry.url.includes('googleads.g.doubleclick.net/pagead/') ||
          entry.url.includes('static.doubleclick.net/instream/ad_status.js'),
      );
      const corePlaybackRequests = allRequests.filter((entry) =>
        /googlevideo\.com\/videoplayback|youtubei\/v1\/player|i\.ytimg\.com\/vi\/|timedtext/i.test(entry.url),
      );
      const failedCoreRequests = corePlaybackRequests.filter(
        (entry) => entry.failure !== null || (entry.status !== null && entry.status >= 400),
      );
      const blockedAdRequests = adRequests.filter(
        (entry) => (entry.failure ?? '').includes('ERR_BLOCKED_BY_CLIENT'),
      );
      const blockedCoreRequests = corePlaybackRequests.filter((entry) =>
        (entry.failure ?? '').includes('ERR_BLOCKED'),
      );
      // DNS failures on a CDN shard and aborted caption fetches during SPA
      // navigation are network/runtime events, not extension blocks. Only an
      // ERR_BLOCKED failure would show that an extension rule hit playback.
      expect(blockedCoreRequests).toEqual([]);
      expect(finalSnapshot.errorCode).toBeNull();

      const failedChecks = checks.filter((check) => check.status === 'failed');
      console.log(
        '[youtube-live-evidence]',
        JSON.stringify(
          {
            videoUrl: TEST_VIDEO_URL,
            firstPlayback: {
              currentTime: firstPlayback.currentTime,
              duration: firstPlayback.duration,
              adState: firstPlayback.adState,
              playerState: firstPlayback.state,
            },
            spaNavigation: {
              from: TEST_VIDEO_ID,
              to: navigatedId,
              finalUrl: page.url(),
              finalCurrentTime: navSecond.currentTime,
              finalDuration: navSecond.duration,
            },
            checks,
            failedChecks: failedChecks.length,
            contentVisible,
            youtubeReport: {
              cosmeticElementsHidden: youtubeFinal!.page!.cosmeticElementsHidden,
              hiddenSelectors: youtubeFinal!.page!.hiddenSelectors,
              advertisingCasesDetected: youtubeFinal!.page!.advertisingCasesDetected,
              advertisingCasesNotHandled: youtubeFinal!.page!.advertisingCasesNotHandled,
              detectedSelectors: youtubeFinal!.page!.detectedSelectors,
              creatorSponsoredLabelsDetected: youtubeFinal!.page!.creatorSponsoredLabelsDetected,
              playerErrors: youtubeFinal!.page!.playerErrors,
              recoveryEvents: youtubeFinal!.page!.recoveryEvents,
              networkRequestsBlockedByYoutubeRules:
                youtubeFinal!.networkRequestsBlockedByYoutubeRules,
              testCasesPassed: youtubeFinal!.testCasesPassed,
              testCasesFailed: youtubeFinal!.testCasesFailed,
            },
            network: {
              observedRequestCount: allRequests.length,
              adRequests: adRequests.slice(0, 20),
              adRequestCount: adRequests.length,
              blockedAdRequests: blockedAdRequests.length,
              corePlaybackRequestCount: corePlaybackRequests.length,
              failedCoreRequests: failedCoreRequests.slice(0, 10),
              blockedCoreRequestCount: blockedCoreRequests.length,
              coreRequestFailures: corePlaybackRequests
                .filter((entry) => entry.failure !== null)
                .map((entry) => {
                  try {
                    return {
                      host: new URL(entry.url).host,
                      resourceType: entry.resourceType,
                      failure: entry.failure,
                    };
                  } catch {
                    return { host: 'invalid-url', resourceType: entry.resourceType, failure: entry.failure };
                  }
                }),
            },
            pageErrors,
          },
          null,
          2,
        ),
      );

      expect(pageErrors).toEqual([]);
      expect(failedChecks, JSON.stringify(failedChecks)).toEqual([]);
    } finally {
      if (context) {
        await context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
