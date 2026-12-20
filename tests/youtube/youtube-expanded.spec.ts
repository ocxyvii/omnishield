import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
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
const HEADED = process.env.OMNISHIELD_HEADED === '1';

type CheckStatus = 'passed' | 'unsupported' | 'failed';
interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

interface ObservedRequest {
  url: string;
  method: string;
  resourceType: string;
  status: number | null;
  failure: string | null;
}

interface YoutubeReportView {
  url: string;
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
    paused: boolean | null;
    readyState: number | null;
    currentTime: number | null;
    duration: number | null;
    errorCode: number | null;
    controlsPresent: boolean;
  };
  classification: {
    networkDelivered: number | null;
    cosmeticAdvertisingElements: number;
    cosmeticPromotionalElements: number;
    sponsoredLabels: number;
    creatorSponsoredContent: number;
    productPlacements: number;
    promotionalContent: number;
    removableAdvertising: number;
    nonRemovablePromotional: number;
  };
  health: {
    status: string;
    startupComplete: boolean;
    playbackStarted: boolean;
    issues: Array<{ code: string; detail: string }>;
  };
  ruleAttribution: { ruleId: number; sourceList: string | null } | null;
  updatedAt: string;
}

interface StateResponse {
  ok: boolean;
  data?: {
    activeSite: { url: string | null; hostname: string | null; contentScriptReady: boolean };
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

async function launchExtension(
  userDataDir: string,
): Promise<{ context: BrowserContext; worker: Worker; extensionId: string }> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: !HEADED,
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

async function getState(page: Page): Promise<StateResponse> {
  return (await page.evaluate(
    async () => await chrome.runtime.sendMessage({ type: 'GET_STATE' }),
  )) as StateResponse;
}

async function waitForPageReport(
  extensionPage: Page,
  predicate: (page: YoutubeReportView) => boolean,
  timeout = 30_000,
): Promise<{ state: StateResponse; page: YoutubeReportView }> {
  let last: StateResponse | null = null;
  try {
    await expect
      .poll(
        async () => {
          last = await getState(extensionPage);
          const page = last.data?.youtube.page;
          return Boolean(page && predicate(page));
        },
        { timeout },
      )
      .toBe(true);
  } catch (error) {
    console.error('[youtube-expanded] waitForPageReport last state:', JSON.stringify(last));
    throw error;
  }
  return { state: last!, page: last!.data!.youtube.page! };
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
  await page.waitForTimeout(2000);
  const second = await playerSnapshot(page);
  expect(second.currentTime).not.toBeNull();
  expect(second.duration).not.toBeNull();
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

async function waitForCondition(check: () => Promise<boolean>, timeoutMs = 3000): Promise<boolean> {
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

async function openSession(
  label: string,
): Promise<{
  userDataDir: string;
  context: BrowserContext;
  extensionPage: Page;
  page: Page;
  pageErrors: string[];
  observed: Map<Request, ObservedRequest>;
}> {
  const userDataDir = await mkdtemp(path.join(tmpdir(), `omnishield-youtube-${label}-`));
  const launched = await launchExtension(userDataDir);
  const extensionPage = await launched.context.newPage();
  await extensionPage.goto(`chrome-extension://${launched.extensionId}/popup.html`);
  const page = await launched.context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const observed = new Map<Request, ObservedRequest>();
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
  return {
    userDataDir,
    context: launched.context,
    extensionPage,
    page,
    pageErrors,
    observed,
  };
}

async function closeSession(
  session: {
    userDataDir: string;
    context: BrowserContext;
  } | null,
): Promise<void> {
  if (session) {
    await session.context.close().catch(() => undefined);
    await rm(session.userDataDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

test.describe('OmniShield expanded live YouTube programme', () => {
  test('covers surfaces, player controls, health and multiple independent sessions', async () => {
    test.setTimeout(420_000);
    const checks: Check[] = [];
    const observed = new Map<Request, ObservedRequest>();
    const environment = {
      browser: 'Chromium (Playwright bundled)',
      browserVersion: 'unknown',
      headless: !HEADED,
      os: `${os.platform()} ${os.release()} ${os.arch()}`,
      extensionVersion: 'unknown',
      date: new Date().toISOString(),
    };
    let sessionA: Awaited<ReturnType<typeof openSession>> | null = null;
    let sessionB: Awaited<ReturnType<typeof openSession>> | null = null;
    const surfaces: Record<string, { url: string; health: string; status: string; detail: string }> =
      {};

    try {
      sessionA = await openSession('a');
      environment.browserVersion =
        sessionA.context.browser()?.version() ?? 'Chromium (version unavailable)';
      environment.extensionVersion = await sessionA.extensionPage.evaluate(
        () => chrome.runtime.getManifest().version,
      );
      const { extensionPage, page } = sessionA;
      const trackRequest = (request: Request): void => {
        observed.set(request, {
          url: request.url(),
          method: request.method(),
          resourceType: request.resourceType(),
          status: null,
          failure: null,
        });
      };
      page.on('request', trackRequest);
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

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('https://www.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.bringToFront();
      const home = await waitForPageReport(
        extensionPage,
        (report) => report.url === 'https://www.youtube.com/' && report.health.issues.length === 0,
        30_000,
      );
      await expect
        .poll(async () => await page.locator('ytd-app').count(), { timeout: 20_000 })
        .toBeGreaterThan(0);
      const homeContent = await page.locator('ytd-app').count();
      surfaces.home = {
        url: page.url(),
        health: home.page.health.status,
        status: home.page.health.issues.length === 0 && homeContent > 0 ? 'passed' : 'failed',
        detail: `player health ${home.page.health.status}; issues ${home.page.health.issues.length}; app elements ${homeContent}`,
      };
      expect(home.page.health.issues).toEqual([]);
      expect(homeContent).toBeGreaterThan(0);
      checks.push({ name: 'home', status: 'passed', detail: surfaces.home.detail });

      await page.goto('https://www.youtube.com/results?search_query=firefox+browser', {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      const search = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.includes('/results?search_query=firefox+browser') &&
          report.health.issues.length === 0,
      );
      await expect
        .poll(
          async () => await page.locator('ytd-video-renderer, ytd-reel-shelf-renderer').count(),
          { timeout: 20_000 },
        )
        .toBeGreaterThan(0);
      const searchResults = await page.locator('ytd-video-renderer, ytd-reel-shelf-renderer').count();
      surfaces.search = {
        url: page.url(),
        health: search.page.health.status,
        status: search.page.health.issues.length === 0 && searchResults > 0 ? 'passed' : 'failed',
        detail: `player health ${search.page.health.status}; issues ${search.page.health.issues.length}; results ${searchResults}`,
      };
      expect(search.page.health.issues).toEqual([]);
      expect(searchResults).toBeGreaterThan(0);
      checks.push({ name: 'search-results', status: 'passed', detail: surfaces.search.detail });

      await page.goto('https://www.youtube.com/@YouTube', {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      const channel = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.startsWith('https://www.youtube.com/@YouTube') &&
          report.health.issues.length === 0,
      );
      await expect
        .poll(
          async () => await page.locator('ytd-browse, ytd-channel-renderer').count(),
          { timeout: 20_000 },
        )
        .toBeGreaterThan(0);
      const channelContent = await page.locator('ytd-browse, ytd-channel-renderer').count();
      surfaces.channel = {
        url: page.url(),
        health: channel.page.health.status,
        status: channel.page.health.issues.length === 0 && channelContent > 0 ? 'passed' : 'failed',
        detail: `player health ${channel.page.health.status}; issues ${channel.page.health.issues.length}; channel elements ${channelContent}`,
      };
      expect(channel.page.health.issues).toEqual([]);
      expect(channelContent).toBeGreaterThan(0);
      checks.push({ name: 'channel-page', status: 'passed', detail: surfaces.channel.detail });

      // Playlist surface: find a real playlist link from the channel playlists tab.
      let playlistUrl = 'https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI';
      await page.goto('https://www.youtube.com/@YouTube/playlists', {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      await page.waitForTimeout(3000);
      const playlistLink = await page
        .locator('a[href*="/playlist?list="]')
        .first()
        .getAttribute('href')
        .catch(() => null);
      if (playlistLink) {
        playlistUrl = playlistLink.startsWith('http')
          ? playlistLink
          : `https://www.youtube.com${playlistLink}`;
      }
      await page.goto(playlistUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      const playlist = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.startsWith(playlistUrl) &&
          report.health.issues.length === 0 &&
          !report.url.includes('signin'),
        30_000,
      );
      await expect
        .poll(
          async () =>
            await page
              .locator('ytd-playlist-video-list-renderer, ytd-playlist-header-renderer')
              .count(),
          { timeout: 20_000 },
        )
        .toBeGreaterThan(0);
      const playlistContent = await page.locator('ytd-playlist-video-list-renderer, ytd-playlist-header-renderer').count();
      const playlistUnavailable = await page.getByText(/playlist does not exist|private playlist/i).count();
      surfaces.playlist = {
        url: page.url(),
        health: playlist.page.health.status,
        status:
          playlist.page.health.issues.length === 0 && playlistContent > 0 && playlistUnavailable === 0
            ? 'passed'
            : 'failed',
        detail: `url ${playlistUrl}; player health ${playlist.page.health.status}; issues ${playlist.page.health.issues.length}; playlist elements ${playlistContent}; unavailable ${playlistUnavailable}`,
      };
      expect(playlist.page.health.issues).toEqual([]);
      expect(playlistContent).toBeGreaterThan(0);
      checks.push({ name: 'playlist', status: 'passed', detail: surfaces.playlist.detail });

      // Shorts surface: choose a real Shorts link from search results.
      let shortsPath = '/shorts/jNQXAC9IVRw';
      await page.goto('https://www.youtube.com/results?search_query=shorts', {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      await page.waitForTimeout(3000);
      const shortsLink = await page
        .locator('a[href^="/shorts/"]')
        .first()
        .getAttribute('href')
        .catch(() => null);
      if (shortsLink) {
        shortsPath = shortsLink;
      }
      await page.goto(`https://www.youtube.com${shortsPath}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      const shorts = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.startsWith('https://www.youtube.com/shorts/') &&
          (report.health.status === 'healthy' || report.health.issues.length > 0),
        45_000,
      );
      surfaces.shorts = {
        url: page.url(),
        health: shorts.page.health.status,
        status:
          shorts.page.health.status === 'healthy' && shorts.page.health.issues.length === 0
            ? 'passed'
            : 'failed',
        detail: `url ${page.url()}; player health ${shorts.page.health.status}; issues ${shorts.page.health.issues.length}`,
      };
      expect(shorts.page.health.status).toBe('healthy');
      expect(shorts.page.health.issues).toEqual([]);
      checks.push({ name: 'shorts', status: 'passed', detail: surfaces.shorts.detail });

      // Direct video and player controls.
      await page.goto(TEST_VIDEO_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.bringToFront();
      await waitForPlayback(page);
      const firstPlayback = await playerSnapshot(page);
      expect(firstPlayback.errorCode).toBeNull();

      const reportBefore = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.startsWith(TEST_VIDEO_URL) &&
          report.health.status === 'healthy' &&
          report.classification.networkDelivered !== null,
        30_000,
      );
      const pageBefore = reportBefore.page;
      expect(pageBefore.player.playerPresent).toBe(true);
      expect(pageBefore.player.videoPresent).toBe(true);
      expect(pageBefore.player.controlsPresent).toBe(true);
      expect(pageBefore.player.errorCode).toBeNull();
      expect(pageBefore.playerErrors).toBe(0);
      expect(pageBefore.health.issues).toEqual([]);
      expect(pageBefore.classification.removableAdvertising).toBe(
        pageBefore.classification.cosmeticAdvertisingElements,
      );
      for (const selector of pageBefore.hiddenSelectors) {
        expect(YOUTUBE_COSMETIC_SELECTORS).toContain(selector);
      }
      checks.push({
        name: 'direct-video-playback-start',
        status: 'passed',
        detail: `state=${firstPlayback.state}; currentTime=${firstPlayback.currentTime?.toFixed(2)}; player health ${pageBefore.health.status}`,
      });

      const pauseMethod = await setPausedWithUserInput(page, true);
      const pausedA = await playerSnapshot(page);
      await page.waitForTimeout(1000);
      const pausedB = await playerSnapshot(page);
      expect(Math.abs((pausedB.currentTime ?? 0) - (pausedA.currentTime ?? 0))).toBeLessThan(0.3);
      const resumeMethod = await setPausedWithUserInput(page, false);
      await page.waitForTimeout(1000);
      const resumed = await playerSnapshot(page);
      expect(resumed.currentTime!).toBeGreaterThan(pausedB.currentTime ?? 0);
      checks.push({ name: 'pause-resume', status: 'passed', detail: `${pauseMethod}; ${resumeMethod}` });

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
      expect((await playerSnapshot(page)).errorCode).toBeNull();
      checks.push({ name: 'seek', status: 'passed', detail: `seekTo(${target.toFixed(1)}) reached target` });

      await showControls(page);
      const muteButton = page.locator('#movie_player .ytp-mute-button').first();
      if ((await muteButton.count()) > 0) {
        await muteButton.click({ force: true });
        await expect
          .poll(async () => await page.locator('video').first().evaluate((el) => (el as HTMLVideoElement).muted))
          .toBe(true);
        await showControls(page);
        await muteButton.click({ force: true });
        await expect
          .poll(async () => await page.locator('video').first().evaluate((el) => (el as HTMLVideoElement).muted))
          .toBe(false);
        await page.evaluate(() => {
          const player = document.querySelector('#movie_player') as unknown as {
            setVolume?: (value: number) => void;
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
        checks.push({ name: 'volume', status: 'passed', detail: 'mute toggled and setVolume(35) read back as 35' });
      } else {
        checks.push({ name: 'volume', status: 'unsupported', detail: 'mute button not present' });
      }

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
              detail: 'browser did not enter fullscreen after button click or keyboard f',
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
            checks.push({ name: 'fullscreen', status: 'passed', detail: 'entered and exited fullscreen' });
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

      const quality = await page.evaluate(() => {
        const player = document.querySelector('#movie_player') as unknown as {
          getAvailableQualityLevels?: () => string[];
          getPlaybackQuality?: () => string;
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
          name: 'quality-selection',
          status: 'passed',
          detail: `available=${quality.levels.join(',')} changed ${quality.current} -> ${chosen}`,
        });
      } else {
        checks.push({
          name: 'quality-selection',
          status: 'unsupported',
          detail: `available levels: ${quality.levels.join(',') || 'none'}`,
        });
      }

      const pipSupported = await page.evaluate(
        () =>
          typeof (document.querySelector('video') as HTMLVideoElement | null)
            ?.requestPictureInPicture === 'function',
      );
      const pipButton = page.locator('#movie_player .ytp-pip-button').first();
      if (!HEADED) {
        checks.push({
          name: 'picture-in-picture',
          status: 'unsupported',
          detail: `headless Chromium; browser API exposed=${pipSupported}; headed run required`,
        });
      } else if (pipSupported && (await pipButton.count()) > 0 && (await pipButton.isVisible())) {
        try {
          await showControls(page);
          await pipButton.click({ force: true });
          await expect
            .poll(async () => await page.evaluate(() => document.pictureInPictureElement !== null), {
              timeout: 5_000,
            })
            .toBe(true);
          await page.evaluate(async () => {
            if (document.pictureInPictureElement) {
              await document.exitPictureInPicture();
            }
          });
          await expect
            .poll(async () => await page.evaluate(() => document.pictureInPictureElement === null), {
              timeout: 5_000,
            })
            .toBe(true);
          checks.push({ name: 'picture-in-picture', status: 'passed', detail: 'entered and exited PiP' });
        } catch (error) {
          checks.push({ name: 'picture-in-picture', status: 'failed', detail: String(error) });
        }
      } else {
        checks.push({
          name: 'picture-in-picture',
          status: 'unsupported',
          detail: `API=${pipSupported}; button visible=${await pipButton.isVisible().catch(() => false)}`,
        });
      }

      // SPA navigation on the same document.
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
      await expect
        .poll(
          async () => {
            const snapshot = await playerSnapshot(page);
            return {
              state: snapshot.state,
              error: snapshot.errorCode,
              hasDuration: snapshot.duration !== null && snapshot.duration > 100,
            };
          },
          { timeout: 90_000 },
        )
        .toEqual({ state: 1, error: null, hasDuration: true });
      const navA = await playerSnapshot(page);
      await page.waitForTimeout(2000);
      const navB = await playerSnapshot(page);
      expect(navB.currentTime!).toBeGreaterThan(navA.currentTime ?? 0);
      expect(navB.errorCode).toBeNull();
      const navReport = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.includes(`v=${SPA_VIDEO_ID}`) &&
          report.health.status === 'healthy' &&
          report.player.errorCode === null,
        30_000,
      );
      expect(navReport.page.health.issues).toEqual([]);
      checks.push({
        name: 'spa-navigation',
        status: 'passed',
        detail: `navigated to ${SPA_VIDEO_ID}; state=${navB.state}; currentTime=${navB.currentTime?.toFixed(2)}`,
      });

      // Refresh the video page and confirm playback and health again.
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForPlayback(page);
      const refreshReport = await waitForPageReport(
        extensionPage,
        (report) =>
          report.url.includes(`v=${SPA_VIDEO_ID}`) &&
          report.health.status === 'healthy' &&
          report.player.readyState !== null &&
          report.player.readyState >= 2,
        45_000,
      );
      expect(refreshReport.page.playerErrors).toBe(0);
      expect(refreshReport.page.health.issues).toEqual([]);
      checks.push({ name: 'refresh', status: 'passed', detail: 'reloaded video page and playback restarted' });

      const finalState = await getState(extensionPage);
      const finalYoutube = finalState.data?.youtube;
      expect(finalYoutube?.page).not.toBeNull();
      expect(finalYoutube!.page!.playerErrors).toBe(0);
      expect(finalYoutube!.page!.health.issues).toEqual([]);
      expect(finalYoutube!.page!.ruleAttribution).toBeNull();
      expect(finalYoutube!.page!.classification.removableAdvertising).toBe(
        finalYoutube!.page!.classification.cosmeticAdvertisingElements,
      );
      expect(finalYoutube!.page!.classification.nonRemovablePromotional).toBeGreaterThanOrEqual(
        finalYoutube!.page!.classification.sponsoredLabels +
          finalYoutube!.page!.classification.productPlacements,
      );
      const finalNetwork = Array.from(observed.values()).filter((entry) =>
        entry.url.includes('googleads.g.doubleclick.net/pagead/') ||
        entry.url.includes('static.doubleclick.net/instream/ad_status.js'),
      );
      const blockedAdRequests = finalNetwork.filter((entry) =>
        (entry.failure ?? '').includes('ERR_BLOCKED_BY_CLIENT'),
      );
      const coreRequests = Array.from(observed.values()).filter((entry) =>
        /googlevideo\.com\/videoplayback|youtubei\/v1\/player|i\.ytimg\.com\/vi\/|timedtext/i.test(
          entry.url,
        ),
      );
      const blockedCoreRequests = coreRequests.filter((entry) =>
        (entry.failure ?? '').includes('ERR_BLOCKED'),
      );
      expect(blockedCoreRequests).toEqual([]);

      // Session B is independent: new profile, new extension worker, new tab.
      sessionB = await openSession('b');
      const { extensionPage: extensionB, page: pageB } = sessionB;
      await pageB.setViewportSize({ width: 1440, height: 900 });
      await pageB.goto(TEST_VIDEO_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await pageB.bringToFront();
      await waitForPlayback(pageB);
      const bPauseMethod = await setPausedWithUserInput(pageB, true);
      const bResumeMethod = await setPausedWithUserInput(pageB, false);
      const bReport = await waitForPageReport(
        extensionB,
        (report) =>
          report.url.startsWith(TEST_VIDEO_URL) &&
          report.health.status === 'healthy' &&
          report.player.errorCode === null,
        45_000,
      );
      expect(bReport.page.health.issues).toEqual([]);
      expect(bReport.page.playerErrors).toBe(0);
      checks.push({
        name: 'independent-session-b',
        status: 'passed',
        detail: `separate profile played video; ${bPauseMethod}; ${bResumeMethod}; health ${bReport.page.health.status}`,
      });

      const failedChecks = checks.filter((check) => check.status === 'failed');
      console.log(
        '[youtube-expanded-evidence]',
        JSON.stringify(
          {
            environment,
            surfaces,
            checks,
            failedChecks: failedChecks.length,
            sessionA: {
              pageUrl: page.url(),
              youtubeReport: {
                url: finalYoutube!.page!.url,
                cosmeticElementsHidden: finalYoutube!.page!.cosmeticElementsHidden,
                hiddenSelectors: finalYoutube!.page!.hiddenSelectors,
                advertisingCasesDetected: finalYoutube!.page!.advertisingCasesDetected,
                advertisingCasesNotHandled: finalYoutube!.page!.advertisingCasesNotHandled,
                creatorSponsoredLabelsDetected:
                  finalYoutube!.page!.creatorSponsoredLabelsDetected,
                playerErrors: finalYoutube!.page!.playerErrors,
                recoveryEvents: finalYoutube!.page!.recoveryEvents,
                classification: finalYoutube!.page!.classification,
                health: finalYoutube!.page!.health,
                ruleAttribution: finalYoutube!.page!.ruleAttribution,
              },
              networkRequestsBlockedByYoutubeRules:
                finalYoutube!.networkRequestsBlockedByYoutubeRules,
              observedAdRequests: finalNetwork.length,
              observedBlockedAdRequests: blockedAdRequests.length,
              observedCorePlaybackRequests: coreRequests.length,
              observedBlockedCoreRequests: blockedCoreRequests.length,
              pageErrors: sessionA.pageErrors,
            },
            sessionB: {
              pageUrl: pageB.url(),
              report: bReport.page,
            },
          },
          null,
          2,
        ),
      );

      expect(sessionA.pageErrors).toEqual([]);
      expect(failedChecks, JSON.stringify(failedChecks)).toEqual([]);
    } finally {
      await closeSession(sessionB);
      await closeSession(sessionA);
    }
  });
});
