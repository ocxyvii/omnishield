# Cross-Browser Test Report

> **Current runtime status for 0.6.0:** The Stage 7 matrix below is historical evidence for version 0.4.0. Current runtime evidence is in [stage-11-browser-runtime-report.md](stage-11-browser-runtime-report.md) (official Firefox 162.0.1 and official Edge 150.0.4078.105 passed compatibility smoke, including the 0.6.0 re-run on 2026-12-20), [website-compatibility-matrix.md](website-compatibility-matrix.md) (Stage 12, Chromium 148) and the Stage 15 package validation report. Opera and Vivaldi remain runtime-unverified. Chrome/Chromium 148.0.7778.96 and Brave 150.1.92.144 passed full compatibility tests. Version 0.6.0 package hashes are in `releases/SHA256SUMS.txt`.

Date: 2026-12-17
OS: macOS 12.7.6 (x86_64), build 21H1320
Extension version: 0.4.0 (Stage 7 historical matrix)
Build command: `bun run build:browsers`

## 1. Result summary

| Browser target | Build output | Exact browser under test | Runtime test result |
| --- | --- | --- | --- |
| Chrome | `dist/chrome/` | Playwright Chromium 148.0.7778.96 (Chrome for Testing). Installed Google Chrome 150.0.7871.125 was not loaded automatically because it rejects command-line extension side-loading. | Passed full compatibility test. |
| Edge | `dist/edge/` | None. Edge is not installed on this machine. Portable package download was not completed. | Not run. Unverified in a real Edge browser. |
| Brave | `dist/brave/` | Brave 150.1.92.144 (Info.plist), Chromium 150.0.7871.186. Installed app at `/Applications/Brave Browser.app`. | Passed full compatibility test. |
| Opera | `dist/opera/` | None. Opera is not installed on this machine. Portable DMG download was not completed. | Not run. Unverified in a real Opera browser. |
| Vivaldi | `dist/vivaldi/` | None. Vivaldi is not installed on this machine. Portable DMG reached 232,856,182 of 249,335,816 bytes, then the server throttled to about 4 KB/s and the transfer timed out. | Not run. Unverified in a real Vivaldi browser. |
| Firefox | `dist/firefox/` | Playwright Firefox build 150.0.2 (Gecko), loaded as a temporary MV3 add-on with geckodriver 0.37.1. | Passed full compatibility test. |

Do not claim Edge, Opera or Vivaldi runtime support until their compatibility test passes in those browsers. Their builds, manifests, deterministic hashes and capability profiles are verified.

## 2. Browser test matrix

Each row records browser, exact version, OS, extension version, feature, test case, result, evidence and known limitation.

| Browser | Exact version | OS | Ext. version | Feature | Test case | Result | Evidence | Known limitation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Installation and manifest | Load `dist/chrome` unpacked; read manifest and start worker | Pass | `tests/browser-compatibility/chromium.spec.ts`; worker URL; `manifest_version: 3`; 6 static rulesets enabled | Branded Google Chrome 150 ignores `--load-extension`. Test uses Chromium/Chrome for Testing. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Capability detection | Read `GET_STATE` capabilities and print runtime snapshot | Pass | `browser: chrome`, `engine: chromium`, quotas 30000/30000/5000/1000, 50 enabled rulesets, debug feedback true, no unsupported features | None observed. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Network filtering | Static `/ads/banner.js` and `/track/pixel.png`; dynamic custom `/custom/blocked.js$script`; URL list add; failed refresh retains old rules; successful refresh swaps `/url-blocked.js` to `/url-updated.js`; tracking category off/on | Pass | Local HTTP server log shows blocked paths never arrive; control script arrives; `dynamicRuleCount` 0→1→0; `updateFailures` 1; subscription status `update-failed` then `ok` | Uses local test server and test fixture lists, not a public filter list. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Cosmetic filtering | Hide `.ad-banner`; keep `.content` visible | Pass | Computed style or `data-omni-cosmetic-hidden="true"`; control content visible | Static controlled page. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Site exceptions | Cosmetic site pause and resume; temporary cosmetic exception and clear; allowlist pause and resume | Pass | Banner becomes visible on pause/exception/allowlist and hides again after resume; state `activeSite.status: paused-site`; `pausedSites` stored | Allowlist pauses protection decisions and cosmetic filtering. Static DNR rules are not removed by allowlist. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Privacy | Tracker and fingerprint request block; safe parameter removal; per-site parameter exception; parameter removal off/on; malicious-domain block off/on | Pass | `site.localhost` mapped to local server; parameter URL becomes `?item=42&size=M` with `#reviews`; exception keeps `utm_source`; malicious pixel blocked and then loaded when control is off | Local DNS mapping and bundled snapshots. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Storage and restart | Set theme dark and allowlist `persist.example`; close and relaunch the persistent profile; read state | Pass | `chrome.storage.local` has `theme: dark` and `pausedSites: [persist.example]`; state survives full browser restart; deployment `applied` or `unchanged` | None observed. |
| Chrome (Playwright Chromium, Chrome build) | 148.0.7778.96 | macOS 12.7.6 x86_64 | 0.4.0 | Diagnostics and UI | Read diagnostic event codes; open dashboard; check capability report | Pass | Events include `SUBSCRIPTION_ADDED`, `SUBSCRIPTION_UPDATED`, `SUBSCRIPTION_REMOVED`, `COSMETIC_SITE_CHANGED`, `RULES_DEPLOYED`, `REQUEST_BLOCKED`, `TRACKING_PARAMETERS_REMOVED`, `MALICIOUS_REQUEST_BLOCKED`; dashboard shows `Google Chrome`, quotas, Safari note | None observed. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Installation and manifest | Load `dist/brave` unpacked in installed Brave via Playwright `executablePath` | Pass | Worker starts with Brave extension URL; manifest version 3 | Headless mode used. Brave-branded UI was not used. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Capability detection | Read `GET_STATE` capabilities | Pass | `browser: brave`, `engine: chromium`, quotas 30000/30000/5000/1000, 50 enabled rulesets, debug feedback true, no unsupported features, Shields note present | Brave Shields were not changed or tested. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Network filtering | Same full list as Chrome: static, dynamic custom, URL list add/fail/refresh, category toggle | Pass | Same Chromium compatibility test passed in 1.5 minutes; local server evidence | Local test server only. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Cosmetic filtering | Hide `.ad-banner`; keep `.content` | Pass | Same test passed | Static controlled page. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Site exceptions | Cosmetic site pause, temporary exception, allowlist pause/resume | Pass | Same test passed; state changes observed | Same allowlist network-rule limitation as Chrome. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Privacy | Tracker, fingerprint, parameter removal, exception, malicious-domain controls | Pass | Same test passed | Local DNS mapping and bundled snapshots. |
| Brave (Brave build) | 150.1.92.144 (Chromium 150.0.7871.186) | macOS 12.7.6 x86_64 | 0.4.0 | Storage, restart, diagnostics, UI | Theme and allowlist persist across full Brave restart; diagnostics; dashboard capability UI | Pass | Same test passed in 1.5 minutes; full restart and state checks | None observed. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Installation | Install `dist/firefox` as temporary add-on with geckodriver; open popup and dashboard | Pass | Add-on ID `omnishield@omnitrust.africa`; UUID assigned; popup text shows `Network engine active`; dashboard renders | Temporary add-on, not signed AMO install. Playwright Firefox build, not stock release Firefox. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Capability detection | Read `GET_STATE` capabilities | Pass | `browser: firefox`, `engine: gecko`, quotas 30000/5000/5000/1000, 20 enabled rulesets, `dnrFeedback: false`, unsupported feature note present | Firefox has no rule-match debug feedback. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Network filtering | Static `/ads/banner.js` and `/track/pixel.png`; dynamic custom `/custom/blocked.js$script`; URL list add, failed refresh retains old rule, successful refresh replaces rule; tracking category off/on | Pass | Local server log; control script loads; `lastDeploymentStatus: applied`; session rules verified after null-field normalization | Firefox DNR returns explicit null fields; comparison normalizes them. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Cosmetic filtering | Hide `.ad-banner`; keep `.content` visible | Pass | Computed style and `data-omni-cosmetic-hidden`; control content visible | Static page tested. Dynamic/lazy/SPA/frame cases are covered in Chromium tests and shared code. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Site exceptions | Cosmetic site pause/resume; temporary exception/clear; allowlist pause/resume; parameter site exception | Pass | Banner visible when paused or excepted, hidden after resume/clear; state `cosmeticDisabledSites`, `temporaryCosmeticExceptions`, `pausedSites`, `parameterExceptionSites` verified | Allowlist state and cosmetic effect verified; popup tab was active during state reads, so `activeSite` is the extension page in WebDriver checks. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Privacy | Safe parameter removal and parameter exception/off/on | Pass | URL becomes `?item=42&size=M` with `#reviews`; server sees cleaned query; exception and off keep `utm_source` | Third-party tracker and threat-feed domain request blocking were not separately exercised in Firefox; parameter redirect proves session rule execution. Session rule deployment reports 61 rules including 42 tracker, 3 fingerprinting, 1 parameter and 15 malicious-domain rules. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Storage | Set theme dark; read `browser.storage.local`; reload extension page and read state | Pass | Stored `omnishield.settings.theme: dark`; state and `data-theme` remain dark after reload | Full browser restart persistence is not automated because a temporary add-on is removed on browser close. Standard `storage.local` persistence is used and documented. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Background lifecycle | Leave popup, navigate another tab, reopen popup and request state | Pass | Popup reloads; event page answers; static rule count 24; theme restored | Event page wake within one session verified. Event page suspension under idle timeout and full browser restart are not automated. |
| Firefox (Playwright Firefox build, Firefox build) | 150.0.2 | macOS 12.7.6 x86_64 | 0.4.0 | Diagnostics | Read event codes; verify feedback-unavailable fields; dashboard capability notes | Pass | Events include `SUBSCRIPTION_ADDED`, `SUBSCRIPTION_UPDATED`, `SUBSCRIPTION_REMOVED`, `COSMETIC_SITE_CHANGED`, `TEMPORARY_COSMETIC_EXCEPTION`, `RULES_DEPLOYED`, `SITE_PROTECTION_CHANGED`, `THEME_CHANGED`; `feedbackAvailable: false`; network counters `null`; dashboard shows `Not available`, Firefox note and unsupported feature text | Rule-match based `REQUEST_BLOCKED` and `TRACKING_PARAMETERS_REMOVED` diagnostics are unavailable in Firefox. |
| Edge build | No browser binary installed | macOS 12.7.6 x86_64 | 0.4.0 | Build, manifest and capability profile | `bun run build:edge`; build script manifest/rule checks; capability unit tests | Build pass. Runtime not run. | `dist/edge/` 32 files, SHA-256 `a0457e2be6dfa190…`; same hash on second build; 7 capability tests pass | Real Edge load and feature test not run. Portable `.pkg` download was incomplete. |
| Opera build | No browser binary installed | macOS 12.7.6 x86_64 | 0.4.0 | Build, manifest and capability profile | `bun run build:opera`; build script manifest/rule checks; capability unit tests | Build pass. Runtime not run. | `dist/opera/` 32 files, SHA-256 `1d8166ad62aafb87…`; same hash on second build; 7 capability tests pass | Real Opera load and feature test not run. Portable DMG download was incomplete. |
| Vivaldi build | No browser binary installed | macOS 12.7.6 x86_64 | 0.4.0 | Build, manifest and capability profile | `bun run build:vivaldi`; build script manifest/rule checks; capability unit tests | Build pass. Runtime not run. | `dist/vivaldi/` 32 files, SHA-256 `bb4553546f0f7a0a…`; same hash on second build; 7 capability tests pass | Real Vivaldi load and feature test not run. Portable DMG download stalled before completion. |

## 3. Deterministic builds

`scripts/build-browser.ts` built all six targets twice. Each target produced 32 files. Directory SHA-256 values matched between the two runs:

| Target | Files | SHA-256 prefix | Second run |
| --- | --- | --- | --- |
| chrome | 32 | `1b1d5f3c65934092` | Same |
| edge | 32 | `a0457e2be6dfa190` | Same |
| brave | 32 | `dfdacb82e2ca43f0` | Same |
| opera | 32 | `1d8166ad62aafb87` | Same |
| vivaldi | 32 | `bb4553546f0f7a0a` | Same |
| firefox | 32 | `f06a5560b68f5402` | Same |

Full hashes are in `dist/builds.json`. The Firefox manifest has `browser_specific_settings.gecko.id`, `strict_min_version: 140.0`, `data_collection_permissions: { required: ["none"] }` and `background.scripts: ["background.js"]`. Chromium manifests use `background.service_worker`. No Safari output exists.

## 4. Commands and observed results

```text
bun run test:compat:capabilities
  7 passed (7)

BROWSER_TARGET=chrome bun run test:compat:chromium
  1 passed (1.3m)

BROWSER_TARGET=brave BROWSER_EXECUTABLE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' bun run test:compat:chromium
  1 passed (1.5m)

bun run test:compat:firefox
  1 passed (46.3s)

bun run verify
  Passed (typecheck, 105 unit tests, 22 integration tests, privacy, security, Chrome build)

bun run test:browser
  8 passed (2.0m)

bun run build:browsers (twice)
  All six targets matched their previous SHA-256

bun run test:youtube
  Two live runs failed at different external YouTube page assertions (`urlMatches: false` in one run;
  page title visibility false in the other). This test is not part of Stage 7. See section 5.
```

The capability snapshot printed by each runtime test is the evidence for section 4 of the [capability matrix](../architecture/browser-capability-matrix.md).

## 5. Failures, test adjustments and known limits

- **Existing privacy browser test was time-dependent.** It required threat-feed status `bundled`. The bundled snapshot has a fixed date of `2026-12-16T00:09:33.000Z` and a 24-hour freshness window. At test time the engine correctly reported `stale`. The test now accepts `bundled` or `stale` and still checks the CC0-1.0 licence and active domain count.
- **One cosmetic browser test failed in a full-suite run and passed on rerun.** The rerun passed both cosmetic tests in 33.9 s. No code change was made for it.
- **Branded Google Chrome side-loading.** Installed Google Chrome 150.0.7871.125 does not load extensions from `--load-extension`. The Chrome build was tested with Playwright Chromium 148.0.7778.96. Manual developer-mode or store installation is required for the branded browser.
- **Firefox uses a temporary add-on and a Playwright Firefox build.** The add-on loads through `moz/addon/install` with `temporary: true`. When Firefox closes, the add-on is removed. Storage persistence across a full Firefox restart, signed `.xpi` installation, AMO review and add-on update flow were not tested. `strict_min_version` is 140.0.
- **Firefox host access.** MV3 host access is user-granted. The test profile grants origins through `extension-preferences.json`, as a temporary test add-on override. The normal install prompt and site-access toggle were not automated. The UI and capability report disclose this requirement.
- **Firefox rule-match feedback.** Firefox does not expose `declarativeNetRequest.onRuleMatchedDebug`. Network counters show `Unavailable`. `REQUEST_BLOCKED` and `TRACKING_PARAMETERS_REMOVED` live diagnostics are not produced. Deployment, list, cosmetic, exception, theme and site events are verified.
- **Firefox feature coverage.** Static and dynamic network rules, URL subscription refresh and failure retention, parameter redirect, cosmetic hiding, cosmetic and parameter site exceptions, storage, event page wake and dashboard capability disclosure were exercised. Third-party tracker/threat-feed request blocking and dynamic cosmetic cases were not separately run in Firefox; shared code and compiled session counts were verified.
- **Edge, Opera and Vivaldi runtime tests did not run.** No binary was installed. Portable downloads were attempted in `/tmp` and did not finish: Edge package was stopped to free bandwidth, Opera DMG was incomplete, and Vivaldi DMG stalled at 232,856,182 of 249,335,816 bytes. Their builds are deterministic and manifest-checked, and their capability profiles pass unit tests. They must be loaded and tested in each real browser before claiming runtime support.
- **Live YouTube test.** `bun run test:youtube` failed in two runs this session at different live-site assertions: one run timed out because `youtube.page.url` did not report the new `v=` value, and the other timed out because the player page title was not visible. Player state was playing with zero errors in the first run. This is an external live-site test and not a Stage 7 deliverable. Recheck the YouTube regression before release.
- **Safari.** No Safari build or test exists. Safari needs a separate Web Extension port with Xcode tooling. The UI and docs say so.

## 6. How to rerun

```bash
bun run build:browsers
bun run test:compat:capabilities
BROWSER_TARGET=chrome bun run test:compat:chromium
BROWSER_TARGET=brave BROWSER_EXECUTABLE='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' bun run test:compat:chromium
GECKODRIVER=/path/to/geckodriver FIREFOX_BINARY=/path/to/firefox bun run test:compat:firefox
```

To test an installed Edge, Opera or Vivaldi build:

```bash
BROWSER_TARGET=edge BROWSER_EXECUTABLE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' bun run test:compat:chromium
BROWSER_TARGET=opera BROWSER_EXECUTABLE='/Applications/Opera.app/Contents/MacOS/Opera' bun run test:compat:chromium
BROWSER_TARGET=vivaldi BROWSER_EXECUTABLE='/Applications/Vivaldi.app/Contents/MacOS/Vivaldi' bun run test:compat:chromium
```

If the executable is missing, the Chromium compatibility test skips with a clear message. A skipped test is not proof of support. Record the browser version, evidence and limits here after a real run.
