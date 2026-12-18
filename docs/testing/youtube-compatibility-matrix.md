# OmniShield YouTube Compatibility Matrix

Status: Stage 4 observed compatibility results
Date: 2026-12-16

Environment: macOS, Bun 1.4.2, Playwright 1.60.0, headless Chromium via `channel: 'chromium'` (Chrome for Testing 148 family), unpacked extension from `apps/extension/.output/chrome-mv3`, viewport 1440x900, `--autoplay-policy=no-user-gesture-required`.

Test command: `bun run test:youtube` (`tests/youtube/live-youtube.spec.ts`). Final full run: **1 passed (36.6 s)**.

## 1. Live page observations

| Surface / behavior | Observed result | Status | Notes |
| --- | --- | --- | --- |
| Live watch playback | `https://www.youtube.com/watch?v=jNQXAC9IVRw` played to `currentTime` 2.94 s, duration 19.021 s, player state 1, ad state -1, no media error | Passed | Real YouTube page, not a demo fixture. |
| Core untranslated playback requests | 37 core playback-related requests observed; 0 blocked by extension (`ERR_BLOCKED*`) | Passed | Includes `googlevideo.com`, `youtubei/v1/player`, thumbnails and timedtext. |
| Core network environment failures | 6 `ERR_NAME_NOT_RESOLVED` fetches on `rr2---sn-t0a7lnee.googlevideo.com`; 1 `ERR_ABORTED` timedtext XHR during SPA switch | Observed, not extension-caused | Playback still started and advanced; no `ERR_BLOCKED_BY_CLIENT` on core requests. |
| YouTube ad-request rules | 4 requests matched and failed with `net::ERR_BLOCKED_BY_CLIENT`: `static.doubleclick.net/instream/ad_status.js` (1) and `googleads.g.doubleclick.net/pagead/id` (3); extension DNR debug counter also reported 4 | Passed | Only the two narrow rule paths were blocked. |
| Platform page ad container hiding | `#player-ads` matched and hidden; report `cosmeticElementsHidden: 1`, `hiddenSelectors: ['#player-ads']` | Passed | `advertisingCasesDetected: 1`, `advertisingCasesNotHandled: 0`, `creatorSponsoredLabelsDetected: 0`. |
| Creator content preservation | Player, title, owner, description and controls visible; hidden dangerous elements: 0 | Passed | Every hidden element rule key was `domains=youtube.com` and selector `#player-ads`. |
| Pause / resume | `.ytp-play-button` click paused and resumed; currentTime stopped while paused and advanced after resume | Passed | Final run details: play button click paused; play button click resumed. |
| Seek | Player `seekTo(6.7, true)` reached 6.8 s and stayed playing | Passed | Exercised real player API. |
| Mute / volume | Mute button toggled `video.muted` true then false; `setVolume(35)` read back 35 | Passed | Volume restored to 100. |
| Fullscreen | Entered fullscreen after button click and exited with Escape | Passed (final run) | An earlier run did not enter fullscreen in headless Chromium and was recorded as unsupported in that run; treat headless fullscreen as environment-sensitive. |
| Captions | A previous run toggled `.ytp-subtitles-button` `aria-pressed` true -> false -> true; final run found the captions button not present/visible | Not consistently verified | Marked unsupported in final run; not claimed as a consistent pass. |
| Quality | Available levels `small,tiny,auto`; `setPlaybackQualityRange('tiny','tiny')` read back `tiny` | Passed | Actual quality selection changed while playing. |
| Picture-in-picture | API and `.ytp-pip-button` present, but clicking did not enter PiP in headless Chromium | Unsupported in this environment | Recorded as unsupported, not failed; no extension block caused it. |
| SPA navigation | Fired YouTube's own `yt-navigate` event on `ytd-app` to `aqz-KE-bpKQ`; URL changed to `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, title changed to the new video, video duration 634.601 s, player state 1, currentTime advanced to 4.83 s | Passed | No full document reload; background report URL updated to the new watch URL with 0 player errors. |
| Player errors / recovery | `playerErrors: 0`, `recoveryEvents: 0` through playback, controls and SPA navigation | No errors observed | Recovery button/path exists (safe media reload or play attempt) but was not triggered by a real media error in live testing. |
| In-stream video ads | No in-stream ad observed in final run (`adState -1`); no ad overlay case | Not observed; not handled by design | Module does not claim to block in-stream video ads. |
| Creator sponsorship labels | `creatorSponsoredLabelsDetected: 0` on the tested videos | Not observed live | Detector and non-hiding boundary are implemented; no live sponsored video was tested. |

## 2. Extension/UI diagnostics in the final live run

| Counter | Value |
| --- | ---: |
| Network requests blocked by YouTube rules | 4 |
| Cosmetic elements hidden | 1 |
| Advertising cases detected | 1 |
| Advertising cases not handled | 0 |
| Creator sponsorship labels detected | 0 |
| Player errors | 0 |
| Recovery events | 0 |
| Regression test cases passed (UI field) | 0 |
| Regression test cases failed (UI field) | 0 |
| Automated Playwright live case result | 1 passed, 0 failed |

The UI regression counters stay at 0 because the test runner does not write into the extension's live diagnostics; the automated result is recorded in [the regression report](youtube-regression-report.md).

## 3. Compatibility limits

- Only watch-page playback was tested live. Home, search, Shorts, embeds, live streams, music and mobile YouTube were not tested live.
- Headless Chromium does not reliably expose captions and PiP controls; those checks are environment-limited.
- YouTube served no in-stream ad or creator sponsorship label during the final evidence run, so blocking/counting behavior for those cases is not proven live.
- Ad layouts and request endpoints change; a passing run is evidence for that date and environment, not a permanent guarantee.
