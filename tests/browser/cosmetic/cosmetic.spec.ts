import { readFile } from 'node:fs/promises';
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
const FIXTURE_ROOT = path.resolve(process.cwd(), 'tests/fixtures/pages/cosmetic');

interface LaunchedExtension {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
}

async function launchExtension(userDataDir: string): Promise<LaunchedExtension> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1280, height: 900 },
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
  // Chrome opens the onboarding tab on first install. Wait for it and close
  // it so it cannot steal the active-tab focus from the fixture page.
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

interface CosmeticRuleReport {
  ruleKey: string;
  selector: string;
  hiddenCount: number;
  skippedCount: number;
}

interface StateResponse {
  ok: boolean;
  data?: {
    activeSite: { hostname: string | null; url: string | null; contentScriptReady: boolean };
    cosmetic: {
      available: boolean;
      enabled: boolean;
      pauseReason: string | null;
      siteDisabled: boolean;
      temporaryExceptionExpiresAt: string | null;
      disabledRuleKeys: string[];
      report: {
        revision: string;
        url: string;
        enabled: boolean;
        pauseReason: string | null;
        hiddenCount: number;
        skippedUnsafe: number;
        appliedRules: CosmeticRuleReport[];
        metrics: Record<string, number | boolean>;
      } | null;
    };
    filterEngine: {
      stats: {
        cosmeticRulesCompiled: number;
        cosmeticRulesRejected: number;
      };
    };
  };
  error?: { code: string; message: string };
}

async function getState(page: Page): Promise<StateResponse> {
  return (await sendFromPage(page, { type: 'GET_STATE' })) as StateResponse;
}

async function hidden(page: Page, selector: string): Promise<boolean> {
  return await page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    return style.display === 'none' || element.getAttribute('data-omni-cosmetic-hidden') === 'true';
  });
}

async function visible(page: Page, selector: string): Promise<boolean> {
  return await page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  });
}

test.describe('OmniShield cosmetic filtering in Chrome', () => {
  let server: Server;
  let siteUrl: string;

  test.beforeAll(async () => {
    server = createServer(async (request, response) => {
      const rawUrl = request.url ?? '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      if (parsed.pathname.startsWith('/cosmetic/')) {
        const fileName = path.basename(parsed.pathname);
        try {
          const body = await readFile(path.join(FIXTURE_ROOT, fileName));
          response.writeHead(200, {
            'content-type': fileName.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain',
            'cache-control': 'no-store',
          });
          response.end(body);
          return;
        } catch {
          response.writeHead(404);
          response.end('not found');
          return;
        }
      }
      response.writeHead(404);
      response.end('not found');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    siteUrl = `http://127.0.0.1:${address.port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  test('hides supported ad containers, keeps legitimate content, and applies real controls', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-cosmetic-'));
    let launched: LaunchedExtension | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const extensionPage = await openExtensionPage(context, extensionId, 'popup.html');
      const extensionErrors: string[] = [];
      extensionPage.on('pageerror', (error) => extensionErrors.push(error.message));

      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await page.goto(`${siteUrl}/cosmetic/static.html`);
      await page.bringToFront();

      await expect.poll(() => hidden(page, '#static-ad-slot'), { timeout: 10_000 }).toBe(true);
      for (const selector of [
        '#static-ad-slot',
        '#static-ad-banner',
        '#static-data-ad-slot',
        '#static-sponsored-block',
      ]) {
        expect(await hidden(page, selector), selector).toBe(true);
      }
      for (const selector of [
        '#nav-home',
        '#search-form',
        '#search',
        '#account-button',
        '#legit-article',
        '#legit-copy',
        '#legit-advertising-mention',
        '#legit-content',
        '#legit-promotion-info',
        '#legit-video-player',
        '#legit-video',
      ]) {
        expect(await visible(page, selector), selector).toBe(true);
      }
      // No custom rule exists yet for these two elements.
      expect(await visible(page, '#video-ad-overlay')).toBe(true);
      expect(await visible(page, '#custom-sponsored-box')).toBe(true);

      await expect
        .poll(async () => {
          const response = await getState(extensionPage);
          if (!response.ok || !response.data) {
            return null;
          }
          const report = response.data.cosmetic.report;
          if (!report || response.data.activeSite.hostname !== '127.0.0.1') {
            return null;
          }
          return {
            hiddenCount: report.hiddenCount,
            selectors: report.appliedRules.map((rule) => rule.selector).sort(),
          };
        })
        .toEqual({
          hiddenCount: 4,
          selectors: ['.ad-banner', '.ad-slot', '.sponsored-block', '[data-ad-slot]'],
        });

      const baselineState = await getState(extensionPage);
      expect(baselineState.data?.cosmetic.enabled).toBe(true);
      const baselineReport = baselineState.data?.cosmetic.report;
      expect(baselineReport).toBeDefined();
      const adSlotRule = baselineReport!.appliedRules.find((rule) => rule.selector === '.ad-slot');
      expect(adSlotRule?.hiddenCount).toBe(1);

      // Custom rules include safe rules, one runtime-guarded site navigation
      // selector and several unsafe selectors that must be rejected.
      const customRules = [
        '127.0.0.1##.ad-overlay',
        '127.0.0.1##.custom-sponsored-box',
        '127.0.0.1##.site-nav',
        '##div',
        '##.content',
        '##nav',
        '##[class*="ad"]',
      ].join('\n');
      const customResponse = (await sendFromPage(extensionPage, {
        type: 'SET_CUSTOM_RULES',
        text: customRules,
      })) as StateResponse;
      expect(customResponse.ok).toBe(true);
      expect(customResponse.data?.filterEngine.stats.cosmeticRulesRejected).toBeGreaterThanOrEqual(4);

      await expect.poll(() => hidden(page, '#video-ad-overlay'), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => hidden(page, '#custom-sponsored-box'), { timeout: 10_000 }).toBe(true);
      for (const selector of [
        '#nav-home',
        '#search-form',
        '#search',
        '#account-button',
        '#legit-article',
        '#legit-copy',
        '#legit-content',
        '#legit-promotion-info',
        '#legit-video-player',
        '#legit-video',
      ]) {
        expect(await visible(page, selector), selector).toBe(true);
      }
      const navSelectorStillVisible = await page
        .locator('#site-nav')
        .evaluate((element) => getComputedStyle(element).display);
      expect(navSelectorStillVisible).not.toBe('none');

      await expect
        .poll(async () => {
          const response = await getState(extensionPage);
          const report = response.data?.cosmetic.report;
          if (!report) {
            return null;
          }
          return {
            hiddenCount: report.hiddenCount,
            hasCustom: report.appliedRules.some((rule) => rule.selector === '.custom-sponsored-box'),
            hasGuard: report.appliedRules.some(
              (rule) => rule.selector === '.site-nav' && rule.skippedCount >= 1,
            ),
            unsafeSelectorsApplied: report.appliedRules.filter((rule) =>
              ['div', '.content', 'nav', '[class*="ad"]'].includes(rule.selector),
            ).length,
          };
        })
        .toEqual({
          hiddenCount: 6,
          hasCustom: true,
          hasGuard: true,
          unsafeSelectorsApplied: 0,
        });

      const reportWithRules = (await getState(extensionPage)).data?.cosmetic.report;
      expect(reportWithRules).toBeDefined();
      const customRule = reportWithRules!.appliedRules.find(
        (rule) => rule.selector === '.custom-sponsored-box',
      );
      expect(customRule).toBeDefined();

      console.log(
        '[cosmetic-metrics-static]',
        JSON.stringify({
          metrics: reportWithRules!.metrics,
          hiddenCount: reportWithRules!.hiddenCount,
          appliedRuleCount: reportWithRules!.appliedRules.length,
        }),
      );

      // Disable the problematic custom rule: only its element is restored.
      const disabledResponse = (await sendFromPage(extensionPage, {
        type: 'SET_COSMETIC_RULE_DISABLED',
        hostname: '127.0.0.1',
        ruleKey: customRule!.ruleKey,
        disabled: true,
      })) as StateResponse;
      expect(disabledResponse.ok).toBe(true);
      await expect
        .poll(async () => !(await hidden(page, '#custom-sponsored-box')), { timeout: 10_000 })
        .toBe(true);
      expect(await visible(page, '#custom-sponsored-box')).toBe(true);
      expect(await hidden(page, '#static-ad-slot')).toBe(true);

      const reenabled = (await sendFromPage(extensionPage, {
        type: 'SET_COSMETIC_RULE_DISABLED',
        hostname: '127.0.0.1',
        ruleKey: customRule!.ruleKey,
        disabled: false,
      })) as StateResponse;
      expect(reenabled.ok).toBe(true);
      await expect.poll(() => hidden(page, '#custom-sponsored-box'), { timeout: 10_000 }).toBe(true);

      // Temporary exception restores every ad, then clearing it hides them again.
      const tempResponse = (await sendFromPage(extensionPage, {
        type: 'SET_TEMPORARY_COSMETIC_EXCEPTION',
        hostname: '127.0.0.1',
        minutes: 60,
      })) as StateResponse;
      expect(tempResponse.ok).toBe(true);
      await expect.poll(() => visible(page, '#static-ad-slot'), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => visible(page, '#custom-sponsored-box'), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => visible(page, '#video-ad-overlay'), { timeout: 10_000 }).toBe(true);
      const pausedState = await getState(extensionPage);
      expect(pausedState.data?.cosmetic).toMatchObject({
        enabled: false,
        pauseReason: 'temporary-exception',
      });
      expect(pausedState.data?.cosmetic.report?.pauseReason).toBe('temporary-exception');
      expect(pausedState.data?.cosmetic.report?.hiddenCount).toBe(0);

      const clearTemp = (await sendFromPage(extensionPage, {
        type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION',
        hostname: '127.0.0.1',
      })) as StateResponse;
      expect(clearTemp.ok).toBe(true);
      await expect.poll(() => hidden(page, '#static-ad-slot'), { timeout: 10_000 }).toBe(true);

      // Per-site cosmetic toggle turns only page hiding off.
      const siteOff = (await sendFromPage(extensionPage, {
        type: 'SET_COSMETIC_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: true,
      })) as StateResponse;
      expect(siteOff.ok).toBe(true);
      await expect.poll(() => visible(page, '#static-ad-slot'), { timeout: 10_000 }).toBe(true);
      expect((await getState(extensionPage)).data?.cosmetic.pauseReason).toBe(
        'cosmetic-site-paused',
      );
      const siteOn = (await sendFromPage(extensionPage, {
        type: 'SET_COSMETIC_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: false,
      })) as StateResponse;
      expect(siteOn.ok).toBe(true);
      await expect.poll(() => hidden(page, '#static-ad-slot'), { timeout: 10_000 }).toBe(true);

      expect(pageErrors).toEqual([]);
      expect(extensionErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  test('handles dynamic insertion, lazy content, SPA routes and nested frames', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-cosmetic-dynamic-'));
    let launched: LaunchedExtension | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const extensionPage = await openExtensionPage(context, extensionId, 'popup.html');

      // Dynamic insertion and lazy content.
      const dynamicPage = await context.newPage();
      const dynamicErrors: string[] = [];
      dynamicPage.on('pageerror', (error) => dynamicErrors.push(error.message));
      await dynamicPage.goto(`${siteUrl}/cosmetic/dynamic.html`);
      await dynamicPage.bringToFront();
      await expect.poll(() => hidden(dynamicPage, '#late-ad'), { timeout: 10_000 }).toBe(true);
      expect(await visible(dynamicPage, '#dynamic-legit')).toBe(true);

      await dynamicPage.evaluate(() => {
        (window as unknown as { insertLazyAd: () => void }).insertLazyAd();
      });
      await expect.poll(() => hidden(dynamicPage, '#lazy-sponsored'), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => hidden(dynamicPage, '#lazy-banner'), { timeout: 10_000 }).toBe(true);
      expect(await visible(dynamicPage, '#lazy-legit')).toBe(true);
      expect(await visible(dynamicPage, '#dynamic-nav')).toBe(true);

      await expect
        .poll(async () => {
          const response = await getState(extensionPage);
          const report = response.data?.cosmetic.report;
          if (!report || !report.url.endsWith('/cosmetic/dynamic.html')) {
            return null;
          }
          return {
            hiddenCount: report.hiddenCount,
            batches: report.metrics.mutationBatches,
            addedNodes: report.metrics.addedNodesProcessed,
            observerActive: report.metrics.observerActive,
            selectorChecks: report.metrics.selectorChecks,
          };
        })
        .toMatchObject({
          hiddenCount: 3,
          observerActive: true,
        });
      const dynamicReport = (await getState(extensionPage)).data?.cosmetic.report;
      expect(dynamicReport!.metrics.mutationBatches).toBeGreaterThanOrEqual(1);
      expect(dynamicReport!.metrics.addedNodesProcessed).toBeGreaterThanOrEqual(3);
      expect(dynamicReport!.metrics.selectorChecks).toBeGreaterThan(0);
      expect(dynamicReport!.metrics.lastFlushMs).toBeGreaterThanOrEqual(0);
      console.log(
        '[cosmetic-metrics-dynamic]',
        JSON.stringify({ metrics: dynamicReport!.metrics, hiddenCount: dynamicReport!.hiddenCount }),
      );
      expect(dynamicErrors).toEqual([]);

      // SPA route change with pushState and DOM replacement.
      const spaPage = await context.newPage();
      const spaErrors: string[] = [];
      spaPage.on('pageerror', (error) => spaErrors.push(error.message));
      await spaPage.goto(`${siteUrl}/cosmetic/spa.html`);
      await spaPage.bringToFront();
      await expect.poll(() => hidden(spaPage, '#route-a-ad'), { timeout: 10_000 }).toBe(true);
      expect(await visible(spaPage, '#route-a-article')).toBe(true);
      await spaPage.locator('#navigate').click();
      await expect.poll(() => hidden(spaPage, '#route-b-ad'), { timeout: 10_000 }).toBe(true);
      expect(await visible(spaPage, '#route-b-article')).toBe(true);
      expect(await spaPage.locator('#route-a-ad').count()).toBe(0);
      await expect
        .poll(async () => {
          const response = await getState(extensionPage);
          const report = response.data?.cosmetic.report;
          if (!report || !report.url.includes('route=b')) {
            return null;
          }
          return {
            hiddenCount: report.hiddenCount,
            selectors: report.appliedRules
              .filter((rule) => rule.hiddenCount > 0)
              .map((rule) => rule.selector),
          };
        })
        .toEqual({ hiddenCount: 1, selectors: ['.sponsored-block'] });
      const spaReport = (await getState(extensionPage)).data?.cosmetic.report;
      expect(spaReport!.metrics.selectorChecks).toBeGreaterThan(0);
      expect(spaReport!.metrics.observerActive).toBe(true);
      console.log(
        '[cosmetic-metrics-spa]',
        JSON.stringify({ metrics: spaReport!.metrics, hiddenCount: spaReport!.hiddenCount }),
      );
      expect(spaErrors).toEqual([]);

      // Nested same-origin iframe: both host and frame apply their own rules.
      const framePage = await context.newPage();
      await framePage.goto(`${siteUrl}/cosmetic/frame-host.html`);
      await framePage.bringToFront();
      await expect.poll(() => hidden(framePage, '#host-ad'), { timeout: 10_000 }).toBe(true);
      expect(await visible(framePage, '#host-article')).toBe(true);
      const frame = framePage.frameLocator('#ad-frame');
      await expect
        .poll(
          async () =>
            await frame.locator('#frame-ad').evaluate((element) => {
              return getComputedStyle(element).display === 'none';
            }),
          { timeout: 10_000 },
        )
        .toBe(true);
      expect(
        await frame.locator('#frame-article').evaluate((element) => getComputedStyle(element).display),
      ).not.toBe('none');
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
