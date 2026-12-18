# Browser Capability Matrix

Status: Stage 7 cross-browser adapters and builds
Date: 2026-12-17
Extension version: 0.4.0

## 1. What stays shared, and what moves into adapters

The parser, normalizer, DNR compiler, subscription manager, privacy rules, cosmetic resolver, settings model, diagnostics log and React UI stay shared. Browser-specific work lives in `packages/browser-adapters/`.

| Area | Shared code | Browser-specific code |
| --- | --- | --- |
| Filter parsing and rule shape | `packages/filtering` | None. All targets use the same compiled rules. |
| DNR deployment | `packages/filtering/deployment/manager.ts` | `DnrPort` in `chrome-adapter.ts` and `firefox-adapter.ts`. |
| Storage | `SettingsRepository`, `DiagnosticLog` | Storage port in each adapter. |
| Messages and client | Shared protocol and validation | `chrome-adapter.ts` callbacks, `firefox-adapter.ts` promises, `extension-api.ts` helpers. |
| Content script and UI | Shared bundles | Startup API choice and manifest entry. |
| Capability report | `BrowserCapabilities` type | `capabilities.ts` profiles and runtime probes. |

`createBrowserAdapter()` chooses the adapter from the build target. Runtime detection is the fallback for development builds. `scripts/build-browser.ts` bakes the target into each build.

## 2. Runtime capability model

`packages/browser-adapters/src/capabilities.ts` defines `BROWSER_PROFILES` for Chrome, Edge, Brave, Opera, Vivaldi and Firefox. `detectBrowserCapabilities()` merges a runtime probe with the matching profile.

The model reports:

- Browser target, display name and engine (`chromium` or `gecko`).
- Manifest version.
- Storage API and storage behaviour.
- Tabs API and toolbar badge API.
- `declarativeNetRequest` availability.
- Network filtering details: static rulesets, dynamic rules, session rules, regex rules, redirect transforms and rule-match debug feedback.
- Rule quotas: static, dynamic, session, regex and enabled static rulesets.
- Content-script details, including the host-access note.
- Permission details, including `permissions.request` availability.
- Update behaviour for bundled data, URL filter lists and threat feeds.
- A list of unsupported or limited features and plain-language notes.

Runtime probes win over profile fallbacks. A DNR method is reported true only when the probe finds the method. A missing API is reported false and adds an unsupported-feature message. The profile never turns a missing API into an available feature.

## 3. Capability matrix by target

The table shows profile fallbacks. Runtime probes can override the quota values. Observed runtime values are in section 4.

| Capability | Chrome | Edge | Brave | Opera | Vivaldi | Firefox |
| --- | --- | --- | --- | --- | --- | --- |
| Engine | Chromium | Chromium | Chromium | Chromium | Chromium | Gecko |
| Manifest version | 3 | 3 | 3 | 3 | 3 | 3 |
| Background model | Service worker | Service worker | Service worker | Service worker | Service worker | Event page (`background.scripts`) |
| Static DNR rulesets | Yes | Yes | Yes | Yes | Yes | Yes |
| Dynamic DNR rules | Yes | Yes | Yes | Yes | Yes | Yes |
| Session DNR rules | Yes | Yes | Yes | Yes | Yes | Yes |
| Regex DNR rules | Yes | Yes | Yes | Yes | Yes | Yes |
| Redirect transforms (parameter removal) | Yes | Yes | Yes | Yes | Yes | Yes |
| Rule-match debug feedback | Yes | Yes | Yes | Yes | Yes | No. UI shows Unavailable. |
| Max static rules fallback | 30000 | 30000 | 30000 | 30000 | 30000 | 30000 |
| Max dynamic rules fallback | 30000 | 30000 | 30000 | 30000 | 30000 | 5000 |
| Max session rules fallback | 5000 | 5000 | 5000 | 5000 | 5000 | 5000 |
| Max regex rules fallback | 1000 | 1000 | 1000 | 1000 | 1000 | 1000 |
| Max enabled static rulesets fallback | 50 | 50 | 50 | 50 | 50 | 50 |
| Storage | `chrome.storage.local`, async | Same | Same in Brave profile | Same in Opera profile | Same in Vivaldi profile | `browser.storage.local`, promise-based, profile storage |
| Content scripts | All frames, `document_idle`, host access granted at install | Same | Same | Same | Same | All frames, `document_idle`, site access is user-granted in MV3 |
| Host permissions | `http://*/*`, `https://*/*` plus optional host permissions | Same | Same | Same | Same | Declared host access is user-granted; build requests http and https |
| `permissions.request` | Yes | Yes | Yes | Yes | Yes | Yes |
| Static bundle updates | Chrome Web Store or manual | Edge Add-ons or manual | Manual or future store listing | Opera add-ons store or manual | Manual (no dedicated store) | AMO or signed self-distributed update manifest |
| Filter-list and threat-feed updates | User-triggered, last good kept | Same | Same | Same | Same | Same |
| Safari | Not built | Not built | Not built | Not built | Not built | Not built |

## 4. Observed runtime capability values

These values come from the real browser test runs. The test prints the full capability snapshot as evidence.

| Browser and exact version | Manifest | Static / dynamic / session / regex quotas | Enabled rulesets quota | Debug feedback | Unsupported features reported |
| --- | --- | --- | --- | --- | --- |
| Playwright Chromium 148.0.7778.96 (Chrome build) | 3 | 30000 / 30000 / 5000 / 1000 | 50 | Available | None |
| Brave 150.1.92.144 (Chromium 150.0.7871.186, Brave build) | 3 | 30000 / 30000 / 5000 / 1000 | 50 | Available | None |
| Mozilla Firefox 150.0.2 (Playwright Firefox build, Gecko) | 3 | 30000 / 5000 / 5000 / 1000 | 20 | Not available | Rule-match debug feedback is not available. Live network counters show Unavailable, not zero. |

The installed Google Chrome 150.0.7871.125 ignores command-line extension side-loading. It is not used for automated loading. Use a store, policy or developer-mode install to test that branded build by hand.

## 5. Firefox differences and fallbacks

The Firefox build uses supported WebExtensions APIs. It keeps the shared rules, parser, settings and UI.

| Difference | Effect | Fallback or handling |
| --- | --- | --- |
| Promise-based `browser.*` API | Chrome callbacks do not exist for Firefox calls. | `firefox-adapter.ts` uses promise calls. `extension-api.ts` chooses `browser` promises or `chrome` callbacks for background, content scripts and UI. |
| MV3 event page, not a service worker | No persistent worker and no service-worker-only APIs. | Manifest uses `background.scripts`. All important state reloads from storage. The background wakes on messages. |
| DNR read APIs return explicit `null` fields | Raw rule comparison fails even when rules are equal. | Deployment comparison strips null and undefined fields recursively. This lets Firefox verify session and dynamic rules correctly. |
| No rule-match debug feedback | `onRuleMatchedDebug` is not available. | The Firefox adapter exposes a no-op listener. The capability probe reports `dnrFeedback: false`. The popup and dashboard show `Unavailable`, not zero. The dashboard lists the limitation. |
| Different quotas | Dynamic rules have a lower limit: 5000, not 30000. Enabled static rulesets: 20, not 50. | Runtime quota probe feeds the deployment preflight checks. The capability UI shows the observed values. |
| User-granted site access in MV3 | Content scripts and host permissions need a user grant in normal Firefox MV3 installs. | Manifest declares http and https access. The UI and capability report show the host-access note. The temporary test add-on overrides the grant so the automated test can run. |
| No live network match events | Network block counters and request-blocked diagnostics cannot come from DNR feedback. | Counters show `Unavailable`. Parameter removal, cosmetic reports, rule deployment, list changes and site controls still record real diagnostics. |
| Background lifecycle | Event page starts when a message arrives. | Startup initializes the engine and verifies deployment. The Firefox test leaves the extension page and returns; the event page answers with restored state. A temporary add-on is removed when the browser closes, so full profile restart persistence is not automated. |

## 6. Build outputs and manifest differences

`scripts/build-browser.ts` builds each target separately with WXT:

```text
dist/chrome/
dist/edge/
dist/brave/
dist/opera/
dist/vivaldi/
dist/firefox/
dist/builds.json
```

- The five Chromium builds use the same MV3 code with `OMNISHIELD_TARGET` baked in. Manifest files use `background.service_worker`.
- The Firefox build uses `wxt build -b firefox --mv3`. Its manifest adds `browser_specific_settings.gecko.id = omnishield@omnitrust.africa`, `strict_min_version = 140.0`, `data_collection_permissions = { required: ["none"] }`, and `background.scripts = ["background.js"]`.
- Each build writes 32 files. `dist/builds.json` records the file count and directory SHA-256.
- A second build of the same target produces the same hash. The repository keeps no Safari output. Safari needs a separate port with a Safari Web Extension wrapper and Xcode tooling.

## 7. Unsupported feature disclosure

The background reports capabilities through `GET_STATE`. The dashboard shows:

- Browser display name and engine.
- Manifest version and API availability.
- DNR features and observed quotas.
- Content-script host-access note.
- Storage and update behaviour.
- An "Unsupported or limited in this browser" list when the runtime reports a gap.
- A Safari note: "Safari is not built or tested in Stage 7. It needs a separate port."

Firefox shows the rule-match feedback limitation. Chromium builds show "All Stage 7 features are available in this browser build" when the probe finds no gap.

See [cross-browser test report](../testing/cross-browser-report.md) for exact test results, evidence and known limits.
