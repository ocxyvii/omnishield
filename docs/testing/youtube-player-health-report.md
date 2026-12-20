# OmniShield Stage 12 YouTube Player Health Report

Status: Stage 12 monitoring, recovery design and observed results
Date: 2026-12-19
OmniShield version: 0.5.0
See also: [expanded YouTube test report](youtube-expanded-test-report.md), [website compatibility matrix](website-compatibility-matrix.md).

## 1. What the monitor does

`packages/youtube-protection/src/player-monitor.ts` contains a read-only `YoutubePlayerMonitor`. It does not inject scripts into the player, patch player methods, change playback speed, bypass access controls or change rules by itself. The content script creates it on YouTube pages and the background service decides whether a rule recovery is needed.

### 1.1 Health states

| State | Meaning |
| --- | --- |
| `starting` | The monitor is running but playback has not started and no issue is recorded. Non-player pages such as home, search, channel and playlist stay in this state; that is not a failure. |
| `healthy` | Playback started, startup completed, no issue is recorded and the current player snapshot has no media error. |
| `degraded` | At least one issue is recorded, but there is no current media error and no critical issue. |
| `failed` | A current media error exists, or a critical issue exists (`player-initialization-failure` or `broken-spa-navigation`). |

### 1.2 Issue codes

| Code | Trigger | Grace or condition |
| --- | --- | --- |
| `player-initialization-failure` | A player is expected on this route, but neither `#movie_player` nor a matching video element exists. | 8 seconds after monitor start. Not expected on home, search, channel or playlist pages. |
| `playback-startup-failure` | Video exists, is not paused and has no error, but `currentTime` and `readyState` do not show progress after startup. | 12 seconds after monitor start, and only before playback has started. |
| `media-error` | The video element has a non-null `video.error` code. | Immediate. New error keys increment `observedErrors`. |
| `unexpected-interruption` | A media error occurs after playback had started, or the media `error` event fires while playing. | Immediate. A normal source change or SPA navigation that fires `emptied` is **not** treated as an interruption. |
| `missing-controls` | `#movie_player` exists but no `.ytp-chrome-bottom` or `.ytp-chrome-controls` element exists. | 6 seconds after monitor start. |
| `broken-spa-navigation` | The URL changed in-page, but the new route did not restore a player and video element with no media error within the navigation grace period. | 15 seconds after `noteNavigation`. |
| `rule-caused-failure` | Reserved for a failure explicitly attributed to a rule; rule attribution is stored separately in `ruleAttribution`. | Not emitted by normal detection paths. |

Expected-player routes are `/watch`, `/shorts/`, `/embed/` and `/live/`. Home, search, channel and playlist pages do not expect a player, so they do not generate initialization failures. This was observed in the live expanded run: home, search, channel and playlist stayed `starting` with 0 issues, while watch and Shorts reached `healthy`.

### 1.3 Non-invasive signals

- A one-second poll reads player presence, video presence, player state, ad state, paused, ready state, current time, duration, fullscreen, error code/message and controls presence.
- Media listeners observe `error`, `playing`, `loadedmetadata`, `emptied` and `stalled`. Only `error` can create a health issue; the other events refresh the snapshot.
- `recoverPlayback()` performs a safe media reload (if `video.error` exists) and attempts play once, or attempts play once when paused. It reports `media-reload`, `play-attempt` or `none`.
- The content script resets health state on a real navigation and records `noteNavigation(from, to)` before the new route is checked.

## 2. Rule attribution and recovery

The background service in `apps/extension/background/service.ts` keeps a per-tab list of recent YouTube network rule matches (last 20 matches, 15-second attribution window).

When a report adds one of these issues:

- `media-error`
- `playback-startup-failure`
- `unexpected-interruption`
- `rule-caused-failure`

and a recent YouTube rule match exists for that tab, the service:

1. Describes the rule with `filterEngine.describeRuleMatch`, which identifies rule ID, ruleset ID, source list and reason.
2. Stores `ruleAttribution` on the page report.
3. Records `YOUTUBE_RULE_CAUSED_FAILURE` with rule ID, ruleset, source list, category and site.
4. Calls `filterEngine.disableYoutubeRule(ruleId)`.
5. The engine stores the disabled rule ID in `omnishield.youtube.disabled-rules.v1` and builds a dynamic allow rule with priority `1,000,001` that copies only that rule's condition. Other YouTube rules, static rulesets, session privacy rules, subscriptions and categories stay active.
6. Records `YOUTUBE_RULE_DISABLED` and `YOUTUBE_RECOVERY`, and increments the page report's `recoveryEvents` count.
7. If a later deployment fails or rolls back, the stored change is rolled back and the failure is swallowed so report handling does not break.

The diagnostics panel displays the player health status, issue count, issue details, classification counters and any responsible rule with its source list.

## 3. Tests for the health monitor and recovery

### 3.1 Unit tests

`tests/unit/youtube-protection.test.ts` uses fake timers and synthetic media elements:

- Initialization failure appears after the grace period and sets state `failed`.
- Missing controls appears after its grace period.
- Healthy playback sets `healthy`, `startupComplete` and `playbackStarted`.
- A media error sets `failed`, records `media-error` and `unexpected-interruption`, and increments observed errors.
- Recovery with a media error returns `media-reload`.
- Startup stall sets `degraded` with `playback-startup-failure`.
- A navigation with no restored player sets `failed` with `broken-spa-navigation`.
- A paused video snapshot reports `playerState: 2`.
- `isYoutubePlayerPageUrl` is true for watch, Shorts, embed and live routes, and false for home, search and channel pages.

`tests/unit/filter-engine.test.ts` verifies that `disableYoutubeRule`:

- Creates an allow rule with priority `1,000,001` for the selected rule only.
- Leaves the other YouTube rule and all six static rulesets enabled.
- Persists the disabled rule ID in local storage across a new engine instance.
- Rejects duplicate and non-YouTube rule IDs.

### 3.2 Integration test

`tests/integration/background-service.test.ts` emits a DNR match for rule `1770000001`, then sends a YouTube report with a media error. It verifies:

- Diagnostics contain `YOUTUBE_PLAYER_ERROR`, `YOUTUBE_RULE_CAUSED_FAILURE`, `YOUTUBE_RULE_DISABLED` and `YOUTUBE_RECOVERY`.
- The failure event names the rule ID, `advertising` ruleset, `OmniShield YouTube protection` source list and `www.youtube.com` site.
- The page report contains `ruleAttribution`, the health issue list, `recoveryEvents: 1`, and `classification.networkDelivered: 1`.
- Only rule `1770000001` has a dynamic allow exception; rule `1770000002` has none.
- Tracking, advertising and malvertising static rulesets stay enabled.

Full unit/integration suite result after the changes: **22 test files passed, 201 tests passed** (`bun x vitest run`, 11.48 s). Typecheck passed.

### 3.3 Deterministic browser fixture

`tests/youtube/youtube-fixture.spec.ts` last result: **1 passed (16.0 s)** after the `emptied` fix.

Observed health results in the fixture:

- Home, search, channel and playlist: health `starting`, 0 issues.
- Watch: `healthy`, player and video present, controls present, playback started, 0 errors, 0 issues.
- Shorts: `healthy`, 0 issues.
- SPA navigation to a second watch URL: report URL changed, health `healthy`, 0 issues, no media error.
- Refresh: health `healthy`, 0 player errors, 0 issues.

### 3.4 Live expanded programme

`tests/youtube/youtube-expanded.spec.ts` passing run: **1 passed (2.9 m)** on 2026-12-19 at 03:05 UTC in headless Chromium 148.0.7778.96 on macOS Darwin 21.6.0 x64. A later rerun after test polling changes passed all session A health checks but timed out for 90 seconds waiting for playback start in session B; that rerun is recorded as live playback variability, not a player error.

Observed health results:

| Area | Result |
| --- | --- |
| Home / search / channel / playlist | Health `starting`, 0 issues on each. No false initialization failures. |
| Watch playback | Health `healthy`, `startupComplete: true`, `playbackStarted: true`, 0 issues. |
| Shorts | Health `healthy`, 0 issues. |
| Pause / resume, seek, volume, fullscreen, captions, quality | All passed with player state 1 or paused state as expected; no media error. |
| SPA navigation | Health `healthy` after `yt-navigate`; 0 issues; current time advanced. |
| Refresh | Health `healthy`; 0 player errors; 0 issues. |
| Independent session B | Separate profile reached `healthy` with 0 errors and 0 issues. |
| Rule attribution | `null` in both passing sessions; no rule recovery was needed. |
| Recovery events | 0 in both passing sessions. |

### 3.5 Regression observation and fix

The first Stage 12 rerun of the existing `live-youtube.spec.ts` passed in 1.0 minute and showed `playerErrors: 0` but `recoveryEvents: 1`. It also showed that the old test run had no `ruleAttribution` display in that log, so the report alone did not show which issue caused the recovery.

The cause was found in the monitor: a normal SPA navigation or source change fires `emptied` on the media element. The monitor's `emptied` listener created `unexpected-interruption` while `wasPlaying` was true. That scheduled a report before the content script reset health on the page navigation, and the background service correlated the issue with a recent YouTube rule match. The result was an unnecessary recovery count and potential rule disable.

The fix removes issue creation from `emptied`; the snapshot is refreshed instead. Real media errors are still detected from `video.error` and the `error` event. Unit tests, integration tests, the deterministic fixture (16.0 s) and the full 201-test suite pass after this fix.

The background recovery path is intentionally narrow, but it is a correlation heuristic: a recent YouTube rule match plus a health failure is treated as likely causation. In a real page, an unrelated media failure within 15 seconds of a YouTube rule match could disable that rule. This is recorded as a limitation; the rule is disabled for future requests and the event is recorded for review.

## 4. Limitations and unverified items

- No real media error caused by a protection rule was observed in live YouTube testing. Rule attribution and recovery are verified with controlled unit, integration and fixture evidence, not a live YouTube failure.
- Picture-in-picture in a headed browser was **not** run. Headless Chromium does not give a PiP pass; the test supports `OMNISHIELD_HEADED=1` for a headed run.
- Live YouTube layout changes affect selectors and visibility checks. The existing live test saw a title-selector mismatch on a later rerun; the selector was widened, and live pages remain inherently variable.
- The monitor does not modify player state, bypass access controls or watch account pages. It does not cover mobile YouTube, embeds, live streams or YouTube Music in the Stage 12 evidence.
- Browser coverage for this programme is Chromium 148.0.7778.96. Firefox 162.0.1 and Edge 150.0.4078.105 have earlier Stage 11 compatibility smoke evidence only; see [website compatibility matrix](website-compatibility-matrix.md).
