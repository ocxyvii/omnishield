# OmniShield Benchmark Results

Status: Stage 8 observed results
Date: 2026-12-17
Raw JSON: `docs/testing/benchmark-results.json`
Method: [benchmark-methodology.md](benchmark-methodology.md)

All values below come from the raw JSON. Small sample size, sequential runs and live-network noise apply. Do not claim overall superiority over other blockers from these results.

## 1. Startup (median of 2 samples)

| Configuration | Browser | Startup median (ms) |
| --- | --- | ---: |
| Baseline (no blocker) | Chromium 148.0.7778.96 | 3224.5 |
| OmniShield 0.4.0 | Chromium 148.0.7778.96 | 3004.0 |
| uBlock Origin Lite 2026.1214.1444 | Chromium 148.0.7778.96 | 5942.0 |
| AdGuard Browser Extension 5.6.3 MV3 | Chromium 148.0.7778.96 | 14880.5 |
| Brave Shields default | Brave 150.1.92.144 | 3719.5 |

The OmniShield vs baseline difference is a few hundred milliseconds with only two samples; it is not evidence of a speed improvement.

## 2. Controlled lab page

| Configuration | Ad requests blocked | Cosmetic ads hidden | Legitimate requests blocked | Legitimate elements hidden | False positives | Tracking params removed |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Baseline | 0 / 8 | 0 / 5 | 0 / 6 | 0 / 6 | 0 | No |
| OmniShield | 6 / 8 | 1 / 5 | 0 / 6 | 0 / 6 | 0 | Yes (`utm_source`, `gclid` removed; `item=42` and `#reviews` kept) |
| uBlock Origin Lite | 8 / 8 | 0 / 5 | 0 / 6 | 0 / 6 | 0 | No |
| AdGuard 5.6.3 MV3 | 2 / 8 | 0 / 5 | 0 / 6 | 0 / 6 | 0 | No |
| Brave Shields | 0 / 8 | 0 / 5 | 0 / 6 | 0 / 6 | 0 | No |

Notes:

- OmniShield blocked 6 of 8 lab ad/tracker requests with its bundled demo rules and hid 1 of 5 cosmetic elements (the bundled annoyances demo has one cosmetic rule). Unblocked lab requests remain a real gap; this is not a full ad blocker.
- uBOL blocked all 8 network requests; its generic cosmetic filtering is off by default, so 0/5 cosmetic elements hidden is expected for default settings.
- AdGuard's 2/8 snapshot likely reflects first-run filter list initialization during the 8-second settle time. Do not treat it as steady-state performance.
- Brave Shields does not block loopback-mapped hostnames in this lab setup; its result is a baseline observation, not a claim that Shields is ineffective on the web.
- No false positives occurred on the lab page for any configuration. The lab has only 6 legitimate requests and 6 elements; see [false-positive-report.md](false-positive-report.md).

## 3. Real-site context (live network, 2 repeats each)

### Wikipedia (`https://www.wikipedia.org/`)

| Configuration | Elapsed ms (r1 / r2) | Load event ms (r1 / r2) | Requests (r1 / r2) | Page errors |
| --- | --- | --- | --- | ---: |
| Baseline | 8046 / 5914 | 4923 / 2822 | 6 / 5 | 0 / 0 |
| OmniShield | 15204 / 8775 | 12115 / 5709 | 6 / 6 | 0 / 0 |
| uBOL | 8254 / 4954 | 5223 / 1918 | 6 / 5 | 0 / 0 |
| AdGuard | 6766 / 5050 | 3687 / 1978 | 6 / 5 | 0 / 0 |
| Brave Shields | 8254 / 4954 | 5223 / 1918 | 6 / 5 | 0 / 0 |

Wikipedia showed no ad/tracker attempts in any run. Timing differences track network/server variance and run order; they are not a reliable performance ranking.

### BBC News (`https://www.bbc.com/news`)

All configurations hit the ~48-second navigation cap in most runs; `loadEventMs` was 0 in 9 of 10 runs (baseline repeat 1 also reported 0). Request totals varied from 75 to 142. Baseline repeat 2 saw 17 ad/tracker attempts and 1 browser-blocked; OmniShield saw 0 ad/tracker attempts in both runs (78 and 80 requests, 18 and 21 failed requests); AdGuard blocked 2 ad/tracker attempts per run; uBOL and Brave saw 0–6 attempts and 0 blocked by extension measurement. Page errors occurred only under AdGuard (3 and 1). These results are too noisy and site-variable to support head-to-head claims; they are recorded for transparency.

## 4. YouTube probe

| Configuration | Elapsed ms | Title present | Video readyState | Duration (s) | Paused | Error | Page errors | Ad-tracker attempts | Ad-tracker blocked | CPU delta (s) | RSS (MB) |
| --- | ---: | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 42061 | Yes | 4 | 634.6 | true | null | 0 | 1 | 0 | 14.2 | 647.7 |
| OmniShield | 63727 | Yes | 4 | 634.6 | true | null | 0 | 1 | 1 | 21.35 | 612.6 |

Both configurations reached a ready video with no error and the title "Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film - YouTube". The probe did not start playback (`paused: true`, `currentTime: 0`), and elapsed time difference is large but single-sample. Treat this as a narrow title/readiness/ad-request probe, not a playback regression sign-off. The full live test remains `bun run test:youtube`.

## 5. Conclusions

- OmniShield's bundled rules block real lab requests, hide the bundled cosmetic element, remove the targeted tracking parameters without removing a functional parameter or fragment, and cause zero lab false positives.
- OmniShield blocked fewer lab ad requests than uBOL and hid fewer cosmetic elements than a fully configured cosmetic blocker. The product does not claim full ad-blocking coverage.
- Startup overhead is low relative to uBOL and AdGuard in this run, but sample size and run order prevent a firm claim.
- Browser CPU/heap/RSS values per run are in the raw JSON. Memory and CPU varied with site and external network conditions; no performance improvement is claimed.
- All limitations from the methodology apply. Re-run with more repeats, controlled network and a larger page corpus before making stronger claims.
