import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = process.cwd();
const extensionPath = path.join(root, 'dist/chrome');
const outputDir = path.join(root, 'store-assets/screenshots');
await mkdir(outputDir, { recursive: true });

const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-shots-'));
let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1440, height: 960 },
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  const extensionId = new URL(worker.url()).host;

  const screenshot = async (
    file: string,
    pageName: string,
    viewport: { width: number; height: number },
    fullPage: boolean,
  ): Promise<void> => {
    const page = await context!.newPage();
    await page.setViewportSize(viewport);
    await page.goto(`chrome-extension://${extensionId}/${pageName}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(outputDir, file), fullPage });
    await page.close();
    console.log(`Captured store-assets/screenshots/${file}`);
  };

  await screenshot('01-popup.png', 'popup.html', { width: 420, height: 640 }, false);
  await screenshot('02-dashboard-overview.png', 'dashboard.html', { width: 1440, height: 960 }, false);
  await screenshot('03-options-updates.png', 'options.html', { width: 1440, height: 960 }, true);
  await screenshot('04-onboarding.png', 'onboarding.html', { width: 1200, height: 820 }, false);
} finally {
  await context?.close();
  await rm(userDataDir, { recursive: true, force: true });
}
