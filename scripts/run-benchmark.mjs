import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const EXT_ROOT = '/tmp/omni-bench/ext';
const OUTPUT = process.env.BENCHMARK_OUTPUT ?? 'docs/testing/benchmark-results.json';
const PROFILES = await mkdtemp(path.join(tmpdir(), 'omni-bench-profiles-'));
const REPEATS = Number(process.env.BENCHMARK_REPEATS ?? 2);
const STARTUP_REPEATS = Number(process.env.BENCHMARK_STARTUP_REPEATS ?? 2);
const RUN_YOUTUBE = process.env.BENCHMARK_YOUTUBE !== '0';

const AD_HOSTS = [
  'www.google-analytics.com',
  'www.googletagmanager.com',
  'ad.doubleclick.net',
  'pagead2.googlesyndication.com',
  'connect.facebook.net',
  'static.criteo.net',
  'scorecardresearch.com',
];
const HOST_RULES = AD_HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(', ');

const EXPECTED_ADS = [
  ['www.google-analytics.com', '/analytics.js?lab=1'],
  ['www.google-analytics.com', '/collect?lab=2'],
  ['ad.doubleclick.net', '/ad.js?lab=3'],
  ['pagead2.googlesyndication.com', '/pagead/js/adsbygoogle.js?lab=4'],
  ['connect.facebook.net', '/en_US/fbevents.js?lab=5'],
  ['static.criteo.net', '/js/cto.js?lab=6'],
  ['scorecardresearch.com', '/beacon.js?lab=7'],
  ['www.googletagmanager.com', '/gtm.js?lab=8'],
];
const AD_SELECTORS = ['.ad-banner', '.adsbox', '#ad-slot', '[id^="google_ads"]', '.advertisement'];
const LEGIT_SELECTORS = [
  '.article-content',
  '#main-content',
  'nav',
  '#search-form',
  '#legit-content',
  '.promotion-info',
];
const LEGIT_REQUESTS = [
  '/legit/app.js?legit=1',
  '/legit/data.json?legit=2',
  '/legit/style.css?legit=3',
  '/legit/pixel.png?legit=4',
  '/legit/font.woff2?legit=5',
  '/search?q=shoes&item=42&size=M',
];

const AD_TRACKER_RE =
  /doubleclick|googlesyndication|google-analytics|googletagmanager|facebook\.net|facebook\.com\/tr|criteo|scorecardresearch|taboola|outbrain|amazon-adsystem|adnxs|pubmatic|rubiconproject|openx|adsafeprotected|moatads|quantserve|hotjar|analytics|tracking|pixel|beacon/i;

const SITES = [
  { id: 'wikipedia', url: 'https://www.wikipedia.org/' },
  { id: 'bbc-news', url: 'https://www.bbc.com/news' },
];

const CONFIGS = [
  {
    id: 'baseline',
    label: 'No blocker (Chromium baseline)',
    browser: 'chromium',
    extension: null,
  },
  {
    id: 'omnishield',
    label: 'OmniShield 0.4.0 Chrome build',
    browser: 'chromium',
    extension: path.join(ROOT, 'dist/chrome'),
  },
  {
    id: 'ubol',
    label: 'uBlock Origin Lite 2026.1214.1444',
    browser: 'chromium',
    extension: path.join(EXT_ROOT, 'ubol'),
  },
  {
    id: 'adguard',
    label: 'AdGuard Browser Extension 5.6.3 MV3',
    browser: 'chromium',
    extension: path.join(EXT_ROOT, 'adguard'),
  },
  {
    id: 'brave-shields',
    label: 'Brave Shields (default, no extension)',
    browser: 'brave',
    extension: null,
    executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  },
];

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

function labHtml(port) {
  const ads = EXPECTED_ADS.map(
    ([host, pathname]) => `<script src="http://${host}:${port}${pathname}"></script>`,
  ).join('');
  const legit = LEGIT_REQUESTS.map((item) =>
    item.endsWith('.png')
      ? `<img src="${item}" alt="">`
      : item.endsWith('.json')
        ? `<link rel="preload" href="${item}" as="fetch" crossorigin>`
        : item.endsWith('.css')
          ? `<link rel="stylesheet" href="${item}">`
          : item.endsWith('.woff2')
            ? `<link rel="preload" href="${item}" as="font" crossorigin>`
            : `<script src="${item}"></script>`,
  ).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>OmniShield controlled lab</title>
  <link rel="stylesheet" href="/legit/style.css?legit=3">
  <style>
    .ad-banner,.adsbox,#ad-slot,.advertisement,[id^="google_ads"]{display:block;height:40px;background:#ddd}
    .article-content,#main-content,nav,#search-form,#legit-content,.promotion-info{display:block;height:24px}
  </style></head><body>
  <nav>Navigation</nav><form id="search-form"><input id="search" name="q"></form>
  <main id="main-content"><article class="article-content">Legitimate article content</article>
  <div id="legit-content">Legit content block</div><div class="promotion-info">Promotion information</div></main>
  <div class="ad-banner">Ad banner</div><div class="adsbox">Ad box</div><div id="ad-slot">Ad slot</div>
  <div id="google_ads_top">Google ads</div><div class="advertisement">Advertisement</div>
  ${ads}${legit}</body></html>`;
}

let served = [];
const SERVER = createServer((request, response) => {
  const rawUrl = request.url ?? '/';
  const host = (request.headers.host ?? '').replace(/:\d+$/, '');
  const pathname = new URL(rawUrl, 'http://127.0.0.1').pathname;
  served.push(`${host}${rawUrl}`);
  if (pathname === '/lab') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(labHtml(SERVER_PORT));
    return;
  }
  if (pathname === '/landing') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Landing</title></head><body><p id="landing">Landing</p></body></html>`);
    return;
  }
  if (pathname.endsWith('.css')) {
    response.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' });
    response.end('body{font-family:sans-serif}');
    return;
  }
  if (pathname.endsWith('.png')) {
    response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    response.end(PIXEL);
    return;
  }
  if (pathname.endsWith('.json')) {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end('{"ok":true}');
    return;
  }
  if (pathname.endsWith('.woff2')) {
    response.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'no-store' });
    response.end(Buffer.from('wOF2'));
    return;
  }
  response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
  response.end('window.__labLoaded = (window.__labLoaded || 0) + 1;');
});
await new Promise((resolve) => SERVER.listen(0, '127.0.0.1', resolve));
const SERVER_PORT = SERVER.address().port;
const LAB_URL = `http://127.0.0.1:${SERVER_PORT}/lab`;

function parseCpuSeconds(value) {
  const parts = String(value).trim().split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function processSnapshot(profileDir) {
  const lines = execFileSync('ps', ['-axo', 'pid=,ppid=,time=,rss=,command='], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  }).split('\n');
  const procs = [];
  for (const line of lines) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/);
    if (match) {
      procs.push({
        pid: Number(match[1]),
        ppid: Number(match[2]),
        cpu: parseCpuSeconds(match[3]),
        rssKb: Number(match[4]),
        command: match[5],
      });
    }
  }
  const roots = procs.filter((proc) => proc.command.includes(profileDir));
  const selected = new Set(roots.map((proc) => proc.pid));
  let changed = true;
  while (changed) {
    changed = false;
    for (const proc of procs) {
      if (!selected.has(proc.pid) && selected.has(proc.ppid)) {
        selected.add(proc.pid);
        changed = true;
      }
    }
  }
  let cpu = 0;
  let rssKb = 0;
  let processes = 0;
  for (const proc of procs) {
    if (selected.has(proc.pid)) {
      cpu += proc.cpu;
      rssKb += proc.rssKb;
      processes += 1;
    }
  }
  return { cpuSeconds: Number(cpu.toFixed(2)), rssMb: Number((rssKb / 1024).toFixed(1)), processes };
}

async function launchConfig(config, tag) {
  const profileDir = path.join(PROFILES, `${config.id}-${tag}`);
  await mkdir(profileDir, { recursive: true });
  const args = ['--no-first-run', '--no-default-browser-check', `--host-resolver-rules=${HOST_RULES}`];
  if (config.extension) {
    args.push(`--disable-extensions-except=${config.extension}`, `--load-extension=${config.extension}`);
  }
  const options = {
    headless: true,
    timeout: 60_000,
    args,
    viewport: { width: 1280, height: 900 },
  };
  if (config.executablePath) {
    options.executablePath = config.executablePath;
  } else {
    options.channel = 'chromium';
  }
  const started = performance.now();
  const context = await chromium.launchPersistentContext(profileDir, options);
  let workerUrl = null;
  let readyMs;
  if (config.extension) {
    const existing = context.serviceWorkers()[0];
    if (existing) {
      workerUrl = existing.url();
    } else {
      try {
        const worker = await context.waitForEvent('serviceworker', { timeout: 25_000 });
        workerUrl = worker.url();
      } catch {
        workerUrl = null;
      }
    }
    readyMs = Math.round(performance.now() - started);
  } else {
    await context.newPage();
    readyMs = Math.round(performance.now() - started);
  }
  const browserVersion = (await context.browser()?.version()) ?? 'unknown';
  return { context, profileDir, workerUrl, readyMs, browserVersion };
}

async function preparePage(context) {
  const pages = context.pages();
  const keep = pages[0] ?? (await context.newPage());
  for (let i = 1; i < pages.length; i += 1) {
    await pages[i].close().catch(() => undefined);
  }
  await keep.goto('about:blank').catch(() => undefined);
  return keep;
}

function classifyLab() {
  const adServed = EXPECTED_ADS.filter(([host, pathname]) =>
    served.some((entry) => entry.startsWith(`${host}/`) && entry.includes(pathname)),
  ).length;
  const legitServed = LEGIT_REQUESTS.filter((item) => {
    const pathname = item.split('?')[0];
    return served.some((entry) => entry.startsWith(`127.0.0.1${pathname}`));
  }).length;
  return { adServed, adBlocked: EXPECTED_ADS.length - adServed, legitServed };
}

async function runLab(context, page) {
  served = [];
  await page.goto(LAB_URL, { waitUntil: 'load', timeout: 30_000 });
  await page.waitForTimeout(2000);
  const counts = classifyLab();
  const cosmetic = await page.evaluate(
    ({ adSelectors, legitSelectors }) => {
      const isHidden = (el) => {
        if (!el) return null;
        const style = getComputedStyle(el);
        return style.display === 'none' || style.visibility === 'hidden' || el.getClientRects().length === 0;
      };
      const isVisible = (el) => {
        if (!el) return null;
        const style = getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
      };
      return {
        hiddenAds: adSelectors.map((selector) => isHidden(document.querySelector(selector))),
        visibleLegit: legitSelectors.map((selector) => isVisible(document.querySelector(selector))),
      };
    },
    { adSelectors: AD_SELECTORS, legitSelectors: LEGIT_SELECTORS },
  );
  const adHidden = cosmetic.hiddenAds.filter((value) => value === true).length;
  const adMissing = cosmetic.hiddenAds.filter((value) => value === null).length;
  const legitVisible = cosmetic.visibleLegit.filter((value) => value === true).length;
  const legitHidden = cosmetic.visibleLegit.filter((value) => value === false).length;
  const legitRequestsBlocked = LEGIT_REQUESTS.length - counts.legitServed;
  const legitChecks = LEGIT_REQUESTS.length + LEGIT_SELECTORS.length;
  const falsePositives = legitRequestsBlocked + legitHidden;
  served = [];
  await page.goto(
    `http://127.0.0.1:${SERVER_PORT}/landing?utm_source=news&item=42&gclid=abc#reviews`,
    { waitUntil: 'load', timeout: 30_000 },
  );
  await page.waitForTimeout(300);
  const landingUrl = page.url();
  const landingRequest = served.find((entry) => entry.includes('/landing')) ?? '';
  return {
    adRequestsAttempted: EXPECTED_ADS.length,
    adRequestsBlocked: counts.adBlocked,
    cosmeticAdElements: AD_SELECTORS.length,
    cosmeticAdElementsHidden: adHidden,
    cosmeticAdElementsMissing: adMissing,
    legitimateRequests: LEGIT_REQUESTS.length,
    legitimateRequestsBlocked: legitRequestsBlocked,
    legitimateElements: LEGIT_SELECTORS.length,
    legitimateElementsHidden: legitHidden,
    legitimateElementsVisible: legitVisible,
    falsePositiveCount: falsePositives,
    falsePositiveRate: Number((falsePositives / legitChecks).toFixed(4)),
    landingUrl,
    landingServerPath: landingRequest.replace('127.0.0.1', ''),
    trackingParametersRemoved: !landingUrl.includes('utm_source=') && !landingUrl.includes('gclid='),
    functionalParametersPreserved: landingUrl.includes('item=42'),
    fragmentPreserved: landingUrl.includes('#reviews'),
  };
}

async function runRealSite(context, profileDir, site, repeat) {
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.setCacheDisabled', { cacheDisabled: true });
  await client.send('Performance.enable');
  const requests = [];
  const failed = new Map();
  const pageErrors = [];
  page.on('request', (request) => requests.push({ url: request.url(), type: request.resourceType() }));
  page.on('requestfailed', (request) => {
    failed.set(request.url(), request.failure()?.errorText ?? 'unknown');
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  const before = processSnapshot(profileDir);
  const started = performance.now();
  let navError = null;
  try {
    await page.goto(site.url, { waitUntil: 'load', timeout: 45_000 });
  } catch (error) {
    navError = String(error).split('\n')[0];
  }
  await page.waitForTimeout(3000);
  const elapsedMs = Math.round(performance.now() - started);
  let timing = null;
  try {
    timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      if (!nav) return null;
      return {
        domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
        loadEventMs: Math.round(nav.loadEventEnd),
        responseStartMs: Math.round(nav.responseStart),
      };
    });
  } catch {
    timing = null;
  }
  let heapMb = null;
  try {
    const metrics = await client.send('Performance.getMetrics');
    const heap = metrics.metrics.find((item) => item.name === 'JSHeapUsedSize');
    if (heap) heapMb = Number((heap.value / 1048576).toFixed(2));
  } catch {
    heapMb = null;
  }
  const after = processSnapshot(profileDir);
  const adTrackerAttempts = requests.filter((entry) => AD_TRACKER_RE.test(entry.url));
  const adTrackerBlocked = adTrackerAttempts.filter((entry) => failed.has(entry.url));
  const allBlocked = [...failed.entries()].filter(([, error]) => /BLOCKED/i.test(error));
  const result = {
    site: site.id,
    url: site.url,
    repeat: repeat + 1,
    navError,
    elapsedMs,
    ...timing,
    requestsTotal: requests.length,
    requestsFailed: failed.size,
    requestsBlockedByBrowser: allBlocked.length,
    adTrackerRequestsAttempted: adTrackerAttempts.length,
    adTrackerRequestsBlocked: adTrackerBlocked.length,
    pageErrors: pageErrors.length,
    jsHeapMb: heapMb,
    browserCpuSecondsDelta: Number(Math.max(0, after.cpuSeconds - before.cpuSeconds).toFixed(2)),
    browserRssMb: after.rssMb,
    browserProcesses: after.processes,
  };
  await page.close().catch(() => undefined);
  return result;
}

function median(values) {
  const sorted = values.filter((value) => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : Number(((sorted[middle - 1] + sorted[middle]) / 2).toFixed(2));
}

async function measureStartup(config) {
  const samples = [];
  for (let i = 0; i < STARTUP_REPEATS; i += 1) {
    let launched = null;
    try {
      launched = await launchConfig(config, `startup-${i}`);
      samples.push(launched.readyMs);
    } catch (error) {
      samples.push(null);
      console.error('startup failed', config.id, String(error).split('\n')[0]);
    } finally {
      if (launched) {
        await Promise.race([
          launched.context.close().catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 4000)),
        ]);
      }
    }
  }
  const valid = samples.filter((value) => typeof value === 'number');
  return { samplesMs: samples, medianMs: median(valid) };
}

async function runYoutubeProbe(config) {
  let launched = null;
  try {
    launched = await launchConfig(config, 'youtube');
    const { context, profileDir, browserVersion } = launched;
    const page = await preparePage(context);
    const requests = [];
    const failed = new Map();
    const pageErrors = [];
    page.on('request', (request) => requests.push({ url: request.url() }));
    page.on('requestfailed', (request) => failed.set(request.url(), request.failure()?.errorText ?? ''));
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await new Promise((resolve) => setTimeout(resolve, config.extension ? 8000 : 1000));
    const before = processSnapshot(profileDir);
    const started = performance.now();
    let navError = null;
    try {
      await page.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    } catch (error) {
      navError = String(error).split('\n')[0];
    }
    await page.waitForTimeout(18_000);
    const elapsedMs = Math.round(performance.now() - started);
    const video = await page.evaluate(() => {
      const el = document.querySelector('video');
      if (!el) return null;
      return {
        readyState: el.readyState,
        currentTime: Number(el.currentTime.toFixed(2)),
        duration: Number.isFinite(el.duration) ? Number(el.duration.toFixed(1)) : null,
        paused: el.paused,
        error: el.error ? el.error.code : null,
      };
    }).catch(() => null);
    const title = await page.title().catch(() => '');
    const after = processSnapshot(profileDir);
    const adAttempts = requests.filter((entry) => AD_TRACKER_RE.test(entry.url));
    return {
      config: config.id,
      browserVersion,
      navError,
      elapsedMs,
      title,
      video,
      pageErrors: pageErrors.length,
      adTrackerRequestsAttempted: adAttempts.length,
      adTrackerRequestsBlocked: adAttempts.filter((entry) => failed.has(entry.url)).length,
      browserCpuSecondsDelta: Number(Math.max(0, after.cpuSeconds - before.cpuSeconds).toFixed(2)),
      browserRssMb: after.rssMb,
    };
  } catch (error) {
    return { config: config.id, error: String(error).split('\n')[0] };
  } finally {
    if (launched) {
      await Promise.race([
        launched.context.close().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    }
  }
}

const results = {
  metadata: {
    startedAt: new Date().toISOString(),
    machine: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
    os: execFileSync('sw_vers', { encoding: 'utf8' }).trim(),
    node: process.version,
    benchmarkScript: 'scripts/run-benchmark.mjs',
    repeats: REPEATS,
    startupRepeats: STARTUP_REPEATS,
    note:
      'Controlled lab page uses local HTTP server with real ad/tracker hostnames resolved to loopback. Real sites are loaded over the live network. No values are synthetic.',
    sites: SITES,
    configs: CONFIGS.map(({ id, label, browser, extension }) => ({ id, label, browser, extension })),
  },
  configs: {},
  youtube: [],
};

for (const config of CONFIGS) {
  console.log(`== ${config.id} ==`);
  let launched = null;
  try {
    launched = await launchConfig(config, 'main');
    const { context, profileDir, workerUrl, browserVersion, readyMs } = launched;
    const firstPage = await preparePage(context);
    await new Promise((resolve) => setTimeout(resolve, config.extension ? 8000 : 1000));
    const lab = await runLab(context, firstPage);
    const realSites = [];
    for (const site of SITES) {
      for (let repeat = 0; repeat < REPEATS; repeat += 1) {
        const run = await runRealSite(context, profileDir, site, repeat);
        realSites.push(run);
        console.log(
          `  ${site.id} #${repeat + 1}: load=${run.loadEventMs ?? 'n/a'}ms blocked=${run.requestsBlockedByBrowser} adAttempts=${run.adTrackerRequestsAttempted} adBlocked=${run.adTrackerRequestsBlocked} rss=${run.browserRssMb}MB cpu=${run.browserCpuSecondsDelta}s`,
        );
      }
    }
    const summary = {};
    for (const site of SITES) {
      const rows = realSites.filter((row) => row.site === site.id);
      summary[site.id] = {
        loadEventMsMedian: median(rows.map((row) => row.loadEventMs)),
        requestsBlockedByBrowserMedian: median(rows.map((row) => row.requestsBlockedByBrowser)),
        adTrackerRequestsAttemptedMedian: median(rows.map((row) => row.adTrackerRequestsAttempted)),
        adTrackerRequestsBlockedMedian: median(rows.map((row) => row.adTrackerRequestsBlocked)),
        jsHeapMbMedian: median(rows.map((row) => row.jsHeapMb)),
        browserRssMbMedian: median(rows.map((row) => row.browserRssMb)),
        browserCpuSecondsDeltaMedian: median(rows.map((row) => row.browserCpuSecondsDelta)),
        pageErrorsMedian: median(rows.map((row) => row.pageErrors)),
      };
    }
    await Promise.race([
      context.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    launched = null;
    results.configs[config.id] = {
      label: config.label,
      browserVersion,
      workerUrl,
      readyMs,
      startup: await measureStartup(config),
      lab,
      realSites,
      summary,
    };
    console.log('  lab', JSON.stringify(lab));
    console.log('  startup', JSON.stringify(results.configs[config.id].startup));
  } catch (error) {
    results.configs[config.id] = {
      label: config.label,
      error: String(error).split('\n')[0],
    };
    console.log('  failed:', String(error).split('\n')[0]);
  } finally {
    if (launched) {
      await Promise.race([
        launched.context.close().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    }
  }
}

if (RUN_YOUTUBE) {
  for (const id of ['baseline', 'omnishield']) {
    const config = CONFIGS.find((item) => item.id === id);
    if (!config) continue;
    const probe = await runYoutubeProbe(config);
    results.youtube.push(probe);
    console.log('youtube', JSON.stringify(probe));
  }
}

results.metadata.finishedAt = new Date().toISOString();
await writeFile(path.resolve(ROOT, OUTPUT), `${JSON.stringify(results, null, 2)}\n`);
SERVER.close();
await rm(PROFILES, { recursive: true, force: true }).catch(() => undefined);
console.log(`wrote ${OUTPUT}`);
process.exit(0);
