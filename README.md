# OmniShield

Privacy-first browser protection from OmniTrust Africa.

OmniShield is a browser extension. It runs locally, requires no account and keeps its settings in the browser. This repository contains the version 0.6.0 production release candidate: shared Manifest V3 code with separate builds for Chrome, Edge, Brave, Opera, Vivaldi and Firefox, a real filter-list parser, normalizer, declarativeNetRequest compiler, subscription manager, reliable filter update service and network rule deployment, a cosmetic page engine with a safe DOM runtime, narrow YouTube protection and player diagnostics, the complete popup, dashboard, settings and onboarding interface, local diagnostics viewer, a static project website under `site/`, and release validation, packaging and CI workflows. Safari needs a separate port. See the [installation guide](docs/user/installation.md), [release process](docs/release/release-process.md), [store submission checklist](docs/release/store-submission-checklist.md), [privacy policy](docs/privacy-policy.md), [security reporting](docs/security/reporting.md), [user guide](docs/product/user-guide.md), [browser capability matrix](docs/architecture/browser-capability-matrix.md) and [cross-browser report](docs/testing/cross-browser-report.md).

## Current status (honest)

### Implemented and tested

- Manifest V3 extension built with WXT. Separate deterministic builds go to `dist/chrome`, `dist/edge`, `dist/brave`, `dist/opera`, `dist/vivaldi` and `dist/firefox`.
- Runtime capability model in `packages/browser-adapters`: manifest version, DNR APIs, quotas, dynamic/session rules, content scripts, storage, permissions, update behaviour and unsupported features.
- Firefox adapter uses the promise-based `browser.*` WebExtensions API, an MV3 event page and fallbacks for missing rule-match feedback and user-granted site access.
- Real filter pipeline in `packages/filtering`: parser, normalizer, DNR compiler, subscription manager, deployment manager, cosmetic catalog/resolver and engine orchestration.
- Cosmetic page filtering with compile-time selector safety and runtime element guards, dynamic/lazy/SPA/frame handling, batching metrics, per-site cosmetic toggle, temporary exception, per-rule disable/re-enable and applied-rule provenance.
- Narrow YouTube protection in `packages/youtube-protection`: two observed ad-request rules, platform ad-container selectors, creator sponsorship detection that leaves content unchanged, player state/error monitoring and a safe recovery action.
- Bundled project-owned demo filter lists for six categories deploy as build-generated static DNR rulesets. Imported files, URL lists and custom rules deploy as dynamic rules.
- Subscription management: bundled lists, URL lists with optional origin permission, local text-file import, enable/disable, remove, refresh, licence/version/date metadata, malformed/empty/binary/HTML/truncated rejection and last-good preservation.
- Independent category switches: advertising, tracking, analytics, malvertising, annoyances, social and user custom rules. Tracking and malvertising are separate categories.
- Structured parse, normalize, compile and deployment diagnostics that keep source list, line number and original rule text.
- Real engine statistics and live counters in the popup, dashboard and settings pages. No invented numbers.
- Stage 6 control centre: popup with live current-tab and session counters, tracking and YouTube status, quick pause/resume and quick allowlist actions; dashboard with Overview, Protection, Websites, Filter lists, Diagnostics and Settings sections; settings with General, Privacy, Notifications, Updates, Appearance, Import/export and Reset.
- Local diagnostics viewer with search, level/type/category filters, pagination (20 per page), bounded storage (100 events), confirmation before clear, and rule metadata when the browser exposes it.
- Confirmation before destructive actions, search and filtering in long lists, recovery from accidental site blocking, offline export/import of settings and confirmed reset to default configuration.
- Popup requests state without diagnostic events. Filter refresh and compile work runs asynchronously with busy states.
- Background service worker with no critical in-memory state. All important state is read from storage or the browser APIs.
- Popup with global protection state, current website and site state, current-tab and session blocked-request counters with scope, tracking protection status, YouTube status where relevant, quick pause/resume, quick allowlist action and a link to the full dashboard.
- Settings page with General, Privacy, Notifications, Updates, Appearance, Import/export and Reset sections, including the allowlist and first-run setup controls.
- Dashboard with Overview, Protection, Websites, Filter lists, Diagnostics and Settings sections. Includes real blocking activity, category controls, allowlist and per-site rules, subscription metadata, local diagnostics viewer and browser capabilities.
- First-run onboarding page, opened on install, with an onboarding prompt in the popup until setup is complete.
- Per-site exceptions that affect the real protection decision. The popup toggle and the allowlist share one stored list `pausedSites`. Matching covers exact hosts and subdomains.
- Toolbar badge updates: `ON` for protected sites, `OFF` for paused sites, cleared for unsupported pages.
- Validation of every background message. Sender checks and strict protocol guards protect the background worker.
- Stage 9 filter update service: 12 recorded steps (schedule, retrieve, response validation, integrity/format, parse, duplicates/unsupported, compile, capacity, deploy, verify, preserve/restore last-known-good, record result). Scheduled checks every 12 hours with retry backoff 5–240 minutes, 15-second timeout, offline skip, HTTP 304/content/version comparison, manual check, last 50 history and changelog entries, and automatic rollback of previous content and rules on deployment failure. Downloads are HTTPS-only (loopback HTTP for tests), credential-free, 2 MB capped and parsed as data only. No remote JavaScript is executed. Core bundled blocking works when updates are offline or unavailable.
- Stage 9 release tooling: `scripts/lint.ts`, `scripts/release/validate-builds.ts`, `scripts/release/package-release.ts`, `scripts/release/capture-screenshots.ts`, GitHub Actions CI/release/Pages workflows, validated ZIP/XPI packages with checksums and release manifest, static product website under `site/` and store submission assets under `store-assets/`.
- Unit, integration, privacy, security and real-browser tests, including real browser network blocking with request failure and local server evidence.

### Not implemented in this build

- **Live network counters depend on browser feedback.** Current-tab and session blocked-request counters use `declarativeNetRequest.onRuleMatchedDebug` for blocking and redirect rules. In unpacked or developer-mode Chrome, the popup and dashboard show real values with their scope. If the browser does not expose feedback, the UI shows `Unavailable` instead of guessing. Counters reset when the extension worker restarts. Cosmetic counts come from the content script. Threat-feed matches come from the bundled URLhaus snapshot and user-triggered feed updates and are counted separately from advertising and tracking rules.
- **Full Adblock Plus or uBlock Origin syntax compatibility is not claimed.** Unsupported options, scriptlets, snippets, procedural cosmetic filters, extended CSS and inline style filters produce diagnostics and are not installed.
- **Safari is not built or tested.** It needs a separate Safari Web Extension port and Xcode tooling.
- **Firefox limits.** Firefox does not expose DNR rule-match debug feedback. Live network counters show `Unavailable`. Host access for content scripts is user-granted in normal MV3 installs. Dynamic rules have a 5000-rule quota. The Firefox build passed compatibility tests on Playwright Firefox 150.0.2 (Stage 7) and official Firefox 162.0.1 (Stage 11). Signed AMO installation and add-on update flows are not automated.
- **Branded Chrome side-loading.** The installed Google Chrome 150 ignores command-line extension loading. Use developer mode or the store, or test a Chromium build. Edge, Opera and Vivaldi results are listed in the cross-browser report; do not claim a browser that is marked unverified there.
- **YouTube in-stream video ads are not blocked.** They are reported as not handled when detected. Creator sponsorship labels and sponsor segments are not removed. Only two observed ad-request paths and narrow platform ad containers are handled, and YouTube can change them at any time.

These limits are shown in the UI and documented in [filter syntax support](docs/architecture/filter-syntax-support.md).

## Requirements

- Bun 1.4 or newer (this workspace was built and tested with Bun 1.4.2).
- A target browser for loading a build: Chrome/Chromium, Edge, Brave, Opera, Vivaldi or Firefox 140 or newer.
- Playwright Chromium for the automated Chromium browser test.
- geckodriver and a Firefox binary for the automated Firefox WebDriver test (see the cross-browser report).

## Install

```bash
bun install
```

The lockfile is `bun.lock`. Use Bun as the only package manager.

## Build

```bash
# Build every browser target into dist/<browser>/
bun run build:browsers

# Or build the three release targets (Chrome, Edge, Firefox)
bun run build:release

# Or build one target
bun run build:chrome
bun run build:firefox
bun run build:edge
bun run build:brave
bun run build:opera
bun run build:vivaldi

# Validate and package the release targets
bun run validate:builds
bun run release:package

# Or run the release build, validation and packaging together
bun run release:build
```

`scripts/build-browser.ts` first runs `bun run build:rules`. That script parses, normalizes and compiles the bundled project-owned fixture lists into six static ruleset files under `apps/extension/public/dnr/` and generates `packages/filtering/subscriptions/bundled-rulesets.generated.ts`.

Output directories:

```
dist/chrome/
dist/edge/
dist/brave/
dist/opera/
dist/vivaldi/
dist/firefox/
dist/builds.json
```

Validated release packages are written to `releases/`: `omnishield-0.6.0-chrome.zip` (Chrome Web Store), `omnishield-0.6.0-edge.zip` (Microsoft Edge Add-ons) and `omnishield-0.6.0-firefox.zip` plus an identical `.xpi` (Firefox Add-ons). Checksums are in `releases/SHA256SUMS.txt`, metadata in `releases/release-manifest.json` and notes in `releases/RELEASE_NOTES.md`. Only builds that pass `bun run validate:builds` are packaged. No store approval or publication is claimed.

The single-target build also leaves the WXT output in `apps/extension/.output/chrome-mv3` or `.output/firefox-mv3` for existing tests. `dist/builds.json` records the file count and directory SHA-256 for each target. There is no Safari output.

Each build produces a valid Manifest V3 `manifest.json`, the background service worker or event page, the content script, popup, options, dashboard and onboarding pages, icons, static DNR rulesets in `dnr/`, and safe local redirect resources in `redirect/`. The Firefox manifest adds the Gecko add-on ID, minimum version, data collection declaration and `background.scripts`.

## Load unpacked

For Chrome, Chromium, Edge, Brave, Opera and Vivaldi, open the browser's extensions page, enable developer mode and load the matching `dist/<browser>` folder unpacked. For example, load `dist/brave` in Brave and `dist/edge` in Edge.

For Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dist/firefox/manifest.json`. Firefox MV3 asks you to grant site access for content scripts after install.

### Chrome unpacked steps

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** in the top right corner.
3. Click **Load unpacked**.
4. Select this exact directory:

   ```
   /Users/brian/Downloads/OmniShield/dist/chrome
   ```

   On another machine, select the repository's `dist/chrome` folder. Do not select the source folder or `dist`. You can also load `apps/extension/.output/chrome-mv3` after `bun run build:chrome`. Do not select the source folder or `apps/extension`.

5. The OmniShield icon appears in the toolbar. On first install, the onboarding page opens. Open the popup from the toolbar icon.
6. After a new build, click the reload icon for OmniShield on `chrome://extensions`.

If Chrome shows an error, confirm that `dist/chrome/manifest.json` exists and that you selected the `dist/chrome` folder itself.

## Tests and checks

```bash
# Source safety lint (no eval, new Function, innerHTML, dangerous HTML or remote scripts)
bun run lint

# Strict TypeScript checks for packages, tests and the extension app
bun run typecheck

# Dependency vulnerability check
bun run audit

# Unit and integration tests (Vitest)
bun run test

# Build and run real-browser tests (Playwright, unpacked extension)
bun run test:browser

# Cross-browser capability unit tests
bun run test:compat:capabilities

# Real browser tests for a Chromium-derived target build
BROWSER_TARGET=chrome bun run test:compat:chromium
BROWSER_TARGET=brave BROWSER_EXECUTABLE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' bun run test:compat:chromium

# Real Firefox WebDriver test (needs geckodriver and a Firefox binary)
bun run test:compat:firefox

# Build and run the live YouTube compatibility test (needs network access)
bun run test:youtube

# Typecheck, unit tests, integration tests and Chrome build
bun run verify
```

Browser test notes:

- The browser test loads the built extension unpacked into a persistent Chromium profile using Playwright.
- `tests/browser/extension.spec.ts` checks the manifest, popup, onboarding, settings, allowlist, theme, content script readiness, toolbar badge state, unsupported pages and persistence across a browser restart.
- `tests/browser/ui.spec.ts` checks Stage 6 UI behavior: live popup counters and scopes, tracking status, quick pause/resume and allowlist controls, dashboard sections, category controls, allowlist search and recovery, filter-list search/import/confirm-remove, custom rules, diagnostics filters/pagination/clear, settings sections, privacy/notification switches, updates, appearance, settings export/import, confirmed reset and offline use.
- `tests/browser/network-blocking.spec.ts` uses a controlled local HTTP server and checks real blocking by static bundled rulesets and a runtime-imported dynamic list, including `net::ERR_BLOCKED_BY_CLIENT` request failures, local server request logs, a control script that still loads, and category switching that unblocks one category while others remain blocked.
- `tests/browser/cosmetic/cosmetic.spec.ts` uses controlled local pages to check hiding, false-positive guards, custom-rule rejection, per-rule disable, temporary exception, per-site toggle, dynamic/lazy insertion, SPA routes, nested frames and measured DOM work.
- `tests/youtube/live-youtube.spec.ts` runs against live youtube.com: real watch playback, player controls, SPA navigation, core request checks, ad-request blocking and platform ad-container hiding.
- See [cosmetic filtering report](docs/testing/cosmetic-filtering-report.md), [YouTube compatibility matrix](docs/testing/youtube-compatibility-matrix.md), [YouTube regression report](docs/testing/youtube-regression-report.md) and [filter engine test report](docs/testing/filter-engine-test-report.md) for observed results.
- If the Playwright Chromium binary is missing on a new machine, install it with:

  ```bash
  bun x playwright install chromium
  ```

- On this machine the test used Playwright's Chromium 1223 (Chrome for Testing 148.0.7778.96) from the existing Playwright cache. The installed Google Chrome 150 ignores command-line side-loading and was not used for automated testing.
- Cross-browser tests live in `tests/browser-compatibility/`. The Firefox test uses geckodriver with a Playwright Firefox build. Set `GECKODRIVER` and `FIREFOX_BINARY` to override the default paths. Results and limitations are in the [cross-browser report](docs/testing/cross-browser-report.md).

## Project structure

```
apps/extension/
  entrypoints/
    background.ts          Background service worker wiring
    content.ts             Content script (cosmetic runtime, reports, YouTube monitor)
    popup/                 Popup page
    options/               Settings page
    dashboard/             Dashboard and diagnostics page
    onboarding/            First-run onboarding page
  background/service.ts    Browser-independent request handler and state logic
  components/              Shared React components and hooks
  assets/app.css           Theme variables and shared styles
  public/icon/             Extension icons
  public/dnr/              Build-generated static declarativeNetRequest rulesets
  public/redirect/         Safe local redirect resources

packages/
  shared/                  Protocol types, validators, shared state types
  core/                    Protection decisions, URL classification, allowlist rules, settings model
  storage/                 Storage abstraction and persistent settings repository
  diagnostics/             Local capped diagnostic event log
  filtering/               Filter engine: parser, normalizer, compiler, subscriptions, deployment, engine
    cosmetic/              Cosmetic rule safety, compiler, catalog and hostname resolution
    dom-runtime/           Page DOM runtime, MutationObserver batching and element guards
  youtube-protection/      Narrow YouTube rules, page detection, player monitor and counters
  browser-adapters/        Browser API ports and Chromium adapter/client, including DNR port

scripts/
  build-filter-rules.ts    Builds static rulesets and generated bundled metadata

tests/
  unit/                    Core, storage, diagnostics, protocol and filter engine tests
  integration/             Background service and filter request tests with a fake adapter
  browser/                 Real Chromium extension and cosmetic tests with Playwright
  youtube/                 Live YouTube compatibility test with Playwright
  fixtures/filter-lists/   Project-owned CC0 filter-list fixtures
  fixtures/pages/cosmetic/ Controlled cosmetic test pages
  helpers/                 In-memory storage, fake adapter and fake DNR port

docs/
  architecture/overview.md
  architecture/filter-syntax-support.md
  testing/strategy.md
  testing/filter-engine-test-report.md
  testing/cosmetic-filtering-report.md
  architecture/youtube-protection-design.md
  testing/youtube-compatibility-matrix.md
  testing/youtube-regression-report.md
  security/threat-model.md
  project/                 Stage 0 assessment and planning documents
```

## Permissions

The built manifest requests:

| Permission / scope | Purpose |
| --- | --- |
| `storage` | Save settings, allowlist, diagnostic events, filter-list metadata/content and filter counters locally in `chrome.storage.local`. |
| `tabs` | Read the active tab address and title, and react to tab activation and URL changes for the popup state and toolbar badge. |
| `alarms` | Run a 5-minute wake-up that only checks whether the 12-hour filter update schedule or retry backoff is due. No network request is made unless a URL list is due. |
| `declarativeNetRequest` | Deploy, compare, verify and roll back compiled static rulesets and dynamic blocking/exception/redirect rules. |
| `declarativeNetRequestFeedback` | Show real current-tab and session blocked-request counters with rule metadata in unpacked/developer-mode builds. | Reads `onRuleMatchedDebug` events for blocking and redirect rules, keeps separate tracker and malvertising counts, and records rule metadata on local diagnostic events. Allow rules are not counted as blocks. Unknown rules are not counted. Production browsers may not expose debug feedback; the UI shows `Unavailable`. |
| Content script on `http://*/*` and `https://*/*` (`all_frames`) | Apply resolved cosmetic rules and page guards, report hidden elements and DOM metrics, and run read-only YouTube player diagnostics on YouTube top frames. | Hides only matched elements allowed by safety guards, restores them when rules/config change, and reports counts/state to the background worker. No page data leaves the browser. |
| Optional host permissions on `http://*/*` and `https://*/*` | Not granted at install. Requested for one server origin only when the user adds a filter-list URL, so the background worker can download that list. |
| Web accessible resource `redirect/*` | Safe local redirect targets (`noop.js`, `noop.txt`, `noop.html`) used by the supported local redirect filter subset. |

The manifest does not request `webRequest`, `scripting`, `cookies` or any account/identity permission. It requests `host_permissions` for `http://*/*` and `https://*/*` because safe tracking-parameter removal uses a declarativeNetRequest redirect transform, which Chrome allows only with host access. Content scripts already matched the same origins. There is no remote code and no analytics. The extension makes a network request only when a user-added or configured URL list is due for a scheduled check or manual refresh, when the threat feed is updated, or when the browser evaluates a configured DNR rule. No browsing data is sent. Filter-list and threat-feed text is parsed as data and never executed. See [privacy policy](docs/privacy-policy.md).

## Privacy

- All settings and diagnostics stay on the device in `chrome.storage.local`.
- No account is required.
- No browsing history is sold, shared, uploaded or sent to OmniTrust.
- No telemetry or remote logging exists.
- The extension makes network requests only to a filter-list or configured threat-feed URL that is user-added or scheduled for update, with credentials omitted, HTTPS required (loopback HTTP for tests), 15-second timeout and 2 MB cap. No browsing data is sent with those requests.
- Bundled fixture lists are project-owned CC0-1.0 demonstration rules. Users must respect the licence of any third-party list they import.
- Full policy: [docs/privacy-policy.md](docs/privacy-policy.md).

## Development

```bash
bun run dev
```

This starts the WXT development command. The production build and load-unpacked path above are the verified path for this stage.

## Documentation

- [User guide](docs/product/user-guide.md)
- [Architecture](docs/architecture/overview.md)
- [Filter syntax support](docs/architecture/filter-syntax-support.md)
- [Testing strategy](docs/testing/strategy.md)
- [Filter engine test report](docs/testing/filter-engine-test-report.md)
- [Cosmetic filtering report](docs/testing/cosmetic-filtering-report.md)
- [YouTube protection design](docs/architecture/youtube-protection-design.md)
- [YouTube compatibility matrix](docs/testing/youtube-compatibility-matrix.md)
- [YouTube regression report](docs/testing/youtube-regression-report.md)
- [Installation guide](docs/user/installation.md)
- [Release process](docs/release/release-process.md)
- [Store submission checklist](docs/release/store-submission-checklist.md)
- [Privacy policy](docs/privacy-policy.md)
- [Security reporting](docs/security/reporting.md)
- [Security and threat model](docs/security/threat-model.md)
- [Internal security audit](docs/security/security-audit.md)
- [Remediation report](docs/security/remediation-report.md)
- [Benchmark methodology](docs/testing/benchmark-methodology.md)
- [Benchmark results](docs/testing/benchmark-results.md)
- [Performance report](docs/testing/performance-report.md)
- [False-positive report](docs/testing/false-positive-report.md)
- [Repository assessment](docs/project/repository-assessment.md)
- [Product requirements](docs/project/product-requirements.md)
- [Engineering risks](docs/project/engineering-risks.md)
- [Implementation roadmap](docs/project/implementation-roadmap.md)

## Release status

Version 0.6.0 is a production release candidate for controlled beta distribution. The public website is published with GitHub Pages at https://ocxyvii.github.io/omnishield/. Store submission status is **Prepared — not submitted**; no store approval or publication is claimed. Remaining follow-ups include Opera/Vivaldi runtime verification, branded Edge and Firefox website-suite runs, signed Firefox add-on installation and update testing, headed picture-in-picture, a Safari Web Extension port, broader YouTube surfaces and in-stream ad handling, and an independent external security audit.

Useful entry points: [website](site/index.html), [installation guide](docs/user/installation.md), [release process](docs/release/release-process.md), [store submission checklist](docs/release/store-submission-checklist.md), [privacy policy](docs/privacy-policy.md), [security reporting](docs/security/reporting.md).
