import { existsSync } from 'node:fs';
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

type Target = 'chrome' | 'brave' | 'edge' | 'opera' | 'vivaldi';

const TARGET = (process.env.BROWSER_TARGET ?? 'chrome') as Target;
const EXECUTABLE = process.env.BROWSER_EXECUTABLE;
const EXTENSION_PATH = path.resolve(process.cwd(), 'dist', TARGET);
const LABELS: Record<Target, string> = {
  chrome: 'Google Chrome',
  brave: 'Brave',
  edge: 'Microsoft Edge',
  opera: 'Opera',
  vivaldi: 'Vivaldi',
};

interface Launched {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
}

interface CapabilitiesShape {
  browser: string;
  browserLabel: string;
  engine: string;
  manifestVersion: number;
  storage: boolean;
  tabs: boolean;
  actionBadge: boolean;
  declarativeNetRequest: boolean;
  dnrFeedback: boolean;
  unsupportedFeatures: string[];
  networkFiltering: {
    staticRulesets: boolean;
    dynamicRules: boolean;
    sessionRules: boolean;
    regexRules: boolean;
    redirectTransform: boolean;
    debugFeedback: boolean;
    maxStaticRules: number | null;
    maxDynamicRules: number | null;
    maxSessionRules: number | null;
    maxRegexRules: number | null;
    maxEnabledStaticRulesets: number | null;
  };
}

interface StateData {
  capabilities: CapabilitiesShape;
  settings: {
    theme: string;
    protectionEnabled: boolean;
    pausedSites: string[];
    safeParameterRemovalEnabled: boolean;
    maliciousDomainProtectionEnabled: boolean;
  };
  activeSite: {
    hostname: string | null;
    status: string;
    protected: boolean;
    sitePaused: boolean;
  };
  cosmetic: {
    enabled: boolean;
    pauseReason: string | null;
  };
  filterEngine: {
    categories: { tracking: boolean };
    stats: {
      activeRulesets: string[];
      staticRuleCount: number;
      dynamicRuleCount: number;
      rulesCompiled: number;
      updateFailures: number;
      lastDeploymentStatus: string;
    };
    subscriptions: Array<{ id: string; sourceType: string; status: string }>;
  };
  privacy: {
    trackerRuleCount: number;
    fingerprintingRuleCount: number;
    parameterRuleCount: number;
    maliciousDomainRuleCount: number;
    parameterExceptionSites: string[];
  };
  events: Array<{ code: string }>;
}

interface Response {
  ok: boolean;
  data?: StateData;
  error?: { code: string; message: string };
}

async function launchExtension(userDataDir: string): Promise<Launched> {
  const hostRules = [
    'site.localhost',
    'www.google-analytics.com',
    'fingerprintjs.com',
    '03teste.com',
  ]
    .map((host) => `MAP ${host} 127.0.0.1`)
    .join(', ');
  const options: Parameters<typeof chromium.launchPersistentContext>[1] = {
    headless: true,
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-first-run',
      '--no-default-browser-check',
      `--host-resolver-rules=${hostRules}`,
    ],
  };
  if (EXECUTABLE) {
    options.executablePath = EXECUTABLE;
  } else {
    options.channel = 'chromium';
  }
  const context = await chromium.launchPersistentContext(userDataDir, options);
  let worker = context.serviceWorkers()[0];
  if (!worker) {
    worker = await context.waitForEvent('serviceworker', { timeout: 30_000 });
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

async function openExtensionPage(
  context: BrowserContext,
  extensionId: string,
  pageName: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/${pageName}`);
  return page;
}

async function sendFromPage(page: Page, request: unknown): Promise<Response> {
  return (await page.evaluate(
    async (payload) => await chrome.runtime.sendMessage(payload),
    request,
  )) as Response;
}

async function waitForState(
  page: Page,
  predicate: (state: StateData) => boolean,
): Promise<StateData> {
  await expect
    .poll(async () => {
      const response = await sendFromPage(page, { type: 'GET_STATE' });
      return response.ok && response.data ? predicate(response.data) : false;
    })
    .toBe(true);
  const response = await sendFromPage(page, { type: 'GET_STATE' });
  if (!response.ok || !response.data) {
    throw new Error(`Could not load state: ${response.error?.message ?? 'unknown error'}`);
  }
  return response.data;
}

async function isHidden(page: Page, selector: string): Promise<boolean> {
  return await page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    return style.display === 'none' || element.getAttribute('data-omni-cosmetic-hidden') === 'true';
  });
}

async function isVisible(page: Page, selector: string): Promise<boolean> {
  return await page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  });
}

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

function htmlPage(body: string, runScript = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield compatibility page</title></head><body><h1>Compatibility page</h1>${body}<script>${runScript}</script></body></html>`;
}

test.describe(`OmniShield ${TARGET} build`, () => {
  let server: Server;
  let siteUrl = '';
  let port = 0;
  let served: string[] = [];
  let failList = false;
  let listRule = '/url-blocked.js';

  test.beforeAll(async () => {
    server = createServer((request, response) => {
      const rawUrl = request.url ?? '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;
      const run = parsed.searchParams.get('run') ?? 'none';
      served.push(rawUrl);

      if (pathname === '/list.txt') {
        if (failList) {
          response.writeHead(503, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
          response.end('service unavailable');
          return;
        }
        response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        response.end(
          `[Adblock Plus 2.0]\n! Title: Cross Browser URL List\n! Licence: CC0-1.0\n${listRule}$script\n`,
        );
        return;
      }
      if (pathname === '/content/ok.js') {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__controlLoaded = true;');
        return;
      }
      if (
        pathname === '/ads/banner.js' ||
        pathname === '/custom/blocked.js' ||
        pathname === '/url-blocked.js' ||
        pathname === '/url-updated.js'
      ) {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__badLoaded = (window.__badLoaded || 0) + 1;');
        return;
      }
      if (pathname === '/fp.js') {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__fingerprintScriptLoaded = true;');
        return;
      }
      if (
        pathname === '/track/pixel.png' ||
        pathname === '/collect.png' ||
        pathname === '/malware-pixel.png'
      ) {
        response.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store' });
        response.end(PIXEL);
        return;
      }
      if (pathname === '/page') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(
            `<div class="ad-banner">Ad</div><div class="content">Content</div><script src="/ads/banner.js?run=${run}"></script><img src="/track/pixel.png?run=${run}" alt=""><script src="/content/ok.js?run=${run}"></script>`,
            'window.__badLoaded = 0;',
          ),
        );
        return;
      }
      if (pathname === '/custom-page') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(
            `<script src="/custom/blocked.js?run=${run}"></script><script src="/content/ok.js?run=${run}"></script>`,
            'window.__badLoaded = 0;',
          ),
        );
        return;
      }
      if (pathname === '/sub-blocked' || pathname === '/sub-updated') {
        const resource = pathname === '/sub-blocked' ? '/url-blocked.js' : '/url-updated.js';
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(
            `<script src="${resource}?run=${run}"></script><script src="/content/ok.js?run=${run}"></script>`,
            'window.__badLoaded = 0;',
          ),
        );
        return;
      }
      if (pathname === '/tracker-only') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(
            `<img src="/track/pixel.png?run=${run}" alt=""><script src="/content/ok.js?run=${run}"></script>`,
          ),
        );
        return;
      }
      if (pathname === '/tracker-page') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(
            `<img src="http://www.google-analytics.com:${port}/collect.png?run=${run}" alt=""><script src="http://fingerprintjs.com:${port}/fp.js?run=${run}"></script>`,
          ),
        );
        return;
      }
      if (pathname === '/malicious-page') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(
          htmlPage(`<img src="http://03teste.com:${port}/malware-pixel.png?run=${run}" alt="">`),
        );
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(htmlPage('<p id="landing">Landing page</p>'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    port = address.port;
    siteUrl = `http://127.0.0.1:${port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  test('loads the build, applies filtering and privacy rules, updates lists and persists settings', async () => {
    test.skip(
      TARGET !== 'chrome' && (!EXECUTABLE || !existsSync(EXECUTABLE)),
      `No executable set for ${TARGET}. Set BROWSER_EXECUTABLE to run this build.`,
    );
    test.skip(!existsSync(EXTENSION_PATH), `Build output is missing: ${EXTENSION_PATH}`);

    const userDataDir = await mkdtemp(path.join(tmpdir(), `omnishield-compat-${TARGET}-`));
    let launched: Launched | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors: string[] = [];
      popup.on('pageerror', (error) => popupErrors.push(error.message));

      const initial = await waitForState(
        popup,
        (state) =>
          state.filterEngine.stats.activeRulesets.length === 6 &&
          state.filterEngine.stats.staticRuleCount === 24 &&
          state.privacy.parameterRuleCount === 1 &&
          state.privacy.maliciousDomainRuleCount >= 15 &&
          ['applied', 'unchanged'].includes(state.filterEngine.stats.lastDeploymentStatus),
      );
      expect(initial.capabilities.browser).toBe(TARGET);
      expect(initial.capabilities).toMatchObject({
        browserLabel: LABELS[TARGET],
        engine: 'chromium',
        manifestVersion: 3,
        storage: true,
        tabs: true,
        actionBadge: true,
        declarativeNetRequest: true,
      });
      expect(initial.capabilities.networkFiltering).toMatchObject({
        staticRulesets: true,
        dynamicRules: true,
        sessionRules: true,
        regexRules: true,
        redirectTransform: true,
      });
      expect(initial.capabilities.dnrFeedback).toBe(
        initial.capabilities.networkFiltering.debugFeedback,
      );
      if (!initial.capabilities.dnrFeedback) {
        expect(
          initial.capabilities.unsupportedFeatures.some((item) => item.includes('Rule-match')),
        ).toBe(true);
      }
      expect(initial.capabilities.networkFiltering.maxStaticRules ?? 0).toBeGreaterThanOrEqual(30000);
      expect(initial.capabilities.networkFiltering.maxDynamicRules ?? 0).toBeGreaterThanOrEqual(5000);
      expect(initial.capabilities.networkFiltering.maxSessionRules ?? 0).toBeGreaterThanOrEqual(5000);
      expect(initial.capabilities.networkFiltering.maxRegexRules ?? 0).toBeGreaterThanOrEqual(1000);
      expect(initial.privacy).toMatchObject({
        trackerRuleCount: 42,
        fingerprintingRuleCount: 3,
        parameterRuleCount: 1,
      });
      const userAgent = await popup.evaluate(() => navigator.userAgent);
      const browserVersion = (await context.browser()?.version()) ?? 'unknown';
      console.log(
        '[compat-chromium-capabilities]',
        JSON.stringify({ target: TARGET, userAgent, browserVersion, capabilities: initial.capabilities, stats: initial.filterEngine.stats }),
      );

      // Static network blocking and cosmetic hiding.
      const page = await context.newPage();
      await page.goto(`${siteUrl}/page?run=static`);
      await page.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await expect.poll(() => isHidden(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);
      expect(await isVisible(page, '.content')).toBe(true);
      await page.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/ads/banner.js?run=static'))).toBe(false);
      expect(served.some((url) => url.startsWith('/track/pixel.png?run=static'))).toBe(false);
      expect(served.some((url) => url.startsWith('/content/ok.js?run=static'))).toBe(true);
      expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__badLoaded ?? 0)).toBe(0);

      // Cosmetic site exceptions: per-site pause, temporary exception and allowlist.
      const cosmeticResponse = await sendFromPage(popup, {
        type: 'SET_COSMETIC_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: true,
      });
      expect(cosmeticResponse.ok).toBe(true);
      await waitForState(popup, (state) => state.cosmetic.pauseReason === 'cosmetic-site-paused');
      await expect.poll(() => isVisible(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);
      expect((await sendFromPage(popup, { type: 'SET_COSMETIC_SITE_PAUSED', hostname: '127.0.0.1', paused: false })).ok).toBe(true);
      await expect.poll(() => isHidden(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);

      expect((await sendFromPage(popup, { type: 'SET_TEMPORARY_COSMETIC_EXCEPTION', hostname: '127.0.0.1', minutes: 30 })).ok).toBe(true);
      await waitForState(popup, (state) => state.cosmetic.pauseReason === 'temporary-exception');
      await expect.poll(() => isVisible(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);
      expect((await sendFromPage(popup, { type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION', hostname: '127.0.0.1' })).ok).toBe(true);
      await expect.poll(() => isHidden(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);

      expect((await sendFromPage(popup, { type: 'SET_SITE_PAUSED', hostname: '127.0.0.1', paused: true })).ok).toBe(true);
      await waitForState(popup, (state) => state.settings.pausedSites.includes('127.0.0.1'));
      await page.reload();
      await page.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await expect.poll(() => isVisible(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);
      const pausedState = await waitForState(
        popup,
        (state) => state.activeSite.hostname === '127.0.0.1' && state.activeSite.status === 'paused-site',
      );
      expect(pausedState.activeSite).toMatchObject({ protected: false, sitePaused: true });
      expect((await sendFromPage(popup, { type: 'SET_SITE_PAUSED', hostname: '127.0.0.1', paused: false })).ok).toBe(true);
      await waitForState(popup, (state) => !state.settings.pausedSites.includes('127.0.0.1'));
      await page.reload();
      await expect.poll(() => isHidden(page, '.ad-banner'), { timeout: 10_000 }).toBe(true);

      // Dynamic custom rules.
      const custom = await sendFromPage(popup, { type: 'SET_CUSTOM_RULES', text: '/custom/blocked.js$script' });
      expect(custom.ok).toBe(true);
      await waitForState(
        popup,
        (state) =>
          state.filterEngine.stats.dynamicRuleCount === 1 &&
          ['applied', 'unchanged'].includes(state.filterEngine.stats.lastDeploymentStatus),
      );
      const customPage = await context.newPage();
      await customPage.goto(`${siteUrl}/custom-page?run=custom`);
      await customPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await customPage.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/custom/blocked.js?run=custom'))).toBe(false);
      expect((await sendFromPage(popup, { type: 'SET_CUSTOM_RULES', text: '' })).ok).toBe(true);
      await waitForState(popup, (state) => state.filterEngine.stats.dynamicRuleCount === 0);

      // URL subscription add, failed refresh keeps last good rules, successful refresh replaces them.
      const add = await sendFromPage(popup, {
        type: 'ADD_SUBSCRIPTION_URL',
        url: `${siteUrl}/list.txt`,
        category: 'analytics',
      });
      expect(add.ok, add.error?.message).toBe(true);
      const afterAdd = await waitForState(popup, (state) => state.filterEngine.stats.dynamicRuleCount === 1);
      const subscription = afterAdd.filterEngine.subscriptions.find((item) => item.sourceType === 'url');
      expect(subscription).toBeTruthy();
      const subId = subscription!.id;

      const subPage = await context.newPage();
      await subPage.goto(`${siteUrl}/sub-blocked?run=url1`);
      await subPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await subPage.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/url-blocked.js?run=url1'))).toBe(false);

      failList = true;
      const failedRefresh = await sendFromPage(popup, { type: 'REFRESH_SUBSCRIPTION', id: subId });
      expect(failedRefresh).toMatchObject({ ok: false, error: { code: 'SUBSCRIPTION_FAILED' } });
      const afterFailure = await waitForState(
        popup,
        (state) => state.filterEngine.stats.updateFailures >= 1 && state.filterEngine.stats.dynamicRuleCount === 1,
      );
      expect(afterFailure.filterEngine.subscriptions.find((item) => item.id === subId)?.status).toBe('update-failed');
      expect(['applied', 'unchanged']).toContain(afterFailure.filterEngine.stats.lastDeploymentStatus);
      const failedPage = await context.newPage();
      await failedPage.goto(`${siteUrl}/sub-blocked?run=urlfail`);
      await failedPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await failedPage.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/url-blocked.js?run=urlfail'))).toBe(false);

      failList = false;
      listRule = '/url-updated.js';
      const refreshed = await sendFromPage(popup, { type: 'REFRESH_SUBSCRIPTION', id: subId });
      expect(refreshed.ok, refreshed.error?.message).toBe(true);
      await waitForState(
        popup,
        (state) =>
          state.filterEngine.subscriptions.find((item) => item.id === subId)?.status === 'ok' &&
          state.filterEngine.stats.dynamicRuleCount === 1,
      );
      const updatedPage = await context.newPage();
      await updatedPage.goto(`${siteUrl}/sub-updated?run=url2`);
      await updatedPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await updatedPage.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/url-updated.js?run=url2'))).toBe(false);
      const oldPage = await context.newPage();
      await oldPage.goto(`${siteUrl}/sub-blocked?run=url2`);
      await oldPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await expect.poll(() => served.some((url) => url.startsWith('/url-blocked.js?run=url2'))).toBe(true);
      expect((await sendFromPage(popup, { type: 'REMOVE_SUBSCRIPTION', id: subId })).ok).toBe(true);
      await waitForState(popup, (state) => state.filterEngine.stats.dynamicRuleCount === 0);

      // Category toggle: tracking off allows the tracking pixel; on blocks it again.
      expect((await sendFromPage(popup, { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false })).ok).toBe(true);
      await waitForState(popup, (state) => !state.filterEngine.stats.activeRulesets.includes('tracking'));
      const trackerOff = await context.newPage();
      await trackerOff.goto(`${siteUrl}/tracker-only?run=trackoff`);
      await trackerOff.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await expect.poll(() => served.some((url) => url.startsWith('/track/pixel.png?run=trackoff'))).toBe(true);

      expect((await sendFromPage(popup, { type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: true })).ok).toBe(true);
      await waitForState(
        popup,
        (state) =>
          state.filterEngine.stats.activeRulesets.includes('tracking') &&
          state.privacy.trackerRuleCount > 20,
      );
      const trackerOn = await context.newPage();
      await trackerOn.goto(`${siteUrl}/tracker-only?run=trackon`);
      await trackerOn.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await trackerOn.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/track/pixel.png?run=trackon'))).toBe(false);

      // Third-party tracker and fingerprinting requests are blocked on a real hostname.
      const trackerHost = await context.newPage();
      await trackerHost.goto(`http://site.localhost:${port}/tracker-page?run=trackerblocked`);
      await trackerHost.waitForLoadState('load');
      await trackerHost.waitForTimeout(350);
      expect(served.some((url) => url.startsWith('/collect.png?run=trackerblocked'))).toBe(false);
      expect(served.some((url) => url.startsWith('/fp.js?run=trackerblocked'))).toBe(false);

      // Safe parameter removal, per-site exception and global control.
      const landing = await context.newPage();
      await landing.goto(`http://site.localhost:${port}/landing?utm_source=news&item=42&gclid=abc123&size=M#reviews`);
      await landing.waitForLoadState('load');
      const landingUrl = new URL(landing.url());
      expect(landingUrl.search).toBe('?item=42&size=M');
      expect(landingUrl.hash).toBe('#reviews');
      expect(served.some((url) => url.startsWith('/landing?item=42&size=M'))).toBe(true);
      expect(served.some((url) => url.includes('utm_source=news'))).toBe(false);

      expect((await sendFromPage(popup, { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'site.localhost', excepted: true })).ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.parameterExceptionSites.includes('site.localhost'));
      const exceptionPage = await context.newPage();
      await exceptionPage.goto(`http://site.localhost:${port}/landing?utm_source=news&item=42&run=parexc#reviews`);
      await exceptionPage.waitForLoadState('load');
      expect(new URL(exceptionPage.url()).searchParams.get('utm_source')).toBe('news');
      expect(served.some((url) => url.startsWith('/landing?utm_source=news&item=42&run=parexc'))).toBe(true);
      expect((await sendFromPage(popup, { type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: 'site.localhost', excepted: false })).ok).toBe(true);
      await waitForState(popup, (state) => !state.privacy.parameterExceptionSites.includes('site.localhost'));

      const cleanedAgain = await context.newPage();
      await cleanedAgain.goto(`http://site.localhost:${port}/landing?utm_source=news&item=42&run=param2`);
      await cleanedAgain.waitForLoadState('load');
      expect(new URL(cleanedAgain.url()).searchParams.has('utm_source')).toBe(false);

      expect((await sendFromPage(popup, { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: false })).ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.parameterRuleCount === 0);
      const removalOff = await context.newPage();
      await removalOff.goto(`http://site.localhost:${port}/landing?utm_source=news&item=42&run=paramoff`);
      await removalOff.waitForLoadState('load');
      expect(new URL(removalOff.url()).searchParams.get('utm_source')).toBe('news');
      expect((await sendFromPage(popup, { type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: true })).ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.parameterRuleCount === 1);
      const removalOn = await context.newPage();
      await removalOn.goto(`http://site.localhost:${port}/landing?utm_source=news&item=42&run=paramon`);
      await removalOn.waitForLoadState('load');
      expect(new URL(removalOn.url()).searchParams.has('utm_source')).toBe(false);

      // Threat-feed malicious domain blocking and its control.
      const maliciousBlocked = await context.newPage();
      await maliciousBlocked.goto(`http://site.localhost:${port}/malicious-page?run=mal1`);
      await maliciousBlocked.waitForLoadState('load');
      await maliciousBlocked.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/malware-pixel.png?run=mal1'))).toBe(false);

      expect((await sendFromPage(popup, { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED', enabled: false })).ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.maliciousDomainRuleCount === 0);
      const maliciousAllowed = await context.newPage();
      await maliciousAllowed.goto(`http://site.localhost:${port}/malicious-page?run=mal2`);
      await maliciousAllowed.waitForLoadState('load');
      await expect.poll(() => served.some((url) => url.startsWith('/malware-pixel.png?run=mal2'))).toBe(true);
      expect((await sendFromPage(popup, { type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED', enabled: true })).ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.maliciousDomainRuleCount >= 15);
      const maliciousBlockedAgain = await context.newPage();
      await maliciousBlockedAgain.goto(`http://site.localhost:${port}/malicious-page?run=mal3`);
      await maliciousBlockedAgain.waitForLoadState('load');
      await maliciousBlockedAgain.waitForTimeout(300);
      expect(served.some((url) => url.startsWith('/malware-pixel.png?run=mal3'))).toBe(false);

      // Diagnostics and storage evidence.
      const finalState = await waitForState(popup, (state) => state.events.length > 0);
      const codes = finalState.events.map((event) => event.code);
      expect(codes).toEqual(
        expect.arrayContaining([
          'SUBSCRIPTION_ADDED',
          'SUBSCRIPTION_UPDATED',
          'SUBSCRIPTION_REMOVED',
          'COSMETIC_SITE_CHANGED',
          'RULES_DEPLOYED',
        ]),
      );
      if (initial.capabilities.dnrFeedback) {
        expect(codes).toEqual(
          expect.arrayContaining(['REQUEST_BLOCKED', 'TRACKING_PARAMETERS_REMOVED', 'MALICIOUS_REQUEST_BLOCKED']),
        );
      }
      expect((await sendFromPage(popup, { type: 'SET_THEME', theme: 'dark' })).ok).toBe(true);
      expect((await sendFromPage(popup, { type: 'ADD_ALLOWLIST_ENTRY', hostname: 'persist.example' })).ok).toBe(true);
      const stored = (await popup.evaluate(async () => await chrome.storage.local.get('omnishield.settings'))) as {
        'omnishield.settings'?: { theme?: string; pausedSites?: string[] };
      };
      expect(stored['omnishield.settings']).toMatchObject({
        theme: 'dark',
        pausedSites: ['persist.example'],
      });

      // Dashboard renders the detected capability report.
      const dashboard = await openExtensionPage(context, extensionId, 'dashboard.html');
      await expect(dashboard.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      await expect
        .poll(async () => await dashboard.locator('body').innerText(), { timeout: 10_000 })
        .toContain('Rule quotas');
      const dashboardText = await dashboard.locator('body').innerText();
      expect(dashboardText).toContain(LABELS[TARGET]);
      expect(dashboardText).toContain('Manifest version');
      expect(dashboardText).toContain('Safari is not built or tested in Stage 7');
      expect(dashboardText).toContain('Rule quotas');
      if (initial.capabilities.unsupportedFeatures.length > 0) {
        expect(dashboardText).toContain('Unsupported or limited in this browser');
      }

      // Full browser restart: background worker restarts and settings survive.
      await context.close();
      launched = await launchExtension(userDataDir);
      const popupAfter = await openExtensionPage(launched.context, launched.extensionId, 'popup.html');
      const afterRestart = await waitForState(
        popupAfter,
        (state) => state.settings.theme === 'dark' && state.settings.pausedSites.includes('persist.example'),
      );
      expect(afterRestart.settings).toMatchObject({
        theme: 'dark',
        pausedSites: ['persist.example'],
      });
      expect(['applied', 'unchanged']).toContain(afterRestart.filterEngine.stats.lastDeploymentStatus);
      expect((await sendFromPage(popupAfter, { type: 'SET_THEME', theme: 'system' })).ok).toBe(true);
      expect((await sendFromPage(popupAfter, { type: 'REMOVE_ALLOWLIST_ENTRY', hostname: 'persist.example' })).ok).toBe(true);
      expect(popupErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
