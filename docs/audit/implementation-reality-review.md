# Stage 10 — Implementation Reality Review

- Date: 2026-12-18
- Audited commit: `5fa0d3b9bfc87251dadc9381e57285a568006977`
- Method: source inspection plus the executed unit, integration, privacy, security, capability, Chromium browser, Chromium compatibility, and live YouTube tests. Documentation claims were checked against code and observed behavior.

## 1. Subsystem classification

| Area | Classification | Main reason |
| --- | --- | --- |
| A. Network filtering | **Verified** | Real DNR rulesets and deployment logic verified; real Chromium tests prove blocking, exceptions, category toggles, and quotas; rollback verified in unit tests with fake DNR only. |
| B. Cosmetic filtering | **Verified** | Domain scoping, mutation handling, SPA routing, safety guards, and performance measured in real Chromium tests. |
| C. Privacy | **Verified** | Real tracker/fingerprint blocking, parameter removal, exceptions, local-only storage, and no telemetry verified in code and real Chromium tests. Curated-list limits are documented. |
| D. Filter subscriptions | **Verified** | URL/file list validation, licence/provenance metadata, update rollback, malformed handling, and unsupported-syntax reporting verified. Bundled lists are static demo fixtures, not updateable feeds. |
| E. YouTube protection | **Partially verified** | Live playback, SPA navigation, cosmetic hiding, and ad-request blocking passed. The YouTube-specific network rule counter was 0 in the Stage 10 run; ad blocking came from a higher-priority tracker rule. |
| F. Diagnostics | **Partially verified** | Real counters and bounded storage verified. YouTube regression test-case fields are always 0 in production, and README has a stale threat-feed statement. |

## 2. A — Network filtering

**Classification: Verified.**

- **Installed rules:** `apps/extension/public/dnr/` contains six generated static rulesets (24 rules), compiled from project-owned bundled demo lists. `scripts/build-filter-rules.ts` rebuilds them. `packages/filtering/engine.ts` and `packages/filtering/deployment/manager.ts` deploy static, dynamic, and session rules through real `declarativeNetRequest` APIs.
- **Rule precedence and exceptions:** DNR priority ordering is used; allowlisted sites and paused protection add exclusions (`excludedInitiatorDomains` / `excludedRequestDomains`). Real Chromium tests cover site pause/resume and allowlist behavior.
- **Domain matching and resource types:** Rule compilation and matching handle domain anchors, third-party/first-party options, and resource-type filters. Real Chromium network tests observe `net::ERR_BLOCKED_BY_CLIENT` and confirm the control resource still loads.
- **Quota handling:** Deployment preflight checks rule capacity and rejects or trims updates safely. Unit and integration tests cover capacity and quota paths.
- **Failed deployment recovery:** The deployment manager applies a candidate rule set, verifies it, and rolls back to the previous good rule set on failure. Unit tests use a fake DNR port to force apply/verify failures. **Gap:** no real-browser test forces a mid-deployment failure to prove rollback in Chromium.
- **Evidence:** `tests/browser/network-blocking.spec.ts`, `tests/unit/filter-deployment.test.ts`, `tests/integration/filter-deployment.test.ts`, plus real Chromium browser suite (9 tests pass). No defect found in the filtering path.

## 3. B — Cosmetic filtering

**Classification: Verified.**

- **Domain scoping:** Cosmetic rules are compiled with include/exclude domains; rules without a domain match only where valid. Generic selectors are restricted by the safety compiler.
- **MutationObserver lifecycle:** The content script coalesces mutations, uses debounce/batch scheduling, and disconnects observers when protection is paused or disabled. SPA route changes trigger re-evaluation.
- **SPA handling and frames:** `apps/extension/entrypoints/content.ts` handles route changes and runs in all frames; tests cover nested frames, lazy/dynamic insertion, and SPA navigation.
- **Legitimate content protection:** The safety layer blocks selectors and actions that hide document roots, body, video, player containers, or critical page content. Real tests check that legitimate elements stay visible when rules are active and when custom rules are rejected.
- **Performance:** Tests measure DOM work with a bounded work budget; no unbounded loop or unbounded observer growth was found in the reviewed code.
- **Evidence:** `tests/browser/cosmetic/cosmetic.spec.ts`, `tests/unit/cosmetic-*.test.ts`, live YouTube cosmetic evidence (`#player-ads` hidden, player/title/owner/description/controls visible). No critical defect found.

## 4. C — Privacy

**Classification: Verified for code behavior; residual limits are documented.**

- **Tracker and fingerprint blocking:** `packages/privacy/src/tracker-registry.ts` contains a curated list of 45 tracker domains in categories including ad attribution (`doubleclick.net`, `googleadservices.com`). `packages/privacy/src/privacy-rules.ts` builds DNR session rules for trackers, fingerprinting endpoints, parameter removal, and HTTPS upgrade. Real Chromium tests observe blocked tracker/fingerprint requests (`net::ERR_BLOCKED_BY_CLIENT`).
- **Safe parameter removal:** The DNR rule removes only 37 curated tracking parameter names on `main_frame` GET requests. Real Chromium test evidence shows `?utm_source=news&item=42&gclid=abc123&size=M#reviews` reaching the server as `/landing?item=42&size=M`, while functional parameters survive.
- **Path/functional-parameter guard:** A pure policy layer also checks sensitive paths and functional parameters, but the live DNR rule cannot evaluate paths. This is explicitly documented in `docs/security/privacy-architecture.md:72-73`; it is a known design trade-off, not a false claim.
- **Site exceptions:** General allowlist pauses all protection; `parameterExceptionSites` removes only parameter protection for selected sites. Both are covered by real Chromium tests.
- **Local storage boundaries:** Settings, lists, diagnostics, and removed-parameter names are stored in extension-local storage. Diagnostics keep only parameter names, hostname, and time, not full URLs. No analytics, telemetry, or remote logging endpoint exists.
- **Network transmission:** Source review confirms requests happen only for user-added filter-list URLs and explicit threat-feed updates. Request options use `credentials: 'omit'`, `cache: 'no-store'`, a 15-second timeout, and a 2 MB cap.
- **Limits:** The tracker registry is curated and not a live third-party list. The threat-feed snapshot has 15 bundled domains. A tracker on an unlisted domain is not blocked until the registry changes. These limits are stated in privacy documentation.
- **Documentation defect (not implementation):** `docs/privacy-policy.md:32` and `site/privacy.html:49` say a "bundled/configured list is scheduled for update"; bundled lists are never fetched (`packages/filtering/engine.ts:793,818`).

## 5. D — Filter subscriptions

**Classification: Verified (for URL/file subscriptions); bundled lists are demo fixtures.**

- **Licence and source provenance:** List records carry name, source, licence, homepage, and update metadata. Bundled lists are project-owned CC0 demo lists with `https://omnishield.example/filters/...` placeholder homepages. No third-party list is redistributed.
- **Content validation:** `packages/filtering/subscriptions/validation.ts` enforces HTTPS (with loopback exceptions for local testing), a 2 MB size cap, a 15-second timeout, valid UTF-8 text, rejection of HTML/binary payloads, and truncation limits. Downloads are parsed as data; downloaded JavaScript is never executed.
- **Update rollback:** Updates are built and validated separately, then deployed atomically; failure keeps the last-known-good enabled list. Unit/integration tests cover apply/verify rollback with fake DNR. Real Chromium `tests/browser/updates.spec.ts` covers a successful URL list install and failure recovery for bad downloads (including HTML and oversized/invalid data).
- **Malformed data and unsupported syntax:** The parser reports rejected/unsupported lines as diagnostics instead of silently applying arbitrary content. Custom-rule validation rejects dangerous or unsupported rules.
- **Bundled list limits:** `runUpdatesInternal` in `packages/filtering/engine.ts` filters to `!isBundled`, `sourceType === 'url'`, enabled, and `sourceUrl` present (lines 793 and 818). Bundled demo lists have no update URL and are never refreshed. The privacy policy wording implying bundled updates is inaccurate.
- **Threat intelligence:** `packages/threat-intelligence/src/` includes a 15-domain bundled URLhaus snapshot, HTTPS/2 MB/parse validation, and last-known-good retention. Real Chromium tests block a bundled malicious domain and keep a false-positive allowlist control working.
- **Evidence:** `tests/unit/filter-updates.test.ts`, `tests/integration/filter-updates.test.ts`, `tests/browser/updates.spec.ts`, `tests/browser/privacy.spec.ts`.

## 6. E — YouTube protection

**Classification: Partially verified.**

### Verified in the live run (2026-12-18, Chromium 148, `tests/youtube/live-youtube.spec.ts`)

Command: `bun x playwright test -c playwright.youtube.config.ts` → **1 passed** (57.8 s).

- Real playback on `https://www.youtube.com/watch?v=jNQXAC9IVRw`: duration 19.021 s, player state 1, `adState: -1`, currentTime advanced.
- SPA navigation to `https://www.youtube.com/watch?v=aqz-KE-bpKQ`: duration 634.601 s, currentTime advanced to 3.33 s, player state 1, media error null.
- Player controls checks: pause/resume, seek, volume/mute, fullscreen, captions, and quality **passed**; picture-in-picture was reported `unsupported`; failed checks = 0.
- Cosmetic evidence: `cosmeticElementsHidden: 1`, selector `#player-ads`; `advertisingCasesDetected: 1`, `notHandled: 0`; creator sponsored labels detected = 0; player, title, owner, description, and controls visible.
- Network evidence: 240 observed requests; 4 ad requests matched the narrow paths (`static.doubleclick.net/instream/ad_status.js` ×1 and `googleads.g.doubleclick.net/pagead/id` ×3), and all 4 failed with `net::ERR_BLOCKED_BY_CLIENT`. Core playback requests: 36; blocked core requests: 0. Six `googlevideo.com` fetch failures were `net::ERR_NAME_NOT_RESOLVED` (external DNS, not extension blocking).
- Player recovery events: 0; player errors: 0; page errors: 0.

### Gaps and discrepancy

- **YouTube rule counter was 0.** The diagnostics snapshot reported `networkRequestsBlockedByYoutubeRules: 0` even though 4 ad requests were blocked. Source inspection explains this: the two YouTube rules have IDs `1770000001` and `1770000002` with priority 20 in `apps/extension/public/dnr/advertising.json`; the privacy tracker rule for `doubleclick.net` (kind `ad-attribution`, `packages/privacy/src/tracker-registry.ts:66`) has priority 26 (`packages/privacy/src/privacy-rules.ts:163`). Both target the same third-party ad requests, and DNR selects the higher-priority tracker rule. With default settings, the tracker rule blocks these requests and increments the tracker counter, not the YouTube counter.
- **Stage 4 report differs.** `docs/testing/youtube-regression-report.md` records "Network requests blocked by YouTube rules: 4" for version 0.4.0. The 0.5.0 live run shows 0 YouTube-rule matches. The YouTube rules are not proven to fire under default configuration in this run; they may still apply if the tracking protection category is disabled while the advertising category remains enabled, but that combination is not covered by a live test.
- **Test assertion gap.** `tests/youtube/live-youtube.spec.ts` asserts that no core request is blocked by the extension, media errors are null, checks have no failures, and page errors are empty. It logs ad-request counts and the YouTube rule counter but does **not** assert that ad requests were blocked or that `networkRequestsBlockedByYoutubeRules > 0`. A run with zero ad requests could still pass.
- **External dependency.** The live test depends on YouTube availability, video availability, and network DNS. The current run passed, but earlier Stage 7 evidence recorded failures. It is not part of CI or the release workflow.
- **Core playback protection:** The rules target only `/pagead/` paths on `googleads.g.doubleclick.net` and `static.doubleclick.net/instream/ad_status.js`; they do not target `googlevideo.com`, `youtubei/v1/player`, `i.ytimg.com`, or `timedtext`. Live playback and SPA navigation passed with zero blocked core requests.
- **UI diagnostic fields:** `apps/extension/background/service.ts:452` always sets `testCasesPassed: 0` and `testCasesFailed: 0`, and `apps/extension/components/YoutubeDiagnosticsPanel.tsx:25` displays them as "Regression test cases passed/failed". The tracker class can increment these counters in unit tests, but the production background report never records test results. This is a non-functional placeholder, not a positive fabricated value.

## 7. F — Diagnostics

**Classification: Partially verified.**

- **Event sources:** Network counters use real `declarativeNetRequest.onRuleMatchedDebug` callbacks in the background service (`apps/extension/entrypoints/background.ts`, `apps/extension/background/service.ts`). Cosmetic and YouTube counters come from content-script reports. Counters show `Unavailable` when browser feedback is unavailable.
- **Counting scopes:** Current-tab counts use per-tab dirty tracking; session counts track the worker session. The live Chromium and YouTube runs show counters changing in response to real requests.
- **Bounded storage:** Diagnostics are capped at 100 events; update history/changelog at 50; removed-parameter history at 20; update retry backoff is capped at 240 minutes. Storage sanitization validates persisted values before use.
- **No fabricated values:** Live network, cosmetic, ad-detection, and player-error values are derived from real events. The exception is the YouTube regression test-case pair, which is hardcoded to 0 in the production report and never populated. It is accurately zero, but it is a dead diagnostic field. The README's statement that threat-feed matches are unavailable is also inaccurate; threat-feed diagnostics and counters are active.

## 8. Documentation vs implementation discrepancies

These were found by comparing claims with code and test evidence:

1. `README.md:40` — says threat-feed matches are not available; implementation bundles and uses a URLhaus threat feed.
2. `docs/architecture/overview.md:304` — says no `host_permissions` key is generated; all 0.5.0 manifests require `http://*/*` and `https://*/*`.
3. `docs/privacy-policy.md:32` and `site/privacy.html:49` — say bundled/configured lists are scheduled for update; bundled lists are static and excluded from updates.
4. `docs/testing/cross-browser-report.md` — still reports extension version `0.4.0` with old hashes.
5. `docs/testing/youtube-regression-report.md` — Stage 4 report claims 4 YouTube-rule network matches; Stage 10 0.5.0 run reports 0 YouTube-rule matches and 4 blocks likely from the higher-priority tracker rule.
6. `bun.lock:28` — stale `0.4.0` workspace version; frozen install still works.

## 9. Task 3 verdict

Core network, cosmetic, privacy, and subscription behavior is real and verified against the implementation. YouTube protection is **partially verified** because the current live run does not prove the YouTube-specific network rules fire under default settings and the test does not assert ad blocking. Diagnostics is **partially verified** because the YouTube regression test-case fields are permanent placeholders and the README has a stale threat-feed claim. No critical runtime filtering or privacy defect was found.
