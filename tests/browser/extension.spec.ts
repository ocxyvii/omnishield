import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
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
  return page.evaluate(async (payload) => {
    return await chrome.runtime.sendMessage(payload);
  }, request);
}

async function badgeForActiveTab(worker: Worker): Promise<{ tabId: number | null; badge: string | null }> {
  return worker.evaluate(async () => {
    const tabs = await new Promise<chrome.tabs.Tab[]>((resolve) => {
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, (result) => resolve(result));
    });
    const tab = tabs[0];
    if (!tab || typeof tab.id !== 'number') {
      return { tabId: null, badge: null };
    }
    const badge = await new Promise<string>((resolve) => {
      chrome.action.getBadgeText({ tabId: tab.id as number }, (text) => resolve(text));
    });
    return { tabId: tab.id, badge };
  });
}

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console.error: ${message.text()}`);
    }
  });
  return errors;
}

test.describe('OmniShield Chrome extension', () => {
  let server: Server;
  let siteUrl: string;

  test.beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield Test Site</title></head><body><h1>Local test site</h1></body></html>',
      );
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    siteUrl = `http://127.0.0.1:${address.port}/`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  test('build output contains a valid Manifest V3 extension', async () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
      manifest_version: number;
      name: string;
      version: string;
      permissions: string[];
      host_permissions?: string[];
      optional_host_permissions?: string[];
      declarative_net_request?: {
        rule_resources: Array<{ id: string; enabled: boolean; path: string }>;
      };
      web_accessible_resources?: Array<{ resources: string[]; matches: string[] }>;
      action: { default_popup: string; default_title: string };
      background: { service_worker: string };
      options_ui: { page: string };
      content_scripts: Array<{ matches: string[]; js: string[] }>;
      icons: Record<string, string>;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('OmniShield');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect([...manifest.permissions].sort()).toEqual([
      'alarms',
      'declarativeNetRequest',
      'declarativeNetRequestFeedback',
      'storage',
      'tabs',
    ]);
    expect([...(manifest.host_permissions ?? [])].sort()).toEqual([
      'http://*/*',
      'https://*/*',
    ]);
    expect([...(manifest.optional_host_permissions ?? [])].sort()).toEqual([
      'http://*/*',
      'https://*/*',
    ]);
    expect(manifest.declarative_net_request?.rule_resources.map((item) => item.id)).toEqual([
      'advertising',
      'tracking',
      'analytics',
      'malvertising',
      'annoyances',
      'social',
    ]);
    expect(manifest.declarative_net_request?.rule_resources.every((item) => item.enabled)).toBe(true);
    for (const resource of manifest.declarative_net_request?.rule_resources ?? []) {
      const rules = JSON.parse(
        await readFile(path.join(EXTENSION_PATH, resource.path), 'utf8'),
      ) as Array<{ id: number; action: { type: string } }>;
      expect(rules.length).toBeGreaterThan(0);
      expect(rules.every((rule) => Number.isInteger(rule.id) && rule.id > 0)).toBe(true);
    }
    expect(manifest.web_accessible_resources).toEqual([
      { resources: ['redirect/*'], matches: ['<all_urls>'] },
    ]);
    expect(manifest.action.default_popup).toBe('popup.html');
    expect(manifest.action.default_title).toBe('OmniShield');
    expect(manifest.background.service_worker).toBe('background.js');
    expect(manifest.options_ui.page).toBe('options.html');
    expect(manifest.content_scripts).toHaveLength(1);
    expect(manifest.content_scripts[0]?.matches).toEqual(['http://*/*', 'https://*/*']);
    expect(manifest.content_scripts[0]?.js).toEqual(['content-scripts/content.js']);

    const filesToCheck = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      manifest.options_ui.page,
      'dashboard.html',
      'onboarding.html',
      ...manifest.content_scripts[0]!.js,
      ...Object.values(manifest.icons),
      'redirect/noop.js',
      'redirect/noop.txt',
      'redirect/noop.html',
      ...(manifest.declarative_net_request?.rule_resources.map((item) => item.path) ?? []),
    ];
    for (const file of filesToCheck) {
      await access(path.join(EXTENSION_PATH, file));
    }
  });

  test('loads unpacked, opens popup, saves settings and survives restart', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-browser-'));
    let launched: LaunchedExtension | null = null;

    try {
      launched = await launchExtension(userDataDir);
      let { context, extensionId } = launched;

      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors = watchPageErrors(popup);

      // First-run onboarding prompt and honest engine status are visible.
      await expect(popup.getByText('Finish setting up OmniShield')).toBeVisible();
      await expect(popup.getByText('Network engine active')).toBeVisible();
      await expect(popup.getByText('Unsupported page')).toBeVisible();

      // Global protection toggle actually reaches storage.
      const globalSwitch = popup.getByRole('switch', { name: 'Global protection' });
      await expect(globalSwitch).toHaveAttribute('aria-checked', 'true');
      await globalSwitch.click();
      await expect(globalSwitch).toHaveAttribute('aria-checked', 'false');
      const storedAfterToggle = await popup.evaluate(async () => {
        return await chrome.storage.local.get('omnishield.settings');
      });
      expect(
        (storedAfterToggle['omnishield.settings'] as { protectionEnabled: boolean })
          .protectionEnabled,
      ).toBe(false);

      // Settings page: allowlist and theme changes persist.
      const settingsPage = await openExtensionPage(context, extensionId, 'options.html');
      const settingsErrors = watchPageErrors(settingsPage);
      await expect(settingsPage.getByRole('heading', { name: 'Settings' })).toBeVisible();
      const settingsGlobal = settingsPage.getByRole('switch', { name: 'Global protection' });
      await expect(settingsGlobal).toHaveAttribute('aria-checked', 'false');
      await settingsGlobal.click();
      await expect(settingsGlobal).toHaveAttribute('aria-checked', 'true');

      await settingsPage.getByLabel('Add a site to the allowlist').fill('https://Example.com/path');
      await settingsPage.getByRole('button', { name: 'Add to allowlist' }).click();
      await expect(
        settingsPage.getByRole('button', { name: 'Remove example.com from allowlist' }),
      ).toBeVisible();

      await settingsPage.getByRole('button', { name: 'Light' }).click();
      await expect
        .poll(async () => settingsPage.evaluate(() => document.documentElement.dataset.theme))
        .toBe('light');

      // Onboarding can be completed and does not show again.
      const onboarding = await openExtensionPage(context, extensionId, 'onboarding.html');
      const onboardingErrors = watchPageErrors(onboarding);
      await expect(onboarding.getByRole('heading', { name: 'Welcome to OmniShield' })).toBeVisible();
      await expect(onboarding.getByText('Honest status:')).toBeVisible();
      await onboarding.getByRole('button', { name: 'Continue' }).click();
      await expect(
        onboarding.getByRole('heading', { name: 'Privacy and permissions' }),
      ).toBeVisible();
      await onboarding.getByRole('button', { name: 'Continue' }).click();
      await expect(
        onboarding.getByRole('heading', { name: 'Starting settings' }),
      ).toBeVisible();
      await onboarding.getByRole('button', { name: 'Finish setup' }).click();
      await expect(onboarding.getByRole('heading', { name: 'You are set' })).toBeVisible();

      await popup.reload();
      await expect(popup.getByText('Finish setting up OmniShield')).toHaveCount(0);
      await expect(popup.getByRole('switch', { name: 'Global protection' })).toHaveAttribute(
        'aria-checked',
        'true',
      );

      // Real browser active-tab behavior against a local HTTP site.
      const sitePage = await context.newPage();
      const siteErrors = watchPageErrors(sitePage);
      await sitePage.goto(siteUrl);
      await expect(sitePage.getByRole('heading', { name: 'Local test site' })).toBeVisible();

      await expect
        .poll(async () => {
          const response = (await sendFromPage(popup, { type: 'GET_STATE' })) as {
            ok: boolean;
            data?: { activeSite: { hostname: string | null; status: string; contentScriptReady: boolean } };
          };
          return response.ok ? response.data?.activeSite : null;
        })
        .toMatchObject({
          hostname: '127.0.0.1',
          status: 'protected',
          contentScriptReady: true,
        });

      await expect
        .poll(async () => (await badgeForActiveTab(launched!.worker)).badge)
        .toBe('ON');

      // Per-site pause changes real protection state and the toolbar badge.
      const pauseResponse = (await sendFromPage(popup, {
        type: 'SET_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: true,
      })) as {
        ok: boolean;
        data?: {
          settings: { pausedSites: string[] };
          activeSite: { status: string; protected: boolean; sitePaused: boolean };
        };
      };
      expect(pauseResponse.ok).toBe(true);
      expect(pauseResponse.data?.settings.pausedSites).toContain('127.0.0.1');
      expect(pauseResponse.data?.activeSite).toMatchObject({
        status: 'paused-site',
        protected: false,
        sitePaused: true,
      });
      await expect
        .poll(async () => (await badgeForActiveTab(launched!.worker)).badge)
        .toBe('OFF');

      // Resume the site so it is protected at the end of this phase.
      const resumeResponse = (await sendFromPage(popup, {
        type: 'SET_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: false,
      })) as { ok: boolean };
      expect(resumeResponse.ok).toBe(true);

      // Browser-internal pages are reported as unsupported.
      const internalPage = await context.newPage();
      await internalPage.goto('chrome://version').catch(async () => {
        await internalPage.goto('about:blank');
      });
      await internalPage.bringToFront();
      await expect
        .poll(async () => {
          const response = (await sendFromPage(popup, { type: 'GET_STATE' })) as {
            ok: boolean;
            data?: {
              activeSite: {
                supported: boolean;
                hostname: string | null;
                status: string;
                protected: boolean;
                contentScriptReady: boolean;
              };
            };
          };
          return response.ok ? response.data?.activeSite : null;
        })
        .toMatchObject({
          supported: false,
          hostname: null,
          status: 'unsupported',
          protected: false,
          contentScriptReady: false,
        });
      await expect
        .poll(async () => (await badgeForActiveTab(launched!.worker)).badge)
        .toBe('');

      // Put a site back in front and leave it in the allowlist for the restart check.
      await sitePage.bringToFront();
      await sendFromPage(popup, {
        type: 'SET_SITE_PAUSED',
        hostname: '127.0.0.1',
        paused: true,
      });

      expect(popupErrors).toEqual([]);
      expect(settingsErrors).toEqual([]);
      expect(onboardingErrors).toEqual([]);
      expect(siteErrors).toEqual([]);

      // Restart the browser with the same profile. Critical state must recover from storage.
      await context.close();
      launched = await launchExtension(userDataDir);
      context = launched.context;
      extensionId = launched.extensionId;

      const restartedPopup = await openExtensionPage(context, extensionId, 'popup.html');
      const restartedErrors = watchPageErrors(restartedPopup);
      await expect(restartedPopup.getByText('Finish setting up OmniShield')).toHaveCount(0);
      await expect(restartedPopup.getByRole('switch', { name: 'Global protection' })).toHaveAttribute(
        'aria-checked',
        'true',
      );

      const persisted = await restartedPopup.evaluate(async () => {
        return await chrome.storage.local.get('omnishield.settings');
      });
      expect(persisted['omnishield.settings']).toMatchObject({
        protectionEnabled: true,
        pausedSites: ['127.0.0.1', 'example.com'],
        theme: 'light',
        onboardingComplete: true,
      });

      // Paused site recovers after the worker restarts and the page is opened again.
      const restartedSite = await context.newPage();
      await restartedSite.goto(siteUrl);
      await expect
        .poll(async () => {
          const response = (await sendFromPage(restartedPopup, { type: 'GET_STATE' })) as {
            ok: boolean;
            data?: { activeSite: { hostname: string | null; status: string } };
          };
          return response.ok ? response.data?.activeSite : null;
        })
        .toMatchObject({
          hostname: '127.0.0.1',
          status: 'paused-site',
        });
      await expect
        .poll(async () => (await badgeForActiveTab(launched!.worker)).badge)
        .toBe('OFF');
      expect(restartedErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
