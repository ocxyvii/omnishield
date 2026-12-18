# OmniShield Performance Report

Status: Stage 8 observed performance data
Date: 2026-12-17
Raw data: `docs/testing/benchmark-results.json`

This report summarizes measured timing and resource data only. No speedup is claimed.

## 1. Startup time

Median of 2 samples (browser and extension ready):

| Configuration | Median (ms) | Samples (ms) |
| --- | ---: | --- |
| Baseline Chromium | 3224.5 | 3353, 3096 |
| OmniShield 0.4.0 | 3004.0 | 2947, 3061 |
| uBOL | 5942.0 | 6198, 5686 |
| AdGuard | 14880.5 | not listed separately in summary; median from raw data |
| Brave Shields | 3719.5 | median from raw data |

The OmniShield median is 220.5 ms lower than baseline in this 2-sample run. That difference is within normal startup and disk variance and is not a claimed optimization. OmniShield startup did not add a large delay in this run.

## 2. Controlled lab page

- OmniShield blocked 6 of 8 ad/tracker requests and hid 1 of 5 cosmetic elements.
- 6 of 6 legitimate requests loaded and 6 of 6 legitimate elements stayed visible.
- Tracking-parameter redirect kept `item=42` and `#reviews` while removing `utm_source` and `gclid`.
- The lab page is static and small; it does not measure DOM runtime cost under heavy dynamic pages. Cosmetic DOM work limits and MutationObserver batching are covered by `tests/browser/cosmetic` and the Stage 8 security review.

## 3. Real-site resources (2 repeats, live network)

### Wikipedia

| Configuration | JS heap MB (r1 / r2) | CPU delta s (r1 / r2) | Browser RSS MB (r1 / r2) |
| --- | --- | --- | --- |
| Baseline | 1.54 / 1.54 | 2.94 / 1.77 | 498.8 / 500.2 |
| OmniShield | 1.30 / 1.31 | 4.23 / 2.51 | 626.7 / 634.0 |
| uBOL | 2.23 / 2.22 | 2.69 / 1.54 | 556.3 / 558.6 |
| AdGuard | 1.57 / 1.57 | 2.77 / 1.58 | 826.0 / 829.1 |
| Brave Shields | 2.23 / 2.22 | 2.69 / 1.54 | 556.3 / 558.6 |

OmniShield page JS heap was lowest on Wikipedia, while total browser RSS was higher than baseline/uBOL and lower than AdGuard. Browser RSS includes all browser processes and depends on sequential profiling overhead.

### BBC News

Runs hit the 48-second cap with varied request counts and media content. Values (JS heap / CPU s / RSS MB):

- Baseline: 8.07 / 12.0 / 556.5 and 30.48 / 16.89 / 767.9
- OmniShield: 3.52 / 11.38 / 648.2 and 4.4 / 11.4 / 670.1
- uBOL: 3.67 / 11.99 / 586.8 and 17.95 / 16.42 / 734.2
- AdGuard: 10.18 / 26.94 / 1077.5 and 7.05 / 25.67 / 957.6
- Brave: 3.67 / 11.99 / 586.8 and 17.95 / 16.42 / 734.2

BBC heap and CPU varied widely with which page content loaded before the cap. These numbers do not establish a reliable resource ranking.

## 4. YouTube probe resources

Baseline: 14.2 s CPU delta, 647.7 MB RSS, 42.1 s elapsed.
OmniShield: 21.35 s CPU delta, 612.6 MB RSS, 63.7 s elapsed.
Single sample each; elapsed includes live network variance and OmniShield blocked 1 ad-tracker request that baseline tried. Do not use this as a performance verdict.

## 5. Performance risks and limits

- Real-site results are dominated by live network variance and sequential run order; sample size is 2.
- AdGuard and uBOL were downloaded release builds whose internal setup state was not controlled beyond the benchmark settle delay.
- No long-session soak test, low-memory device test, or large dynamic page test was run in Stage 8.
- Filter updates run at most every 12 hours per URL list with a 5-minute alarm wake-up only to check due status; they do not poll upstream servers every 5 minutes. Download work is bounded to 15 seconds and 2 MB per list.
- Startup and page performance should be re-measured with more repeats and a controlled network before public comparisons.
