import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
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

const EXTENSION_PATH = path.resolve(process.cwd(), 'apps/extension/.output/chrome-mv3');

interface LaunchedExtension {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
}

async function launchExtension(userDataDir: string): Promise<LaunchedExtension> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  let worker = context.serviceWorkers()[0];
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  }
  const extensionId = new URL(worker.url()).host;
  return { context, worker, extensionId };
}

async function openExtensionPage(
  context: BrowserContext,
  extensionId: string,
  pageName: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/${pageName}`);
  return page;
}

async function sendFromPage(page: Page, request: unknown): Promise<unknown> {
  return page.evaluate(async (payload) => await chrome.runtime.sendMessage(payload), request);
}

interface FilterStateResponse {
  ok: boolean;
  data?: {
    filterEngine: {
      stats: {
        activeRulesets: string[];
        staticRuleCount: number;
        dynamicRuleCount: number;
        rulesCompiled: number;
        lastDeploymentStatus: string;
      };
    };
  };
  error?: { code: string; message: string };
}

interface FailedRequest {
  url: string;
  errorText: string;
}

function buildPageHtml(run: string): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>OmniShield blocking test</title></head>
  <body>
    <h1 id="title">OmniShield network blocking test</h1>
    <script src="/ads/banner.js?run=${run}"></script>
    <img id="tracking-pixel" src="/track/pixel.png?run=${run}" alt="">
    <script src="/custom/blocked.js?run=${run}"></script>
    <script src="/analytics/collect.js?run=${run}"></script>
    <script src="/content/ok.js?run=${run}"></script>
    <script>
      window.__analyticsResult = fetch('/analytics/beacon?run=${run}')
        .then(function () { return 'loaded'; })
        .catch(function () { return 'blocked'; });
      window.__badLoaded = 0;
    </script>
  </body>
</html>`;
}

test.describe('OmniShield network blocking in Chrome', () => {
  let server: Server;
  let siteUrl: string;
  const servedPaths: string[] = [];

  test.beforeAll(async () => {
    // 1x1 transparent GIF.
    const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    server = createServer((request, response) => {
      const rawUrl = request.url ?? '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;
      servedPaths.push(rawUrl);

      if (pathname === '/content/ok.js') {
        response.writeHead(200, { 'content-type': 'application/javascript' });
        response.end('window.__controlLoaded = true;');
        return;
      }
      if (pathname === '/ads/banner.js' || pathname === '/custom/blocked.js') {
        response.writeHead(200, { 'content-type': 'application/javascript' });
        response.end('window.__badLoaded = (window.__badLoaded || 0) + 1;');
        return;
      }
      if (pathname === '/analytics/collect.js' || pathname === '/analytics/beacon') {
        response.writeHead(200, { 'content-type': 'application/javascript' });
        response.end('window.__analyticsLoaded = true;');
        return;
      }
      if (pathname === '/track/pixel.png') {
        response.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store' });
        response.end(pixel);
        return;
      }

      const run = parsed.searchParams.get('run') ?? 'first';
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(buildPageHtml(run));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    siteUrl = `http://127.0.0.1:${address.port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  test('blocks static and dynamic rules in the browser, with server request evidence', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-blocking-'));
    let launched: LaunchedExtension | null = null;

    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors: string[] = [];
      popup.on('pageerror', (error) => popupErrors.push(error.message));

      // Wait for the background worker to verify the baseline deployment. The
      // manifest already enables the six bundled static rulesets, so the first
      // comparison is truthfully "unchanged" when they are already installed.
      await expect
        .poll(async () => {
          const response = (await sendFromPage(popup, { type: 'GET_STATE' })) as FilterStateResponse;
          if (!response.ok || !response.data) {
            return null;
          }
          const stats = response.data.filterEngine.stats;
          const ready =
            stats.activeRulesets.join(',') ===
              'advertising,analytics,annoyances,malvertising,social,tracking' &&
            stats.staticRuleCount === 24 &&
            stats.dynamicRuleCount === 0 &&
            stats.rulesCompiled === 24 &&
            ['applied', 'unchanged'].includes(stats.lastDeploymentStatus);
          return ready ? 'ready' : null;
        })
        .toBe('ready');

      // Import a dynamic rule list into the custom category.
      const customList = [
        '[Adblock Plus 2.0]',
        '! Title: Browser Blocking Test List',
        '! Licence: CC0-1.0',
        '/custom/blocked.js$script',
      ].join('\n');
      const importResponse = (await sendFromPage(popup, {
        type: 'IMPORT_SUBSCRIPTION_FILE',
        fileName: 'browser-custom.txt',
        text: customList,
        category: 'custom',
      })) as FilterStateResponse;
      expect(importResponse.ok).toBe(true);
      await expect
        .poll(async () => {
          const response = (await sendFromPage(popup, { type: 'GET_STATE' })) as FilterStateResponse;
          return response.ok && response.data
            ? {
                dynamicRuleCount: response.data.filterEngine.stats.dynamicRuleCount,
                rulesCompiled: response.data.filterEngine.stats.rulesCompiled,
                lastDeploymentStatus: response.data.filterEngine.stats.lastDeploymentStatus,
              }
            : null;
        })
        .toEqual({ dynamicRuleCount: 1, rulesCompiled: 25, lastDeploymentStatus: 'applied' });

      // First load: advertising, tracking, analytics and custom scripts must be blocked.
      const page = await context.newPage();
      const failed: FailedRequest[] = [];
      page.on('requestfailed', (request) => {
        failed.push({
          url: request.url(),
          errorText: request.failure()?.errorText ?? '',
        });
      });

      await page.goto(`${siteUrl}/?run=first`);
      await page.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      const analyticsResult = await page.evaluate(
        () => (window as unknown as Record<string, unknown>).__analyticsResult,
      );
      expect(analyticsResult).toBe('blocked');
      await page.waitForTimeout(400);

      const firstFailed = new Map(failed.map((item) => [item.url, item.errorText]));
      for (const resource of [
        '/ads/banner.js?run=first',
        '/track/pixel.png?run=first',
        '/custom/blocked.js?run=first',
        '/analytics/collect.js?run=first',
        '/analytics/beacon?run=first',
      ]) {
        const url = `${siteUrl}${resource}`;
        expect(firstFailed.get(url), `${resource} should be blocked`).toBe(
          'net::ERR_BLOCKED_BY_CLIENT',
        );
        expect(
          servedPaths.some((served) => served.startsWith(resource.split('?')[0]!) && served.includes('run=first')),
          `${resource} must not reach the local test server`,
        ).toBe(false);
      }
      expect(firstFailed.has(`${siteUrl}/content/ok.js?run=first`)).toBe(false);
      expect(servedPaths).toContain('/content/ok.js?run=first');
      expect(servedPaths).toContain('/?run=first');
      const badLoaded = await page.evaluate(
        () => (window as unknown as Record<string, unknown>).__badLoaded ?? 0,
      );
      expect(badLoaded).toBe(0);

      // Independent category control: turn off tracking and reload a fresh page.
      const toggleResponse = (await sendFromPage(popup, {
        type: 'SET_CATEGORY_ENABLED',
        category: 'tracking',
        enabled: false,
      })) as FilterStateResponse;
      expect(toggleResponse.ok).toBe(true);
      await expect
        .poll(async () => {
          const response = (await sendFromPage(popup, { type: 'GET_STATE' })) as FilterStateResponse;
          return response.ok && response.data
            ? response.data.filterEngine.stats.activeRulesets
            : null;
        })
        .toEqual(['advertising', 'analytics', 'annoyances', 'malvertising', 'social']);

      const pageAfter = await context.newPage();
      const failedAfter: FailedRequest[] = [];
      pageAfter.on('requestfailed', (request) => {
        failedAfter.push({
          url: request.url(),
          errorText: request.failure()?.errorText ?? '',
        });
      });
      await pageAfter.goto(`${siteUrl}/?run=after`);
      await pageAfter.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      const analyticsAfter = await pageAfter.evaluate(
        () => (window as unknown as Record<string, unknown>).__analyticsResult,
      );
      expect(analyticsAfter).toBe('blocked');
      await pageAfter.waitForTimeout(400);

      const afterFailed = new Map(failedAfter.map((item) => [item.url, item.errorText]));
      // Tracking pixel is now allowed because the tracking category is off.
      expect(afterFailed.has(`${siteUrl}/track/pixel.png?run=after`)).toBe(false);
      expect(servedPaths).toContain('/track/pixel.png?run=after');
      // Advertising, analytics and custom lists still block.
      for (const resource of [
        '/ads/banner.js?run=after',
        '/custom/blocked.js?run=after',
        '/analytics/collect.js?run=after',
        '/analytics/beacon?run=after',
      ]) {
        expect(afterFailed.get(`${siteUrl}${resource}`)).toBe('net::ERR_BLOCKED_BY_CLIENT');
        expect(servedPaths).not.toContain(resource);
      }
      expect(servedPaths).toContain('/content/ok.js?run=after');
      expect(popupErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
