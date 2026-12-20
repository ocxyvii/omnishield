import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = process.cwd();
const extensionPath = path.join(root, 'dist/chrome');
const outputDir = path.join(root, 'store-assets/screenshots');
const promoDir = path.join(root, 'store-assets/promo');
await mkdir(outputDir, { recursive: true });
await mkdir(promoDir, { recursive: true });

const userDataDir = await mkdtemp(path.join(tmpdir(), 'omnishield-shots-'));
let context;
try {
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    viewport: { width: 1280, height: 800 },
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

  const screenshot = async (file: string, pageName: string): Promise<void> => {
    const page = await context!.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`chrome-extension://${extensionId}/${pageName}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(outputDir, file), fullPage: false });
    await page.close();
    console.log(`Captured store-assets/screenshots/${file} (1280x800)`);
  };

  // The popup is a narrow 420x640 panel. Capture it at natural size and place
  // it on a 1280x800 store canvas so the required size stays readable.
  const popupShot = path.join(tmpdir(), `omnishield-popup-${Date.now()}.png`);
  {
    const page = await context.newPage();
    await page.setViewportSize({ width: 420, height: 640 });
    await page.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: popupShot, fullPage: false });
    await page.close();
  }
  {
    const bytes = await Bun.file(popupShot).arrayBuffer();
    const dataUrl = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      * { box-sizing: border-box; }
      body { margin: 0; height: 100vh; display: flex; align-items: center; justify-content: center; gap: 44px;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: #0b1220; background: radial-gradient(90% 120% at 10% 0%, #dbeafe 0%, #f5f7fb 55%, #eef2f9 100%); }
      .panel { display: flex; flex-direction: column; gap: 14px; max-width: 520px; }
      h1 { margin: 0; font-size: 52px; line-height: 1.05; letter-spacing: -0.02em; }
      p { margin: 0; font-size: 22px; color: #475569; line-height: 1.4; }
      .tag { display: inline-block; padding: 5px 12px; border-radius: 999px; background: #ede9fe; color: #4c1d95; font-weight: 700; font-size: 15px; width: fit-content; }
      img { width: 420px; height: 640px; border-radius: 18px; box-shadow: 0 22px 60px rgba(15, 23, 42, 0.22); border: 1px solid #cbd5e1; }
    </style></head><body>
      <div class="panel"><span class="tag">Toolbar popup</span><h1>Control at a glance</h1><p>Live site status, blocking counters, quick pause and allowlist actions, and YouTube diagnostics on YouTube pages.</p></div>
      <img src="${dataUrl}" alt="OmniShield toolbar popup">
    </body></html>`);
    await page.screenshot({ path: path.join(outputDir, '01-popup.png') });
    await page.close();
    await rm(popupShot, { force: true });
    console.log('Captured store-assets/screenshots/01-popup.png (1280x800 composed)');
  }
  await screenshot('02-dashboard-overview.png', 'dashboard.html');
  await screenshot('03-options-updates.png', 'options.html');
  await screenshot('04-onboarding.png', 'onboarding.html');

  const renderPromo = async (file: string, width: number, height: number, titleSize: number): Promise<void> => {
    const page = await context!.newPage();
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; display: flex; align-items: center; gap: ${Math.round(width / 16)}px; padding: ${Math.round(width / 14)}px;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #e8eef8; background: radial-gradient(120% 120% at 10% 0%, #1d4478 0%, #0b1220 62%); }
  .mark { width: ${Math.round(height * 0.34)}px; height: ${Math.round(height * 0.34)}px; border-radius: ${Math.round(height * 0.09)}px;
    display: grid; place-items: center; background: linear-gradient(135deg, #4fd1c5, #2563eb); color: #04121f; font-weight: 800; font-size: ${Math.round(height * 0.2)}px; }
  h1 { margin: 0; font-size: ${titleSize}px; line-height: 1.05; letter-spacing: -0.02em; }
  p { margin: ${Math.round(height * 0.035)}px 0 0; color: #a9b8cf; font-size: ${Math.round(titleSize * 0.42)}px; }
  .pill { display: inline-block; white-space: nowrap; margin-top: ${Math.round(height * 0.055)}px; padding: 4px 12px; border: 1px solid #34d399; color: #34d399; border-radius: 999px; font-size: ${Math.round(titleSize * 0.29)}px; font-weight: 700; }
</style></head><body>
  <div class="mark">O</div>
  <div><h1>OmniShield</h1><p>Privacy-first browser protection<br>by OmniTrust Africa</p><span class="pill">Local filtering · No account · No telemetry</span></div>
</body></html>`);
    await page.screenshot({ path: path.join(promoDir, file) });
    await page.close();
    console.log(`Captured store-assets/promo/${file} (${width}x${height})`);
  };

  await renderPromo('small-promo-440x280.png', 440, 280, 46);
  await renderPromo('marquee-1400x560.png', 1400, 560, 128);
} finally {
  await context?.close();
  await rm(userDataDir, { recursive: true, force: true });
}
