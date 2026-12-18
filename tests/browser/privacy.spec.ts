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
const PAGE_HOST = 'site.localhost';
const TRACKER_HOST = 'www.google-analytics.com';
const FINGERPRINT_HOST = 'fingerprintjs.com';
const MALICIOUS_HOST = '03teste.com';

interface LaunchedExtension {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
}

interface PrivacyStateResponse {
  ok: boolean;
  data?: {
    settings: { safeParameterRemovalEnabled: boolean; maliciousDomainProtectionEnabled: boolean };
    filterEngine: { categories: { tracking: boolean }; stats: { lastDeploymentStatus: string } };
    blockingActivity: {
      currentTabTrackersBlocked: number | null;
      currentTabThreatFeedMatches: number | null;
      sessionParameterRemovals: number | null;
    };
    privacy: {
      trackerRuleCount: number;
      fingerprintingRuleCount: number;
      parameterRuleCount: number;
      maliciousDomainRuleCount: number;
      parameterExceptionSites: string[];
      parameterRemovals: {
        sessionCount: number;
        recent: Array<{ hostname: string; removedParameters: string[] }>;
      };
    };
    threatIntelligence: {
      activeDomainCount: number;
      reports: Array<{ domain: string; allowDomain: boolean }>;
      feeds: Array<{ status: string; license: string }>;
    };
    events: Array<{ code: string; removedParams?: string[]; sourceList?: string }>;
  };
  error?: { code: string; message: string };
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
      `--host-resolver-rules=MAP ${PAGE_HOST} 127.0.0.1, MAP ${TRACKER_HOST} 127.0.0.1, MAP ${FINGERPRINT_HOST} 127.0.0.1, MAP ${MALICIOUS_HOST} 127.0.0.1`,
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

async function openExtensionPage(
  context: BrowserContext,
  extensionId: string,
  pageName: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/${pageName}`);
  return page;
}

type PrivacyStateData = NonNullable<PrivacyStateResponse['data']>;

async function sendFromPage(page: Page, request: unknown): Promise<PrivacyStateResponse> {
  return (await page.evaluate(
    async (payload) => await chrome.runtime.sendMessage(payload),
    request,
  )) as PrivacyStateResponse;
}

async function waitForState(
  page: Page,
  predicate: (state: PrivacyStateData) => boolean,
): Promise<PrivacyStateData> {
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

test.describe('OmniShield Stage 5 privacy protection in Chrome', () => {
  let server: Server;
  let port = 0;
  let requests: string[] = [];
  let pageRun = 0;

  test.beforeAll(async () => {
    const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    server = createServer((request, response) => {
      const rawUrl = request.url ?? '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;
      requests.push(`${request.headers.host ?? ''}${rawUrl}`);

      if (pathname === '/fp.js') {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__fingerprintScriptLoaded = true;');
        return;
      }
      if (
        pathname === '/collect.png' ||
        pathname === '/malware-pixel.png' ||
        pathname === '/track/pixel.png'
      ) {
        response.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store' });
        response.end(pixel);
        return;
      }
      if (pathname === '/landing' || pathname === '/malicious-page' || pathname === '/tracker-page') {
        const run = parsed.searchParams.get('run') ?? '';
        const trackerImage =
          pathname === '/tracker-page'
            ? `<img src="http://${TRACKER_HOST}:${port}/collect.png?run=${run}" alt=""><script src="http://${FINGERPRINT_HOST}:${port}/fp.js?run=${run}"></script>`
            : '';
        const maliciousImage =
          pathname === '/malicious-page'
            ? `<img src="http://${MALICIOUS_HOST}:${port}/malware-pixel.png?run=${run}" alt="">`
            : '';
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Privacy test</title></head><body><h1>Privacy test page</h1>${trackerImage}${maliciousImage}</body></html>`,
        );
        return;
      }
      response.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      response.end('not found');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    port = address.port;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  test('blocks trackers, safely strips tracking parameters, blocks threat-feed domains and honours controls', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-privacy-'));
    let launched: LaunchedExtension | null = null;

    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors: string[] = [];
      popup.on('pageerror', (error) => popupErrors.push(error.message));

      const initial = await waitForState(
        popup,
        (state) =>
          state.privacy.trackerRuleCount > 20 &&
          state.privacy.parameterRuleCount === 1 &&
          state.privacy.maliciousDomainRuleCount >= 15,
      );
      expect(initial.filterEngine.stats.lastDeploymentStatus).toBe('applied');
      // The bundled snapshot has a fixed timestamp. After its 24-hour freshness
      // window the engine honestly reports it as stale, so accept either state.
      const firstFeed = initial.threatIntelligence.feeds[0];
      expect(firstFeed).toBeDefined();
      expect(firstFeed!.license).toBe('CC0-1.0');
      expect(['bundled', 'stale']).toContain(firstFeed!.status);
      expect(initial.threatIntelligence.activeDomainCount).toBeGreaterThanOrEqual(15);
      expect(initial.threatIntelligence.reports).toEqual([]);

      // 1. Known third-party tracker is blocked before it reaches the network.
      requests = [];
      const trackerPage = await context.newPage();
      await trackerPage.goto(
        `http://${PAGE_HOST}:${port}/tracker-page?run=tracker-blocked-${++pageRun}`,
      );
      await trackerPage.waitForLoadState('load');
      await trackerPage.waitForTimeout(400);
      expect(requests.some((entry) => entry.includes('/collect.png'))).toBe(false);
      expect(requests.some((entry) => entry.includes('/fp.js'))).toBe(false);
      await trackerPage.close();

      // 2. Safe parameter removal reaches the server without tracking parameters,
      // keeps functional parameters and preserves the fragment in the page URL.
      const landing = await context.newPage();
      await landing.goto(
        `http://${PAGE_HOST}:${port}/landing?utm_source=news&item=42&gclid=abc123&size=M#reviews`,
      );
      await landing.waitForLoadState('load');
      const landingUrl = new URL(landing.url());
      expect(landingUrl.pathname).toBe('/landing');
      expect(landingUrl.search).toBe('?item=42&size=M');
      expect(landingUrl.hash).toBe('#reviews');
      expect(
        requests.filter((entry) => entry.includes('/landing')),
      ).toEqual([`${PAGE_HOST}:${port}/landing?item=42&size=M`]);
      await landing.close();

      // 3. A known malicious threat-feed domain is blocked.
      requests = [];
      const maliciousBlocked = await context.newPage();
      await maliciousBlocked.goto(
        `http://${PAGE_HOST}:${port}/malicious-page?run=blocked-${++pageRun}`,
      );
      await maliciousBlocked.waitForLoadState('load');
      await maliciousBlocked.waitForTimeout(400);
      expect(requests.some((entry) => entry.includes('/malware-pixel.png'))).toBe(false);
      await maliciousBlocked.close();

      // 4. Turning malicious-domain protection off stops the block.
      const disableMalicious = await sendFromPage(popup, {
        type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED',
        enabled: false,
      });
      expect(disableMalicious.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.maliciousDomainRuleCount === 0);
      requests = [];
      const maliciousAllowed = await context.newPage();
      await maliciousAllowed.goto(
        `http://${PAGE_HOST}:${port}/malicious-page?run=disabled-${++pageRun}`,
      );
      await maliciousAllowed.waitForLoadState('load');
      await expect
        .poll(async () => requests.some((entry) => entry.includes('/malware-pixel.png')))
        .toBe(true);
      await maliciousAllowed.close();

      // Turn it back on and confirm blocking recovers.
      const enableMalicious = await sendFromPage(popup, {
        type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED',
        enabled: true,
      });
      expect(enableMalicious.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.maliciousDomainRuleCount >= 15);
      requests = [];
      const maliciousBlockedAgain = await context.newPage();
      await maliciousBlockedAgain.goto(
        `http://${PAGE_HOST}:${port}/malicious-page?run=reenabled-${++pageRun}`,
      );
      await maliciousBlockedAgain.waitForLoadState('load');
      await maliciousBlockedAgain.waitForTimeout(300);
      expect(requests.some((entry) => entry.includes('/malware-pixel.png'))).toBe(false);
      await maliciousBlockedAgain.close();

      // 5. A false-positive report can allow one domain from the threat feed.
      const report = await sendFromPage(popup, {
        type: 'REPORT_FALSE_POSITIVE',
        domain: MALICIOUS_HOST,
        note: 'Browser test false positive',
        allowDomain: true,
      });
      expect(report.ok).toBe(true);
      const afterReport = await waitForState(
        popup,
        (state) =>
          state.threatIntelligence.reports.length === 1 &&
          state.threatIntelligence.activeDomainCount ===
            initial.threatIntelligence.activeDomainCount - 1,
      );
      expect(afterReport.threatIntelligence.reports[0]).toMatchObject({
        domain: MALICIOUS_HOST,
        allowDomain: true,
      });
      requests = [];
      const allowedByReport = await context.newPage();
      await allowedByReport.goto(
        `http://${PAGE_HOST}:${port}/malicious-page?run=report-${++pageRun}`,
      );
      await allowedByReport.waitForLoadState('load');
      await expect
        .poll(async () => requests.some((entry) => entry.includes('/malware-pixel.png')))
        .toBe(true);
      await allowedByReport.close();

      // 6. Turning tracking protection off stops tracker rules, then on recovers.
      const trackingOff = await sendFromPage(popup, {
        type: 'SET_CATEGORY_ENABLED',
        category: 'tracking',
        enabled: false,
      });
      expect(trackingOff.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.trackerRuleCount === 0);
      requests = [];
      const trackerAllowed = await context.newPage();
      await trackerAllowed.goto(
        `http://${PAGE_HOST}:${port}/tracker-page?run=tracker-off-${++pageRun}`,
      );
      await trackerAllowed.waitForLoadState('load');
      await expect
        .poll(async () =>
          requests.some((entry) => entry.includes('/collect.png')) &&
          requests.some((entry) => entry.includes('/fp.js')),
        )
        .toBe(true);
      await trackerAllowed.close();

      const trackingOn = await sendFromPage(popup, {
        type: 'SET_CATEGORY_ENABLED',
        category: 'tracking',
        enabled: true,
      });
      expect(trackingOn.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.trackerRuleCount > 20);
      requests = [];
      const trackerBlockedAgain = await context.newPage();
      await trackerBlockedAgain.goto(
        `http://${PAGE_HOST}:${port}/tracker-page?run=tracker-on-${++pageRun}`,
      );
      await trackerBlockedAgain.waitForLoadState('load');
      await trackerBlockedAgain.waitForTimeout(300);
      expect(requests.some((entry) => entry.includes('/collect.png'))).toBe(false);
      expect(requests.some((entry) => entry.includes('/fp.js'))).toBe(false);
      await trackerBlockedAgain.close();

      // 7. Per-site parameter exception skips removal for that site only.
      const exception = await sendFromPage(popup, {
        type: 'SET_PARAMETER_SITE_EXCEPTION',
        hostname: PAGE_HOST,
        excepted: true,
      });
      expect(exception.ok).toBe(true);
      await waitForState(popup, (state) =>
        state.privacy.parameterExceptionSites.includes(PAGE_HOST),
      );
      requests = [];
      const exceptionPage = await context.newPage();
      await exceptionPage.goto(
        `http://${PAGE_HOST}:${port}/landing?utm_source=news&item=42#reviews`,
      );
      await exceptionPage.waitForLoadState('load');
      const exceptionUrl = new URL(exceptionPage.url());
      expect(exceptionUrl.search).toBe('?utm_source=news&item=42');
      expect(requests.some((entry) => entry.includes('utm_source=news'))).toBe(true);
      await exceptionPage.close();

      const clearException = await sendFromPage(popup, {
        type: 'SET_PARAMETER_SITE_EXCEPTION',
        hostname: PAGE_HOST,
        excepted: false,
      });
      expect(clearException.ok).toBe(true);
      await waitForState(popup, (state) => !state.privacy.parameterExceptionSites.includes(PAGE_HOST));

      // 8. Turning safe parameter removal off stops removal.
      const removalOff = await sendFromPage(popup, {
        type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED',
        enabled: false,
      });
      expect(removalOff.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.parameterRuleCount === 0);
      requests = [];
      const removalOffPage = await context.newPage();
      await removalOffPage.goto(
        `http://${PAGE_HOST}:${port}/landing?utm_source=news&item=42&gclid=abc#reviews`,
      );
      await removalOffPage.waitForLoadState('load');
      const removalOffUrl = new URL(removalOffPage.url());
      expect(removalOffUrl.search).toBe('?utm_source=news&item=42&gclid=abc');
      expect(requests.some((entry) => entry.includes('utm_source=news'))).toBe(true);
      await removalOffPage.close();

      const removalOn = await sendFromPage(popup, {
        type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED',
        enabled: true,
      });
      expect(removalOn.ok).toBe(true);
      await waitForState(popup, (state) => state.privacy.parameterRuleCount === 1);

      // 9. State and diagnostics show observed counts and removed parameter names.
      await new Promise((resolve) => setTimeout(resolve, 250));
      const finalState = await waitForState(
        popup,
        (state) => state.privacy.parameterRemovals.sessionCount >= 1,
      );
      expect(finalState.privacy.parameterRemovals.recent.length).toBeGreaterThan(0);
      expect(finalState.privacy.parameterRemovals.recent[0]?.hostname).toBe(PAGE_HOST);
      expect(finalState.privacy.parameterRemovals.recent[0]?.removedParameters).toEqual(
        expect.arrayContaining(['utm_source', 'gclid']),
      );
      expect(
        finalState.events.some(
          (event) =>
            event.code === 'TRACKING_PARAMETERS_REMOVED' &&
            Array.isArray(event.removedParams) &&
            event.removedParams.includes('utm_source'),
        ),
      ).toBe(true);
      expect(
        finalState.events.some(
          (event) =>
            event.sourceList?.includes('curated tracker registry') &&
            event.sourceList.includes('analytics'),
        ),
      ).toBe(true);
      expect(finalState.events.some((event) => event.code === 'MALICIOUS_REQUEST_BLOCKED')).toBe(
        true,
      );

      // 10. Settings and dashboard expose the controls and feed provenance.
      const [dashboard] = await Promise.all([
        context.waitForEvent('page'),
        popup.getByRole('button', { name: 'Open full dashboard' }).click(),
      ]);
      await dashboard.waitForLoadState('domcontentloaded');
      await expect(
        dashboard.getByRole('heading', { name: 'Privacy engine and tracker defence' }),
      ).toBeVisible();
      await expect(dashboard.getByRole('switch', { name: 'Safe tracking-parameter removal' })).toBeVisible();
      await expect(dashboard.getByText('URLhaus Malicious Domains Blocklist').first()).toBeVisible();
      await expect(dashboard.getByText('Fingerprinting protection: what it does and does not cover')).toBeVisible();
      expect(popupErrors).toEqual([]);
    } finally {
      if (launched) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
