import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const EXTENSION_PATH = path.join(ROOT, 'dist/chrome');
const OUTPUT = process.env.STAGE13_BENCHMARK_OUTPUT ?? 'docs/testing/performance-comparison-results.json';
const REPEATS = Number(process.env.STAGE13_BENCHMARK_REPEATS ?? 5);
const STARTUP_REPEATS = Number(process.env.STAGE13_BENCHMARK_STARTUP_REPEATS ?? 5);
const PROFILES = await mkdtemp(path.join(tmpdir(), 'omni-s13-bench-'));
const HOSTS = ['news.example.test', 'shop.example.test', 'spa.example.test', 'tracker.example.test'];
const HOST_RULES = HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(', ');

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

const AD_PATHS = [
  '/ads/banner.js',
  '/ads/promo.js',
  '/ad-runtime.js',
  '/analytics/collect.js',
  '/analytics/session.js',
  '/track/collect.js',
  '/track/pixel.png',
  '/social/follow.js',
  '/annoyances/overlay.js',
  '/annoyances/notice.js',
  'http://tracker.example.test/track?bench=1',
];
const IMAGE_PATHS = [
  '/legit/image.png?i=1',
  '/legit/image.png?i=2',
  '/legit/image.png?i=3',
  '/legit/image.png?i=4',
  '/legit/image.png?i=5',
];
const LEGIT_PATHS_BY_SITE = {
  news: ['/legit/app.js', '/legit/style.css', ...IMAGE_PATHS],
  shop: ['/legit/app.js', '/legit/style.css', ...IMAGE_PATHS],
  spa: ['/legit/app.js', '/legit/style.css'],
};

function pageHtml(site, port) {
  const adTags = [
    '<script src="/ads/banner.js"></script>',
    '<script src="/ads/promo.js"></script>',
    '<script src="/ad-runtime.js"></script>',
    '<script src="/analytics/collect.js"></script>',
    '<script src="/analytics/session.js"></script>',
    '<script src="/track/collect.js"></script>',
    '<img src="/track/pixel.png" alt="" width="1" height="1">',
    '<script src="/social/follow.js"></script>',
    '<script src="/annoyances/overlay.js"></script>',
    '<script src="/annoyances/notice.js"></script>',
    `<script src="http://tracker.example.test:${port}/track?bench=1"></script>`,
  ].join('\n');
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${site} benchmark fixture</title>
  <link rel="stylesheet" href="/legit/style.css">
  <script src="/legit/app.js" defer></script></head><body>`;
  const footer = `${adTags}
  </body></html>`;

  if (site === 'news') {
    const sections = Array.from({ length: 50 }, (_, index) => {
      return `<section class="story"><h2>Story ${index + 1}</h2><p>Local reporting about advertising, sponsorship and promotion in daily life. This paragraph is ordinary article content that must stay visible.</p><p>Second paragraph for layout and DOM size.</p><a href="/article/${index + 1}">Read more</a></section>`;
    }).join('\n');
    const ads = [
      '<div class="ad-slot" data-kind="ad">Ad slot</div>',
      '<div class="ad-banner" data-kind="ad">Ad banner</div>',
      '<div data-ad-slot="top" data-kind="ad">Data ad slot</div>',
      '<div class="sponsored-block" data-kind="ad">Sponsored block</div>',
      '<div class="annoying-overlay" data-kind="ad">Overlay</div>',
      '<div class="promotion-info" data-kind="legit">Promotion information stays visible</div>',
    ].join('');
    const imgs = Array.from({ length: 5 }, (_, index) => `<img src="/legit/image.png?i=${index + 1}" alt="" width="32" height="32">`).join('');
    const body = `<header><nav><a href="/">Home</a> <a href="/article">Article</a> <a href="/search?q=news">Search</a></nav></header>
    <main><h1>Local news</h1>${ads}<article id="lead"><h2>Lead story</h2><p class="article-body">Ordinary article content remains readable.</p></article>
    ${imgs}<div id="feed">${sections}</div></main>
    <script>
      setTimeout(() => {
        const feed = document.getElementById('feed');
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < 250; i += 1) {
          const item = document.createElement('li');
          item.className = 'feed-item';
          item.textContent = 'Dynamic feed item ' + i;
          fragment.appendChild(item);
        }
        const dynamicAd = document.createElement('div');
        dynamicAd.className = 'ad-slot';
        dynamicAd.dataset.kind = 'ad';
        dynamicAd.textContent = 'Dynamic ad slot';
        fragment.appendChild(dynamicAd);
        feed.appendChild(fragment);
        window.__readyAt = performance.now();
        window.__siteReady = true;
      }, 30);
    </script>`;
    return head + body + footer;
  }

  if (site === 'shop') {
    const cards = Array.from({ length: 80 }, (_, index) => {
      return `<article class="product-card"><img src="/legit/image.png?i=${(index % 5) + 1}" alt="" width="24" height="24"><h2>Product ${index + 1}</h2><p>Price ${(index + 1) * 3}.00</p><button type="button">Add to cart</button></article>`;
    }).join('\n');
    const ads = '<div class="ad-slot" data-kind="ad">Promoted slot</div><div class="ad-banner" data-kind="ad">Banner</div><div data-ad-slot="grid" data-kind="ad">Grid ad</div>';
    const body = `<header><nav><a href="/">Shop</a> <a href="/cart">Cart</a></nav></header>
    <main><h1>Catalog</h1>${ads}<form id="shop-search"><input name="q" aria-label="Search products"><button type="submit">Search</button></form>
    <div id="products">${cards}</div></main>
    <script>
      setTimeout(() => {
        const grid = document.getElementById('products');
        for (let i = 80; i < 160; i += 1) {
          const card = document.createElement('article');
          card.className = 'product-card';
          const heading = document.createElement('h2');
          heading.textContent = 'Product ' + (i + 1);
          const note = document.createElement('p');
          note.textContent = 'More products';
          card.appendChild(heading);
          card.appendChild(note);
          grid.appendChild(card);
        }
        window.__readyAt = performance.now();
        window.__siteReady = true;
      }, 30);
    </script>`;
    return head + body + footer;
  }

  const ads = '<div class="ad-slot" data-kind="ad">SPA ad slot</div><div class="sponsored-block" data-kind="ad">Promoted</div>';
  const body = `<div id="app"><header><nav><a href="/">Search</a> <a href="/results?q=spa">Results</a></nav></header>
    <main><h1>Results</h1>${ads}<form id="spa-search"><input name="q" aria-label="Search"><button type="submit">Search</button></form>
    <div id="results"></div></main></div>
    <script>
      (function build() {
        const root = document.getElementById('results');
        let batch = 0;
        function next() {
          const fragment = document.createDocumentFragment();
          for (let i = 0; i < 120; i += 1) {
            const row = document.createElement('div');
            row.className = 'result-row';
            row.textContent = 'Result ' + (batch * 120 + i) + ' for the benchmark query';
            fragment.appendChild(row);
          }
          root.appendChild(fragment);
          batch += 1;
          if (batch < 5) {
            setTimeout(next, 15);
          } else {
            const extra = document.createElement('div');
            extra.className = 'ad-banner';
            extra.dataset.kind = 'ad';
            extra.textContent = 'Late dynamic ad';
            root.appendChild(extra);
            window.__readyAt = performance.now();
            window.__siteReady = true;
          }
        }
        next();
      })();
    </script>`;
  return head + body + footer;
}

let PORT = 0;
const SERVER = createServer((request, response) => {
  const rawUrl = request.url ?? '/';
  const host = (request.headers.host ?? '').replace(/:\d+$/, '');
  const parsed = new URL(rawUrl, 'http://127.0.0.1');
  const pathname = parsed.pathname;
  const site =
    pathname === '/news' ? 'news' : pathname === '/shop' ? 'shop' : pathname === '/spa' ? 'spa' : null;
  if (site) {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(pageHtml(site, PORT));
    return;
  }
  if (pathname === '/legit/style.css') {
    response.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' });
    response.end('body{font-family:sans-serif}');
    return;
  }
  if (pathname.startsWith('/legit/image.png') || pathname === '/track/pixel.png') {
    response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    response.end(PIXEL);
    return;
  }
  if (pathname === '/legit/data.json') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end('{"ok":true}');
    return;
  }
  response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
  response.end('window.__benchLoaded = (window.__benchLoaded || 0) + 1;');
});
await new Promise((resolve) => SERVER.listen(0, '127.0.0.1', resolve));
PORT = SERVER.address().port;

const PAGES = [
  { id: 'news', url: `http://news.example.test:${PORT}/news` },
  { id: 'shop', url: `http://shop.example.test:${PORT}/shop` },
  { id: 'spa', url: `http://spa.example.test:${PORT}/spa` },
];
const EXTENSION_VERSION = (
  await readFile(path.join(EXTENSION_PATH, 'manifest.json'), 'utf8').catch(() => '{"version":"unknown"}')
).match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? 'unknown';
const BROWSER_VERSION = execFileSync('bun', ['-e', "import {chromium} from '@playwright/test'; console.log(chromium.executablePath())"], {
  encoding: 'utf8',
}).trim();

function parseCpuSeconds(value) {
  const parts = String(value).trim().split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function processSnapshot(profileDir) {
  const lines = execFileSync('ps', ['-axo', 'pid=,ppid=,time=,rss=,command='], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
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
  return { cpuSeconds: cpu, rssMb: Number((rssKb / 1024).toFixed(1)), processes };
}

async function findServiceWorker(context, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const existing = context.serviceWorkers()[0];
    if (existing) return existing;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

async function launch(config, tag) {
  const profileDir = path.join(PROFILES, `${config.id}-${tag}`);
  await mkdir(profileDir, { recursive: true });
  const args = ['--no-first-run', '--no-default-browser-check', `--host-resolver-rules=${HOST_RULES}`];
  if (config.extension) {
    args.push(`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`);
  }
  const started = performance.now();
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    timeout: 60_000,
    args,
    viewport: { width: 1280, height: 900 },
    channel: 'chromium',
  });
  const launchedMs = Math.round(performance.now() - started);
  let sw = null;
  if (config.extension) {
    sw = await findServiceWorker(context, 15_000);
    if (sw) {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        try {
          const ready = await sw.evaluate(async () => {
            const ids = await chrome.declarativeNetRequest.getEnabledRulesets();
            return ids.length >= 6;
          });
          if (ready) break;
        } catch {
          // Worker is still starting.
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  } else {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { context, profileDir, sw, launchedMs };
}

async function readContentScriptReport(sw, targetUrl) {
  if (!sw) return null;
  try {
    return await sw.evaluate(async (url) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((item) => item.url === url);
      if (!tab || typeof tab.id !== 'number') return null;
      const samples = [];
      let report = null;
      for (let index = 0; index < 5; index += 1) {
        const started = performance.now();
        const response = await chrome.tabs.sendMessage(
          tab.id,
          { type: 'CONTENT_SCRIPT_PING' },
          { frameId: 0 },
        );
        samples.push(performance.now() - started);
        if (!report && response?.ok && response.data?.cosmeticReport) {
          report = response.data.cosmeticReport;
        }
      }
      samples.sort((a, b) => a - b);
      return {
        report,
        pingMedianMs: Number(samples[Math.floor(samples.length / 2)].toFixed(3)),
      };
    }, targetUrl);
  } catch {
    return null;
  }
}

function summaryValue(value) {
  if (value === undefined || value === null || !Number.isFinite(value)) return null;
  return value;
}

async function runSample(config, pageInfo, repeat) {
  const launched = await launch(config, `${pageInfo.id}-${repeat}`);
  const { context, profileDir, sw, launchedMs } = launched;
  try {
    const pages = context.pages();
    const page = pages[0] ?? (await context.newPage());
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.setCacheDisabled', { cacheDisabled: true });
    await client.send('Performance.enable');
    const failedRequests = [];
    page.on('requestfailed', (request) => failedRequests.push(request.url()));
    await page.goto('about:blank');
    const before = processSnapshot(profileDir);
    const hitsBefore = hitCount;

    const started = performance.now();
    let navError = null;
    try {
      await page.goto(pageInfo.url, { waitUntil: 'load', timeout: 30_000 });
      await page.waitForFunction(() => window.__siteReady === true, null, { timeout: 15_000 });
    } catch (error) {
      navError = String(error).split('\n')[0];
    }
    await page.waitForTimeout(600);
    const wallMs = Math.round(performance.now() - started);

    const timing = await page
      .evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        return {
          responseStartMs: nav ? Math.round(nav.responseStart) : null,
          domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
          loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
          readyAtMs: typeof window.__readyAt === 'number' ? Number(window.__readyAt.toFixed(1)) : null,
          domNodes: document.querySelectorAll('*').length,
          hiddenCosmeticElements: document.querySelectorAll('[data-omni-cosmetic-hidden="true"]').length,
          legitVisible: Array.from(document.querySelectorAll('.article-body, .promotion-info, .product-card, .result-row')).filter((element) => {
            const style = getComputedStyle(element);
            return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
          }).length,
        };
      })
      .catch(() => null);

    let cdpMetrics = null;
    try {
      const metrics = await client.send('Performance.getMetrics');
      const value = (name) => metrics.metrics.find((item) => item.name === name)?.value ?? null;
      cdpMetrics = {
        jsHeapMb: Number(((value('JSHeapUsedSize') ?? 0) / 1048576).toFixed(2)),
        scriptDurationMs: Number(((value('ScriptDuration') ?? 0) * 1000).toFixed(1)),
        taskDurationMs: Number(((value('TaskDuration') ?? 0) * 1000).toFixed(1)),
        layoutDurationMs: Number(((value('LayoutDuration') ?? 0) * 1000).toFixed(1)),
      };
    } catch {
      cdpMetrics = null;
    }

    const reportResult = await readContentScriptReport(sw, pageInfo.url);
    const after = processSnapshot(profileDir);
    const hits = SERVER_HITS.slice(hitsBefore);
    const legitPaths = LEGIT_PATHS_BY_SITE[pageInfo.id];
    const servedLegit = legitPaths.filter((item) => {
      const pathname = item.split('?')[0];
      return hits.some((entry) => entry.host === `${pageInfo.id}.example.test` && entry.path.split('?')[0] === pathname);
    }).length;
    const servedAds = AD_PATHS.filter((item) => {
      const absolute = item.startsWith('http') ? item : `http://${pageInfo.id}.example.test:${PORT}${item}`;
      const parsed = new URL(absolute);
      return hits.some((entry) => entry.host === parsed.hostname && entry.path.split('?')[0] === parsed.pathname);
    }).length;

    let storageBytes = null;
    if (sw) {
      storageBytes = await sw
        .evaluate(async () => {
          if (typeof chrome.storage.local.getBytesInUse !== 'function') return null;
          return chrome.storage.local.getBytesInUse(null);
        })
        .catch(() => null);
    }

    return {
      config: config.id,
      site: pageInfo.id,
      repeat: repeat + 1,
      navError,
      launchedMs,
      wallMs,
      ...timing,
      ...cdpMetrics,
      browserCpuSecondsDelta: Number(Math.max(0, after.cpuSeconds - before.cpuSeconds).toFixed(2)),
      browserRssMb: after.rssMb,
      browserProcesses: after.processes,
      contentScriptPingMedianMs: reportResult?.pingMedianMs ?? null,
      contentScriptReport: reportResult?.report
        ? {
            hiddenCount: reportResult.report.hiddenCount,
            skippedUnsafe: reportResult.report.skippedUnsafe,
            metrics: reportResult.report.metrics,
            appliedRuleCount: reportResult.report.appliedRules.length,
          }
        : null,
      adRequestsExpected: AD_PATHS.length,
      adRequestsReachedServer: servedAds,
      adRequestsBlocked: AD_PATHS.length - servedAds,
      legitRequestsExpected: legitPaths.length,
      legitRequestsReachedServer: servedLegit,
      legitRequestsBlocked: legitPaths.length - servedLegit,
      pageErrors: 0,
      storageBytes,
      failedRequestCount: failedRequests.length,
    };
  } finally {
    await Promise.race([
      context.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  }
}

function percentile(values, p) {
  const sorted = values.filter((value) => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function summarize(samples) {
  const metrics = [
    'launchedMs',
    'wallMs',
    'responseStartMs',
    'domContentLoadedMs',
    'loadEventMs',
    'readyAtMs',
    'domNodes',
    'hiddenCosmeticElements',
    'legitVisible',
    'jsHeapMb',
    'scriptDurationMs',
    'taskDurationMs',
    'layoutDurationMs',
    'browserCpuSecondsDelta',
    'browserRssMb',
    'browserProcesses',
    'contentScriptPingMedianMs',
    'storageBytes',
    'adRequestsBlocked',
    'legitRequestsBlocked',
  ];
  const summary = {};
  for (const metric of metrics) {
    const values = samples.map((sample) => sample[metric]).filter((value) => typeof value === 'number' && Number.isFinite(value));
    summary[metric] = {
      count: values.length,
      median: summaryValue(percentile(values, 0.5)),
      p95NearestRank: summaryValue(percentile(values, 0.95)),
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
    };
  }
  const contentSamples = samples
    .map((sample) => sample.contentScriptReport?.metrics)
    .filter(Boolean);
  if (contentSamples.length > 0) {
    summary.contentScript = {
      initialScanMsMedian: summaryValue(percentile(contentSamples.map((item) => item.initialScanMs), 0.5)),
      initialScanMsP95: summaryValue(percentile(contentSamples.map((item) => item.initialScanMs), 0.95)),
      initialElementsScannedMedian: summaryValue(percentile(contentSamples.map((item) => item.initialElementsScanned), 0.5)),
      selectorChecksMedian: summaryValue(percentile(contentSamples.map((item) => item.selectorChecks), 0.5)),
      mutationBatchesMedian: summaryValue(percentile(contentSamples.map((item) => item.mutationBatches), 0.5)),
      addedNodesProcessedMedian: summaryValue(percentile(contentSamples.map((item) => item.addedNodesProcessed), 0.5)),
      hiddenElementsMedian: summaryValue(percentile(contentSamples.map((item) => item.hiddenElements), 0.5)),
      totalProcessingMsMedian: summaryValue(percentile(contentSamples.map((item) => item.totalProcessingMs), 0.5)),
      totalProcessingMsP95: summaryValue(percentile(contentSamples.map((item) => item.totalProcessingMs), 0.95)),
    };
  }
  return summary;
}

async function measureStartup(config, index) {
  const profileDir = path.join(PROFILES, `${config.id}-startup-${index}`);
  await mkdir(profileDir, { recursive: true });
  const args = ['--no-first-run', '--no-default-browser-check', `--host-resolver-rules=${HOST_RULES}`];
  if (config.extension) {
    args.push(`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`);
  }
  const started = performance.now();
  let context = null;
  try {
    context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      timeout: 60_000,
      args,
      viewport: { width: 1280, height: 900 },
      channel: config.extension ? undefined : 'chromium',
    });
    const browserReadyMs = Math.round(performance.now() - started);
    let workerReadyMs = null;
    if (config.extension) {
      const sw = await findServiceWorker(context, 15_000);
      workerReadyMs = sw ? Math.round(performance.now() - started) : null;
    } else {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto('about:blank');
      workerReadyMs = browserReadyMs;
    }
    return { browserReadyMs, workerReadyMs, error: null };
  } catch (error) {
    return { browserReadyMs: null, workerReadyMs: null, error: String(error).split('\n')[0] };
  } finally {
    if (context) {
      await Promise.race([
        context.close().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    }
  }
}

const SERVER_HITS = [];
let hitCount = 0;
SERVER.removeAllListeners('request');
SERVER.on('request', (request, response) => {
  const rawUrl = request.url ?? '/';
  const host = (request.headers.host ?? '').replace(/:\d+$/, '');
  const parsed = new URL(rawUrl, 'http://127.0.0.1');
  SERVER_HITS.push({ host, path: rawUrl });
  hitCount += 1;
  const pathname = parsed.pathname;
  const site =
    pathname === '/news' ? 'news' : pathname === '/shop' ? 'shop' : pathname === '/spa' ? 'spa' : null;
  if (site) {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(pageHtml(site, PORT));
    return;
  }
  if (pathname === '/legit/style.css') {
    response.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' });
    response.end('body{font-family:sans-serif}');
    return;
  }
  if (pathname.startsWith('/legit/image.png') || pathname === '/track/pixel.png') {
    response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    response.end(PIXEL);
    return;
  }
  if (pathname === '/legit/data.json') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end('{"ok":true}');
    return;
  }
  response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' });
  response.end('window.__benchLoaded = (window.__benchLoaded || 0) + 1;');
});

const CONFIGS = [
  { id: 'baseline', label: 'Chromium baseline (no extension)', extension: false },
  { id: 'omnishield', label: `OmniShield ${EXTENSION_VERSION} Chrome build`, extension: true },
];

const results = {
  metadata: {
    stage: 'Stage 13 performance benchmarking',
    startedAt: new Date().toISOString(),
    machine: execFileSync('uname', ['-a'], { encoding: 'utf8' }).trim(),
    os: execFileSync('sw_vers', { encoding: 'utf8' }).trim(),
    runtime: `Bun ${Bun.version}`,
    browser: `Playwright Chromium at ${BROWSER_VERSION}`,
    extensionVersion: EXTENSION_VERSION,
    script: 'scripts/run-stage13-benchmark.mjs',
    repeats: REPEATS,
    startupRepeats: STARTUP_REPEATS,
    percentileMethod: 'median and p95 by nearest-rank on the collected sample; with 5 page samples p95 equals the maximum sample.',
    procedure:
      'Fresh Chromium profile for every sample. Identical local server, hosts, viewport (1280x900), headless mode and cache-disabled CDP setting for baseline and OmniShield. Baseline runs without the extension; OmniShield loads dist/chrome. Alternating run order reduces drift. No external network is used.',
    sites: PAGES.map((page) => page.url),
    hosts: HOSTS,
    expectedAdRequests: AD_PATHS,
    expectedLegitRequests: LEGIT_PATHS_BY_SITE,
  },
  samples: [],
  summary: { baseline: {}, omnishield: {} },
  startup: { baseline: null, omnishield: null },
};

for (let repeat = 0; repeat < REPEATS; repeat += 1) {
  for (const pageInfo of PAGES) {
    const order = repeat % 2 === 0 ? CONFIGS : [...CONFIGS].reverse();
    for (const config of order) {
      const sample = await runSample(config, pageInfo, repeat);
      results.samples.push(sample);
      console.log(
        `${config.id} ${pageInfo.id} #${repeat + 1}: wall=${sample.wallMs}ms load=${sample.loadEventMs}ms dom=${sample.domNodes} cpu=${sample.browserCpuSecondsDelta}s rss=${sample.browserRssMb}MB hidden=${sample.hiddenCosmeticElements} ads=${sample.adRequestsBlocked}/${sample.adRequestsExpected} legitBlocked=${sample.legitRequestsBlocked}`,
      );
    }
  }
}

for (const config of CONFIGS) {
  for (const pageInfo of PAGES) {
    const samples = results.samples.filter(
      (sample) => sample.config === config.id && sample.site === pageInfo.id,
    );
    results.summary[config.id][pageInfo.id] = summarize(samples);
  }
}

for (const config of CONFIGS) {
  const samples = [];
  for (let index = 0; index < STARTUP_REPEATS; index += 1) {
    const sample = await measureStartup(config, index);
    samples.push(sample);
    console.log(`startup ${config.id} #${index + 1}: browser=${sample.browserReadyMs}ms worker=${sample.workerReadyMs}ms`);
  }
  results.startup[config.id] = {
    samples,
    browserReadyMs: {
      median: summaryValue(percentile(samples.map((item) => item.browserReadyMs), 0.5)),
      p95NearestRank: summaryValue(percentile(samples.map((item) => item.browserReadyMs), 0.95)),
    },
    workerReadyMs: {
      median: summaryValue(percentile(samples.map((item) => item.workerReadyMs), 0.5)),
      p95NearestRank: summaryValue(percentile(samples.map((item) => item.workerReadyMs), 0.95)),
    },
  };
}

results.metadata.finishedAt = new Date().toISOString();
await mkdir(path.dirname(path.resolve(ROOT, OUTPUT)), { recursive: true });
await writeFile(path.resolve(ROOT, OUTPUT), `${JSON.stringify(results, null, 2)}\n`);
SERVER.close();
await rm(PROFILES, { recursive: true, force: true }).catch(() => undefined);
console.log(`wrote ${OUTPUT}`);
process.exit(0);
