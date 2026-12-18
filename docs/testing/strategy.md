# OmniShield Testing Strategy

Status: Stage 6 user experience, live diagnostics and control centre (with Stage 4 network, cosmetic and YouTube engines)
Date: 2026-12-16

See also [filter engine test report](filter-engine-test-report.md), [cosmetic filtering report](cosmetic-filtering-report.md), [YouTube compatibility matrix](youtube-compatibility-matrix.md), [YouTube regression report](youtube-regression-report.md) and the [user guide](../product/user-guide.md).

## 1. Test layers

| Layer | Tool | Location | Purpose |
| --- | --- | --- | --- |
| Unit | Vitest | `tests/unit/` | Pure logic: protection, settings, storage repository, diagnostics, protocol guards, filter parser, normalizer, compiler/matcher, subscriptions, deployment and engine orchestration. |
| Integration | Vitest | `tests/integration/` | Background service message handling with a fake browser adapter, in-memory storage and fake DNR port. Covers protection state, filter requests, deployment failures, rollback and restart recovery. |
| Browser | Playwright | `tests/browser/` | Loads the built Chrome MV3 extension unpacked into a real Chromium persistent profile. Checks manifest, pages, storage, badges, restart recovery, real DNR network blocking, controlled cosmetic pages (static/dynamic/SPA/frame, controls, safety, metrics), and Stage 6 popup/dashboard/settings UI, live counters, diagnostics viewer, import/export, reset and offline use. |
| Live YouTube | Playwright | `tests/youtube/` | Loads the built extension unpacked and runs against live youtube.com: real playback, player controls, SPA navigation, core request checks, ad-request blocking and platform ad-container hiding. |

All tests use project-owned CC0-1.0 fixture lists. Injected fetch stubs cover URL-list downloads in unit/integration tests; no third-party list is downloaded or executed by tests.

## 2. Commands

```bash
# Regenerate static DNR rulesets and generated metadata
bun run build:rules

# Strict TypeScript check (root packages/tests/scripts + extension app)
bun run typecheck

# Unit and integration tests
bun run test

# Build Chrome extension (runs build:rules), then run Playwright browser tests
bun run test:browser

# Build and run the live YouTube compatibility test (needs network access)
bun run test:youtube

# Combined gate: typecheck, unit, integration, Chrome build
bun run verify
```

## 3. Requirement-to-test map (Stage 2 core plus Stage 3/4/6)

| Requirement | Test coverage |
| --- | --- |
| Parser supported syntax and structured diagnostics | `filter-parser.test.ts`; fixtures under `tests/fixtures/filter-lists/`. Verifies metadata, anchors, options, aliases, domains, party, types, redirects, regex rules, cosmetic filters, unsupported options, invalid syntax and source text retention. |
| Normalization, dedupe, conflicts and precedence | `filter-normalizer.test.ts`, `filter-compiler.test.ts` (matching/precedence tests), browser category toggle test. |
| DNR compiler and stable IDs | `filter-compiler.test.ts`: action/condition mapping, cosmetic omission, repeated-compile IDs, 500-rule uniqueness, collision helper, partitions, local validation, quota limits, regex checks. |
| Deployment preflight, capacity, verification and rollback | `filter-deployment.test.ts`: fresh apply, unchanged, static/dynamic/session updates, static/dynamic capacity, regex unsupported, read failure, apply failures, static enable/disable failures, verification rollback, session failure. |
| Subscription ingestion and last-good preservation | `filter-subscriptions.test.ts`: bundled seeding, file import/remove, URL fetch options, 304 conditional refresh, malformed HTML/binary/empty/no-rules/oversized/truncated rejection, last-good retention, counters. |
| Categories and custom rules | `filter-engine.test.ts` and `filter-service.test.ts`: per-category static ruleset enable/disable, dynamic custom rules, custom category off removes dynamic rules, clearing custom rules. |
| Real engine diagnostics and stats | `filter-engine.test.ts` baseline stats and diagnostics; `filter-service.test.ts` GET_STATE stats; browser popup/dashboard real values. |
| Real browser network blocking | `tests/browser/network-blocking.spec.ts`: static bundled rulesets, dynamic imported list, resource-type checks, control script, `net::ERR_BLOCKED_BY_CLIENT`, local server request log evidence, category off unblocks tracking pixel. |
| Existing protection/settings/storage flows | Existing unit tests, `background-service.test.ts` and `tests/browser/extension.spec.ts` still pass. |
| Truthful counters and unavailable values | `background-service.test.ts` checks real DNR debug counters per tab and session, separate tracker and malvertising counts, allow-rule exclusion, `includeEvents: false` lightweight popup state, diagnostics metadata and `Unavailable` semantics through null values. `tests/browser/ui.spec.ts` checks live popup counters and scopes, threat-feed `Unavailable`, and real blocked-request diagnostic metadata. |
| Stage 3 cosmetic parsing, safety, resolution and DOM runtime | `tests/unit/cosmetic.test.ts`; `tests/browser/cosmetic/cosmetic.spec.ts`; fixtures in `tests/fixtures/pages/cosmetic/`. Covers safety rejection, provenance, hostname precedence, controls, dynamic/lazy insertion, SPA, nested frames, restoration and metrics. |
| Stage 4 YouTube rules, detection, diagnostics and live compatibility | `tests/unit/youtube-protection.test.ts`; `tests/youtube/live-youtube.spec.ts`. Covers host recognition, narrow rule boundaries, platform-only selectors, counter separation, live playback, controls, SPA navigation, ad-request blocking and platform container hiding. |
| Stage 6 popup and dashboard | `tests/browser/ui.spec.ts`: popup live counters, scope labels, tracking protection status, global pause/resume, quick allowlist/recovery and dashboard link; dashboard sections Overview, Protection, Websites, Filter lists, Diagnostics and Settings; category toggles; allowlist search/removal; filter-list search/import/confirmed remove; custom rules save/confirmed clear. |
| Stage 6 settings, import/export, reset and offline use | `tests/browser/ui.spec.ts`: General, Privacy, Notifications, Updates, Appearance, Import/export and Reset sections; diagnostic recording and confirmation switches; URL refresh feedback; theme; settings JSON export, confirmed import and restore; confirmed reset; reload and control use with network offline. `background-service.test.ts` checks import, notifications and reset of filter configuration. |
| Stage 6 diagnostics viewer and bounded storage | `tests/unit/diagnostic-log.test.ts` checks metadata sanitization and the 100-event cap; `tests/browser/ui.spec.ts` checks search, event-type filter, pagination across more than 20 events, confirmed clear and metadata fields. `GET_STATE` with `includeEvents: false` is checked in integration and used by the popup. |

## 4. Test inventory (observed)

### Unit tests

- `tests/unit/protection.test.ts` (12)
- `tests/unit/settings.test.ts` (4)
- `tests/unit/settings-repository.test.ts` (12)
- `tests/unit/diagnostic-log.test.ts` (6)
- `tests/unit/protocol.test.ts` (8)
- `tests/unit/filter-parser.test.ts` (8)
- `tests/unit/filter-normalizer.test.ts` (5)
- `tests/unit/filter-compiler.test.ts` (8)
- `tests/unit/filter-subscriptions.test.ts` (8)
- `tests/unit/filter-deployment.test.ts` (13)
- `tests/unit/filter-engine.test.ts` (10)
- `tests/unit/cosmetic.test.ts` (7)
- `tests/unit/youtube-protection.test.ts` (4)

Total unit: **105 passed**.

### Integration tests

- `tests/integration/background-service.test.ts` (17)
- `tests/integration/filter-service.test.ts` (5)

Total integration: **22 passed**.

### Browser tests

- `tests/browser/extension.spec.ts` (2): manifest/MV3 build validation; unpacked extension UI, storage, badge, onboarding and browser-restart persistence.
- `tests/browser/network-blocking.spec.ts` (1): controlled local page blocking evidence and independent category control.
- `tests/browser/cosmetic/cosmetic.spec.ts` (2): cosmetic safety, controls, false-positive guards, dynamic/lazy, SPA, nested frames and metrics.
- `tests/browser/ui.spec.ts` (2): Stage 6 popup, dashboard, diagnostics viewer, settings, import/export, reset and offline controls.

Total browser: **7 passed**.

### Live YouTube tests

- `tests/youtube/live-youtube.spec.ts` (1): live playback, controls, SPA navigation, request outcomes, ad-container hiding and diagnostics.

Total live YouTube: **1 passed** (latest Stage 6 run, 1.0 min; 4 YouTube ad-request blocks, 0 core request blocks, `#player-ads` hidden, 0 player errors, 0 recovery events).

## 5. Actual execution results

- `bun run build:rules`: 6 static rulesets, 24 compiled rules, 0 rejected, 0 unsupported.
- `bun run typecheck`: passed (exit 0).
- `bun run test:unit`: 13 files, 105 tests passed.
- `bun run test:integration`: 2 files, 22 tests passed.
- `bun run test:browser`: build succeeded; 7 Playwright tests passed in 36.0 seconds.
- `bun run test:youtube`: build succeeded; 1 live test passed in 1.0 minute after the Stage 6 counter changes. Evidence is in the test output and the [YouTube regression report](youtube-regression-report.md) (Stage 4 baseline).
- `bun run verify`: passed (exit 0) after the final code build; ran typecheck, 105 unit tests, 22 integration tests, static ruleset generation (6 rulesets, 24 rules) and the Chrome build.

## 6. Browser test environment notes

- Playwright launches a persistent context with `--load-extension` and `--disable-extensions-except` pointing to `apps/extension/.output/chrome-mv3`.
- `channel: 'chromium'` selects the Playwright-managed Chrome for Testing build from the local cache. Branded Google Chrome installed on this machine was not used by automated tests.
- Local tests use Node HTTP servers bound to `127.0.0.1` with ephemeral ports.
- Temporary profiles are created under the system temp folder and removed after each test.
- The extension popup is opened as a normal extension page (`popup.html`) in a tab. The real toolbar popup bubble is not opened by Playwright.

## 7. What was not tested

- Manual load in installed Google Chrome 150 and the real toolbar popup bubble.
- Firefox, Edge and Safari adapters or builds.
- Cosmetic application on arbitrary third-party sites outside controlled fixtures and YouTube.
- Browser-level execution of regex rules, redirect rules, document `allowAllRequests` rules or session rules (covered with the fake DNR port instead).
- Interactive optional host permission prompt and real URL-list fetch through the UI in a browser (URL fetching is tested with injected fetch).
- Real third-party filter lists near size/rule limits; quota behavior is tested with synthetic rules.
- Large real-world performance, memory use and Chrome storage quota exhaustion.
- Production-store behavior of `declarativeNetRequest` rule-match feedback. Current counters were verified in unpacked headless Chromium; when feedback is absent, the UI shows `Unavailable`.
- In-stream YouTube video ads and creator sponsorship labels (not blocked/removed; live run had neither).
- A live threat feed (not connected; matches are shown as `Unavailable`).
- Firefox, Edge and Safari.

## 8. Manual acceptance steps in Chrome

1. Run `bun run build:chrome`.
2. Open `chrome://extensions`, enable Developer mode and load unpacked from `apps/extension/.output/chrome-mv3`.
3. Confirm the extension loads without manifest errors and the popup shows `Network engine active`.
4. Open the dashboard and confirm the Overview section shows real blocking activity with scope labels, plus the six active rulesets and engine statistics.
5. Open Protection and turn off Trackers. Confirm the active ruleset count drops and the tracking ruleset disappears from active rulesets.
6. Open Filter lists, add custom rules such as `/ads/banner.js$script` plus an unsupported option line, and confirm the dynamic rule count increases, the unsupported line is counted, and the diagnostics log records the change.
7. With a local test server (or the operator's own allowed test page), load a page that requests `/ads/banner.js` and `/track/pixel.png`. Confirm the browser blocks the requests, the popup shows current-tab and session counts with scope, and Diagnostics shows matched rule, category, source list, site context and reason. The automated browser tests `tests/browser/network-blocking.spec.ts` and `tests/browser/ui.spec.ts` provide reproducible evidence.
8. Optional URL list: add a URL in Dashboard > Filter lists, approve the origin permission prompt, and confirm the list downloads and its rules appear in dynamic rule statistics. A malformed or empty list must show an error and not be added.
9. Turn off Trackers and reload a page with a tracking pixel rule to confirm that category is unblocked while Ads remains blocked.
10. In Settings, test Privacy and Notifications switches, Updates refresh feedback, theme, Export/import with confirmation, and Reset with confirmation.
11. Turn off the network connection, reload Settings and confirm controls still work.
12. Close and reopen Chrome and confirm settings, categories, custom rules and imported lists persist.
