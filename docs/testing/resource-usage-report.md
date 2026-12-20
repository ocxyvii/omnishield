# OmniShield Resource Usage Report

Stage 13 performance engineering
Version: 0.5.0
Date: 2026-12-19

Related: [performance comparison report](performance-comparison-report.md), [performance-comparison-results.json](performance-comparison-results.json), [engine-performance-results.json](engine-performance-results.json)

## 1. Method

Resource data comes from the same Stage 13 browser benchmark run described in the [performance comparison report](performance-comparison-report.md): Playwright Chromium headless at 1280 x 900, local loopback fixtures, fresh profile per sample, 5 samples per site and configuration, alternating baseline and OmniShield order, `news.example.test`, `shop.example.test` and `spa.example.test`.

Measured per sample:

- Browser process-tree resident set size (RSS) and process count.
- Browser CPU time delta during the sample.
- Page JS heap and main-thread task/script durations from browser performance metrics.
- Extension `chrome.storage.local` size (OmniShield only).
- Background-to-content-script ping round-trip and content-script initial scan time (OmniShield only).

All values below are medians over 5 samples unless stated. Full samples are in the JSON result file.

## 2. Memory use

| Site | Metric | Baseline | OmniShield | Difference |
| --- | --- | --- | --- | --- |
| news | Browser process-tree RSS median (MB) | 367.7 | 489.7 | +122.0 MB |
| news | RSS p95 / worst (MB) | 372.2 | 491.9 | +119.7 MB |
| shop | RSS median (MB) | 368.1 | 492.6 | +124.5 MB |
| shop | RSS worst (MB) | 372.2 | 494.8 | +122.6 MB |
| spa | RSS median (MB) | 367.2 | 489.9 | +122.7 MB |
| spa | RSS worst (MB) | 371.3 | 494.2 | +122.9 MB |
| all | Browser processes (median) | 6 | 7 | +1 process |

The extra process is the extension's service worker / extension process inside the browser process tree. The roughly 120 MB added RSS is consistent across sites and samples. It reflects a fresh profile and unpacked extension in headless automation; absolute values depend on Chromium version, platform and measurement timing.

One extension sample (`shop` repeat 5) showed 454.1 MB RSS instead of about 492 MB; it is the lowest extension RSS sample and does not change the median.

Page JS heap:

| Site | Baseline median (MB) | OmniShield median (MB) |
| --- | --- | --- |
| news | 2.18 | 2.66 |
| shop | 2.12 | 2.59 |
| spa | 2.26 | 2.76 |

## 3. CPU and main-thread work

Browser process CPU time delta during the page sample (median, p95):

| Site | Baseline | OmniShield |
| --- | --- | --- |
| news | 0.46 s, 0.62 s | 0.73 s, 0.90 s |
| shop | 0.59 s, 0.65 s | 0.66 s, 0.93 s |
| spa | 0.49 s, 0.52 s | 0.76 s, 0.79 s |

Main-thread task duration (median, p95):

| Site | Baseline | OmniShield |
| --- | --- | --- |
| news | 122.3 ms, 225.8 ms | 454.5 ms, 962.2 ms |
| shop | 128.9 ms, 238.6 ms | 392.1 ms, 1962.9 ms |
| spa | 104.5 ms, 187.9 ms | 385.1 ms, 928.8 ms |

Script duration (median, p95):

| Site | Baseline | OmniShield |
| --- | --- | --- |
| news | 2.1 ms, 3.8 ms | 30.1 ms, 108.3 ms |
| shop | 3.3 ms, 15.3 ms | 24.4 ms, 747.5 ms |
| spa | 4.0 ms, 6.1 ms | 44.4 ms, 397.3 ms |

The extension raises page main-thread work. The largest outlier was one shop sample (script p95 747.5 ms). With 5 samples, p95 is the maximum observed value.

## 4. Storage use

`chrome.storage.local` bytes after page load (OmniShield only; identical across the 5 samples per site):

| Site | Storage bytes |
| --- | --- |
| news | 8,987 |
| shop | 7,816 |
| spa | 7,811 |

Differences come from per-site state such as active site and counters. This is roughly 8–9 KB, far below the 2 MB per-list content cap and the diagnostics/history caps. Custom filter-list content scales up to 2 MB per list; that case was not benchmarked for storage bytes here and is bounded by code.

## 5. Content-script work

| Metric | news | shop | spa |
| --- | --- | --- | --- |
| Ping round-trip median (ms) | 2.1 | 1.8 | 2.5 |
| Ping round-trip p95 / worst (ms) | 3.1 | 5.7 | 12.4 |
| Initial scan median (ms) | 4.8 | 2.3 | 1.8 |
| Initial scan range (ms) | 2.0–9.6 | 1.4–4.1 | 1.5–27.8 |
| Mutation observer active | Yes (5/5) | Yes (5/5) | Yes (5/5) |
| Hidden cosmetic elements (median) | 6 | 3 | 3 |

The content script reports arrived in all 15 OmniShield samples. Ping round-trips are a few milliseconds. Initial scan is fast on these fixtures; one spa sample took 27.8 ms.

## 6. Engine resource behavior (Bun microbenchmark)

| Workload | Median | p95 / max | Result |
| --- | --- | --- | --- |
| Compile 6 bundled lists (15 samples) | 1.22 ms | 17.138 ms | 6 rules compiled |
| Compile 5,000 synthetic network rules (7 samples) | 187.155 ms | 214.853 ms | 5,000 rules compiled; 102.846 ms minimum |
| Compile 500 cosmetic rules (7 samples) | 6.439 ms | 11.742 ms | 500 compiled |
| Update 1,000-rule URL list (7 samples) | 70.484 ms | 85.794 ms | 1,000 dynamic rules deployed, status `applied`; initial add 132.526 ms |

Memory during engine microbenchmarks was not instrumented. These are time measurements only. A 2 MB list is the maximum accepted download; parsing and compilation are bounded by the entry, source, domain and cosmetic caps added in Stage 13.

## 7. Bounds added in Stage 13 that limit resource use

| Bound | Value | Where |
| --- | --- | --- |
| Rule sources per normalized rule | 32 | `packages/filtering/normalizer/types.ts`, normalizer and compiler merge |
| Network domain option entries per rule | 1,000 | `packages/filtering/parser/options.ts` |
| Cosmetic domain entries per rule | 1,000 | `packages/filtering/parser/parser.ts` |
| Compiled cosmetic hide and exception rules | 5,000 each | `packages/filtering/cosmetic/compiler.ts` |
| `:has()` selectors | Rejected | `packages/filtering/cosmetic/safety.ts` |
| Paused sites / cosmetic-disabled sites / parameter exception sites | 500 each | `packages/core/src/protection.ts`, `packages/shared/src/protocol.ts` |
| Temporary cosmetic exceptions | 200 | `packages/shared/src/protocol.ts` |
| Disabled cosmetic rules | 2,000 | `packages/shared/src/protocol.ts` |
| Stored/downloaded filter content | 2 MB | `packages/filtering/subscriptions/manager.ts`, validation |
| Diagnostic events | 100, code 128 chars, message 1,000 chars, timestamp 64 chars | `packages/diagnostics/src/diagnostic-log.ts` |
| List metadata fields | title 256, version/expires/last-modified 128, licence 256, URLs 1,024 | `packages/filtering/parser/parser.ts` |

## 8. Unverified and limits

- No long-duration soak test or leak test was run. Memory was sampled shortly after page load in 5 short samples per site.
- Engine memory use was not measured.
- Custom list storage at the 2 MB cap and large cosmetic rule sets were not benchmarked in the browser; only unit tests cover their limits.
- Startup memory and worker readiness were not captured reliably. Do not draw startup conclusions from these numbers.
- All resource figures are from headless Chromium on one macOS x86_64 machine with local fixtures. Real sites and headed browsers can differ.
- The browser process-tree RSS includes all Chromium processes for the profile, not only the extension.

## 9. Conclusion

In this measured setup, the extension adds one browser process and about 120 MB process-tree RSS, about 0.2 s extra browser CPU per page sample, and roughly 7.8–9.0 KB local storage. It blocks 8/11 (news) or 5/11 (shop, spa) fixture ad requests with no blocked legitimate requests. These costs are measured and bounded by explicit code limits; no speedup or long-term leak-freedom is claimed.
