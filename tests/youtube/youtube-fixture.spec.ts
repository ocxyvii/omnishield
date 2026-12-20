import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { YOUTUBE_COSMETIC_SELECTORS } from '@omnishield/youtube-protection';

const EXTENSION_PATH = path.resolve(process.cwd(), 'apps/extension/.output/chrome-mv3');

interface FixtureServer {
  port: number;
  hits: string[];
  close: () => Promise<void>;
}

const AD_CONTAINERS = `
  <div id="player-ads">fixture ad container</div>
  <div id="masthead-ad">fixture masthead ad</div>
  <ytd-ad-slot-renderer>fixture ad slot</ytd-ad-slot-renderer>
  <ytd-promoted-video-renderer>fixture promoted video</ytd-promoted-video-renderer>
`;

const PLAYER_MARKUP = `
  <div id="movie_player">
    <video class="html5-main-video" muted playsinline></video>
    <div class="ytp-chrome-bottom">
      <button class="ytp-mute-button" aria-label="Mute">Mute</button>
      <button class="ytp-fullscreen-button" aria-label="Fullscreen">Fullscreen</button>
      <button class="ytp-subtitles-button" aria-pressed="false">Captions</button>
      <button class="ytp-pip-button" aria-label="Picture in picture">PiP</button>
    </div>
    <div class="ytp-ad-player-overlay">fixture in-stream ad overlay</div>
  </div>
`;

const PLAYER_SCRIPT = `
  <script>
    (() => {
      const video = document.querySelector('video');
      if (!video) return;
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d');
      let tick = 0;
      setInterval(() => {
        if (!ctx) return;
        ctx.fillStyle = tick++ % 2 === 0 ? '#123456' : '#654321';
        ctx.fillRect(0, 0, 160, 90);
      }, 100);
      try {
        video.srcObject = canvas.captureStream(10);
        void video.play().catch(() => undefined);
      } catch {}
      const player = document.getElementById('movie_player');
      if (player) {
        player.getPlayerState = () => (video.paused ? 2 : 1);
        player.getAdState = () => -1;
        player.seekTo = (seconds) => { try { video.currentTime = seconds; } catch {} };
        player.getVolume = () => 100;
        player.setVolume = () => undefined;
        player.getAvailableQualityLevels = () => ['720p', '480p'];
        player.getPlaybackQuality = () => '720p';
        player.setPlaybackQualityRange = () => undefined;
      }
    })();
  </script>
`;

function pageHtml(options: {
  title: string;
  body: string;
  player?: boolean;
  ads?: boolean;
  adRequests?: boolean;
}): string {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${options.title}</title></head>
<body>
  <ytd-app>
    <nav>
      <a href="/">Home</a>
      <a href="/results?search_query=fixture">Search</a>
      <a href="/watch?v=fixture">Watch</a>
      <a href="/channel/UCfixture">Channel</a>
      <a href="/playlist?list=PLfixture">Playlist</a>
      <a href="/shorts/fixture">Shorts</a>
    </nav>
    <main>${options.body}</main>
    ${options.ads === false ? '' : AD_CONTAINERS}
    ${options.player ? PLAYER_MARKUP : ''}
  </ytd-app>
  ${options.player ? PLAYER_SCRIPT : ''}
  ${
    options.adRequests
      ? `<script src="http://googleads.g.doubleclick.net/pagead/ads.js"></script>
         <script src="http://static.doubleclick.net/instream/ad_status.js"></script>
         <img src="http://googleads.g.doubleclick.net/pagead/pixel.png" alt="">
         <script src="/core-player.js"></script>`
      : ''
  }
</body>
</html>`;
}

async function startFixtureServer(): Promise<FixtureServer> {
  const hits: string[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    hits.push(url.pathname + url.search);
    const send = (status: number, contentType: string, body: string): void => {
      res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store' });
      res.end(body);
    };
    if (url.pathname === '/core-player.js') {
      send(200, 'application/javascript', 'window.__fixtureCorePlayerLoaded = true;');
      return;
    }
    if (url.pathname.startsWith('/pagead/') || url.pathname.startsWith('/instream/')) {
      send(200, 'application/javascript', 'window.__fixtureAdLoaded = true;');
      return;
    }
    if (url.pathname === '/') {
      send(
        200,
        'text/html',
        pageHtml({
          title: 'Fixture YouTube home',
          body: '<h1>Fixture home</h1><ytd-rich-grid-renderer>Home feed</ytd-rich-grid-renderer>',
        }),
      );
      return;
    }
    if (url.pathname === '/results') {
      send(
        200,
        'text/html',
        pageHtml({
          title: 'Fixture YouTube search',
          body: '<h1>Fixture search results</h1><ytd-video-renderer>Result video</ytd-video-renderer>',
        }),
      );
      return;
    }
    if (url.pathname === '/channel/UCfixture') {
      send(
        200,
        'text/html',
        pageHtml({
          title: 'Fixture YouTube channel',
          body: '<h1>Fixture channel</h1><ytd-channel-renderer>Channel content</ytd-channel-renderer>',
        }),
      );
      return;
    }
    if (url.pathname === '/playlist') {
      send(
        200,
        'text/html',
        pageHtml({
          title: 'Fixture YouTube playlist',
          body: '<h1>Fixture playlist</h1><ytd-playlist-video-renderer>Playlist item</ytd-playlist-video-renderer>',
        }),
      );
      return;
    }
    if (url.pathname.startsWith('/shorts/')) {
      send(
        200,
        'text/html',
        pageHtml({
          title: 'Fixture YouTube Shorts',
          body: '<h1>Fixture Shorts</h1><ytd-reel-video-renderer>Short video</ytd-reel-video-renderer>',
          player: true,
        }),
      );
      return;
    }
    if (url.pathname === '/watch') {
      const videoId = url.searchParams.get('v') ?? 'fixture';
      send(
        200,
        'text/html',
        pageHtml({
          title: `Fixture YouTube watch ${videoId}`,
          body: `
            <h1>Fixture video ${videoId}</h1>
            <div id="description">This video includes paid promotion and a product placement for Acme.</div>
            <ytd-watch-metadata><span class="badge">Includes paid promotion</span></ytd-watch-metadata>
            <div id="ordinary-content">Ordinary video description about advertising and promotion in journalism.</div>
          `,
          player: true,
          adRequests: true,
        }),
      );
      return;
    }
    send(404, 'text/plain', 'not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Fixture server did not bind a TCP port.');
  }
  return {
    port: address.port,
    hits,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function launchExtension(
  userDataDir: string,
  port: number,
): Promise<{ context: BrowserContext; worker: Worker; extensionId: string }> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      `--host-resolver-rules=MAP www.youtube.com 127.0.0.1:${port}, MAP googleads.g.doubleclick.net 127.0.0.1:${port}, MAP static.doubleclick.net 127.0.0.1:${port}`,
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

interface YoutubeState {
  ok: boolean;
  data?: {
    activeSite: { url: string | null; hostname: string | null; contentScriptReady: boolean };
    youtube: {
      active: boolean;
      page: {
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
      } | null;
      networkRequestsBlockedByYoutubeRules: number;
    };
  };
}

async function getState(page: Page): Promise<YoutubeState> {
  return (await page.evaluate(async () => await chrome.runtime.sendMessage({ type: 'GET_STATE' }))) as YoutubeState;
}

async function waitForReport(
  extensionPage: Page,
  predicate: (state: YoutubeState) => boolean,
  timeout = 20_000,
): Promise<YoutubeState> {
  let last: YoutubeState | null = null;
  try {
    await expect
      .poll(
        async () => {
          last = await getState(extensionPage);
          return predicate(last);
        },
        { timeout },
      )
      .toBe(true);
  } catch (error) {
    console.error('[youtube-fixture] waitForReport last state:', JSON.stringify(last));
    throw error;
  }
  return last!;
}

test.describe('OmniShield deterministic YouTube fixture', () => {
  test('covers YouTube surfaces, classification, health, SPA navigation and refresh', async () => {
    test.setTimeout(180_000);
    const server = await startFixtureServer();
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-youtube-fixture-'));
    let context: BrowserContext | null = null;
    try {
      const launched = await launchExtension(userDataDir, server.port);
      context = launched.context;
      const extensionPage = await context.newPage();
      await extensionPage.goto(`chrome-extension://${launched.extensionId}/popup.html`);
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      const base = 'http://www.youtube.com';

      // Home, search, channel and playlist pages have no player. The monitor
      // must not report an initialization failure on these pages.
      for (const route of [
        '/',
        '/results?search_query=fixture',
        '/channel/UCfixture',
        '/playlist?list=PLfixture',
      ]) {
        await page.goto(`${base}${route}`, { waitUntil: 'domcontentloaded' });
        const state = await waitForReport(
          extensionPage,
          (current) =>
            current.data?.youtube.active === true &&
            current.data?.youtube.page?.url === `${base}${route}` &&
            current.data.youtube.page.cosmeticElementsHidden > 0,
        );
        const report = state.data!.youtube.page!;
        expect(report.health.issues).toEqual([]);
        expect(report.health.status).not.toBe('failed');
        expect(report.classification.cosmeticAdvertisingElements).toBeGreaterThanOrEqual(2);
        expect(report.classification.cosmeticPromotionalElements).toBeGreaterThanOrEqual(1);
        for (const selector of report.hiddenSelectors) {
          expect(YOUTUBE_COSMETIC_SELECTORS).toContain(selector);
        }
      }

      // Direct watch page: network ad requests are blocked, cosmetic ads are
      // hidden, and creator/promotional content is classified but not hidden.
      await page.goto(`${base}/watch?v=fixture`, { waitUntil: 'domcontentloaded' });
      const watchState = await waitForReport(
        extensionPage,
        (current) =>
          current.data?.youtube.page?.url === `${base}/watch?v=fixture` &&
          current.data.youtube.page.health.status === 'healthy' &&
          current.data.youtube.page.classification.networkDelivered !== null &&
          current.data.youtube.page.classification.networkDelivered >= 2,
      );
      const watch = watchState.data!.youtube.page!;
      expect(watch.player.playerPresent).toBe(true);
      expect(watch.player.videoPresent).toBe(true);
      expect(watch.player.controlsPresent).toBe(true);
      expect(watch.player.errorCode).toBeNull();
      expect(watch.playerErrors).toBe(0);
      expect(watch.health.playbackStarted).toBe(true);
      expect(watch.health.issues).toEqual([]);
      expect(watch.classification.networkDelivered).toBeGreaterThanOrEqual(2);
      expect(watch.classification.cosmeticAdvertisingElements).toBeGreaterThanOrEqual(2);
      expect(watch.classification.cosmeticPromotionalElements).toBeGreaterThanOrEqual(1);
      expect(watch.classification.sponsoredLabels).toBe(1);
      expect(watch.classification.creatorSponsoredContent).toBe(1);
      expect(watch.classification.productPlacements).toBe(1);
      expect(watch.classification.promotionalContent).toBeGreaterThanOrEqual(1);
      expect(watch.classification.removableAdvertising).toBe(
        watch.classification.cosmeticAdvertisingElements,
      );
      expect(watch.classification.nonRemovablePromotional).toBeGreaterThanOrEqual(3);
      expect(watch.advertisingCasesDetected).toBeGreaterThanOrEqual(3);
      expect(watch.advertisingCasesNotHandled).toBeGreaterThanOrEqual(1);
      expect(watch.creatorSponsoredLabelsDetected).toBe(1);
      expect(watch.cosmeticElementsHidden).toBeGreaterThanOrEqual(3);
      expect(watch.hiddenSelectors).not.toContain('#description');
      expect(watch.hiddenSelectors).not.toContain('#movie_player');
      for (const selector of watch.hiddenSelectors) {
        expect(YOUTUBE_COSMETIC_SELECTORS).toContain(selector);
      }
      expect(await page.locator('#description').isVisible()).toBe(true);
      expect(await page.locator('#ordinary-content').isVisible()).toBe(true);
      expect(await page.locator('#movie_player').isVisible()).toBe(true);
      expect(server.hits.some((hit) => hit.startsWith('/pagead/'))).toBe(false);
      expect(server.hits.some((hit) => hit.startsWith('/instream/'))).toBe(false);
      expect(server.hits).toContain('/core-player.js');

      // Shorts page uses the same player health path.
      await page.goto(`${base}/shorts/fixture`, { waitUntil: 'domcontentloaded' });
      const shortsState = await waitForReport(
        extensionPage,
        (current) =>
          current.data?.youtube.page?.url === `${base}/shorts/fixture` &&
          current.data.youtube.page.health.status === 'healthy',
      );
      expect(shortsState.data!.youtube.page!.health.issues).toEqual([]);
      expect(shortsState.data!.youtube.page!.player.videoPresent).toBe(true);

      // SPA navigation: pushState to a new watch URL without a document load.
      await page.goto(`${base}/watch?v=fixture`, { waitUntil: 'domcontentloaded' });
      await waitForReport(
        extensionPage,
        (current) =>
          current.data?.youtube.page?.url === `${base}/watch?v=fixture` &&
          current.data.youtube.page.health.status === 'healthy',
      );
      await page.evaluate(() => {
        history.pushState({}, '', '/watch?v=fixture2');
        const heading = document.querySelector('h1');
        if (heading) heading.textContent = 'Fixture video fixture2';
      });
      const spaState = await waitForReport(
        extensionPage,
        (current) =>
          current.data?.youtube.page?.url === `${base}/watch?v=fixture2` &&
          current.data.youtube.page.health.status === 'healthy',
        25_000,
      );
      expect(spaState.data!.youtube.page!.health.issues).toEqual([]);
      expect(spaState.data!.youtube.page!.player.errorCode).toBeNull();

      // Refresh keeps the report and player health intact.
      await page.reload({ waitUntil: 'domcontentloaded' });
      const refreshState = await waitForReport(
        extensionPage,
        (current) =>
          current.data?.youtube.page?.url === `${base}/watch?v=fixture2` &&
          current.data.youtube.page.health.status === 'healthy',
      );
      expect(refreshState.data!.youtube.page!.playerErrors).toBe(0);
      expect(refreshState.data!.youtube.page!.health.issues).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      if (context) {
        await context.close().catch(() => undefined);
      }
      await server.close().catch(() => undefined);
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
