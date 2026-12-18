import { mkdtemp, readFile, rm } from 'node:fs/promises';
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

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console.error: ${message.text()}`);
    }
  });
  return errors;
}

test.describe('OmniShield Stage 6 user experience', () => {
  let server: Server;
  let siteUrl: string;

  test.beforeAll(async () => {
    const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    server = createServer((request, response) => {
      const parsed = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (parsed.pathname === '/ads/banner.js') {
        response.writeHead(200, { 'content-type': 'application/javascript' });
        response.end('window.__adLoaded = true;');
        return;
      }
      if (parsed.pathname === '/track/pixel.png') {
        response.writeHead(200, { 'content-type': 'image/gif', 'cache-control': 'no-store' });
        response.end(pixel);
        return;
      }
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield UI Test Page</title></head><body><h1>UI test page</h1><div class="ad-slot">Ad</div><script src="/ads/banner.js"></script><img src="/track/pixel.png" alt=""></body></html>',
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test server did not provide a port.');
    }
    siteUrl = `http://127.0.0.1:${address.port}/`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  test('popup shows live counters, site state, quick controls and opens the dashboard', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-ui-popup-'));
    let launched: LaunchedExtension | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors = watchPageErrors(popup);

      const sitePage = await context.newPage();
      const siteErrors = watchPageErrors(sitePage);
      await sitePage.goto(siteUrl);
      await sitePage.bringToFront();
      await expect.poll(async () => popup.getByText('127.0.0.1', { exact: true }).count()).toBeGreaterThan(0);

      await expect(popup.getByTestId('activity-session-network-value')).not.toHaveText('Unavailable');
      await expect
        .poll(async () => Number(await popup.getByTestId('activity-current-tab-network-value').textContent()))
        .toBeGreaterThan(0);
      await expect
        .poll(async () => Number(await popup.getByTestId('activity-session-network-value').textContent()))
        .toBeGreaterThan(0);
      await expect
        .poll(async () => Number(await popup.getByTestId('activity-current-tab-trackers-value').textContent()))
        .toBeGreaterThan(0);
      await expect(popup.getByText('Scope: Current tab, since extension worker started')).toBeVisible();
      await expect(popup.getByText('Scope: Browser session, since extension worker started')).toBeVisible();
      await expect(popup.getByText('Tracking protection')).toBeVisible();
      await expect(popup.getByText('Rule-match feedback available')).toBeVisible();
      await expect(popup.getByText('Protected', { exact: true })).toBeVisible();
      await expect(popup.getByText('Network engine active')).toBeVisible();

      // Quick pause and resume.
      const globalSwitch = popup.getByRole('switch', { name: 'Global protection' });
      await popup.getByRole('button', { name: 'Pause all protection' }).click();
      await expect(globalSwitch).toHaveAttribute('aria-checked', 'false');
      await popup.getByRole('button', { name: 'Resume all protection' }).click();
      await expect(globalSwitch).toHaveAttribute('aria-checked', 'true');

      // Quick allowlist action and recovery.
      const siteSwitch = popup.getByRole('switch', { name: 'Protection on this site' });
      await popup.getByRole('button', { name: 'Add to allowlist' }).click();
      await expect(siteSwitch).toHaveAttribute('aria-checked', 'false');
      await expect(popup.getByRole('button', { name: 'Remove from allowlist' })).toBeVisible();
      await popup.getByRole('button', { name: 'Remove from allowlist' }).click();
      await expect(siteSwitch).toHaveAttribute('aria-checked', 'true');

      // The full dashboard link opens the dashboard page.
      const [dashboard] = await Promise.all([
        context.waitForEvent('page'),
        popup.getByRole('button', { name: 'Open full dashboard' }).click(),
      ]);
      const dashboardErrors = watchPageErrors(dashboard);
      await dashboard.waitForLoadState('domcontentloaded');
      expect(dashboard.url()).toContain('/dashboard.html');
      await expect(dashboard.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

      // Real blocked requests are visible as local diagnostics with their metadata.
      await expect(dashboard.getByText('REQUEST_BLOCKED').first()).toBeVisible();
      await expect(dashboard.getByText('Matched rule').first()).toBeVisible();
      await expect(dashboard.getByText('Request category').first()).toBeVisible();
      await expect(dashboard.getByText('Source list').first()).toBeVisible();
      await expect(dashboard.getByText('Blocking reason').first()).toBeVisible();
      await expect(dashboard.getByText('Site context').first()).toBeVisible();
      await expect(dashboard.getByText('127.0.0.1').first()).toBeVisible();
      await expect(dashboard.getByText('Threat-feed matches').first()).toBeVisible();
      await expect(dashboard.getByText('Threat-feed matches').first()).toContainText('Threat-feed matches');

      expect(popupErrors).toEqual([]);
      expect(siteErrors.filter((error) => !error.includes('ERR_BLOCKED_BY_CLIENT'))).toEqual([]);
      expect(dashboardErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  test('dashboard, settings, import/export, reset and offline controls work', async () => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-ui-controls-'));
    let launched: LaunchedExtension | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const dashboard = await openExtensionPage(context, extensionId, 'dashboard.html');
      const dashboardErrors = watchPageErrors(dashboard);
      await expect(dashboard.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

      for (const heading of [
        'Overview',
        'Protection',
        'Websites',
        'Filter lists',
        'Diagnostics',
        'Settings',
      ]) {
        await expect(
          dashboard.getByRole('heading', { name: heading, exact: true }).first(),
        ).toBeVisible();
      }

      // Protection categories are independent controls.
      for (const label of [
        'Ads',
        'Trackers',
        'Malicious advertising infrastructure',
        'Annoyances',
        'Custom filters',
      ]) {
        await expect(dashboard.getByRole('switch', { name: label, exact: true })).toBeVisible();
      }
      const adsSwitch = dashboard.getByRole('switch', { name: 'Ads', exact: true });
      await adsSwitch.click();
      await expect(adsSwitch).toHaveAttribute('aria-checked', 'false');
      await adsSwitch.click();
      await expect(adsSwitch).toHaveAttribute('aria-checked', 'true');

      // Websites: allowlist search and recovery from accidental blocking.
      await dashboard.getByLabel('Add a site to the allowlist').fill('https://Example.org/path');
      await dashboard.getByRole('button', { name: 'Add to allowlist' }).click();
      await expect(
        dashboard.getByRole('button', { name: 'Remove example.org from allowlist' }),
      ).toBeVisible();
      await dashboard.getByLabel('Search allowlisted sites').fill('example');
      await expect(
        dashboard.getByRole('button', { name: 'Remove example.org from allowlist' }),
      ).toBeVisible();
      await dashboard.getByLabel('Search allowlisted sites').fill('no-match');
      await expect(dashboard.getByText('No allowlisted sites match this search.')).toBeVisible();
      await dashboard.getByLabel('Search allowlisted sites').fill('');
      await dashboard.getByRole('button', { name: 'Remove example.org from allowlist' }).click();
      await expect(
        dashboard.getByRole('button', { name: 'Remove example.org from allowlist' }),
      ).toHaveCount(0);

      // Filter lists: search, import, confirmation before remove, and custom rules.
      await dashboard.getByLabel('Search filter lists').fill('Tracking');
      await expect(dashboard.getByRole('article', { name: 'OmniShield Demo Tracking List' })).toBeVisible();
      await expect(dashboard.getByText(/Showing 1 of \d+ lists/)).toBeVisible();
      await dashboard.getByLabel('Search filter lists').fill('');

      await dashboard.locator('#filter-file').setInputFiles({
        name: 'ui-test-list.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          '[Adblock Plus 2.0]\n! Title: UI Test List\n! Licence: CC0-1.0\n/ui-test-blocked.js$script\n',
        ),
      });
      await expect(dashboard.getByRole('article', { name: 'UI Test List' })).toBeVisible();
      const uiList = dashboard.getByRole('article', { name: 'UI Test List' });
      await uiList.getByRole('button', { name: 'Remove', exact: true }).click();
      await uiList.getByRole('button', { name: 'Confirm remove' }).click();
      await expect(dashboard.getByRole('article', { name: 'UI Test List' })).toHaveCount(0);

      await dashboard.getByLabel('Custom filter rules', { exact: false }).fill('||custom.example.test^');
      await dashboard.getByRole('button', { name: 'Save custom rules' }).click();
      await expect(dashboard.getByText('Custom rules saved.').first()).toBeVisible();
      await dashboard.getByRole('button', { name: 'Clear custom rules' }).click();
      await dashboard.getByRole('button', { name: 'Confirm clear custom rules' }).click();
      await expect(dashboard.getByText('Custom rules saved.').first()).toBeVisible();

      // Diagnostics: filters, pagination and confirmation before clear.
      await dashboard.evaluate(async () => {
        for (let index = 0; index < 22; index += 1) {
          await chrome.runtime.sendMessage({
            type: 'SET_THEME',
            theme: index % 2 === 0 ? 'light' : 'dark',
          });
        }
      });
      await dashboard.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(dashboard.getByText(/Page 1 of \d+/)).toBeVisible();
      await dashboard.getByRole('button', { name: 'Next page' }).click();
      await expect(dashboard.getByText(/Page 2 of \d+/)).toBeVisible();
      await dashboard.getByLabel('Search diagnostics').fill('THEME_CHANGED');
      await expect(dashboard.getByText(/of \d+ matching events/)).toBeVisible();
      await dashboard.getByLabel('Search diagnostics').fill('');
      await dashboard.getByLabel('Filter by event type').selectOption('recovery-errors');
      await expect(dashboard.getByText('No diagnostic events match these filters.')).toBeVisible();
      await dashboard.getByLabel('Filter by event type').selectOption('all');

      await dashboard.getByRole('button', { name: 'Clear diagnostics' }).click();
      await dashboard.getByRole('button', { name: 'Confirm clear diagnostics' }).click();
      await expect(
        dashboard
          .getByRole('region', { name: 'Diagnostics', exact: true })
          .getByText('DIAGNOSTICS_CLEARED'),
      ).toBeVisible();

      // Settings: all required sections and controls.
      const options = await openExtensionPage(context, extensionId, 'options.html');
      const optionsErrors = watchPageErrors(options);
      await expect(options.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
      for (const heading of [
        'General',
        'Privacy',
        'Notifications',
        'Updates',
        'Appearance',
        'Import/export',
        'Reset',
      ]) {
        await expect(options.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      }

      const diagnosticsSwitch = options.getByRole('switch', { name: 'Record local diagnostic events' });
      await expect(diagnosticsSwitch).toHaveAttribute('aria-checked', 'true');
      await diagnosticsSwitch.click();
      await expect(diagnosticsSwitch).toHaveAttribute('aria-checked', 'false');
      await diagnosticsSwitch.click();
      await expect(diagnosticsSwitch).toHaveAttribute('aria-checked', 'true');

      const notificationsSwitch = options.getByRole('switch', { name: 'Show confirmation messages' });
      await expect(notificationsSwitch).toHaveAttribute('aria-checked', 'true');
      await notificationsSwitch.click();
      await expect(notificationsSwitch).toHaveAttribute('aria-checked', 'false');
      await notificationsSwitch.click();
      await expect(notificationsSwitch).toHaveAttribute('aria-checked', 'true');

      await options.getByRole('button', { name: 'Check for updates now' }).click();
      await expect(
        options.getByText('Update check finished. The result is in the update history below.'),
      ).toBeVisible();
      await expect(options.getByText('Skipped offline').or(options.getByText('No URL lists')).first()).toBeVisible();

      await options.getByRole('button', { name: 'Light' }).click();
      await expect.poll(async () => options.evaluate(() => document.documentElement.dataset.theme)).toBe('light');

      // Export then import settings without a network connection.
      const downloadPromise = options.waitForEvent('download');
      await options.getByRole('button', { name: 'Export settings' }).click();
      const download = await downloadPromise;
      const downloadPath = await download.path();
      expect(downloadPath).not.toBeNull();
      const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
        format: string;
        settings: { theme: string; notificationsEnabled: boolean; diagnosticsEnabled: boolean };
      };
      expect(exported.format).toBe('omnishield-settings');
      expect(exported.settings.theme).toBe('light');

      await options.getByRole('button', { name: 'Dark' }).click();
      await expect(options.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
      await options.locator('#settings-import-file').setInputFiles({
        name: 'omnishield-settings.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(exported)),
      });
      await expect(options.getByText('Replace current settings with this file?')).toBeVisible();
      await options.getByRole('button', { name: 'Confirm import' }).click();
      await expect(options.getByText(/Settings imported\./).first()).toBeVisible();
      await expect(options.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true');

      // Reset restores defaults after confirmation.
      await options.getByLabel('Add a site to the allowlist').fill('reset.example');
      await options.getByRole('button', { name: 'Add to allowlist' }).click();
      await expect(
        options.getByRole('button', { name: 'Remove reset.example from allowlist' }),
      ).toBeVisible();
      await options.getByRole('button', { name: 'Reset all settings' }).click();
      await options.getByRole('button', { name: 'Confirm reset' }).click();
      await expect(options.getByText('No sites are paused. Protection applies to all supported websites.')).toBeVisible();

      // Extension pages remain usable with no network connection.
      await context.setOffline(true);
      await options.reload();
      await expect(options.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
      const offlineGlobal = options.getByRole('switch', { name: 'Global protection' });
      await expect(offlineGlobal).toHaveAttribute('aria-checked', 'true');
      await offlineGlobal.click();
      await expect(offlineGlobal).toHaveAttribute('aria-checked', 'false');
      await offlineGlobal.click();
      await expect(offlineGlobal).toHaveAttribute('aria-checked', 'true');
      await context.setOffline(false);

      const state = (await sendFromPage(options, { type: 'GET_STATE' })) as {
        ok: boolean;
        data?: { settings: { notificationsEnabled: boolean; diagnosticsEnabled: boolean } };
      };
      expect(state.ok).toBe(true);
      expect(state.data?.settings).toMatchObject({
        notificationsEnabled: true,
        diagnosticsEnabled: true,
      });

      expect(dashboardErrors).toEqual([]);
      expect(optionsErrors).toEqual([]);
    } finally {
      if (launched?.context) {
        await launched.context.close().catch(() => undefined);
      }
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
