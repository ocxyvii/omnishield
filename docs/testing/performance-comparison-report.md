# OmniShield Performance Comparison Report

Stage 13 performance engineering
Version: 0.5.0 (uncommitted Stage 13 working tree on base commit `5fa0d3b`)
Date: 2026-12-19

## 1. Scope and method

This report measures baseline Chromium versus Chromium with the unpacked OmniShield extension (`dist/chrome`) on local fixture pages. It also reports engine microbenchmarks measured in Bun.

Raw data:

- [performance-comparison-results.json](performance-comparison-results.json) — browser benchmark, all samples and summaries.
- [engine-performance-results.json](engine-performance-results.json) — parser/compiler/update microbenchmarks.
- Scripts: `scripts/run-stage13-benchmark.mjs`, `scripts/run-stage13-engine-bench.ts`.

Everything below comes from those files. No values were estimated or copied from other reports.

### Browser benchmark environment

| Item | Value |
| --- | --- |
| Machine | macOS 12.7.6, x86_64 (`Darwin Munga 21.6.0`), Bun 1.4.2 |
| Browser | Playwright Chromium (Chrome for Testing), headless, channel `chromium` |
| Extension | OmniShield 0.5.0, unpacked `dist/chrome` |
| Viewport | 1280 x 900 |
| Fixtures | Local HTTP server on loopback; hosts mapped `news.example.test`, `shop.example.test`, `spa.example.test`, `tracker.example.test`; no external network |
| Samples | 5 repeats per site and configuration; fresh Chromium profile per sample; cache disabled through CDP |
| Order | Alternating baseline/extension order between repeats to reduce drift |
| Summary | Median and p95 by nearest-rank on the collected samples. With 5 samples, p95 equals the maximum sample. |
| Date/time (UTC) | 2026-12-19 04:21:16 to 04:25:25 |

Each page loads 11 ad/tracking/annoyance requests and a set of legitimate requests (news and shop: 7 each; spa: 2). The fixture server counts which requests reach the server, so blocking is verified, not assumed.

### Engine microbenchmark environment

| Item | Value |
| --- | --- |
| Runtime | Bun 1.4.2, no browser process |
| Compile repeats | 15 (bundled), 7 (synthetic 5,000-rule list), 7 (500 cosmetic rules) |
| Update repeats | 7, each a real loopback HTTP GET of a 1,000-rule list followed by validation, parsing, compilation, in-memory DNR deployment and verification |
| Summary | Median and p95 by nearest-rank |

## 2. Browser results — page metrics (median / p95)

| Site | Metric | Baseline | OmniShield | Delta of medians |
| --- | --- | --- | --- | --- |
| news | Page wall time (ms) | 894 / 1281 | 1235 / 1455 | +341 ms |
| news | Load event (ms) | 127 / 309 | 394 / 664 | +267 ms |
| news | DOMContentLoaded (ms) | 127 / 305 | 284 / 641 | +157 ms |
| shop | Page wall time (ms) | 1092 / 1781 | 1027 / 2254 | -65 ms |
| shop | Load event (ms) | 144 / 255 | 231 / 1441 | +87 ms |
| shop | DOMContentLoaded (ms) | 141 / 253 | 174 / 300 | +33 ms |
| spa | Page wall time (ms) | 945 / 977 | 1084 / 1194 | +139 ms |
| spa | Load event (ms) | 123 / 161 | 222 / 282 | +99 ms |
| spa | DOMContentLoaded (ms) | 113 / 155 | 150 / 240 | +37 ms |

## 3. Browser results — CPU, memory, script and storage (median / p95)

| Site | Metric | Baseline | OmniShield |
| --- | --- | --- | --- |
| news | Browser CPU during page sample (s) | 0.46 / 0.62 | 0.73 / 0.90 |
| shop | Browser CPU during page sample (s) | 0.59 / 0.65 | 0.66 / 0.93 |
| spa | Browser CPU during page sample (s) | 0.49 / 0.52 | 0.76 / 0.79 |
| news | Browser process-tree RSS (MB) | 367.7 / 372.2 | 489.7 / 491.9 |
| shop | Browser process-tree RSS (MB) | 368.1 / 372.2 | 492.6 / 494.8 |
| spa | Browser process-tree RSS (MB) | 367.2 / 371.3 | 489.9 / 494.2 |
| news | Browser processes | 6 / 6 | 7 / 7 |
| shop | Browser processes | 6 / 6 | 7 / 7 |
| spa | Browser processes | 6 / 6 | 7 / 7 |
| news | JS heap (MB) | 2.18 / 2.18 | 2.66 / 2.66 |
| shop | JS heap (MB) | 2.12 / 2.12 | 2.59 / 2.59 |
| spa | JS heap (MB) | 2.26 / 2.26 | 2.76 / 2.82 |
| news | Main-thread task time (ms) | 122.3 / 225.8 | 454.5 / 962.2 |
| shop | Main-thread task time (ms) | 128.9 / 238.6 | 392.1 / 1962.9 |
| spa | Main-thread task time (ms) | 104.5 / 187.9 | 385.1 / 928.8 |
| news | Script time (ms) | 2.1 / 3.8 | 30.1 / 108.3 |
| shop | Script time (ms) | 3.3 / 15.3 | 24.4 / 747.5 |
| spa | Script time (ms) | 4.0 / 6.1 | 44.4 / 397.3 |
| news | Local extension storage (bytes) | n/a | 8,987 |
| shop | Local extension storage (bytes) | n/a | 7,816 |
| spa | Local extension storage (bytes) | n/a | 7,811 |

## 4. Browser results — filtering effectiveness and correctness

| Site | Metric | Baseline | OmniShield |
| --- | --- | --- | --- |
| news | Ad requests blocked (of 11) | 0 / 11 in all 5 samples | 8 / 11 in all 5 samples |
| shop | Ad requests blocked (of 11) | 0 / 11 in all 5 samples | 5 / 11 in all 5 samples |
| spa | Ad requests blocked (of 11) | 0 / 11 in all 5 samples | 5 / 11 in all 5 samples |
| news | Cosmetic elements hidden (median) | 0 | 6 |
| shop | Cosmetic elements hidden (median) | 0 | 3 |
| spa | Cosmetic elements hidden (median) | 0 | 3 |
| news | Legitimate elements visible (median) | 2 | 2 |
| shop | Legitimate elements visible (median) | 160 | 160 |
| spa | Legitimate elements visible (median) | 600 | 600 |
| all | Legitimate requests blocked | 0 in all samples | 0 in all samples |
| all | Content-script report received | n/a | Yes in all 15 extension samples |
| all | Mutation observer active | n/a | Yes in all 15 extension samples |

Content-script ping round-trip (background to/from content script) medians: news 2.1 ms (p95 3.1), shop 1.8 ms (p95 5.7), spa 2.5 ms (p95 12.4). Initial content-script scan time samples ranged from 1.4 ms to 27.8 ms; median per site was under 5 ms.

## 5. Startup measurement

Startup was sampled 5 times per configuration (fresh profile, measured browser launch until persistent context ready):

| Config | Samples (ms) | Median | p95 (max) |
| --- | --- | --- | --- |
| Baseline | 1779, 2065, 2183, 2097, 4014 | 2097 ms | 4014 ms |
| OmniShield | 1974, 813, 522, 366, 303 | 522 ms | 1974 ms |

**Not conclusive.** Service-worker readiness was not captured for the OmniShield runs (`workerReadyMs: null` in all samples). The extension launch numbers are lower than baseline and vary widely, so they likely reflect when the persistent context call returned before extension initialization finished. Do not use this table to claim faster or slower startup. A reliable startup comparison needs a different harness that waits for the extension service worker and first-run initialization.

## 6. Engine microbenchmark results

| Workload | Samples | Median | p95 (nearest-rank) | Min / max | Notes |
| --- | --- | --- | --- | --- | --- |
| Compile 6 bundled lists | 15 | 1.22 ms | 17.138 ms | 0.887 / 17.138 ms | Cold-start variance is high on the first samples; steady samples are around 1 ms |
| Parse + normalize + compile 5,000 synthetic network rules | 7 | 187.155 ms | 214.853 ms | 102.846 / 214.853 ms | All 5,000 rules compiled |
| Compile 500 cosmetic rules | 7 | 6.439 ms | 11.742 ms | 3.799 / 11.742 ms | 500 compiled |
| Update 1,000-rule URL list over loopback HTTP | 7 | 70.484 ms | 85.794 ms | 66.852 / 85.794 ms | Initial add: 132.526 ms. Final dynamic rule count 1,000; deployment status `applied` |

These are Bun-runtime measurements with in-memory storage and an in-memory DNR port. They exclude real browser DNR API latency. UPDATE timings include a real loopback HTTP request and the real parser, compiler and deployment pipeline.

## 7. Interpretation

- **Effectiveness:** The extension blocks 8/11 fixture ad requests on the news page and 5/11 on shop and spa. It hides 6/3/3 ad elements while keeping all legitimate elements visible. No legitimate fixture request was blocked in any sample.
- **Page cost:** Wall, load and DOMContentLoaded medians are higher with the extension for news and spa, and mixed for shop wall time. Main-thread task and script time are clearly higher with the extension: script medians rise from 2–4 ms to 24–44 ms, and p95 reaches 108–748 ms on some runs. The extra work comes from content-script startup, cosmetic scanning, mutation observation and the extension's own initialization, plus the fixture page difference where the extension removes ad nodes.
- **Memory:** The extension adds about 120 MB to the browser process tree (one extra process) in this headless automation setup. That is the main measurable resource cost. JS heap in the page rises by about 0.5 MB.
- **Why high variance:** Samples run on a shared desktop with fresh browser launches and cache disabled. `shop` had one high outlier (load p95 1441 ms, script p95 747.5 ms), which makes p95 equal the maximum. With 5 samples, p95 is the worst sample, not a stable tail estimate.
- **Storage:** Local extension storage is small in this scenario: about 7.8–9.0 KB for bundled lists plus state, updates and diagnostics.

## 8. Limitations

- Local fixture pages only; no live websites were tested in Stage 13. Results will differ on real sites with more scripts, larger DOMs and network latency.
- Headless Chromium only, single machine, single browser version, 5 samples per condition. No confidence intervals were computed.
- p95 with 5 samples equals the maximum. Treat it as the observed worst case, not a true 95th percentile.
- Startup comparison is incomplete as explained in section 5.
- Browser RSS and CPU are sampled for the browser process tree. Sampling method and timing can affect absolute values.
- Engine microbenchmarks use Bun and in-memory adapters; they are not browser DNR timings.
- No long-duration sessions or leak tests were done. See [resource-usage-report.md](resource-usage-report.md).

## 9. Conclusion

Under the measured local conditions, OmniShield blocks the expected fixture requests and removes the expected cosmetic ad elements with zero blocked legitimate requests. The measured cost is extra CPU/script work on page load, one extra browser process and about 120 MB additional process-tree RSS. This matches the extension doing active cosmetic scanning and rule setup. Performance impact is measured and documented; no speedup is claimed.
