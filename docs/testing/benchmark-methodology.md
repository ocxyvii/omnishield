# OmniShield Benchmark Methodology

Status: Stage 8 benchmark method
Date: 2026-12-17
Raw data: `docs/testing/benchmark-results.json`
Script: `scripts/run-benchmark.mjs`

## 1. Objective

Measure OmniShield 0.4.0 Chrome build against a no-blocker baseline and available third-party blockers using real Chromium processes, real page loads and real request observation. Report limitations honestly and never synthesize values.

## 2. Environment

- Machine: macOS 12.7.6 (Darwin 21.6.0, x86_64, host `Munga`).
- Run window: 2026-12-17T05:05:32.936Z to 2026-12-17T05:20:14.992Z.
- Node used by the benchmark script: v26.3.0. Bun 1.4.2 built the extension.
- Browsers: Playwright Chromium 148.0.7778.96 (Chrome for Testing) and installed Brave 150.1.92.144 (Chromium 150.0.7871.186).
- Repeats: 2 per measurement; startup repeated 2 times.

## 3. Configurations

| ID | Configuration | Load method |
| --- | --- | --- |
| `baseline` | No blocker in Chromium 148.0.7778.96 | No extension. |
| `omnishield` | OmniShield 0.4.0 Chrome build (`dist/chrome`) | Unpacked extension. |
| `ubol` | uBlock Origin Lite 2026.1214.1444 | Downloaded release ZIP loaded from `/tmp/omni-bench/ext/ubol`. |
| `adguard` | AdGuard Browser Extension 5.6.3 MV3 | Downloaded release ZIP loaded from `/tmp/omni-bench/ext/adguard`. |
| `brave-shields` | Brave Shields default, no extension | Installed Brave application. |

Documented-only baselines, not loaded and not included in numeric results:

- **uBlock Origin (MV2)** does not load in Chromium 148 in this environment (no background/service worker path under MV3-only loading).
- **Adblock Plus** artifact download was too slow or incomplete within the benchmark window.

## 4. Workloads

### 4.1 Controlled lab page

A local HTTP server serves a landing page and records server-side requests. Real ad/tracker hostnames are mapped to loopback through browser host-resolver rules, so the page exercises realistic URL patterns without depending on external ad networks.

Measured values:

- 8 ad/tracker requests attempted; blocked count from Playwright request failures/response evidence and server log.
- 5 cosmetic ad elements; hidden count from computed style/attribute after settle.
- 6 legitimate requests and 6 legitimate page elements; blocked/hidden counts give false positives.
- Tracking parameters: `/landing?utm_source=news&item=42&gclid=abc#reviews`. Expected safe result keeps functional `item=42`, removes `utm_source` and `gclid`, preserves fragment `#reviews`.

### 4.2 Real sites

`https://www.wikipedia.org/` and `https://www.bbc.com/news` loaded over the live network. Recorded per repeat: elapsed time, DOMContentLoaded, load event, response start, total requests, failed requests, browser-blocked requests, ad/tracker attempts and blocks, page errors, JS heap, browser CPU delta and RSS. These timings are noisy because the live network and page content vary between sequential runs; they are context only and do not support head-to-head superiority claims.

### 4.3 Startup

Median of 2 startup samples per configuration, measured as elapsed time until the browser process and extension/worker context are ready for the benchmark.

### 4.4 YouTube probe

Separate top-level `youtube` array in the JSON. A single probe per baseline and OmniShield: loads a watch page, waits for title/video state, records ad/tracker attempts, page errors, CPU and RSS. This is a probe, not the full `bun run test:youtube` playback suite.

## 5. Controls and limits

- Same machine, same day, sequential runs; no CPU pinning or thermal control.
- Small sample size (2 repeats, 1 YouTube probe). Medians of 2 are weak estimators.
- uBOL and AdGuard were loaded from downloaded release ZIPs; AdGuard may still have been initializing lists within the 8-second lab settle time, so its lab blocked count is a snapshot, not a fair steady-state measure.
- Brave Shields does not block the loopback-mapped lab hostnames; the Brave lab result is a baseline observation only.
- BBC often did not fire a load event within the 48-second cap (`loadEventMs: 0`), so elapsed time is capped/noisy.
- HTML/JS/CSS page composition differs from a broad web corpus. False positives are checked only on the lab page.
- No statistical significance test is applied.

## 6. Reproduction

```bash
bun run build:chrome
bun run scripts/run-benchmark.mjs
```

The benchmark script writes `docs/testing/benchmark-results.json`. Third-party extension paths in `/tmp/omni-bench/ext/` and the installed Brave path are machine-specific and must be downloaded/installed again on another machine.
