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

async function sendFromPage(page: Page, request: unknown): Promise<any> {
  return page.evaluate(async (payload) => await chrome.runtime.sendMessage(payload), request);
}

interface UpdateCentreView {
  schedule: { intervalHours: number; nextScheduledCheckAt: string };
  history: Array<{
    listId: string;
    trigger: string;
    outcome: string;
    versionBefore: string | null;
    versionAfter: string | null;
    steps: Array<{ step: string; status: string; detail: string }>;
    error: string | null;
  }>;
  changelog: Array<{ listId: string; summary: string }>;
  retry: Array<{ listId: string; attempts: number; nextRetryAt: string | null }>;
}

interface StateResponse {
  ok: boolean;
  data?: {
    filterEngine: {
      stats: { dynamicRuleCount: number; lastDeploymentStatus: string; activeRulesets: string[] };
      subscriptions: Array<{ id: string; title: string; status: string; sourceType: string }>;
    };
    updates: UpdateCentreView;
  };
  error?: { code: string; message: string };
}

function htmlPage(scriptSrc: string, run: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield update test</title></head><body><p id="content">Update test page</p><script src="/content/ok.js?run=${run}"></script><script src="${scriptSrc}?run=${run}"></script></body></html>`;
}

test.describe('OmniShield filter update service in Chrome', () => {
  let server: Server;
  let siteUrl = '';
  let listMode: 'v1' | 'v2' | 'fail' | 'html' = 'v1';
  const served: string[] = [];

  test.beforeAll(async () => {
    server = createServer((request, response) => {
      const rawUrl = request.url ?? '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;
      const run = parsed.searchParams.get('run') ?? '';
      served.push(rawUrl);

      if (pathname === '/list.txt') {
        if (listMode === 'fail') {
          response.writeHead(503, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
          response.end('filter server unavailable');
          return;
        }
        if (listMode === 'html') {
          response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
          response.end('<!doctype html><html><body>Not a filter list</body></html>');
          return;
        }
        const version = listMode === 'v1' ? '1' : '2';
        const rule = listMode === 'v1' ? '/stage9-v1.js' : '/stage9-v2.js';
        response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        response.end(
          `[Adblock Plus 2.0]\n! Title: Stage 9 Update List\n! Licence: CC0-1.0\n! Version: ${version}\n${rule}$script\n`,
        );
        return;
      }
      if (pathname === '/content/ok.js') {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__controlLoaded = true;');
        return;
      }
      if (pathname === '/stage9-v1.js' || pathname === '/stage9-v2.js') {
        response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
        response.end('window.__adLoaded = true;');
        return;
      }
      if (pathname === '/page-v1') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(htmlPage('/stage9-v1.js', run));
        return;
      }
      if (pathname === '/page-v2') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(htmlPage('/stage9-v2.js', run));
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end(htmlPage('/stage9-v1.js', run));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Server did not provide a port.');
    siteUrl = `http://127.0.0.1:${address.port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve, reject) => dataServerClose(resolve, reject));
    function dataServerClose(resolve: () => void, reject: (error: Error) => void): void {
      server.close((error) => (error ? reject(error) : resolve()));
    }
  });

  test('installs updated rules, shows history, and keeps last-known-good rules on download or validation failure', async () => {
    test.setTimeout(90_000);
    const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-updates-'));
    let launched: LaunchedExtension | null = null;
    try {
      launched = await launchExtension(userDataDir);
      const { context, extensionId } = launched;
      const popup = await openExtensionPage(context, extensionId, 'popup.html');
      const popupErrors: string[] = [];
      popup.on('pageerror', (error) => popupErrors.push(error.message));

      const getState = async (): Promise<StateResponse> =>
        (await sendFromPage(popup, { type: 'GET_STATE' })) as StateResponse;

      await expect
        .poll(async () => {
          const state = await getState();
          return state.ok && state.data
            ? state.data.filterEngine.stats.activeRulesets.length === 6 &&
                state.data.filterEngine.stats.dynamicRuleCount === 0
            : false;
        })
        .toBe(true);

      // The periodic update alarm must exist in the real browser.
      const alarm = (await popup.evaluate(async () => await chrome.alarms.get('omnishield-filter-update'))) as
        | { name?: string; periodInMinutes?: number }
        | undefined;
      expect(alarm?.name).toBe('omnishield-filter-update');
      expect(alarm?.periodInMinutes).toBe(5);

      // Add a real URL list. It must install a live dynamic blocking rule.
      const added = await sendFromPage(popup, {
        type: 'ADD_SUBSCRIPTION_URL',
        url: `${siteUrl}/list.txt`,
        category: 'custom',
      });
      expect(added.ok, added.error?.message).toBe(true);
      const afterAdd = await getState();
      expect(afterAdd.data?.filterEngine.stats.dynamicRuleCount).toBe(1);
      const subscription = afterAdd.data!.filterEngine.subscriptions.find(
        (item) => item.sourceType === 'url',
      );
      expect(subscription).toBeTruthy();
      const listId = subscription!.id;

      const firstPage = await context.newPage();
      await firstPage.goto(`${siteUrl}/page-v1?run=first`);
      await firstPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await firstPage.waitForTimeout(400);
      expect(served.some((url) => url.startsWith('/stage9-v1.js?run=first'))).toBe(false);

      // Manual update installs the v2 rule from the server.
      listMode = 'v2';
      const updated = await sendFromPage(popup, { type: 'RUN_FILTER_UPDATES' });
      expect(updated.ok, updated.error?.message).toBe(true);
      await expect
        .poll(async () => {
          const state = await getState();
          const centre = state.data?.updates;
          return state.data
            ? {
                outcome: centre?.history[0]?.outcome,
                changelog: centre?.changelog.length,
                dynamicRules: state.data.filterEngine.stats.dynamicRuleCount,
                allSteps: centre?.history[0]?.steps.length,
                failedSteps: centre?.history[0]?.steps.filter((step) => step.status === 'failed').length,
              }
            : null;
        })
        .toEqual({
          outcome: 'updated',
          changelog: 1,
          dynamicRules: 1,
          allSteps: 12,
          failedSteps: 0,
        });

      const updatedState = await getState();
      const updateEntry = updatedState.data!.updates.history[0]!;
      expect(updateEntry).toMatchObject({
        listId,
        trigger: 'manual',
        outcome: 'updated',
        versionBefore: '1',
        versionAfter: '2',
      });
      expect(updatedState.data!.updates.changelog[0]?.summary).toContain('Updated from 1 to 2');
      expect(updatedState.data!.updates.schedule.intervalHours).toBe(12);

      // New rules must block the v2 request in the real browser.
      const secondPage = await context.newPage();
      await secondPage.goto(`${siteUrl}/page-v2?run=second`);
      await secondPage.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await secondPage.waitForTimeout(400);
      expect(served.some((url) => url.startsWith('/stage9-v2.js?run=second'))).toBe(false);

      // The old rule must be gone: v1 requests are allowed again.
      const oldAllowed = await context.newPage();
      await oldAllowed.goto(`${siteUrl}/page-v1?run=oldallowed`);
      await oldAllowed.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await expect
        .poll(() => served.some((url) => url.startsWith('/stage9-v1.js?run=oldallowed')))
        .toBe(true);

      // A failed download must keep the v2 rule active and record backoff/retry.
      listMode = 'fail';
      const failedDownload = await sendFromPage(popup, { type: 'RUN_FILTER_UPDATES' });
      expect(failedDownload.ok).toBe(true);
      await expect
        .poll(async () => {
          const state = await getState();
          const one = state.data?.updates.retry.find((item) => item.listId === listId);
          return state.data
            ? {
                outcome: state.data.updates.history[0]?.outcome,
                retryAttempts: one?.attempts,
                retryAt: one?.nextRetryAt ? Date.parse(one.nextRetryAt) > Date.now() : false,
                dynamicRules: state.data.filterEngine.stats.dynamicRuleCount,
              }
            : null;
        })
        .toEqual({ outcome: 'failed', retryAttempts: 1, retryAt: true, dynamicRules: 1 });

      const afterDownloadFailure = await context.newPage();
      await afterDownloadFailure.goto(`${siteUrl}/page-v2?run=afterfail`);
      await afterDownloadFailure.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await afterDownloadFailure.waitForTimeout(400);
      expect(served.some((url) => url.startsWith('/stage9-v2.js?run=afterfail'))).toBe(false);

      // An invalid HTML response must also fail validation and keep the last-good rule.
      listMode = 'html';
      const failedValidation = await sendFromPage(popup, { type: 'RUN_FILTER_UPDATES' });
      expect(failedValidation.ok).toBe(true);
      await expect
        .poll(async () => {
          const state = await getState();
          const entry = state.data?.updates.history[0];
          const one = state.data?.updates.retry.find((item) => item.listId === listId);
          return state.data
            ? {
                outcome: entry?.outcome,
                failedStep: entry?.steps.find((step) => step.status === 'failed')?.step,
                retryAttempts: one?.attempts,
                dynamicRules: state.data.filterEngine.stats.dynamicRuleCount,
              }
            : null;
        })
        .toEqual({
          outcome: 'failed',
          failedStep: 'validate-response',
          retryAttempts: 2,
          dynamicRules: 1,
        });

      const afterValidationFailure = await context.newPage();
      await afterValidationFailure.goto(`${siteUrl}/page-v2?run=afterinvalid`);
      await afterValidationFailure.waitForFunction(
        () => (window as unknown as Record<string, unknown>).__controlLoaded === true,
      );
      await afterValidationFailure.waitForTimeout(400);
      expect(served.some((url) => url.startsWith('/stage9-v2.js?run=afterinvalid'))).toBe(false);
      const failedState = await getState();
      expect(failedState.data!.updates.history[0]?.steps.find((step) => step.step === 'preserve-last-good')).toMatchObject({
        status: 'ok',
      });
      expect(failedState.data!.updates.changelog).toHaveLength(1);
      expect(failedState.data!.updates.history[0]?.error).toContain('HTML');

      // The Updates UI shows the real history and the manual action.
      const options = await openExtensionPage(context, extensionId, 'options.html');
      const optionsErrors: string[] = [];
      options.on('pageerror', (error) => optionsErrors.push(error.message));
      await expect(options.getByRole('heading', { name: 'Updates', exact: true })).toBeVisible();
      await expect(options.getByRole('button', { name: 'Check for updates now' })).toBeVisible();
      await expect(options.getByRole('list', { name: 'Update history' })).toContainText(
        'Stage 9 Update List',
      );
      await expect(options.getByRole('list', { name: 'Update history' })).toContainText('Failed');
      await expect(options.getByRole('list', { name: 'Filter-list changelog' })).toContainText(
        'Updated from 1 to 2',
      );
      await expect(options.getByText(/attempt 3/)).toBeVisible();

      expect(popupErrors).toEqual([]);
      expect(optionsErrors).toEqual([]);
    } finally {
      await launched?.context?.close().catch(() => undefined);
      await rm(userDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
});
