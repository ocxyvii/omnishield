import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const EXTENSION_PATH = path.resolve(process.cwd(), 'dist/firefox');
const GECKODRIVER =
  process.env.GECKODRIVER ?? '/tmp/omni-browsers/geckodriver/geckodriver';
const FIREFOX_BIN =
  process.env.FIREFOX_BINARY ??
  (existsSync('/tmp/omni-browsers/firefox/Firefox.app/Contents/MacOS/firefox')
    ? '/tmp/omni-browsers/firefox/Firefox.app/Contents/MacOS/firefox'
    : path.join(
        process.env.HOME ?? '',
        'Library/Caches/ms-playwright/firefox-1522/firefox/Nightly.app/Contents/MacOS/firefox',
      ));

interface Response {
  ok: boolean;
  data?: StateData;
  error?: { code: string; message: string };
}

interface StateData {
  capabilities: {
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
    storageBehavior: string;
    contentScripts: { hostAccessNote: string };
    notes: string[];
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
  };
  settings: {
    theme: string;
    pausedSites: string[];
    cosmeticDisabledSites: string[];
    temporaryCosmeticExceptions: Array<{ hostname: string }>;
    safeParameterRemovalEnabled: boolean;
  };
  blockingActivity: {
    implemented: boolean;
    feedbackAvailable: boolean;
    currentTabNetworkBlocked: number | null;
    sessionNetworkBlocked: number | null;
  };
  cosmetic: { enabled: boolean; pauseReason: string | null };
  filterEngine: {
    categories: { tracking: boolean };
    stats: {
      activeRulesets: string[];
      staticRuleCount: number;
      dynamicRuleCount: number;
      updateFailures: number;
      lastDeploymentStatus: string;
      lastDeploymentMessage: string;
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

interface Driver {
  base: string;
  sessionId: string;
  process: ChildProcess;
  profile: string;
  logs: string[];
  browserVersion: string;
}

async function request(
  base: string,
  method: string,
  route: string,
  body?: unknown,
): Promise<unknown> {
  const requiresBody = body !== undefined || method === 'POST' || method === 'PUT';
  const response = await fetch(base + route, {
    method,
    headers: { 'content-type': 'application/json' },
    body: requiresBody ? JSON.stringify(body ?? {}) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const payload = (await response.json()) as { value?: unknown };
  const value = payload.value;
  if (!response.ok || (value && typeof value === 'object' && 'error' in value)) {
    throw new Error(`WebDriver ${method} ${route} failed: ${JSON.stringify(value)}`);
  }
  return value;
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', () => resolve()));
  const address = probe.address();
  const port = address && typeof address !== 'string' ? address.port : 4460;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

async function startSession(profile: string): Promise<Driver> {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const logs: string[] = [];
  const process = spawn(GECKODRIVER, ['--port', String(port), '--allow-system-access'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...globalThis.process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  process.stdout?.on('data', (chunk: Buffer) => logs.push(chunk.toString()));
  process.stderr?.on('data', (chunk: Buffer) => logs.push(chunk.toString()));
  await new Promise((resolve) => setTimeout(resolve, 800));
  try {
    const session = (await request(base, 'POST', '/session', {
      capabilities: {
        alwaysMatch: {
          browserName: 'firefox',
          'moz:firefoxOptions': {
            binary: FIREFOX_BIN,
            args: ['-headless', '-profile', profile],
            prefs: {
              'extensions.manifestV3.enabled': true,
              'extensions.autoDisableScopes': 0,
              'extensions.enabledScopes': 5,
            },
          },
        },
      },
    })) as { sessionId: string; capabilities: { browserVersion?: string } };
    const driver: Driver = {
      base,
      sessionId: session.sessionId,
      process,
      profile,
      logs,
      browserVersion: session.capabilities.browserVersion ?? 'unknown',
    };
    await request(base, 'POST', `/session/${driver.sessionId}/timeouts`, {
      script: 30_000,
      pageLoad: 30_000,
      implicit: 0,
    });
    return driver;
  } catch (error) {
    process.kill();
    throw new Error(`${String(error)}\n${logs.join('').slice(-2000)}`);
  }
}

class FirefoxDriver {
  currentHandle = '';
  popupHandle = '';
  siteHandle = '';
  addonUuid = '';
  browserVersion = '';

  constructor(readonly driver: Driver) {}

  async call(method: string, route: string, body?: unknown): Promise<unknown> {
    return await request(this.driver.base, method, `/session/${this.driver.sessionId}${route}`, body);
  }

  async switchTo(handle: string): Promise<void> {
    if (this.currentHandle !== handle) {
      await this.call('POST', '/window', { handle });
      this.currentHandle = handle;
    }
  }

  async openTab(url: string): Promise<string> {
    const created = (await this.call('POST', '/window/new', { type: 'tab' })) as { handle: string };
    await this.switchTo(created.handle);
    await this.call('POST', '/url', { url });
    return created.handle;
  }

  async script<T>(body: string): Promise<T> {
    const wrapped = `const done = arguments[arguments.length - 1];
      (async () => { ${body} })().then(
        (value) => done({ ok: true, value }),
        (error) => done({ ok: false, error: String((error && error.stack) || error) }),
      );`;
    const result = (await this.call('POST', '/execute/async', { script: wrapped, args: [] })) as
      | { ok: true; value: T }
      | { ok: false; error: string };
    if (!result.ok) {
      throw new Error(result.error);
    }
    return result.value;
  }

  async send(request: unknown): Promise<Response> {
    await this.switchTo(this.popupHandle);
    return await this.script<Response>(`return await browser.runtime.sendMessage(${JSON.stringify(request)});`);
  }

  async waitForState(predicate: (state: StateData) => boolean): Promise<StateData> {
    await expect
      .poll(async () => {
        const response = await this.send({ type: 'GET_STATE' });
        return response.ok && response.data ? predicate(response.data) : false;
      })
      .toBe(true);
    const response = await this.send({ type: 'GET_STATE' });
    if (!response.ok || !response.data) {
      throw new Error(`Could not load state: ${response.error?.message ?? 'unknown error'}`);
    }
    return response.data;
  }

  async navigateSite(url: string): Promise<void> {
    await this.switchTo(this.siteHandle);
    await this.call('POST', '/url', { url });
  }

  async siteScript<T>(body: string): Promise<T> {
    await this.switchTo(this.siteHandle);
    return await this.script<T>(body);
  }

  async siteUrl(): Promise<string> {
    await this.switchTo(this.siteHandle);
    return (await this.call('GET', '/url')) as string;
  }

  async popupText(): Promise<string> {
    await this.switchTo(this.popupHandle);
    return await this.script<string>('return document.body ? document.body.innerText : "";');
  }
}

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

function htmlPage(body: string, runScript = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield Firefox compatibility page</title></head><body><h1>Firefox compatibility page</h1>${body}<script>${runScript}</script></body></html>`;
}

test.describe('OmniShield Firefox build', () => {
  let server: Server;
  let siteUrl = '';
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
          `[Adblock Plus 2.0]\n! Title: Firefox Compatibility URL List\n! Licence: CC0-1.0\n${listRule}$script\n`,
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
      if (pathname === '/track/pixel.png') {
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
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(htmlPage('<p id="landing">Landing page</p>'));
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

  test('loads the Firefox build and runs filtering, privacy, storage, exceptions and diagnostics', async () => {
    test.skip(!existsSync(GECKODRIVER), `geckodriver is missing at ${GECKODRIVER}.`);
    test.skip(!existsSync(FIREFOX_BIN), `Firefox binary is missing at ${FIREFOX_BIN}.`);
    test.skip(!existsSync(EXTENSION_PATH), `Build output is missing: ${EXTENSION_PATH}`);

    const profile = await mkdtemp(path.join(tmpdir(), 'omnishield-firefox-compat-'));
    await writeFile(
      path.join(profile, 'user.js'),
      [
        'user_pref("extensions.manifestV3.enabled", true);',
        'user_pref("extensions.autoDisableScopes", 0);',
        'user_pref("extensions.enabledScopes", 5);',
      ].join('\n'),
    );
    await writeFile(
      path.join(profile, 'extension-preferences.json'),
      JSON.stringify({
        'omnishield@omnitrust.africa': {
          permissions: [],
          origins: ['http://*/*', 'https://*/*'],
        },
      }),
    );

    let driver: FirefoxDriver | null = null;
    try {
      const session = await startSession(profile);
      driver = new FirefoxDriver(session);
      const addon = await request(
        session.base,
        'POST',
        `/session/${session.sessionId}/moz/addon/install`,
        { path: EXTENSION_PATH, temporary: true },
      );
      expect(addon).toBe('omnishield@omnitrust.africa');

      // Read the extension UUID from the profile that Firefox wrote.
      const prefsStart = Date.now();
      let uuid = '';
      while (Date.now() - prefsStart < 10_000 && !uuid) {
        const prefs = await readFile(path.join(profile, 'prefs.js'), 'utf8').catch(() => '');
        const line = prefs.split('\n').find((item) => item.includes('extensions.webextensions.uuids'));
        const outer = line?.match(/user_pref\("extensions\.webextensions\.uuids", "(.*)"\);/);
        if (outer) {
          const map = JSON.parse(JSON.parse(`"${outer[1]}"`)) as Record<string, string>;
          uuid = map['omnishield@omnitrust.africa'] ?? '';
        }
        if (!uuid) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      expect(uuid).not.toBe('');
      driver.addonUuid = uuid;
      driver.browserVersion = session.browserVersion;
      driver.currentHandle = (await driver.call('GET', '/window')) as string;
      driver.popupHandle = driver.currentHandle;
      driver.siteHandle = await driver.openTab('about:blank');
      await driver.switchTo(driver.popupHandle);
      await driver.call('POST', '/url', { url: `moz-extension://${uuid}/popup.html` });
      await expect
        .poll(async () => await driver!.popupText(), { timeout: 15_000 })
        .toContain('Network engine active');

      const initial = await driver.waitForState(
        (state) =>
          state.filterEngine.stats.activeRulesets.length === 6 &&
          state.filterEngine.stats.staticRuleCount === 24 &&
          state.privacy.parameterRuleCount === 1 &&
          state.privacy.maliciousDomainRuleCount >= 15 &&
          ['applied', 'unchanged'].includes(state.filterEngine.stats.lastDeploymentStatus),
      );
      expect(initial.capabilities).toMatchObject({
        browser: 'firefox',
        browserLabel: 'Mozilla Firefox',
        engine: 'gecko',
        manifestVersion: 3,
        storage: true,
        tabs: true,
        actionBadge: true,
        declarativeNetRequest: true,
        dnrFeedback: false,
      });
      expect(initial.capabilities.networkFiltering).toMatchObject({
        staticRulesets: true,
        dynamicRules: true,
        sessionRules: true,
        regexRules: true,
        redirectTransform: true,
        debugFeedback: false,
      });
      expect(initial.capabilities.networkFiltering.maxStaticRules ?? 0).toBeGreaterThanOrEqual(30000);
      expect(initial.capabilities.networkFiltering.maxDynamicRules ?? 0).toBeGreaterThanOrEqual(5000);
      expect(initial.capabilities.networkFiltering.maxSessionRules ?? 0).toBeGreaterThanOrEqual(5000);
      expect(initial.capabilities.networkFiltering.maxRegexRules ?? 0).toBeGreaterThanOrEqual(1000);
      expect(initial.capabilities.networkFiltering.maxEnabledStaticRulesets ?? 0).toBeGreaterThanOrEqual(6);
      expect(initial.capabilities.unsupportedFeatures).toContain(
        'Rule-match debug feedback is not available. Live network counters show Unavailable, not zero.',
      );
      expect(initial.capabilities.contentScripts.hostAccessNote).toContain('grant site access');
      expect(initial.capabilities.notes.some((note) => note.includes('background event page'))).toBe(true);
      expect(initial.privacy).toMatchObject({
        trackerRuleCount: 42,
        fingerprintingRuleCount: 3,
        parameterRuleCount: 1,
      });
      expect(initial.blockingActivity).toMatchObject({
        implemented: false,
        feedbackAvailable: false,
        currentTabNetworkBlocked: null,
        sessionNetworkBlocked: null,
      });
      console.log(
        '[compat-firefox-capabilities]',
        JSON.stringify({
          browserVersion: driver.browserVersion,
          uuid,
          capabilities: initial.capabilities,
          stats: initial.filterEngine.stats,
        }),
      );

      // Static network blocking and cosmetic filtering.
      await driver.navigateSite(`${siteUrl}/page?run=static`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display === 'none' || el.getAttribute('data-omni-cosmetic-hidden') === 'true';
          `),
        )
        .toBe(true);
      expect(
        await driver.siteScript<boolean>(`
          const el = document.querySelector('.content');
          if (!el) return false;
          const style = getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        `),
      ).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/ads/banner.js?run=static'))).toBe(false);
      expect(served.some((url) => url.startsWith('/track/pixel.png?run=static'))).toBe(false);
      expect(served.some((url) => url.startsWith('/content/ok.js?run=static'))).toBe(true);
      expect(
        await driver.siteScript<number>('return Number(window.__badLoaded || 0);'),
      ).toBe(0);

      // Cosmetic site exception, temporary exception and allowlist storage.
      expect(
        (await driver.send({ type: 'SET_COSMETIC_SITE_PAUSED', hostname: '127.0.0.1', paused: true })).ok,
      ).toBe(true);
      await driver.waitForState((state) => state.settings.cosmeticDisabledSites.includes('127.0.0.1'));
      await driver.navigateSite(`${siteUrl}/page?run=cospause`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
          `),
        )
        .toBe(true);
      expect(
        (await driver.send({ type: 'SET_COSMETIC_SITE_PAUSED', hostname: '127.0.0.1', paused: false })).ok,
      ).toBe(true);
      await driver.waitForState((state) => !state.settings.cosmeticDisabledSites.includes('127.0.0.1'));

      expect(
        (await driver.send({ type: 'SET_TEMPORARY_COSMETIC_EXCEPTION', hostname: '127.0.0.1', minutes: 30 })).ok,
      ).toBe(true);
      await driver.waitForState((state) =>
        state.settings.temporaryCosmeticExceptions.some((entry) => entry.hostname === '127.0.0.1'),
      );
      await driver.navigateSite(`${siteUrl}/page?run=costemp`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
          `),
        )
        .toBe(true);
      expect(
        (await driver.send({ type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION', hostname: '127.0.0.1' })).ok,
      ).toBe(true);
      await driver.waitForState((state) => state.settings.temporaryCosmeticExceptions.length === 0);
      await driver.navigateSite(`${siteUrl}/page?run=costempclear`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display === 'none' || el.getAttribute('data-omni-cosmetic-hidden') === 'true';
          `),
        )
        .toBe(true);

      expect((await driver.send({ type: 'SET_SITE_PAUSED', hostname: '127.0.0.1', paused: true })).ok).toBe(true);
      await driver.waitForState((state) => state.settings.pausedSites.includes('127.0.0.1'));
      await driver.navigateSite(`${siteUrl}/page?run=allowpause`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
          `),
        )
        .toBe(true);
      expect((await driver.send({ type: 'SET_SITE_PAUSED', hostname: '127.0.0.1', paused: false })).ok).toBe(true);
      await driver.waitForState((state) => !state.settings.pausedSites.includes('127.0.0.1'));
      await driver.navigateSite(`${siteUrl}/page?run=allowresume`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect
        .poll(() =>
          driver!.siteScript<boolean>(`
            const el = document.querySelector('.ad-banner');
            if (!el) return false;
            const style = getComputedStyle(el);
            return style.display === 'none' || el.getAttribute('data-omni-cosmetic-hidden') === 'true';
          `),
        )
        .toBe(true);

      // Dynamic custom rule.
      expect((await driver.send({ type: 'SET_CUSTOM_RULES', text: '/custom/blocked.js$script' })).ok).toBe(true);
      await driver.waitForState(
        (state) =>
          state.filterEngine.stats.dynamicRuleCount === 1 &&
          ['applied', 'unchanged'].includes(state.filterEngine.stats.lastDeploymentStatus),
      );
      await driver.navigateSite(`${siteUrl}/custom-page?run=custom`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/custom/blocked.js?run=custom'))).toBe(false);
      expect((await driver.send({ type: 'SET_CUSTOM_RULES', text: '' })).ok).toBe(true);
      await driver.waitForState((state) => state.filterEngine.stats.dynamicRuleCount === 0);

      // URL subscription add, failed refresh keeps last good rules, successful refresh replaces them.
      const add = await driver.send({
        type: 'ADD_SUBSCRIPTION_URL',
        url: `${siteUrl}/list.txt`,
        category: 'analytics',
      });
      expect(add.ok, add.error?.message).toBe(true);
      const afterAdd = await driver.waitForState((state) => state.filterEngine.stats.dynamicRuleCount === 1);
      const subscription = afterAdd.filterEngine.subscriptions.find((item) => item.sourceType === 'url');
      expect(subscription).toBeTruthy();
      const subId = subscription!.id;

      await driver.navigateSite(`${siteUrl}/sub-blocked?run=url1`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/url-blocked.js?run=url1'))).toBe(false);

      failList = true;
      const failedRefresh = await driver.send({ type: 'REFRESH_SUBSCRIPTION', id: subId });
      expect(failedRefresh).toMatchObject({ ok: false, error: { code: 'SUBSCRIPTION_FAILED' } });
      const afterFailure = await driver.waitForState(
        (state) => state.filterEngine.stats.updateFailures >= 1 && state.filterEngine.stats.dynamicRuleCount === 1,
      );
      expect(afterFailure.filterEngine.subscriptions.find((item) => item.id === subId)?.status).toBe('update-failed');
      expect(['applied', 'unchanged']).toContain(afterFailure.filterEngine.stats.lastDeploymentStatus);
      await driver.navigateSite(`${siteUrl}/sub-blocked?run=urlfail`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/url-blocked.js?run=urlfail'))).toBe(false);

      failList = false;
      listRule = '/url-updated.js';
      const refreshed = await driver.send({ type: 'REFRESH_SUBSCRIPTION', id: subId });
      expect(refreshed.ok, refreshed.error?.message).toBe(true);
      await driver.waitForState(
        (state) =>
          state.filterEngine.subscriptions.find((item) => item.id === subId)?.status === 'ok' &&
          state.filterEngine.stats.dynamicRuleCount === 1,
      );
      await driver.navigateSite(`${siteUrl}/sub-updated?run=url2`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/url-updated.js?run=url2'))).toBe(false);
      await driver.navigateSite(`${siteUrl}/sub-blocked?run=url2`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect.poll(() => served.some((url) => url.startsWith('/url-blocked.js?run=url2'))).toBe(true);
      expect((await driver.send({ type: 'REMOVE_SUBSCRIPTION', id: subId })).ok).toBe(true);
      await driver.waitForState((state) => state.filterEngine.stats.dynamicRuleCount === 0);

      // Category toggle controls tracking rules in the browser.
      expect((await driver.send({ type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: false })).ok).toBe(true);
      await driver.waitForState((state) => !state.filterEngine.stats.activeRulesets.includes('tracking'));
      await driver.navigateSite(`${siteUrl}/tracker-only?run=trackoff`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await expect.poll(() => served.some((url) => url.startsWith('/track/pixel.png?run=trackoff'))).toBe(true);

      expect((await driver.send({ type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: true })).ok).toBe(true);
      await driver.waitForState(
        (state) =>
          state.filterEngine.stats.activeRulesets.includes('tracking') &&
          state.privacy.trackerRuleCount > 20,
      );
      await driver.navigateSite(`${siteUrl}/tracker-only?run=trackon`);
      await expect
        .poll(() => driver!.siteScript<boolean>('return Boolean(window.__controlLoaded);'))
        .toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(served.some((url) => url.startsWith('/track/pixel.png?run=trackon'))).toBe(false);

      // Safe parameter removal uses Firefox session redirect rules.
      await driver.navigateSite(`${siteUrl}/landing?utm_source=news&item=42&gclid=abc123&size=M#reviews`);
      await expect
        .poll(async () => {
          const current = new URL(await driver!.siteUrl());
          return `${current.search}|${current.hash}`;
        })
        .toBe('?item=42&size=M|#reviews');
      expect(served.some((url) => url.startsWith('/landing?item=42&size=M'))).toBe(true);
      expect(served.some((url) => url.includes('utm_source=news'))).toBe(false);

      expect(
        (await driver.send({ type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: '127.0.0.1', excepted: true })).ok,
      ).toBe(true);
      await driver.waitForState((state) => state.privacy.parameterExceptionSites.includes('127.0.0.1'));
      await driver.navigateSite(`${siteUrl}/landing?utm_source=news&item=42&run=parexc#reviews`);
      await expect
        .poll(async () => new URL(await driver!.siteUrl()).searchParams.get('utm_source'))
        .toBe('news');
      expect(served.some((url) => url.startsWith('/landing?utm_source=news&item=42&run=parexc'))).toBe(true);
      expect(
        (await driver.send({ type: 'SET_PARAMETER_SITE_EXCEPTION', hostname: '127.0.0.1', excepted: false })).ok,
      ).toBe(true);
      await driver.waitForState((state) => !state.privacy.parameterExceptionSites.includes('127.0.0.1'));

      await driver.navigateSite(`${siteUrl}/landing?utm_source=news&item=42&run=param2`);
      await expect
        .poll(async () => new URL(await driver!.siteUrl()).searchParams.has('utm_source'))
        .toBe(false);

      expect((await driver.send({ type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: false })).ok).toBe(true);
      await driver.waitForState((state) => state.privacy.parameterRuleCount === 0);
      await driver.navigateSite(`${siteUrl}/landing?utm_source=news&item=42&run=paramoff`);
      await expect
        .poll(async () => new URL(await driver!.siteUrl()).searchParams.get('utm_source'))
        .toBe('news');
      expect((await driver.send({ type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: true })).ok).toBe(true);
      await driver.waitForState((state) => state.privacy.parameterRuleCount === 1);
      await driver.navigateSite(`${siteUrl}/landing?utm_source=news&item=42&run=paramon`);
      await expect
        .poll(async () => new URL(await driver!.siteUrl()).searchParams.has('utm_source'))
        .toBe(false);

      // Storage: theme is written to browser.storage.local and survives an extension page reload.
      expect((await driver.send({ type: 'SET_THEME', theme: 'dark' })).ok).toBe(true);
      const stored = await driver.script<{ 'omnishield.settings'?: { theme?: string } }>(
        `return await browser.storage.local.get('omnishield.settings');`,
      );
      expect(stored['omnishield.settings']?.theme).toBe('dark');
      await driver.switchTo(driver.popupHandle);
      await driver.call('POST', '/refresh');
      await expect
        .poll(async () => await driver!.popupText(), { timeout: 15_000 })
        .toContain('Network engine active');
      const afterReload = await driver.waitForState((state) => state.settings.theme === 'dark');
      expect(afterReload.settings.theme).toBe('dark');
      await expect
        .poll(() => driver!.script<string>('return document.documentElement.dataset.theme || "";'))
        .toBe('dark');

      // Background event page wake: leave the extension page, then return and read state again.
      await driver.navigateSite('about:blank');
      await driver.switchTo(driver.popupHandle);
      await driver.call('POST', '/url', { url: `moz-extension://${uuid}/popup.html` });
      await expect
        .poll(async () => await driver!.popupText(), { timeout: 15_000 })
        .toContain('Network engine active');
      const afterWake = await driver.waitForState((state) => state.settings.theme === 'dark');
      expect(afterWake.filterEngine.stats.staticRuleCount).toBe(24);
      expect((await driver.send({ type: 'SET_THEME', theme: 'system' })).ok).toBe(true);

      // Diagnostics contain real lifecycle, list and exception events. Network feedback is honestly absent.
      const finalState = await driver.waitForState((state) => state.events.length > 0);
      const codes = finalState.events.map((event) => event.code);
      expect(codes).toEqual(
        expect.arrayContaining([
          'SUBSCRIPTION_ADDED',
          'SUBSCRIPTION_UPDATED',
          'SUBSCRIPTION_REMOVED',
          'COSMETIC_SITE_CHANGED',
          'TEMPORARY_COSMETIC_EXCEPTION',
          'RULES_DEPLOYED',
          'SITE_PROTECTION_CHANGED',
          'THEME_CHANGED',
        ]),
      );
      expect(finalState.blockingActivity.feedbackAvailable).toBe(false);
      expect(finalState.blockingActivity.sessionNetworkBlocked).toBeNull();

      // Dashboard renders the browser capability report and the unsupported feature note.
      const dashboardHandle = await driver.openTab(`moz-extension://${uuid}/dashboard.html`);
      await driver.switchTo(dashboardHandle);
      await expect
        .poll(async () => await driver!.script<string>('return document.body ? document.body.innerText : "";'), {
          timeout: 15_000,
        })
        .toContain('Mozilla Firefox');
      const dashboardText = await driver.script<string>('return document.body ? document.body.innerText : "";');
      expect(dashboardText).toContain('Manifest version');
      expect(dashboardText).toContain('Rule quotas');
      expect(dashboardText).toContain('Rule-match feedback');
      expect(dashboardText).toContain('Not available');
      expect(dashboardText).toContain('Unsupported or limited in this browser');
      expect(dashboardText).toContain(
        'Rule-match debug feedback is not available. Live network counters show Unavailable, not zero.',
      );
      expect(dashboardText).toContain('Safari is not built or tested in Stage 7');
    } finally {
      if (driver) {
        await request(driver.driver.base, 'DELETE', `/session/${driver.driver.sessionId}`).catch(() => undefined);
        driver.driver.process.kill();
        if (process.env.OMNISHIELD_DEBUG_FIREFOX === '1') {
          console.log(driver.driver.logs.join('').slice(-4000));
        }
      }
      await rm(profile, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
