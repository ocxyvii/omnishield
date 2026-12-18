# OmniShield YouTube Protection Design

Status: Stage 4 narrow YouTube protection and player compatibility module
Date: 2026-12-16

See also [cosmetic filtering report](../testing/cosmetic-filtering-report.md), [YouTube compatibility matrix](../testing/youtube-compatibility-matrix.md) and [YouTube regression report](../testing/youtube-regression-report.md).

## 1. Goals and non-goals

Goals:

- Investigate actual behavior on live YouTube pages before writing rules.
- Run YouTube-specific rules separately from the general engine and report their effects separately.
- Keep core playback, player controls and creator content working.
- Distinguish platform-delivered advertising from creator sponsorship.
- Report honest counters and limits; never claim 100% YouTube ad blocking.

Non-goals:

- Blocking server-side/in-stream video ads or bypassing YouTube access controls.
- Removing creator sponsorship labels or sponsor segments inside creator videos.
- Script injection into the player, player API patching, or changing playback behavior.
- Claiming that the module works on every YouTube surface or region.

## 2. What was observed on live YouTube first

Live observation was done in Playwright Chromium (`channel: 'chromium'`, headless) with a persistent profile on 2026-12-16.

- `https://www.youtube.com/watch?v=jNQXAC9IVRw` loaded and played: player state 1, video duration 19.021 s, `currentTime` advanced, media error code null. In the first probe `getAdState()` returned -1 (no in-stream ad).
- Observed ad-like network requests initiated by the page included:
  - `googleads.g.doubleclick.net/pagead/id` (XHR, returned 302 then 200 in the probe without blocking);
  - `static.doubleclick.net/instream/ad_status.js` (script, 200 in the probe without blocking);
  - other Google endpoints such as `www.google.com/pagead/lvz`, `ptracking`, `1p-user-list` and `measurement/follow_on`.
- Core playback uses `googlevideo.com` video/CDN hosts, `youtubei` player requests, thumbnail hosts, timedtext/captions and the player configuration on `youtube.com`. Rules must not target those.
- The YouTube page had a platform ad container `#player-ads` in the watch page DOM. This can be hidden as a page element without touching `#movie_player`.

Only two network endpoints had clear, narrow ad-request paths suitable for safe rules in this stage. Other observed endpoints were left alone because blocking them broadly could affect measurement or future functionality and their behavior was not isolated.

## 3. Architecture and separation of layers

The module is isolated in `packages/youtube-protection/` and consumed by the general engine, background service and content script.

### 3.1 Network layer

`YOUTUBE_NETWORK_RULES` defines two declarativeNetRequest rules in `src/rules.ts`:

| ID | Filter | Initiator | Resource types | Action |
| --- | --- | --- | --- | --- |
| `1770000001` | `||googleads.g.doubleclick.net/pagead/` | `youtube.com` | script, xmlhttprequest, image, sub_frame, other | block |
| `1770000002` | `||static.doubleclick.net/instream/ad_status.js` | `youtube.com` | script | block |

- Priority 20 for both.
- The build script merges these into the bundled `advertising` static ruleset (2 additional rules on top of the 6 advertising list rules). It is still governed by the advertising category switch.
- `YOUTUBE_NETWORK_RULE_ID_SET` is used by the background service to count matches from `declarativeNetRequest.onRuleMatchedDebug`. That feedback API is available for unpacked/developer-mode testing, not as a normal production guarantee; the diagnostics panel says so.
- The rules cannot match core playback hosts because the URL filters are on `doubleclick.net` and the initiator domain is restricted to `youtube.com`.

### 3.2 Page (cosmetic) layer

`YOUTUBE_COSMETIC_SELECTORS` defines 13 platform ad-container selectors:

```text
#player-ads
#masthead-ad
ytd-ad-slot-renderer
ytd-in-feed-ad-layout-renderer
ytd-display-ad-renderer
ytd-promoted-sparkles-web-renderer
ytd-promoted-video-renderer
ytd-banner-promo-renderer
ytd-companion-slot-renderer
ytd-action-companion-ad-renderer
ytd-brand-video-shelf-renderer
ytd-brand-video-singleton-renderer
.ytd-ad-slot-renderer
```

- These are injected into the cosmetic catalog as a domain-specific advertising source list named `youtube-protection` for `youtube.com`.
- They target platform ad containers only. They do not contain `#movie_player`, `video.html5-main-video`, `.ytp-chrome*`, `#description` or `ytd-watch-metadata`.
- They still pass through the Stage 3 compile-time and runtime safety guards. Hidden elements are reported in the cosmetic page report and in the YouTube report separately.

### 3.3 Detection of advertising cases

`detectYoutubeAdvertising(document)` counts:

- matched platform ad containers from the selector list;
- visible player ad overlay indicators (`.ytp-ad-player-overlay`, `.ytp-ad-preview-container`, `.ytp-ad-module .ytp-ad-overlay-slot`) as an unhandled in-stream ad case.

It reports `advertisingCasesDetected` and `advertisingCasesNotHandled`. A hidden page container is not counted as a blocked network request.

### 3.4 Creator sponsorship separation

Creator sponsorship is detected only as a label signal, mainly in `#description` / `#description-inline-expander` and metadata badges, using phrases such as "includes paid promotion", "sponsored by", "sponsored content", "#ad" and "#sponsored".

- The detector only reports `creatorSponsoredLabelsDetected` (0 or 1).
- No selector hides creator descriptions, titles, badges or sponsor segments.
- A creator sponsorship label that mentions a sponsor is not treated as a platform ad case and is not added to `advertisingCasesNotHandled`.

### 3.5 Player monitor and recovery

`YoutubePlayerMonitor` (`src/player-monitor.ts`):

- Reads a read-only snapshot: player/video presence, player state, ad state, paused, ready state, current time, duration, fullscreen, error code/message and controls presence.
- Polls once per second and listens to media `error`/`playing`/`loadedmetadata` events.
- Counts new media error codes and exposes a safe `recoverPlayback()` action:
  - if the video element has a media error: `video.load()` and attempt `play()`;
  - if only paused: attempt `play()` once;
  - otherwise returns `none`.
- It does not patch player scripts, rules or network state.
- Important Chrome MV3 detail: content scripts run in an isolated JavaScript world, so YouTube's custom methods on `#movie_player` (such as `getPlayerState()` and `getAdState()`) are not reliably readable there. `readYoutubePlayerSnapshot` tries the player methods and falls back to the media element state:
  - ended -> 0; paused -> 2; not enough data -> 3; otherwise playing -> 1;
  - ad state falls back to DOM ad-overlay detection when the player method is unavailable.
  This fallback is covered by the live test, where the report showed player state 1 while page-world evaluation also returned 1.

### 3.6 Reporting and UI

- Content script sends `CONTENT_SCRIPT_YOUTUBE_REPORT` only from the top frame on YouTube hosts.
- The report is rebuilt on monitor updates, navigation and report requests. On SPA navigation the content script resets the runtime and YouTube report, reloads hostname config and restarts the monitor.
- Background routes the latest report into `DashboardState.youtube`.
- `YoutubeDiagnosticsPanel` displays separate counters:
  - network requests blocked by YouTube rules;
  - cosmetic elements hidden;
  - advertising cases detected;
  - advertising cases not handled;
  - creator sponsorship labels detected (left unchanged);
  - player errors;
  - recovery events;
  - regression test cases passed/failed.
- A "Recover YouTube player safely" button sends `YOUTUBE_RECOVER`; the background forwards it to the active tab and records a recovery diagnostic event when the content script reports a recovery event.
- The panel has no claim of full ad blocking and explains that test counters stay 0 in live use until test results are recorded, and that per-rule network counters depend on developer-mode feedback.

## 4. Rule and behavior boundaries

- No rule targets `googlevideo.com`, `youtubei`, thumbnails, captions/timedtext or player configuration.
- No rule uses document-level allow/block that could break page loading.
- No host permissions beyond the existing content-script matches; YouTube rules run as part of normal DNR and cosmetic config.
- The advertising category switch disables the YouTube network rules with the rest of the advertising ruleset. Cosmetic rules follow the Stage 3 per-site and global controls (`pausedSites`, cosmetic site toggle, temporary cosmetic exception, per-rule disable).
- A failure in the YouTube monitor or report does not block page loading or network rules.

## 5. Known limits

- In-stream video ads (server-delivered inside the player) are not blocked. They are reported as `not handled` when detected.
- Ad serving is variable. The live test run on 2026-12-16 observed no in-stream ad (`adState -1`) and no creator sponsorship label, so those two live behaviors are not proven by that run.
- YouTube can change request paths, selectors and player markup without notice. Only the two narrow network paths observed in the investigation are blocked; other observed Google measurement/ad-adjacent endpoints are intentionally untouched.
- Rule matching counters need `declarativeNetRequestFeedback` in unpacked/developer mode. Production builds may show 0 for network requests even when rules block, so the UI separates this from cosmetic counts.
- Automated regression test counters in the UI are not written by the Playwright runner; the regression report records the test runner results separately.
- Recovery has no real media-error trigger in the live test; it is a safe fallback path and was not exercised against a real corrupt stream.
- Only Chromium was tested. Firefox and Safari are not supported.
