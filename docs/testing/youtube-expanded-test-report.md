# OmniShield Stage 12 Expanded YouTube Test Report

Status: Stage 12 test programme and observed results
Date: 2026-12-19
OmniShield version: 0.5.0
See also: [YouTube player health report](youtube-player-health-report.md), [website compatibility matrix](website-compatibility-matrix.md), [false-positive remediation log](false-positive-remediation-log.md), and the earlier [Stage 4 compatibility matrix](youtube-compatibility-matrix.md).

## 1. Scope and method

Stage 12 adds a repeatable YouTube test programme with two layers:

1. A deterministic local fixture in `tests/youtube/youtube-fixture.spec.ts`.
   It serves YouTube-shaped pages on loopback through Chromium host-resolver mappings for `www.youtube.com`, `googleads.g.doubleclick.net` and `static.doubleclick.net`. It does not use a YouTube account, paid subscription or access restriction.
2. A live programme in `tests/youtube/youtube-expanded.spec.ts`.
   It uses real YouTube pages in headless Chromium with two independent browser profiles and records the browser version, operating system, extension version, date and every check result in `[youtube-expanded-evidence]` console JSON.

The existing Stage 4 live test `tests/youtube/live-youtube.spec.ts` remains in place as a regression test.

Test command for a layer:

```text
bun x playwright test -c playwright.youtube.config.ts tests/youtube/youtube-fixture.spec.ts
bun x playwright test -c playwright.youtube.config.ts tests/youtube/youtube-expanded.spec.ts
bun x playwright test -c playwright.youtube.config.ts tests/youtube/live-youtube.spec.ts
```

## 2. What changed in OmniShield for Stage 12

- `YOUTUBE_AD_SELECTORS` (8 selectors) and `YOUTUBE_PROMO_SELECTORS` (5 selectors) are separate. The combined `YOUTUBE_COSMETIC_SELECTORS` list still contains 13 platform containers.
- `detectYoutubeAdvertising` returns a classification object that separates network-delivered advertising, cosmetic advertising elements, cosmetic promotional containers, sponsored labels, creator-sponsored content, product placements and promotional content. It does not hide ordinary video content because of advertising-related words.
- `YoutubePlayerMonitor` has a read-only health state machine with states `starting`, `healthy`, `degraded` and `failed`. It reports player initialization failure, playback startup failure, media errors, missing controls, broken SPA navigation and unexpected playback interruption.
- The background service attributes a recent YouTube rule match to a player health failure, disables only that rule with a high-priority dynamic allow exception, keeps all other rules and categories active, and records `YOUTUBE_RULE_CAUSED_FAILURE`, `YOUTUBE_RULE_DISABLED` and `YOUTUBE_RECOVERY` diagnostics.
- YouTube network rules `1770000001` and `1770000002` use priority 30. The privacy tracker registry uses priority 26 for `doubleclick.net`. The YouTube-specific rules now win when both match, so YouTube network counters and rule attribution are accurate. Both rules still block the same narrow requests and never target core playback hosts.

## 3. Deterministic fixture results

Last run: **1 passed (16.0 s)** after the player monitor patch; the earlier run before that patch was **1 passed (13.8 s)**.

Environment: macOS Darwin 21.6.0 x64, Bun 1.4.2, Playwright 1.60.0, headless Chromium bundled by Playwright 148.0.7778.96, unpacked extension from `apps/extension/.output/chrome-mv3`, all protection categories enabled.

| Item | Observed fixture result |
| --- | --- |
| Home (`/`) | Reported as a YouTube page; no player expected; player health `starting`, 0 issues; cosmetic ad and promotional containers hidden. |
| Search results (`/results?search_query=fixture`) | Reported; 0 health issues; ad and promotional containers hidden. |
| Direct watch (`/watch?v=fixture`) | Player health `healthy`; playback started; controls present; 0 player errors; 0 health issues. |
| Channel (`/channel/UCfixture`) | Reported; 0 health issues; ad and promotional containers hidden. |
| Playlist (`/playlist?list=PLfixture`) | Reported; 0 health issues; ad and promotional containers hidden. |
| Shorts (`/shorts/fixture`) | Player health `healthy`; video element present; 0 issues. |
| SPA navigation (`pushState` to `/watch?v=fixture2`) | Report URL changed to the new route; health returned to `healthy`; 0 issues; no media error. |
| Refresh | Reloaded the video page; health returned to `healthy`; 0 player errors and 0 issues. |
| Network ad requests | Two YouTube rule paths were blocked in the browser and never reached the fixture server. Core `/core-player.js` reached the server. The report showed `classification.networkDelivered >= 2`, matching the blocked request count rather than the hidden element count. |
| Cosmetic elements hidden | 4 platform containers hidden (`#masthead-ad`, `#player-ads`, `ytd-ad-slot-renderer`, `ytd-promoted-video-renderer`). `classification.cosmeticAdvertisingElements` was 3 and `cosmeticPromotionalElements` was 1. `removableAdvertising` was equal to the cosmetic ad count. |
| Advertising classification | `sponsoredLabels: 1`, `creatorSponsoredContent: 1`, `productPlacements: 1`, `promotionalContent: 1`, `nonRemovablePromotional: 3`. The overlay was counted as a detected but unhandled in-stream ad case (`advertisingCasesDetected: 4`, `advertisingCasesNotHandled: 1`). |
| Ordinary content preservation | `#description`, `#ordinary-content` and `#movie_player` stayed visible. `#description` and `#movie_player` were not in `hiddenSelectors`. |
| Player errors | 0. |

The fixture includes an ordinary sentence about advertising and promotion in journalism. The classifier reported `sponsoredLabels: 0`, `creatorSponsoredContent: 0`, `productPlacements: 0` and `promotionalContent: 0` for that sentence. This is covered by unit tests in `tests/unit/youtube-protection.test.ts`.

## 4. Expanded live YouTube results

Passing evidence run: **1 passed (2.9 m)** on 2026-12-19 at 03:05 UTC.

Recorded environment from the test:

```json
{
  "browser": "Chromium (Playwright bundled)",
  "browserVersion": "148.0.7778.96",
  "headless": true,
  "os": "darwin 21.6.0 x64",
  "extensionVersion": "0.5.0"
}
```

No account was used. No paid subscription or access control was bypassed.

### 4.1 Surfaces

| Surface | URL | Player health | Result | Evidence |
| --- | --- | --- | --- | --- |
| Home | `https://www.youtube.com/` | `starting` (player not expected on home) | Passed | 0 health issues; 1 `ytd-app` element. |
| Search results | `https://www.youtube.com/results?search_query=firefox+browser` | `starting` (no player expected) | Passed | 0 health issues; 4 video/reel result elements. |
| Channel | `https://www.youtube.com/@YouTube` | `starting` (no player expected) | Passed | 0 health issues; 1 browse/channel element. |
| Playlist | `https://www.youtube.com/playlist?list=PLPQHERn1vPbk` | `starting` | Passed | Found a live playlist link from `@YouTube/playlists`; 0 health issues; playlist renderer present; not marked unavailable or private. |
| Shorts | `https://www.youtube.com/shorts/KsYCWG97ZHs` | `healthy` | Passed | Found a live Shorts link from search; player healthy; 0 health issues. |
| Direct video | `https://www.youtube.com/watch?v=jNQXAC9IVRw` | `healthy` | Passed | Player state 1; playback started at 3.71 s; controls present; 0 errors. |

### 4.2 Behaviour checks

| Check | Result | Detail |
| --- | --- | --- |
| Playback start | Passed | Player state 1, `currentTime` advanced, controls visible, no media error. |
| Pause and resume | Passed | Play button click paused; play button click resumed. |
| Seeking | Passed | `seekTo(6.7, true)` reached the target and stayed in state 1. |
| Volume and mute | Passed | Mute toggled `video.muted` true then false; `setVolume(35)` read back 35; restored to 100. |
| Fullscreen | Passed | Entered fullscreen from the control and exited with Escape. |
| Captions | Passed | Caption button toggled `aria-pressed` true -> false -> true. |
| Quality selection | Passed | Available levels `small,tiny,auto`; changed `small` -> `tiny` and read back `tiny`. |
| SPA navigation | Passed | Fired YouTube's own `yt-navigate` event on `ytd-app` to `aqz-KE-bpKQ`; URL changed without a document load; state 1; `currentTime` advanced to 3.05 s; health `healthy`; 0 issues. |
| Refresh | Passed | Reloaded the new watch URL; playback restarted; health `healthy`; 0 player errors; 0 issues. |
| Picture-in-picture | Unsupported in this run | Headless Chromium exposed the API but the programme does not claim a PiP pass. The test runs the PiP check when `OMNISHIELD_HEADED=1` is set in a headed environment. A headed run was not performed; PiP is **UNVERIFIED** in Stage 12. |
| Independent session B | Passed | Separate profile, extension worker and tab; played the direct video, paused and resumed with the play button; report health `healthy`; 0 health issues; 0 player errors. |

### 4.3 Network and cosmetic evidence in the live run

| Counter | Session A final watch page | Session B |
| --- | ---: | ---: |
| YouTube rule matches counted by DNR feedback | 14 | 2 |
| Observed ad requests matching the two YouTube rule paths | 14 | not counted separately |
| Observed ad requests blocked with `ERR_BLOCKED_BY_CLIENT` | 14 | not counted separately |
| Observed core playback requests (`googlevideo`, `youtubei`, thumbnails, timedtext) | 137 | not counted separately |
| Observed core playback requests blocked with `ERR_BLOCKED*` | 0 | not counted separately |
| Cosmetic elements hidden | 1 (`#player-ads`) | 1 (`#player-ads`) |
| Cosmetic advertising elements reported by classifier | 1 | 1 |
| Cosmetic promotional elements | 0 | 0 |
| Sponsored labels / creator sponsored content / product placements | 0 / 0 / 0 in this run | 0 / 0 / 0 in this run |
| Player errors | 0 | 0 |
| Recovery events | 0 | 0 |
| Rule attribution | `null` | `null` |
| Player health | `healthy` | `healthy` |

Key distinction: the 14 blocked ad requests are **network** blocks from the two YouTube rules. The 1 hidden `#player-ads` element is a **cosmetic** hide. They are counted separately and are not added together.

### 4.4 Live-site variability and reruns

The live programme depends on YouTube's current page layout, experiments and network conditions, so a passing run is evidence for that date and environment, not a permanent guarantee.

Observed during Stage 12 work:

- The expanded programme passed once in 2.9 minutes (2026-12-19, 03:05 UTC).
- A later rerun of the expanded programme failed because live search results had not rendered when the test counted them (`searchResults = 0`). The test now polls for rendered results with a timeout.
- A rerun after that polling change passed the YouTube surfaces and all session A checks, then failed in independent session B after a 90-second timeout waiting for playback to start (`waitForPlayback`). The page did not produce a player error in the test log, and the same programme had passed session B in the earlier passing run. This is recorded as live playback variability in this environment; a clean post-change pass of the whole expanded programme was not obtained.
- The existing `live-youtube.spec.ts` regression test passed once in 1.0 minute after the Stage 12 changes. That run observed 5 ad-like requests, 3 blocked ad requests, 40 core playback requests with 0 blocked, 1 hidden `#player-ads`, 0 player errors and the controls/seek/volume/fullscreen/captions/quality checks passed; PiP was unsupported in headless mode.
- That passing existing-test run reported `recoveryEvents: 1`. The cause was a Player Health Monitor false signal: normal SPA navigation fires an `emptied` event on the media element, and the monitor treated it as an unexpected interruption. The background service then correlated that signal with a recent YouTube rule match and recorded an automatic rule recovery. The monitor no longer treats `emptied` as a failure; unit tests and the deterministic fixture pass after the change.
- Later reruns of the existing live test failed at live-page checks: one timed out loading the watch page, and another found the watch title selector not visible while the player and controls were visible and `hiddenDangerous` was 0. The title selector was widened to current YouTube markup. These failures were not caused by a blocked core playback request; they are reported as live-site/layout variability and were not hidden.

## 5. What this does and does not prove

Proven in the recorded environment:

- OmniShield can block the two narrow YouTube ad-request paths while core playback requests are not blocked by extension rules.
- Cosmetic hiding is limited to platform ad/promotional containers and does not hide the player, controls, title, description or ordinary article/video text.
- The classifier separates removable cosmetic advertising from promotional containers, sponsored labels, creator-sponsored content and product placements.
- The player health monitor reports healthy state on watch and Shorts pages and does not report an initialization failure on home, search, channel or playlist pages.
- The background service can attribute a player health failure to a recent YouTube rule, disable only that rule with a dynamic allow exception, preserve other rules and categories, and record the recovery event. This path is covered by unit and integration tests; it was not triggered by a real media failure in the live runs.

Not proven:

- Universal YouTube ad blocking. In-stream video ads are not handled by design, and live YouTube ad delivery changes over time.
- Picture-in-picture in a headed browser. PiP remains **UNVERIFIED** because no headed run was done.
- Creator sponsorship labels on live sponsored videos. The fixture and unit tests cover the label logic, but the live videos in the passing run had no sponsored label, product placement or promotional container.
- Headed browser, mobile YouTube, embeds, live streams, YouTube Music or signed-in account pages. These surfaces are not part of the passing Stage 12 evidence.
- Browser coverage beyond Chromium 148.0.7778.96 for the Stage 12 fixture and live programme. See [website compatibility matrix](website-compatibility-matrix.md) for earlier Stage 11 Firefox and Edge smoke results.
