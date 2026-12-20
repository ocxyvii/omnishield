# OmniShield Stage 12 False-Positive Remediation Log

Status: Stage 12 controlled findings and fixes
Date: 2026-12-19
OmniShield version: 0.5.0
See also: [website compatibility matrix](website-compatibility-matrix.md), [expanded YouTube test report](youtube-expanded-test-report.md), [YouTube player health report](youtube-player-health-report.md), and the earlier [Stage 8 false-positive report](false-positive-report.md).

## 1. Workflow used

For each problematic case:

1. Reproduce with OmniShield enabled.
2. Establish baseline with OmniShield disabled, where relevant.
3. Identify the matched rule or runtime signal.
4. Identify the responsible filter source or component.
5. Determine whether the issue is network, cosmetic, or runtime health logic.
6. Fix it or add a narrowly scoped exception.
7. Add a regression test.
8. Do not disable a whole protection category globally.

## 2. Controlled false-positive cases

### FP-01: Banking-style fixture login token blocked by tracking rule

| Field | Record |
| --- | --- |
| Website | `bank.omni.test` (local controlled banking-style fixture) |
| Symptom with OmniShield enabled | Login form showed `Security token unavailable`. The login token script `/track/collect.js` was blocked. |
| Baseline with OmniShield disabled | `/track/collect.js` loaded (`window.__bankTokenLoaded = true`). Login reached `/dashboard`; sandbox transfer showed `Sandbox transfer complete`. |
| Matched rule | `1658684286`, `urlFilter: /track/collect.js`, resource type `script`, blocking rule |
| Filter source | `OmniShield Demo Tracking List`, category `tracking`, static ruleset `tracking` |
| Type | **Network** block. No cosmetic rule was involved. |
| Evidence | Background diagnostics recorded `REQUEST_BLOCKED` with rule `1658684286`, ruleset `tracking`, category `tracking`, source list `OmniShield Demo Tracking List`, site `bank.omni.test`. The local server received no `/track/collect.js` request while the rule was active. |
| Fix or exception | Narrow site allowlist entry for `bank.omni.test` only. Global categories stayed enabled. |
| Regression test | `tests/browser/real-world/website-compatibility.spec.ts` reproduces the failure, verifies the baseline with protection disabled, adds `bank.omni.test` to the allowlist, verifies login and sandbox transfer pass, and verifies `news.omni.test` still blocks `/ads/banner.js` afterwards. |
| Residual limitation | The allowlist pauses all OmniShield filtering for `bank.omni.test`. It is narrow to that host but is broader than a single-rule exception. A future improvement could add a per-site, per-rule exception UI. |

### FP-02: YouTube SPA `emptied` event treated as an unexpected interruption

| Field | Record |
| --- | --- |
| Website | `https://www.youtube.com/watch?v=jNQXAC9IVRw` (live existing regression run) |
| Symptom with OmniShield enabled | The passing existing live run showed `playerErrors: 0` but `recoveryEvents: 1`. The new player-health path recorded a recovery event even though playback worked. |
| Baseline | The Stage 4 test expected 0 recovery events during ordinary playback and SPA navigation. The monitor's unit tests had no test for `emptied` during normal SPA navigation. |
| Signal identified | The media element fires `emptied` when YouTube changes source or performs in-page navigation. `YoutubePlayerMonitor` created `unexpected-interruption` while `wasPlaying` was true. |
| Responsible component | `packages/youtube-protection/src/player-monitor.ts` media event listener. This was a **runtime health-logic** false positive, not a network block and not a cosmetic hide. |
| Secondary effect | The background service treats `unexpected-interruption` as a rule-related health issue. A recent YouTube rule match could then be attributed as the cause, increment `recoveryEvents`, and disable that rule through `filterEngine.disableYoutubeRule`. |
| Fix | The `emptied` listener now refreshes the read-only snapshot and does not create an interruption issue. Real media failures are still detected from `video.error` and the `error` event. The background rule-related code set remains `media-error`, `playback-startup-failure`, `unexpected-interruption` and `rule-caused-failure`. |
| Regression tests | Unit test for the health monitor, deterministic YouTube fixture (SPA navigation and refresh, 16.0 s pass), background integration test for rule attribution and narrow rule disable, and the existing live regression test when the live page is available. |
| Residual limitation | Rule attribution is still a correlation heuristic: a real media error within 15 seconds of a YouTube rule match can attribute and disable that rule. This is recorded and visible in diagnostics. A live rule-caused media error has not been observed; the recovery path is proven by unit, integration and fixture tests. |

### FP-03: Advertising-related words in ordinary content

| Field | Record |
| --- | --- |
| Website / source | Deterministic YouTube fixture `#ordinary-content` and unit tests in `tests/unit/youtube-protection.test.ts` |
| Symptom risk | A naive classifier could treat any sentence containing "advertising", "promotion" or "sponsored" as removable advertising or hide it. |
| Baseline / expected | Ordinary video description and page content stay visible; only actual disclosure phrases detect a creator sponsorship label. |
| Signal identified | The text `This article explains advertising, promotion and sponsored stories in journalism. It contains no disclosure.` and a badge `Advertising policy`. |
| Type | **Neither network nor cosmetic block.** It is a classification boundary check. |
| Fix / design | `detectYoutubeAdvertising` counts only platform ad selectors, platform promotional selectors, disclosure phrases in description/badges, and in-stream overlay indicators. It never adds ordinary description text to hiding rules. No selector targets `#description`, `#movie_player`, title, owner or video elements. |
| Regression tests | Unit test expects `cosmeticAdvertisingElements: 0`, `cosmeticPromotionalElements: 0`, `sponsoredLabels: 0`, `creatorSponsoredContent: 0`, `productPlacements: 0`, `promotionalContent: 0`. Fixture asserts `#description`, `#ordinary-content` and `#movie_player` stay visible. |
| Residual limitation | The disclosure phrase list is English-centric and can miss other languages or unusual wording. Detection reports a signal; it does not hide creator content. |

### FP-04: Network rule attribution overlap with the privacy tracker registry

| Field | Record |
| --- | --- |
| Website | Local YouTube deterministic fixture; applies to live YouTube as well |
| Symptom | The first fixture run showed 3 requests blocked by the privacy tracker registry rule `1101524489` (`doubleclick.net` ad-attribution) and `networkRequestsBlockedByYoutubeRules: 0`, even though YouTube rules `1770000001` and `1770000002` matched the same URLs. |
| Cause | Privacy tracker rules used priority 26; YouTube network rules used priority 20. The browser applies the higher-priority matching block rule, so the privacy rule won and diagnostics counted it as tracking, not YouTube protection. |
| Type | **Network rule attribution overlap.** Requests were blocked, but the responsible source and YouTube counters were inaccurate. |
| Fix | YouTube rules `1770000001` and `1770000002` now use priority 30. They remain narrow (same two URL filters and `youtube.com` initiator) and still block only those requests. The generic tracker rule stays active for other `doubleclick.net` requests. |
| Regression test | Fixture with all categories enabled now shows `classification.networkDelivered >= 2` and `networkRequestsBlockedByYoutubeRules` matching observed blocked requests; server hits for ad paths stay 0. Engine unit test checks rule construction and priority; real-world fixture checks priority-26 tracker rule behavior is unchanged for `/track/pixel.png`. |
| Residual limitation | A disabled YouTube rule falls back to the generic tracker rule for `doubleclick.net`, so the request may still be blocked by privacy protection even after the narrow YouTube rule is disabled. This preserves protection and is recorded in diagnostics as a separate rule source. |

### FP-05: Live existing test title selector mismatch

| Field | Record |
| --- | --- |
| Website | Live YouTube watch page `jNQXAC9IVRw` on a later Stage 12 rerun |
| Symptom | Existing test reported `title: false` while `player: true`, `controls: true` and `hiddenDangerous: 0`. The page did not hide the title through OmniShield cosmetic rules. |
| Type | **Test selector mismatch / live layout variability**, not a network or cosmetic false positive. |
| Fix | The title visibility check now accepts `h1.ytd-watch-metadata`, `#title h1`, `ytd-watch-metadata h1` and `#above-the-fold h1`. |
| Regression test | Existing `tests/youtube/live-youtube.spec.ts` content visibility check. The deterministic fixture and expanded live programme also check that player and ordinary content stay visible. |
| Residual limitation | Live YouTube markup can change again. A failed live selector check must be investigated against `hiddenDangerous` and extension events before it is called an OmniShield regression. |

## 3. Summary

| Case | Type | Category changed? | Status |
| --- | --- | --- | --- |
| FP-01 banking token | Network | No; narrow site allowlist exception | Fixed for controlled fixture; regression test passes |
| FP-02 YouTube `emptied` health signal | Runtime health logic | No | Fixed; unit, fixture and full test suite pass |
| FP-03 ordinary advertising language | Classification boundary | No | Guarded by unit and fixture tests |
| FP-04 YouTube rule priority overlap | Network attribution | No | Fixed; fixture and unit tests pass |
| FP-05 live title selector | Test selector / live layout | No | Test widened; later live runs still need live-site verification |

No protection category was disabled globally for any case. The only website exception added was a host-specific allowlist entry for the controlled `bank.omni.test` fixture.

## 4. Limits

- The real-world suite uses controlled fixtures, not every public website. Public sites can have different login, payment, download and media behavior.
- A host allowlist entry is a narrow site exception, but it pauses all OmniShield filtering on that host. It is not a single-rule exception.
- User-added URL lists and custom cosmetic rules can create false positives that project rules do not cover. Users can disable a list/rule or pause a site; unsupported rules are rejected with diagnostics.
- Report suspected real-site false positives with the site hostname, element or request description, browser version, OmniShield version and local diagnostics export. Do not include private page data or account credentials.
