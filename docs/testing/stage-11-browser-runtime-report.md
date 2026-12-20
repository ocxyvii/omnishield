# OmniShield Stage 11 Browser Runtime Report (Firefox and Edge)

Date: 2026-12-20 (re-run on 0.6.0); initial Stage 11 runs: 2026-12-18 (0.5.0 build)
Status: **Compatibility smoke passed in official Firefox 162.0.1 and official Microsoft Edge 150.0.4078.105.**

This report records the Stage 11 browser-runtime gate and the Stage 15 re-run against the 0.6.0 release candidate. It does not claim a full website-suite or live YouTube pass in Firefox or Edge.

## 1. Commands

Firefox (official binary and geckodriver):

```bash
GECKODRIVER=/tmp/omni-browsers/geckodriver/geckodriver \
FIREFOX_BINARY=/tmp/omni-browsers/firefox/Firefox.app/Contents/MacOS/firefox \
BROWSER_TARGET=firefox \
bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/firefox.spec.ts
```

Microsoft Edge (official binary):

```bash
BROWSER_TARGET=edge \
BROWSER_EXECUTABLE='/tmp/omni-browsers/edge/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' \
bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/chromium.spec.ts
```

Environment: macOS 12.7.6 x86_64, Bun 1.4.2, Playwright 1.60.0, geckodriver 0.37.1.

## 2. Results

| Run date | Extension version | Browser | Result | Time | Key capability evidence |
| --- | --- | --- | --- | --- | --- |
| 2026-12-20 | 0.6.0 (`dist/firefox`, sha256 `c906894074b0dd3d...`) | Official Mozilla Firefox 162.0.1 | **1 passed** | 58.6 s | MV3 add-on id `omnishield@omnitrust.africa`; `engine: gecko`; quotas 30000 static / 5000 dynamic / 5000 session / 1000 regex; 20 enabled static rulesets; `dnrFeedback: false`; deployment `applied` with 6 static rulesets, 0 dynamic rules and 61 session rules; 27 rules loaded, 24 compiled, 0 rejected. |
| 2026-12-20 | 0.6.0 (`dist/edge`, sha256 `2d3972d34b44760d...`) | Official Microsoft Edge 150.0.4078.105 | **1 passed** | 1.3 m | `browser: edge`; `engine: chromium`; quotas 30000 static / 30000 dynamic / 5000 session / 1000 regex; 50 enabled static rulesets; `dnrFeedback: true`; deployment `applied` with 6 static rulesets, 0 dynamic rules and 61 session rules; 27 rules loaded, 24 compiled, 0 rejected. |
| 2026-12-18 | 0.5.0 | Official Mozilla Firefox 162.0.1 | 1 passed | 52.0 s | Same Firefox capability and deployment profile. |
| 2026-12-18 | 0.5.0 | Official Microsoft Edge 150.0.4078.105 | 1 passed | 40.5 s | Same Edge capability and deployment profile. |

The compatibility spec covers installation and manifest, capability detection, static and dynamic network filtering, URL list add/failed refresh/successful refresh with last-known-good retention, category toggle, cosmetic hiding with safety guard on a control page, site pause/resume and allowlist exceptions, tracking-parameter removal with per-site exception, persistence, diagnostics and UI. The Firefox spec runs the same coverage through WebDriver with a temporary add-on.

## 3. Limits

- Firefox is tested as an unsigned temporary add-on with geckodriver. Signed AMO installation, add-on update flow and full browser-restart persistence are not automated.
- Firefox does not expose rule-match debug feedback. Live network counters show `Unavailable`.
- Edge is tested with the official binary in headless mode. Branded Edge UI and the Stage 12 real-world website and live YouTube suites were not run in Edge.
- Opera and Vivaldi runtime tests were not run; their builds are manifest-validated only.
- Store review and publication were not performed. No store approval is claimed.
