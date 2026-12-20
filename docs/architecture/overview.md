# OmniShield Architecture

Status: Stage 7 cross-browser adapters and builds (earlier sections remain as historical context unless updated)
Date: 2026-12-17

## 1. WXT evaluation and decision

WXT was evaluated against the Stage 1 requirements before scaffolding.

| Requirement | WXT 0.21.5 result |
| --- | --- |
| Bun support | Yes. WXT declares Bun >= 1.2.0. The workspace uses Bun 1.4.2 and resolves dependencies from `bun.lock`. |
| TypeScript and Vite | Yes. WXT supports TypeScript >= 5.4 and Vite 6, 7 and 8. This repository uses TypeScript 5.9.3 and Vite 8.4.3. |
| React | Yes, through the official `@wxt-dev/module-react` module. |
| Manifest V3 | Yes. `wxt build -b chrome` generates Manifest V3 output in `.output/chrome-mv3`. |
| Multi-browser path | Yes. `scripts/build-browser.ts` builds Chrome, Edge, Brave, Opera, Vivaldi and Firefox into separate `dist/<browser>/` outputs. |
| Pages and entrypoints | Yes. Popup, options, unlisted pages, background and content scripts each have a clear entrypoint convention. |
| One build system | Yes. WXT is the only build framework. Tailwind is a Vite plugin inside WXT, not a second build system. |

Decision: use WXT as the extension build framework. No second bundler or build system is introduced.

Current toolchain:

- Package manager and runtime: Bun 1.4.2 with committed `bun.lock`.
- Language: TypeScript 5.9.3 with `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters` and `verbatimModuleSyntax`.
- Extension framework: WXT 0.21.5 with `@wxt-dev/module-react` 1.2.2.
- UI: React 19.3.1.
- Styling: Tailwind CSS 4.3.5 through `@tailwindcss/vite`, plus shared CSS variables and component classes in `apps/extension/assets/app.css`.
- Unit and integration tests: Vitest 5.1.2.
- Browser tests: Playwright 1.60.0 (`@playwright/test`).
- Browser APIs: `@types/chrome` 0.3.10.

## 2. Repository layout

```
apps/extension/
  entrypoints/
    background.ts
    content.ts
    popup/
    options/
    dashboard/
    onboarding/
  background/
    service.ts
  components/
  assets/
  public/icon/
  wxt.config.ts

packages/
  shared/
  core/
  storage/
  diagnostics/
  filtering/
    cosmetic/
    dom-runtime/
  youtube-protection/
  browser-adapters/

tests/
  unit/
  integration/
  browser/
  youtube/
  helpers/
  fixtures/
```

## 3. Dependency direction

```
apps/extension UI (popup, options, dashboard, onboarding)
        │
        │ ExtensionClient (typed request/response)
        ▼
apps/extension/entrypoints/background.ts
        │
        ▼
apps/extension/background/service.ts
        │
        ├── packages/core           protection decisions, URL rules, settings model
        ├── packages/storage        SettingsRepository, StorageArea port
        ├── packages/diagnostics    DiagnosticLog
        ├── packages/filtering      truthful engine status and zero activity
        └── packages/shared         protocol types, validators, shared state types

apps/extension/entrypoints/background.ts
        │
        ▼
packages/browser-adapters
        │
        ▼
chrome.* APIs (storage, tabs, action, runtime, windows)
```

Rules:

- `core`, `storage`, `diagnostics`, `filtering` and `shared` do not call `chrome.*` APIs.
- `browser-adapters` is the only package that touches `chrome.*`.
- UI pages do not use browser extension APIs directly for state. They use `createChromeClient()` from `browser-adapters`.
- The background service receives a `BrowserAdapter` object. Tests inject `FakeBrowserAdapter` and `MemoryStorageArea`.
- This boundary is what makes a future Firefox adapter a separate adapter package, not a rewrite of the core.

## 4. Package responsibilities

### packages/shared

- Shared state types: `SettingsSnapshot`, `SiteState`, `DashboardState`, `EngineStatus`, `BlockingActivity`, `DiagnosticEvent`, `BrowserCapabilities`.
- Request union: `ClientRequest`.
- Response union: `BackgroundResponse`.
- Content script protocol types: `CONTENT_SCRIPT_READY`, `CONTENT_SCRIPT_PING`, `ContentScriptPong`.
- Runtime guards for every message shape: exact key checks, type checks, hostname length checks and response checks.
- Protocol version constants.

### packages/core

- `classifyUrl`: classifies http and https pages as supported. Rejects browser-internal schemes, extension pages, non-web schemes, invalid URLs and restricted Chrome Web Store hosts.
- `normalizeHostname`: validates and normalizes user-entered websites. Allows URLs with a path or port and extracts the hostname. Rejects credentials, invalid characters, non-web schemes and empty input.
- Allowlist rules: exact host match and subdomain match. `example.com` covers `news.example.com` but not `notexample.com`.
- `evaluateProtection`: the single source of truth for protection status:
  1. Unsupported page -> `unsupported`, not protected.
  2. Global protection off -> `paused-global`, not protected (`sitePaused` still reflects the allowlist).
  3. Host in allowlist -> `paused-site`, not protected.
  4. Otherwise -> `protected`.
- Settings defaults and `sanitizeSettings`: repairs missing or corrupted stored data field by field.

### packages/storage

- `StorageArea` interface: `get`, `set`, `remove` returning promises.
- `SettingsRepository`: persistent settings repository.
  - Key: `omnishield.settings`.
  - All writes are serialized through a queue.
  - Every write re-reads storage before modifying it.
  - Stored data is sanitized on load and before save.
  - Storage failures become `StorageError`.
  - Invalid hostnames become `InvalidHostnameError`.
- The repository itself is stateless across service worker lifetimes. It keeps no critical state in memory.

### packages/diagnostics

- `DiagnosticLog`: local event log in key `omnishield.diagnostics`.
- Each event has `id`, ISO timestamp, `level` (`info`, `warn`, `error`), `code` and `message`.
- The log is capped at 100 events (`MAX_DIAGNOSTIC_EVENTS`). Oldest events are dropped first.
- Writes are serialized.
- Read data is sanitized; corrupted entries are dropped.

### packages/filtering

Stage 2 replaces the Stage 1 placeholder with a real engine:

- `parser/`: ABP/uBO-style subset parser with typed network/cosmetic rules and structured diagnostics that keep `listId`, `lineNumber` and `rawText`.
- `normalizer/`: canonical keys, sorted deterministic arrays, deduplication, duplicate/conflict/broad-exception diagnostics and specificity scoring.
- `compiler/`: deterministic DNR compiler with FNV-1a stable IDs, local validation, quota checks, ruleset partitioning and a local matching helper used by unit tests.
- `subscriptions/`: bundled lists, URL fetch and local file import, validation, last-good preservation, licence/version metadata, categories, custom rules and real counters.
- `deployment/`: `DnrPort` abstraction, preflight capacity/regex checks, compare/apply/verify lifecycle and rollback to the previous working configuration.
- `engine.ts`: orchestration of parse → normalize → compile → deploy, real statistics, diagnostics and snapshot persistence.
- `cosmetic/`: compile-time selector safety, cosmetic catalog and hostname resolution with exceptions, per-site pause, temporary exception and per-rule disable.
- `dom-runtime/`: page runtime, MutationObserver batching/debounce/max-wait/time budget, restore logic, element guards and measured DOM metrics.
- `FILTERING_ENGINE_STATUS` reports `stage: "Stage 4 network, cosmetic and YouTube protection"`, `networkFilteringImplemented: true`, `cosmeticFilteringImplemented: true`, `youtubeProtectionImplemented: true`.
- `EMPTY_BLOCKING_ACTIVITY` stays at zero with `implemented: false` until per-page network request counters exist. Engine statistics, cosmetic reports and YouTube counters are separate and real.

### packages/youtube-protection

- Narrow network rule definitions (two `doubleclick.net` ad-request rules with `youtube.com` initiator), platform ad-container selectors, detection of platform ad cases and creator sponsorship labels, read-only player snapshot/monitor and safe recovery, and separate diagnostic counters.
- Merged into the bundled `advertising` static ruleset by the build script; page selectors enter the cosmetic catalog as the domain-specific `youtube-protection` source list.
- See [filter syntax support](../architecture/filter-syntax-support.md) for the exact supported subset and limits.

### packages/browser-adapters

- Port interfaces: `BrowserAdapter`, `TabsPort`, `ActionPort`, `RuntimePort`, `ExtensionClient`.
- `capabilities.ts`: browser profiles, runtime capability probe result, quota model, unsupported feature list and target detection.
- `chrome-adapter.ts`: Manifest V3 `chrome.*` adapter for Chromium-derived browsers, with runtime probes and callback-to-promise conversion.
- `firefox-adapter.ts`: promise-based `browser.*` adapter with storage, tabs, action, runtime, DNR and capability probes. Missing rule-match feedback is reported as unavailable.
- `extension-api.ts`: chooses promise `browser.*` or callback `chrome.*` messaging for background, content scripts and UI pages.
- `createBrowserAdapter()` selects the adapter from the build target. `createChromeClient()` and `createBrowserClient()` serve extension pages.
- Detailed capability matrix and Firefox fallbacks: [browser-capability-matrix.md](browser-capability-matrix.md).

### apps/extension/background/service.ts

- Browser-independent orchestration.
- Validates sender identity and request shape before any work.
- Reads current state from storage on every request.
- Builds the active site state from the active tab and protection decision.
- Pings the content script on supported pages with a 750 ms timeout to report `contentScriptReady`.
- Applies mutations through `SettingsRepository`.
- Records real diagnostic events after successful actions.
- Maps errors to stable error codes: `INVALID_SENDER`, `INVALID_MESSAGE`, `INVALID_HOSTNAME`, `STORAGE_FAILURE`, `INTERNAL_ERROR`.
- Updates toolbar badges:
  - `protected` -> `ON` with violet background.
  - `paused-global` or `paused-site` -> `OFF` with neutral background.
  - `unsupported` -> badge cleared.
- Opens the onboarding page on first install.

### apps/extension/entrypoints/background.ts

Thin wiring layer. It creates the Chrome adapter, repository, diagnostic log and service, then connects Chrome events:

- `runtime.onMessage` routes content messages and client requests to the service, validates asynchronously and returns the response.
- `runtime.onInstalled` calls `handleInstalled`.
- `runtime.onStartup` refreshes the active badge.
- `tabs.onActivated` refreshes the badge for the new tab.
- `tabs.onUpdated` refreshes the badge when the URL or load status changes.
- A startup call refreshes the active badge.

## 5. Service worker lifecycle model

Manifest V3 service workers can stop at any time. OmniShield does not depend on global variables surviving suspension.

- No settings, allowlist entries, onboarding state, theme or diagnostics are held only in memory.
- Every `GET_STATE` request reloads settings and diagnostics from `chrome.storage.local` and queries the active tab from the tabs API.
- Every mutation reloads current settings from storage inside a serialized write queue, applies the change and saves it.
- Toolbar badges are recomputed from storage and the tab URL. They are not stored as authoritative state.
- The content script ping is recomputed on demand. Its result is not stored.
- The background worker can be restarted and recover all user-visible state. The integration test simulates this by discarding the service instance and creating a new one against the same storage. The browser test verifies recovery after a full browser restart.

## 6. Messaging protocol

All UI requests go through `chrome.runtime.sendMessage` to the background worker. The request type is a discriminated union:

| Request | Payload | Effect |
| --- | --- | --- |
| `GET_STATE` | none | Returns settings, active site, engine status, blocking activity, diagnostics and capabilities. |
| `SET_GLOBAL_PROTECTION` | `enabled: boolean` | Saves global protection state, records a diagnostic and refreshes the badge. |
| `SET_SITE_PAUSED` | `hostname: string`, `paused: boolean` | Adds or removes a hostname in the allowlist. Rejects invalid hostnames. |
| `ADD_ALLOWLIST_ENTRY` | `hostname: string` | Validates, normalizes and adds a site. |
| `REMOVE_ALLOWLIST_ENTRY` | `hostname: string` | Validates, normalizes and removes a site. |
| `COMPLETE_ONBOARDING` | none | Marks onboarding complete. |
| `SET_THEME` | `theme: "system" \| "dark" \| "light"` | Saves the theme preference. |
| `RESET_SETTINGS` | none | Restores defaults. Diagnostics are kept. |
| `CLEAR_DIAGNOSTICS` | none | Clears the log and records a `DIAGNOSTICS_CLEARED` event. |
| `SET_COSMETIC_SITE_PAUSED` | `hostname`, `paused` | Turns cosmetic page filtering off/on for one site without changing network rules. |
| `SET_TEMPORARY_COSMETIC_EXCEPTION` / `CLEAR_TEMPORARY_COSMETIC_EXCEPTION` | `hostname`, optional `minutes` | Adds or clears a timed cosmetic pause for one site. |
| `SET_COSMETIC_RULE_DISABLED` | `hostname`, `ruleKey`, `disabled` | Disables or re-enables one cosmetic rule on one site and restores hidden elements. |
| `YOUTUBE_RECOVER` | none | Sends a safe recovery request to the active YouTube tab (media reload or play attempt). |

Responses are either `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.

Content script protocol:

- Content script sends `{ type: "CONTENT_SCRIPT_READY", version: 1 }` on load. The background checks sender identity, tab ID and page URL before accepting it.
- Background pings a supported tab with `{ type: "CONTENT_SCRIPT_PING" }`.
- Content script replies `{ ok: true, data: { version, url } }` only to a valid ping. The background validates the pong shape and uses only a boolean readiness result.

Validation is strict: extra keys are rejected. This prevents malformed or future/unknown messages from changing state accidentally.

## 7. UI architecture and theme

- React 19 function components.
- Shared hooks:
  - `useExtensionState`: loads state from the background, sends mutation requests, updates from tab-change events, window focus and visibility changes.
  - `useTheme`: applies `data-theme` on the root element and follows the system preference when needed.
- Shared components: brand mark, buttons, toggle switch, status pill, error banner, page shell and allowlist manager.
- Theme variables are defined in `apps/extension/assets/app.css`:
  - Dark navy foundation with restrained violet accents (default).
  - Optional light theme through `data-theme="light"`.
  - System theme follows `prefers-color-scheme`.
- Accessibility:
  - Switch controls use `role="switch"` and `aria-checked`, with labels and descriptions linked by `aria-labelledby` and `aria-describedby`.
  - Native buttons provide keyboard activation.
  - Visible focus outlines use a focus colour variable.
  - Page navigation uses `aria-current`.
  - Onboarding step headings receive focus when steps change.
  - Error banners use `role="alert"`.
  - Reduced-motion media query disables transitions.
- No decorative charts, fake activity graphs or placeholder statistics are present.
- Popup, settings, dashboard and onboarding are extension pages. The popup is loaded from `popup.html`, options from `options.html`, dashboard from `dashboard.html` and onboarding from `onboarding.html`.

## 8. Permissions and capability detection

Built manifest (Stage 4):

```json
{
  "manifest_version": 3,
  "permissions": ["storage", "tabs", "declarativeNetRequest", "declarativeNetRequestFeedback"],
  "optional_host_permissions": ["http://*/*", "https://*/*"],
  "declarative_net_request": {
    "rule_resources": [
      { "id": "advertising", "enabled": true, "path": "dnr/advertising.json" },
      { "id": "tracking", "enabled": true, "path": "dnr/tracking.json" },
      { "id": "analytics", "enabled": true, "path": "dnr/analytics.json" },
      { "id": "malvertising", "enabled": true, "path": "dnr/malvertising.json" },
      { "id": "annoyances", "enabled": true, "path": "dnr/annoyances.json" },
      { "id": "social", "enabled": true, "path": "dnr/social.json" }
    ]
  },
  "web_accessible_resources": [{ "resources": ["redirect/*"], "matches": ["<all_urls>"] }],
  "action": { "default_popup": "popup.html", "default_title": "OmniShield" },
  "background": { "service_worker": "background.js" },
  "options_ui": { "open_in_tab": false, "page": "options.html" },
  "content_scripts": [
    {
      "matches": ["http://*/*", "https://*/*"],
      "all_frames": true,
      "run_at": "document_idle",
      "js": ["content-scripts/content.js"]
    }
  ]
}
```

- `host_permissions` for `http://*/*` and `https://*/*` is generated for declarativeNetRequest blocking and safe redirect transforms. `optional_host_permissions` declares the same patterns for the per-origin request flow when a user adds a URL filter list.
- Content scripts run on http/https pages and all frames: each frame applies its hostname cosmetic config and guards; only the top frame sends reports and runs the YouTube player monitor.
- Capability detection includes `declarativeNetRequest`; `declarativeNetRequestFeedback` lets unpacked/dev builds count YouTube rule matches through `onRuleMatchedDebug`.
- `DashboardState` includes `cosmetic` (per-site controls, applied rules and runtime metrics) and `youtube` (separate counters and player snapshot).
- `browser-adapters` exposes a `DnrPort`; the Chrome adapter wraps `chrome.declarativeNetRequest`.
- Background service handles subscription/category/custom-rule requests and maps `SubscriptionError` and `FilteringDeploymentError` to stable protocol error codes `INVALID_SUBSCRIPTION`, `SUBSCRIPTION_FAILED` and `DEPLOYMENT_FAILED`.

## 9. Browser support path

- Chrome / Chromium, Brave: builds and real browser tests verified in Stage 7. Edge, Opera and Vivaldi have separate builds and capability profiles; runtime verification status is recorded in the [cross-browser report](../testing/cross-browser-report.md).
- Firefox: separate Gecko MV3 build, promise-based adapter and WebDriver test. Rule-match feedback is not available. Host access is user-granted. See [browser-capability-matrix.md](browser-capability-matrix.md).
- Safari: not built or tested. It needs a separate port and is disclosed in the UI and documentation.
- Build outputs use `dist/<browser>/` and `dist/builds.json`. No Safari output exists.

## 10. Stage 2 implementation notes

- Build-time static rulesets come from `scripts/build-filter-rules.ts`, which uses the same parser/normalizer/compiler as runtime and writes `apps/extension/public/dnr/*.json` plus generated metadata. `bun run build:chrome` runs `bun run build:rules` first.
- Runtime URL/file lists and custom rules compile to dynamic DNR rules. Session rules are supported by the deployment manager but not created by the current engine.
- UI: settings page hosts category switches, filter-list management, URL add, file import and custom rules. Dashboard shows real engine statistics and deployment status. Popup shows engine summary. Onboarding and status text state that network filtering is active and cosmetic rules are not applied to pages.
## 11. Stage 3 and Stage 4 notes

- Cosmetic rules now resolve per hostname and apply through the content script. Unsupported or unsafe selectors are rejected with diagnostics; protected landmarks, media, interactive controls and large regions are skipped at runtime. Details and browser metrics are in [cosmetic filtering report](../testing/cosmetic-filtering-report.md).
- YouTube protection is isolated in `packages/youtube-protection`; live observations, rules, diagnostics and limits are in [YouTube protection design](youtube-protection-design.md), [compatibility matrix](../testing/youtube-compatibility-matrix.md) and [regression report](../testing/youtube-regression-report.md).
- Future work: broader YouTube surfaces and honest in-stream ad handling, runtime verification for Chromium-derived vendor releases not installed in the test environment, signed Firefox add-on installation and update testing, a Safari port, and automated optional-host-permission flow.
