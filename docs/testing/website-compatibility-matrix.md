# OmniShield Stage 12 Website Compatibility Matrix

Status: Stage 12 controlled compatibility suite and observed results
Date: 2026-12-19
OmniShield version: 0.5.0
See also: [expanded YouTube test report](youtube-expanded-test-report.md), [YouTube player health report](youtube-player-health-report.md), [false-positive remediation log](false-positive-remediation-log.md) and [stage-11-browser-runtime-report.md](stage-11-browser-runtime-report.md).

> Stage 15 addendum (2026-12-20): this matrix is Stage 12 evidence on the same functional code shipped as 0.6.0. The 0.6.0 release candidate re-ran the deterministic YouTube fixture (passed 17.4 s) and the live YouTube regression (passed on retry, 1.4 m) in Chromium. Firefox and Edge were only compatibility-smoke tested and were not run through this website suite.

## 1. Environment and method

Stage 12 website results come from two repeatable test layers:

1. **Controlled real-world fixtures** in `tests/browser/real-world/website-compatibility.spec.ts`.
   A local HTTP server serves ten sites on loopback hostnames mapped through Chromium host-resolver rules: news, blog, search, shopping, social, video, webmail, banking-style, authentication and single-page application. The fixture uses sandbox forms only. It sends no real email, makes no real payment and changes no real account. Each site requests a fixture ad script and tracking pixel, and the banking fixture also requests a login-token script.
2. **YouTube fixture and live tests** in `tests/youtube/`.

Last real-world fixture run: **1 passed (45.1 s)**.  
Last deterministic YouTube fixture run: **1 passed (16.0 s)**.  
Live expanded YouTube passing run: **1 passed (2.9 m)** (2026-12-19, 03:05 UTC). Later live reruns hit search-render and second-session startup timeouts, recorded below.  
Existing Stage 4 live YouTube regression run that passed: **1 passed (1.0 m)**; later reruns hit live layout/load failures recorded below.

### How counts are separated

- **Advertising requests blocked** means actual network requests that failed with an extension block (`ERR_BLOCKED_BY_CLIENT` or `ERR_BLOCKED*`) and did not reach the fixture server. In the real-world fixture this was observed through Playwright request-failure events and server hit checks. It is not the number of hidden elements.
- **Cosmetic elements removed** means page elements hidden by cosmetic rules. These are not network requests. On the general website fixtures, OmniShield has no generic cosmetic hide rule for those sites, so the count is 0. On YouTube, platform containers such as `#player-ads` are hidden and counted separately.
- **Functional tests passed** means the listed navigation, login, search, sandbox payment, media, download/workflow, form and rendering checks completed in the browser.
- **False positives** means a legitimate request or element that was blocked or hidden by OmniShield, or a recorded health/attribution false signal. Controlled findings are detailed in the [false-positive remediation log](false-positive-remediation-log.md).

## 2. Compatibility matrix

All rows below are from 2026-12-19 and OmniShield 0.5.0 unless noted. "All" means advertising, tracking, analytics, malvertising, annoyances, social and custom categories were enabled.

| Website | Browser | Browser version | OmniShield version | Test date | Protection categories enabled | Advertising requests blocked (network) | Cosmetic elements removed | Functional tests passed | False positives | Playback errors | Limitations |
| --- | --- | --- | --- | --- | --- | ---: | ---: | --- | --- | ---: | --- |
| `news.omni.test` (news) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 6 | 0 | 3 (article render, navigation, search form) | 0 | 0 | Controlled fixture; 6 blocks are across home, article and search loads. |
| `blog.omni.test` (blog) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 2 | 0 | 2 (post render, comment form) | 0 | 0 | Controlled fixture. |
| `search.omni.test` (search engine) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 4 | 0 | 2 (search form, results render) | 0 | 0 | Controlled fixture; 4 blocks are across the two page loads. |
| `shop.omni.test` (shopping) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 4 | 0 | 2 (cart, sandbox checkout form) | 0 | 0 | Fixture payment is sandbox-only; no real payment was made. |
| `social.omni.test` (social platform) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 2 | 0 | 2 (feed render, post form) | 0 | 0 | Controlled fixture. |
| `video.omni.test` (video platform) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 2 | 0 | 2 (local video play, pause; video error null) | 0 | 0 | Local canvas-stream fixture video, not a third-party media CDN. |
| `mail.omni.test` (webmail) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 4 | 0 | 2 (open message, reply form) | 0 | 0 | Reply was queued locally in the fixture; no email was sent. |
| `bank.omni.test` (banking-style test app) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 2 | 0 | 3 (login after narrow exception, dashboard, sandbox transfer) | 1 controlled network false positive (rule 1658684286) | 0 | Controlled fixture; remediation was a narrow allowlist entry for `bank.omni.test` only. This pauses all filtering on that host, not globally. |
| `auth.omni.test` (authentication flow) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 6 | 0 | 2 (login redirect, protected page render) | 0 | 0 | Controlled fixture; local storage marker only. |
| `spa.omni.test` (single-page application) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 2 | 0 | 2 (pushState route change, back to home; input state kept) | 0 | 0 | Controlled fixture; two views only. |
| `www.youtube.com` (deterministic fixture) | Chromium (Playwright bundled) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | At least 2 on a watch load (both YouTube rule paths blocked in browser; server hits 0) | 4 platform containers hidden (3 ad selectors + 1 promotional selector) | 8 surfaces/behaviours (home, search, watch, channel, playlist, Shorts, SPA, refresh) | 0 | 0 | Local YouTube-shaped fixture; in-stream overlay detected as unhandled; PiP unverified. |
| `www.youtube.com` (live expanded) | Chromium (Playwright bundled, headless) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 14 observed ad requests blocked with `ERR_BLOCKED_BY_CLIENT`; 0 of 137 core playback requests blocked | 1 (`#player-ads`) | 15 checks passed; 1 unsupported (PiP headless) | 0 | 0 | Passing result was for this date/environment. Later reruns hit a search-results render timeout (fixed by polling) and a session B playback-start timeout after session A passed. In-stream ads not handled; no live creator-sponsored label observed; PiP unverified in headed mode. |
| `www.youtube.com` (existing live regression) | Chromium (Playwright bundled, headless) | 148.0.7778.96 | 0.5.0 | 2026-12-19 | All | 3 blocked ad requests among 5 observed ad-like requests; 0 of 40 core playback requests blocked | 1 (`#player-ads`) | 6 control checks passed (pause, seek, volume, fullscreen, captions, quality); PiP unsupported | 0 in that run; later transcript showed 1 recovery event before the monitor `emptied` fix | 0 | The passing run showed `recoveryEvents: 1` before the false interruption fix; after the fix, later live reruns failed at live page load or title-selector visibility, so no clean post-fix live pass was recorded. |

### 2.1 Live YouTube player checks in the expanded passing run

| Check | Result |
| --- | --- |
| Home, search, channel, playlist, Shorts surfaces | Passed |
| Direct video playback start | Passed |
| Pause / resume | Passed |
| Seeking | Passed |
| Volume and mute | Passed |
| Captions | Passed |
| Quality selection | Passed |
| Fullscreen | Passed |
| SPA navigation | Passed |
| Refresh | Passed |
| Independent second session | Passed |
| Picture-in-picture | Unsupported in headless run; heading support exists via `OMNISHIELD_HEADED=1`; **UNVERIFIED** |

## 3. Browser and environment coverage

| Browser | Version | Date | Coverage in Stage 12 | Result and limits |
| --- | --- | --- | --- | --- |
| Chromium (Playwright bundled, headless) | 148.0.7778.96 | 2026-12-19 | All Stage 12 real-world fixtures, deterministic YouTube fixture, live expanded YouTube, existing live regression | Recorded above. Passing real-world and fixture runs; live runs passed once and later showed live-site variability. |
| Mozilla Firefox (official) | 162.0.1 | 2026-12-18 | Earlier Stage 11 compatibility smoke only (`tests/browser-compatibility/firefox.spec.ts`, 1 passed in 52.0 s) | Not run against the Stage 12 real-world website suite or live YouTube programme. No Stage 12 website matrix row. Treat Stage 12 Firefox coverage as **UNVERIFIED**. |
| Microsoft Edge (official) | 150.0.4078.105 | 2026-12-18 | Earlier Stage 11 compatibility smoke only (`tests/browser-compatibility/chromium.spec.ts` with Edge executable, 1 passed in 40.5 s) | Not run against the Stage 12 real-world website suite or live YouTube programme. No Stage 12 Edge matrix row. Treat Stage 12 Edge coverage as **UNVERIFIED**. |
| Headed Chromium | 148.0.7778.96 | 2026-12-19 | Not run | Picture-in-picture in a headed environment is **UNVERIFIED**. The expanded test has a headed PiP branch. |

Environment for the Chromium runs: macOS Darwin 21.6.0 x64, Bun 1.4.2, Playwright 1.60.0, headless Chromium from the Playwright Chromium channel, viewport 1280×800 for real-world fixtures and 1440×900 for YouTube live, unpacked extension built from `apps/extension/.output/chrome-mv3`, `--autoplay-policy=no-user-gesture-required`.

## 4. Pass criteria review

- **No unresolved critical website breakage:** In the controlled real-world fixture suite, all ten sites passed navigation, login, search, sandbox payment, media playback, download/queue workflow, forms and rendering after one narrow site exception. No unresolved critical breakage remained in those fixtures.
- **No unreported playback regressions:** YouTube fixture and expanded live runs showed 0 player errors and 0 blocked core playback requests in the passing runs. The existing live test showed live layout/load variability on later reruns and one pre-fix recovery-event false signal; both are reported. It does not claim there were no live-site changes.
- **Reproducible YouTube results:** The deterministic fixture is repeatable and passed in 16.0 s after the last monitor fix. The live programme records its environment and evidence JSON, but live YouTube results are date- and environment-bound.
- **Accurate network versus cosmetic distinction:** Network blocks, hidden cosmetic elements, classification counters and health issues are separate fields and separate UI rows. The fixture asserts blocked requests never reach the local server, which is not true for hidden elements.
- **Documented browser and environment coverage:** Chromium 148.0.7778.96 is covered for Stage 12 fixtures. Firefox 162.0.1 and Edge 150.0.4078.105 have earlier compatibility smoke evidence only. Headed PiP is unverified.
- **No universal YouTube ad blocking claim:** OmniShield blocks only two narrow YouTube ad-request paths and hides platform ad/promotional containers. In-stream video ads are reported as not handled. Sponsored content labels and creator product placements are classified and left visible.

## 5. Limitations

- Controlled local fixtures are repeatable but do not cover every real website layout, login system, payment provider or download flow. Results on public sites can differ.
- Real public websites can use elements or scripts named like ad/tracker paths for legitimate functions. The banking fixture shows this risk and the narrow site exception workflow.
- The banking exception pauses all filtering on `bank.omni.test` only. It does not change global categories or other sites; the news fixture still blocked its ad script after the exception.
- Cosmetic filtering on non-YouTube fixture sites was not exercised because OmniShield does not ship generic website cosmetic rules in this build. Custom user lists can add them and can create their own false positives.
- Sandbox payment and banking flows use fake local data only. No real financial, email or account systems were tested.
- Browser coverage beyond Chromium 148.0.7778.96 for this suite is not verified.
