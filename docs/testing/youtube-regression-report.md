# OmniShield YouTube Regression Report

Status: Stage 4 regression and live YouTube evidence
Date: 2026-12-16

See also [YouTube protection design](../architecture/youtube-protection-design.md), [YouTube compatibility matrix](youtube-compatibility-matrix.md), [cosmetic filtering report](cosmetic-filtering-report.md) and [filter engine test report](filter-engine-test-report.md).

## 1. What was run

Environment: macOS, Bun 1.4.2, TypeScript 5.9.3, WXT 0.21.5, Playwright 1.60.0 with Chrome for Testing 148 family (`channel: 'chromium'`, headless), unpacked build at `apps/extension/.output/chrome-mv3`.

Commands executed from `/Users/brian/Downloads/OmniShield`:

| Command | Observed result |
| --- | --- |
| `bun run typecheck` | Passed (root `tsc` and extension `wxt prepare && tsc` passed). |
| `bun run test:unit` | Passed: 13 files, 101 tests. |
| `bun run test:integration` | Passed: 2 files, 19 tests. |
| `bun run test:browser` | Passed: 5 Playwright tests in 29.1 s (extension 2, network blocking 1, cosmetic 2). |
| `bun run test:youtube` | Passed: 1 live Playwright test in 36.6 s. |
| `bun run build:rules` | 6 static rulesets, 24 compiled rules, 0 rejected, 0 unsupported. |
| `bun run build:chrome` | Passed. |

The final combined `bun run verify` passed (exit 0): typecheck, 101 unit tests, 19 integration tests, static ruleset generation (6 rulesets, 24 compiled rules) and the Chrome build. The browser and live YouTube results above were observed before the final documentation-only edits.

## 2. Live YouTube evidence summary

Live page: `https://www.youtube.com/watch?v=jNQXAC9IVRw`, then YouTube SPA navigation to `https://www.youtube.com/watch?v=aqz-KE-bpKQ`.

Playback:

- First video: player state 1, duration 19.021 s, `currentTime` 2.94 s when sampled, ad state -1, media error null.
- After SPA navigation: URL and title changed, duration 634.601 s, player state 1, `currentTime` advanced to 4.83 s, media error null.
- Automation: pause/resume, seek, mute/volume, fullscreen and quality checks passed in the final run. Captions and picture-in-picture were unsupported in headless Chromium on that run; a previous run toggled captions successfully. See the compatibility matrix for details and variability.

Player compatibility counters and observations:

| Item | Observed |
| --- | ---: |
| Player errors | 0 |
| Recovery events | 0 |
| Page errors | 0 |
| Controls present | true |
| Hidden dangerous elements (player, video, title/owner/description/comments) | 0 |

## 3. Separated counters (final live run)

| Counter | Value | Notes |
| --- | ---: | --- |
| Network requests blocked by YouTube rules | 4 | DNR debug rule matches; Playwright also saw the same 4 as `net::ERR_BLOCKED_BY_CLIENT`. |
| Cosmetic elements hidden | 1 | `#player-ads`. |
| Advertising cases detected | 1 | Matched `#player-ads` container. |
| Advertising cases not handled | 0 | No in-stream ad observed (`adState -1`). |
| Creator sponsorship labels detected | 0 | No sponsored video tested. |
| Player errors | 0 | No media error events. |
| Recovery events | 0 | Recovery not triggered. |
| Automated live test cases passed / failed | 1 / 0 | Outside the extension; UI test counters show 0 until a test-results recording path exists. |

Network evidence:

- Blocked ad requests observed by Playwright (all `GET`, status null, `net::ERR_BLOCKED_BY_CLIENT`):
  - `https://static.doubleclick.net/instream/ad_status.js` (script) x1;
  - `https://googleads.g.doubleclick.net/pagead/id` (xhr) x3.
- Core playback-related requests observed: 37.
- Core requests blocked by extension: 0.
- Core request failures observed, not caused by extension rules:
  - 6 DNS failures (`net::ERR_NAME_NOT_RESOLVED`) for `rr2---sn-t0a7lnee.googlevideo.com` fetches;
  - 1 aborted timedtext XHR (`net::ERR_ABORTED`) during the SPA switch.
  Playback still started and advanced, and no rule targets those hosts.

Cosmetic evidence:

- Hidden rule key: `##|domains=youtube.com|exclude=|selector=#player-ads`.
- Player, title, owner, description and controls stayed visible.
- `#player-ads` was the only hidden element on the live page in this run.

## 4. Other tests

- Unit tests cover YouTube host recognition, narrow network rule construction (no core playback hosts/paths), platform-only selectors, diagnostic counter separation, cosmetic safety/compiler/resolution and settings repository fields.
- Integration tests cover background state reports including new cosmetic/YouTube fields, content script message validation and configuration delivery.
- Browser tests cover Stage 3 cosmetic hiding, controls, dynamic/SPA/frame cases plus the existing extension and network-blocking regressions.

## 5. What was not verified

- In-stream/video ads: not served in the final run and not blocked by design. They are only reported as not handled when detected.
- Creator sponsorship labels: not present in the tested videos; the non-hiding behavior is implemented, not live-proven.
- Recovery from a real media error: not triggered because no player error occurred.
- Other YouTube surfaces (home, search, Shorts, embeds, live, music, mobile) and other regions/accounts.
- Production (packed) build rule-match counters without developer-mode feedback.
- Consistent captions/PiP behavior in headless Chromium.
- Real Google Chrome 150, Firefox and Safari.

## 6. Limits on claims

This build implements narrow, measured YouTube protection: two observed ad-request paths, platform ad-container hiding and read-only player diagnostics with a safe recovery action. It does not claim 100% ad blocking, does not remove creator sponsorship and can break if YouTube changes its DOM or request paths.
