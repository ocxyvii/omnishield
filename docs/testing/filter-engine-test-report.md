# OmniShield Filter Engine Test Report

Status: Stage 2 filter intelligence, parser and network rule engine (historical report)
Date: 2026-12-15

> Historical note (2026-12-16): this report records the Stage 2 baseline of 22 compiled static rules and 3 browser tests. Stage 4 adds two narrow YouTube network rules (baseline 24 static rules) and Stage 3 adds browser cosmetic tests plus a live YouTube test. Current observed results are in [cosmetic filtering report](cosmetic-filtering-report.md), [YouTube regression report](youtube-regression-report.md) and [testing strategy](strategy.md).

## 1. Scope

This report records the actual checks run for Stage 2: filter-list ingestion, parsing, normalization, DNR compilation, category controls, diagnostics, deployment rollback, and real network blocking in a browser.

All results below were observed on this machine on 2026-12-15. Commands were run from the repository root.

## 2. Environment

- Operating system: macOS (darwin), workspace `/Users/brian/Downloads/OmniShield`.
- Runtime and package manager: Bun 1.4.2.
- Language: TypeScript 5.9.3 (strict, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`).
- Extension build: WXT 0.21.5, React 19.3.1, Vite 8.4.3 (reported by WXT build output).
- Unit and integration tests: Vitest 5.1.2 with Node environment and in-memory storage/fake DNR port.
- Browser tests: Playwright 1.60.0 with persistent Chromium (`channel: 'chromium'`) loading the unpacked extension from `apps/extension/.output/chrome-mv3`.
- Browser build observed in test output: Chrome for Testing 148 family from the existing Playwright cache. Installed branded Google Chrome 150 was not used for automated testing.
- No external network access was needed for the tests. Browser blocking tests used a local Node HTTP server on `127.0.0.1` with an ephemeral port.

## 3. Test commands and actual results

| Command | Result | Observed output summary |
| --- | --- | --- |
| `bun run build:rules` | Passed (exit 0) | 6 bundled static rulesets generated. 22 compiled network rules, 0 rejected, 0 unsupported, 1 cosmetic rule omitted with diagnostic. |
| `bun run typecheck` | Passed (exit 0) | Root TypeScript check (`tsc -p tsconfig.json --noEmit`) and extension app check (`wxt prepare && tsc --noEmit`) both passed. |
| `bun run test:unit` | Passed (exit 0) | 11 test files, 89 tests passed. |
| `bun run test:integration` | Passed (exit 0) | 2 test files, 19 tests passed. |
| `bun run test:browser` | Passed (exit 0) | Build then Playwright: 3 tests passed in 34.8 seconds (last full run). |
| `bun run build:chrome` | Passed (run as part of `test:browser` and `verify`) | Built extension in about 1.3 to 4.9 seconds; copied `dnr/*.json` and `redirect/*` resources. |
| `bun run verify` | Passed (exit 0) after final version and documentation updates | Typecheck passed, 89 unit tests passed, 19 integration tests passed, static rulesets generated and Chrome build succeeded. |

Unit + integration total: **108 tests passed** (89 unit + 19 integration). Browser: **3 tests passed**.

Build generation output from `bun run build:rules`:

```
omnishield-advertising: loaded=19 parsed=6 compiled=6 rejected=0 unsupported=0 omitted=0
omnishield-tracking: loaded=15 parsed=5 compiled=5 rejected=0 unsupported=0 omitted=0
omnishield-analytics: loaded=13 parsed=3 compiled=3 rejected=0 unsupported=0 omitted=0
omnishield-malvertising: loaded=14 parsed=3 compiled=3 rejected=0 unsupported=0 omitted=0
omnishield-annoyances: loaded=14 parsed=3 compiled=2 rejected=0 unsupported=0 omitted=1
omnishield-social: loaded=13 parsed=3 compiled=3 rejected=0 unsupported=0 omitted=0
Generated 6 static rulesets, 22 compiled rules, 0 rejected, 0 unsupported.
```

Generated static ruleset files under `apps/extension/public/dnr/` (and copied to `.output/chrome-mv3/dnr/`):

- `advertising.json`: 6 rules
- `tracking.json`: 5 rules
- `analytics.json`: 3 rules
- `malvertising.json`: 3 rules
- `annoyances.json`: 2 rules
- `social.json`: 3 rules

## 4. Fixture corpus

Location: `tests/fixtures/filter-lists/`.

| Fixture | Purpose |
| --- | --- |
| `bundled/bundled-advertising.txt` | Project-owned advertising demo list. |
| `bundled/bundled-tracking.txt` | Project-owned tracking demo list. |
| `bundled/bundled-analytics.txt` | Project-owned analytics demo list. |
| `bundled/bundled-malvertising.txt` | Project-owned malvertising demo list, including a safe local redirect rule. |
| `bundled/bundled-annoyances.txt` | Project-owned annoyances list, including one cosmetic rule to verify omission diagnostics. |
| `bundled/bundled-social.txt` | Project-owned social widget demo list. |
| `valid-comprehensive.txt` | Valid network rules, exceptions, domains, party, types, aliases, important, document exception, denyallow, redirects, regex, duplicate and cosmetic rules. |
| `invalid-syntax.txt` | 12 invalid syntax lines: type conflicts, document usage errors, missing domains, party conflict, overlapping domain list, invalid selector and procedural cosmetic. |
| `unsupported-options.txt` | 24 unsupported lines: badfilter, csp, header, removeparam, remote/unknown redirect, redirect priority suffix, popup, generichide, scriptlet, extended CSS, inline style, snippet, procedural selector, `!#include`, entity wildcard domain, negated denyallow, unknown option, negated document, redirect on exception, lookahead/backreference/invalid regex and unknown flag. |
| `precedence.txt` | Broad `@@*` allow, host-level exception, path-specific block, matching exception, important block, simple block and wildcard block. |
| `cosmetic-rules.txt` | Generic, domain, excluded-domain, exception and multi-domain cosmetic selectors. |
| `malformed.html` | HTML error page used as malformed subscription content. |
| `empty.txt` | Header/comments only; no supported rules. |
| `truncated-update.txt` | Dropped most rule lines from a previously large list. |
| `large-update-source.txt` | 24 valid rule lines; source for truncated update tests. |

All fixtures are project-owned demonstration data under CC0-1.0. No third-party filter list is bundled.

## 5. Unit test coverage

### 5.1 Parser — `tests/unit/filter-parser.test.ts` (8 tests)

- Parses comprehensive fixture metadata, source locations, line numbers and raw text.
- Parses anchors, wildcards, third-party/first-party, resource types, aliases (`xhr`, `css`, `frame`), `domain=`/`from=`, excluded domains, negated resource types, `denyallow=`, `match-case`, `important`, safe redirects, `$document` exceptions, regular expressions and cosmetic selectors.
- Keeps every unsupported/invalid line as a diagnostic with exact original text and source list.
- Verifies option ordering normalization and domain normalization.

### 5.2 Normalization — `tests/unit/filter-normalizer.test.ts` (5 tests)

- Equivalent rules with reordered options/domains produce the same canonical key and are deduplicated.
- Domain case normalization, cosmetic deduplication and deterministic sorted output.
- Duplicate and conflict diagnostics retain related source text.
- Broad exception warning is raised for `@@*`.
- Specificity increases with path content, initiator domains, party/type conditions and regex rules.

### 5.3 Compiler and rule matching — `tests/unit/filter-compiler.test.ts` (8 tests)

- Comprehensive fixture compiles to 21 DNR rules with expected actions/conditions: block, allow, allowAllRequests, local redirects, `domainType`, initiator/excluded initiator domains, excluded request domains, resource types, aliases, case sensitivity and regex filter.
- Cosmetic rules produce `cosmetic-not-deployed` diagnostics.
- Stable deterministic IDs across repeated compiles; 500-rule uniqueness; collision probing helper.
- Partitioning into rulesets of 5 and 10 rules.
- Quota exhaustion: max compiled rules, max regex rules and max unsafe redirect rules omit rules with diagnostics.
- Regex validation rejects lookaround, backreferences, syntax errors, non-ASCII and over-2048-byte expressions.
- Structural DNR validation catches duplicate IDs, invalid priority, `||*`, regex lookaround, invalid `allowAllRequests` types, remote redirect paths, both filters set, missing filter and empty resource type arrays.
- Local matcher verifies precedence and matching for third-party, first-party, excluded initiators, types, aliases, regex, redirects, denyallow and document exceptions.

### 5.4 Subscriptions — `tests/unit/filter-subscriptions.test.ts` (8 tests)

- Seeds six bundled lists with source type, category, licence, version, update date and enabled state.
- Imports, disables, removes and rejects duplicate files; bundled removal is rejected.
- Rejects malformed HTML, empty/comment-only, binary, oversized and no-supported-rule imports; counts update failures.
- Downloads URL lists with safe fetch options, stores metadata, ETag and Last-Modified; rejects duplicate URL, non-HTTP URL and URL credentials.
- Conditional refresh: 304 preserves content and updates attempt timestamp; valid update replaces content/metadata.
- Failed refresh from truncation, malformed HTML or network failure marks the list `update-failed`, increments update failures and preserves last-good content.
- Rejects malformed URL additions across HTML, binary, empty, no-rules, HTTP 500, network failure and oversized content.
- Custom rule validation/storage/clearing, category switches, installation failure counter and restart recovery.

### 5.5 Deployment — `tests/unit/filter-deployment.test.ts` (13 tests)

- Fresh apply, unchanged comparison, static/dynamic/session updates and full disable.
- Static capacity failure before state change; capacity accounting with existing enabled rulesets; capacity read failure; unknown or mismatched static rulesets.
- Unsafe redirect quota exhaustion (5,001 rules) fails preflight; duplicate IDs fail validation; browser-unsupported regex fails preflight; regex capability check failure; read failure keeps old state.
- Dynamic apply failure keeps old dynamic rules and old static rulesets; retry succeeds.
- Static enable failure after dynamic update rolls back dynamic rules.
- Old-ruleset disable failure after enabling new rulesets rolls back newly enabled rulesets.
- Verification failure rolls back dynamic rules to the previous working set.
- Session update failure keeps previous state and active rulesets.

### 5.6 Engine orchestration — `tests/unit/filter-engine.test.ts` (10 tests)

- Baseline initialization enables six static rulesets; real statistics: 23 loaded, 23 parsed, 22 compiled, 0 rejected, 0 unsupported, 22 static rules, 0 dynamic rules, `applied` deployment and `RULES_DEPLOYED` diagnostic.
- Category switch disables/re-enables bundled rulesets and recalculates compiled/static counts.
- Custom rules compile valid lines, deduplicate, count rejected/unsupported lines, expose source diagnostics, remove dynamic rules when category is off and clear when empty.
- Invalid custom rules are rejected without replacing installed rules.
- URL list add, refresh failures (network, HTTP 500, truncation) preserve old dynamic rules and count update failures; valid refresh replaces dynamic rules.
- Local file import and malformed import rejection.
- Installation failure increments counter, returns `DEPLOYMENT_FAILED`, preserves installed rules and emits `RULE_INSTALLATION_FAILED`; retry succeeds.
- Verification failure rolls back, increments failure counter and reports `rolled-back`.
- Initial deployment failure is counted; later initialize succeeds without resetting counter.
- Restart recovery of categories, custom rules, imported lists, installed rules and counters.

## 6. Integration tests

### 6.1 Existing background service — `tests/integration/background-service.test.ts` (14 tests)

All existing Stage 1 flows still pass: protection state, per-site pauses/subdomains, allowlist validation, theme/onboarding/reset/diagnostics, tab badges, unsupported pages, content-script ping, worker restart recovery, strict message validation, content sender checks, storage failure handling and onboarding install/update behavior. The harness now includes a real `FilterEngine` over a fake DNR port. The final test now expects engine status network implemented, cosmetic not implemented, real baseline statistics and `declarativeNetRequest: true` capability.

### 6.2 Filter service requests — `tests/integration/filter-service.test.ts` (5 tests)

- Startup initializes baseline static rulesets; GET_STATE exposes 6 active rulesets, 22 static rules, 22 compiled rules, real statistics and `RULES_DEPLOYED`.
- Category toggle works; a simulated browser static ruleset failure returns `DEPLOYMENT_FAILED`, preserves old enabled rules, increments installation failures, sets last deployment status to `failed`, logs `RULE_INSTALLATION_FAILED`, and recovers on retry.
- Custom rules via service: valid + unsupported line stored and compiled to 1 dynamic rule with rejected/unsupported counts; HTML submission rejected with `INVALID_SUBSCRIPTION`; dynamic update failure returns `DEPLOYMENT_FAILED` and preserves old dynamic rule; retry succeeds; clearing removes dynamic rules.
- Import/toggle/remove lists: valid import adds a file subscription and dynamic rule; malformed import rejected; remove deletes dynamic rule; bundled refresh/removal rejected with `INVALID_SUBSCRIPTION`; bundled subscription disable/enable toggles the static ruleset.
- URL list addition via service, duplicate rejection, refresh network failure returns `SUBSCRIPTION_FAILED`, marks the list `update-failed`, increments update failures and keeps the last-good dynamic rule installed.

## 7. Browser tests and observed network-blocking evidence

Command: `bun run test:browser` (runs `bun run build:chrome` first, which runs `bun run build:rules`). Final result: **3 passed (34.8s)**.

### 7.1 Manifest and stage-1/browser flows — `tests/browser/extension.spec.ts` (2 tests)

1. Build output manifest validation:
   - MV3 manifest, name OmniShield, semantic version, popup, service worker, options page, content scripts matches and icons.
   - Permissions now include `declarativeNetRequest`, `storage`, `tabs`; `host_permissions` is empty; `optional_host_permissions` is `http://*/*`, `https://*/*`.
   - Six DNR rule resources exist, are enabled in the manifest and contain valid rule arrays with positive integer IDs.
   - `web_accessible_resources` exposes `redirect/*`; redirect files exist.
   - All required build files exist.
2. Unpacked extension flow:
   - Popup shows first-run prompt, `Network engine active` and unsupported page state.
   - Global toggle persists; settings page allowlist add and light theme work; onboarding completes and prompt disappears; popup reload keeps state.
   - Local HTTP site is detected with protection status; badge `ON`/`OFF` works; per-site pause/resume works; internal page reports unsupported; restart recovers settings, allowlist and paused status.
   - No `pageerror` or `console.error` on popup, settings, onboarding or site pages.

### 7.2 Controlled network-blocking test — `tests/browser/network-blocking.spec.ts` (1 test, passed)

Controlled setup:

- Local Node HTTP server on `127.0.0.1` serves a test HTML page plus static resources.
- A fresh persistent Chromium profile loads the built extension unpacked.
- The popup page sends a real `IMPORT_SUBSCRIPTION_FILE` message to import a project-owned dynamic list with one rule: `/custom/blocked.js$script` in the `custom` category.
- After import, `GET_STATE` reported 6 active static rulesets, 22 static rules, 1 dynamic rule, 23 compiled rules and `lastDeploymentStatus: "applied"`.
- The test page requests:
  - `/ads/banner.js?run=first` (script, static advertising ruleset)
  - `/track/pixel.png?run=first` (image, static tracking ruleset)
  - `/analytics/collect.js?run=first` (script, static analytics ruleset)
  - `fetch('/analytics/beacon?run=first')` (xmlhttprequest, static analytics ruleset)
  - `/custom/blocked.js?run=first` (script, dynamic custom ruleset)
  - `/content/ok.js?run=first` (control script)

Observed results from the passing test assertions:

| Resource | Browser request result | Local server received request? |
| --- | --- | --- |
| `/ads/banner.js?run=first` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/track/pixel.png?run=first` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/analytics/collect.js?run=first` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/analytics/beacon?run=first` | Fetch rejected; request failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/custom/blocked.js?run=first` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/content/ok.js?run=first` (control) | Loaded successfully; `window.__controlLoaded === true` | Yes |
| HTML page `/?run=first` | Loaded | Yes |

The test also asserted the blocked script did not increment the page's `window.__badLoaded` counter (it stayed 0).

Independent category control in the same browser test:

- The popup sent `SET_CATEGORY_ENABLED { category: "tracking", enabled: false }`.
- `GET_STATE` then reported active rulesets `advertising, analytics, annoyances, malvertising, social` (tracking absent).
- A second fresh page `/?run=after` was loaded.

Observed results for the second page:

| Resource | Browser request result | Local server received request? |
| --- | --- | --- |
| `/track/pixel.png?run=after` | Loaded successfully because tracking category was off | Yes |
| `/ads/banner.js?run=after` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/custom/blocked.js?run=after` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/analytics/collect.js?run=after` | Failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/analytics/beacon?run=after` | Fetch rejected; failed with `net::ERR_BLOCKED_BY_CLIENT` | No |
| `/content/ok.js?run=after` (control) | Loaded; `window.__controlLoaded === true` | Yes |

This demonstrates real browser-level blocking by installed rules: static bundled rulesets, a runtime-imported dynamic list, resource-type conditions (`script`, `image`, `xmlhttprequest`), and independent category switching that unblocks one category while other categories remain blocked.

## 8. What was checked and what was not checked

### Checked and observed

- TypeScript strict checks across packages, tests, scripts and extension app.
- Unit tests for parser, normalizer, compiler, rule matching, subscriptions, deployment and engine orchestration.
- Integration tests through the real background service message handler with fake browser adapter and in-memory DNR/storage.
- Real browser build, manifest, extension pages, storage persistence across restart, and real DNR network blocking with request failure codes and local server request logs.
- Category toggle behavior in the real browser (tracking off unblocks tracking pixel; other categories remain blocked).
- Build generation of static rulesets from fixture lists.

### Not checked or not implemented

- Manual testing in the installed branded Google Chrome 150 GUI. Automated tests used Playwright's Chrome for Testing build.
- Firefox, Edge or Safari adapter behavior. No Firefox/Safari build is verified or claimed. Firefox uses a different `declarativeNetRequest` host-access model and also offers `webRequest`; neither is implemented here.
- Cosmetic rule application to pages. Cosmetic rules are parsed/normalized and reported as omitted; no elements are hidden in a browser.
- Scriptlet, snippet, procedural cosmetic, extended CSS and inline style filters. They are rejected with diagnostics.
- Real third-party lists such as EasyList, EasyPrivacy, uBO uAssets or AdGuard lists. No third-party list was bundled, downloaded or executed in the automated tests. URL-list tests use injected fetch stubs; the UI code path that requests optional host permission and fetches a URL was not automated in a real browser because it requires an interactive permission prompt.
- Browser-level behavior of redirect rules, document `allowAllRequests` rules and session rules. These compile/deploy paths are covered by unit/integration tests with the fake DNR port, but they were not exercised against Chrome in the browser test.
- Browser behavior for the regex rules from the comprehensive fixture. Regex compilation, RE2 guard and `isRegexSupported` preflight are unit-tested; the browser blocking fixture uses literal patterns.
- Per-page blocking counters. They remain zero and `implemented: false` by design.
- Large real-world list performance, memory use and import times for lists near the 2 MB or 30,000-rule limits. Quota behavior is unit-tested with synthetic rules.
- Storage quota exhaustion in Chrome for many large subscriptions beyond the in-memory failure tests.

## 9. Reproduction steps

```bash
# From repository root
bun install
bun run build:rules
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:browser
```

`bun run test:browser` runs the Chrome build and both Playwright spec files. The network-blocking test writes temporary browser profiles under the system temp folder and removes them after the test.
