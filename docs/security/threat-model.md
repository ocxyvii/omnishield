# OmniShield Security and Privacy Notes

Status: Stage 9 update service, release preparation and prior stages
Date: 2026-12-17

## 1. Security principles

1. Request the minimum permissions needed for implemented features.
2. Treat all extension messages as untrusted input.
3. Keep browser APIs behind adapters and keep the core logic browser-neutral.
4. Never execute remotely downloaded code.
5. Never collect or upload browsing history.
6. Never fake protection activity or statistics.
7. Fail safely when storage or browser APIs are unavailable.

## 2. Permissions and justification

The built Chrome manifest requests only these scopes:

| Scope | Why it is needed | What the code does with it |
| --- | --- | --- |
| `storage` | Persist settings, allowlist, theme, onboarding, diagnostics, filter-list metadata/content and filter counters. | Reads and writes settings, diagnostics, subscription state/content and deployment snapshot in `chrome.storage.local`. |
| `tabs` | Know the active tab address and title, and react to tab activation, URL changes and load completion. | Computes current site status, updates popup state, refreshes the toolbar badge and opens onboarding on first install. |
| `alarms` | Run the periodic check that wakes the worker to test whether the filter update schedule or retry backoff is due. | Creates a 5-minute alarm named `omnishield-filter-update`; it makes no network request unless a URL list is due (12-hour interval or backoff time reached). |
| `declarativeNetRequest` | Apply compiled network blocking, exception and safe local redirect rules. | Reads and updates enabled static rulesets, dynamic rules and session rules; checks static capacity and regex support; reads installed rules for verification. No request content or browsing history is read by this API. |
| `declarativeNetRequestFeedback` | Count matches for the two YouTube network rules in unpacked/developer-mode builds. | Reads `onRuleMatchedDebug` events and counts only YouTube rule IDs; it does not read request content or URLs for logging. |
| Content script `matches`: `http://*/*`, `https://*/*`, `all_frames` | Apply hostname-scoped cosmetic rules and YouTube diagnostics. | Resolves hostname config from the background, hides only elements allowed by safety guards with marked inline style, restores them on config change/disable, reports hidden counts/metrics and read-only YouTube player state. No page text, URL history or element content is sent outside the browser; only counts, rule provenance and player state go to the background worker. |
| `host_permissions`: `http://*/*`, `https://*/*` | Apply safe tracking-parameter removal through a declarativeNetRequest redirect transform. Chrome requires host access for redirect rules. Content scripts already matched these origins. | Used only for DNR blocking and safe redirect transforms. OmniShield does not read page content or send browsing data. |
| `optional_host_permissions`: `http://*/*`, `https://*/*` | Kept for the existing user-added filter-list and threat-feed flow. | Existing per-origin checks remain; fetches use `GET`, credentials omitted, no-store cache, redirect follow, 15-second timeout and size caps. |
| Web accessible resource `redirect/*` | Safe local redirect targets. | Only local extension files `/redirect/noop.js`, `/redirect/noop.txt`, `/redirect/noop.html` are allowed redirect targets. Remote redirect URLs are rejected at parse time. |

No other permissions are requested:

- Stage 5 adds broad `host_permissions` for `http://*/*` and `https://*/*`. This is required for DNR redirect transforms used by safe tracking-parameter removal. It is reviewed in `docs/security/privacy-architecture.md`.
- No `webRequest`, `scripting`, `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management` or `nativeMessaging`.
- No externally connectable setting. Web pages cannot message the extension directly.

Note: Content-script matching on all http/https pages plus DNR static rules give broad site scope. Review this permission surface at each stage.

## 3. Trust boundaries and message validation

### 3.1 UI pages -> background worker

- Extension pages use `createChromeClient()` and send typed `ClientRequest` messages through `chrome.runtime.sendMessage`.
- The background service checks that the sender ID equals the extension's own runtime ID.
- The message is validated by `isClientRequest`, which checks:
  - type is a known command;
  - only the expected keys are present (no extra properties);
  - booleans are real booleans;
  - theme is one of `system`, `dark`, `light`;
  - hostnames are non-empty strings with a length limit of 2048.
- Service also validates and normalizes hostnames through `normalizeHostname` before use.
- Invalid messages return `INVALID_MESSAGE` or `INVALID_SENDER` and do not change state.
- Rejected messages generate a warning diagnostic event.

### 3.2 Content script -> background worker

- Content-script messages are treated as untrusted input.
- The background checks:
  - sender ID equals the extension ID;
  - sender has a tab ID;
  - sender URL is a supported http or https page according to `classifyUrl` (browser pages, store pages and non-web schemes are rejected);
  - message shape is exactly `{ type: "CONTENT_SCRIPT_READY", version: <positive integer> }`.
- Wrong shape returns `INVALID_MESSAGE`. Wrong sender returns `INVALID_SENDER`.
- Background replies to content script pings only if the content script receives a valid `CONTENT_SCRIPT_PING` message. Pong data is validated with exact keys and types.

### 3.3 Background worker -> UI

- The UI validates every background response with `isBackgroundResponse`.
- State data is checked before use in the UI (`isDashboardState` in `useExtensionState`). Invalid responses show an error banner instead of corrupting the view.
- Storage data is sanitized on read and before write. Corrupted settings fields fall back to defaults individually. Corrupted diagnostic entries are dropped.

## 4. Content security and injection

- No remote JavaScript is downloaded or executed. Remote filter-list text is downloaded only as data, never evaluated or executed.
- No external scripts, remote fonts, remote images or analytics are loaded by extension pages.
- All icons are local PNG files and inline SVG.
- React renders all user and storage text as escaped text. There is no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` or dynamic code execution.
- The manifest does not add a custom relaxed content security policy. Manifest V3 default extension page CSP applies (`script-src 'self'; object-src 'self'`).
- Content script does not inject HTML, scripts or styles into pages.
- No page script or page data is sent to any server.
- Stage 2 downloads remote filter-list text only when the user adds or refreshes a URL list. Downloads are size-limited, HTML/binary/empty/truncated content is rejected, content is parsed into typed rules, existing content is kept when an update fails, and installed rules are only replaced after preflight validation and verified deployment with rollback on failure. Arbitrary remote URLs are never redirect targets.

## 5. Data inventory and privacy

| Data | Where stored | Shared externally? |
| --- | --- | --- |
| Global protection switch | `chrome.storage.local` -> `omnishield.settings` | No |
| Allowlist hostnames | Same settings record | No |
| Theme preference | Same settings record | No |
| Onboarding completion flag | Same settings record | No |
| Diagnostic events (max 100) | `chrome.storage.local` -> `omnishield.diagnostics` | No |
| Active tab URL and title | Read in memory to compute current site state and badge | No |
| Current site hostname | Sent from background to extension UI in state response | No |

- No account, no login, no cloud sync, no telemetry and no crash reporting.
- No browsing history is collected, stored, sold or transmitted.
- Active tab URL and title are read from the browser tabs API and are not written to diagnostic events or settings. Only hostnames the user explicitly enters or pauses are saved in the allowlist.
- Diagnostics contain fixed messages, rule codes, timestamps and event IDs. They do not include page content or full URLs.
- Users can clear diagnostics locally from the dashboard.
- Settings and diagnostics remain on the device inside the browser profile's extension storage. They are not encrypted by OmniShield; anyone with access to the local browser profile or a debugging session may be able to read them. Users should rely on operating-system account protection for local access.

## 6. Storage failure handling

- `SettingsRepository` catches storage API errors and raises `StorageError`.
- `DiagnosticLog` catches storage API errors and raises `StorageError`.
- The background service maps `StorageError` to a `STORAGE_FAILURE` response with a user-facing message.
- Failed writes do not partially overwrite previous settings because writes are serialized and only committed after validation.
- Diagnostics failures never stop settings changes or site status from working.
- Storage failures cannot crash the service worker. Exceptions from background handlers are caught and converted to an `INTERNAL_ERROR` response.
- The UI shows an error banner with a retry action instead of displaying invented data or hiding the error.

## 7. Service worker lifecycle security

- The service worker keeps no authoritative state in memory.
- Message handlers recompute state from storage and browser APIs.
- This prevents stale in-memory settings from surviving a restart and prevents state loss when the worker is suspended.
- Writes are serialized to avoid lost-update races inside one worker lifetime. A restarted worker reloads state from storage before each write.

## 8. Resource and abuse limits

- Hostname input is limited to 2048 characters before normalization; normalized hostname is limited to 253 characters.
- The diagnostics log is capped at 100 events.
- Content-script ping has a 750 ms timeout.
- Message validation rejects extra keys, wrong types and unknown commands.
- The UI does not accept HTML or raw URLs as executable content.
- Remote filter-list updates are limited to user-added URL lists, downloaded with credentials omitted and origin-scoped optional host permission, validated as data, and reversible through last-good content and deployment rollback.

## 9. Known limitations and risks

- Broad content-script match pattern (`http://*/*`, `https://*/*`, `all_frames`) gives the extension page-level access on all http/https pages and frames. It is used for cosmetic page filtering, safety-guarded element hiding, reports and YouTube diagnostics. This remains a broad permission surface and should be reviewed at each stage.
- The extension reads tab URLs and titles through `tabs`. This is needed for per-site status and clear tab-change behavior.
- Stage 2 adds `declarativeNetRequest`, optional per-origin host permissions for URL filter lists and web-accessible local redirect files. Stage 4 adds `declarativeNetRequestFeedback` for YouTube rule-match counting in unpacked/dev builds. These increase capability and must remain documented and least-privilege.
- Filter-list content is untrusted input. It is parsed as a constrained filter-list subset; unsupported syntax is rejected with diagnostics. No filter-list content is executed.
- No independent external security audit or penetration test has been performed. An internal review is recorded in `docs/security/security-audit.md` and `docs/security/remediation-report.md`.
- Chrome/Chromium and (in Stage 7) a Playwright Firefox build were tested. Edge, Opera, Vivaldi and Safari were not runtime-tested in their branded browsers; Firefox runtime re-verification was not run in Stage 9 because geckodriver was absent. Do not claim unverified browser support.
- Stage 9 adds a scheduled filter update service. Filter lists are downloaded as data with HTTPS/loopback checks, a 2 MB cap, HTML rejection, parsing, compilation, capacity checks, verified deployment and last-known-good rollback. Remote JavaScript is never executed. Update-state history is capped at 50 entries.
- Extension storage is not encrypted at rest beyond the browser profile's own protections.
- Page scripts in the same page can observe the effects of extensions in general. The Stage 3 content script modifies marked elements (`display: none !important`, data attributes) and restores them when disabled; it does not isolate itself from page scripts that inspect the DOM.
- A malicious local extension cannot read this extension's `chrome.storage.local` through normal APIs, but local profile access or extension debugging can. Do not store secrets in these settings.

## 10. Security review checklist for future stages

- Document every new permission and remove unused ones.
- Review filter-list sources and licenses before bundling or updating rules.
- Ensure remote rule updates carry data only, are schema-validated, size-limited, integrity-checked and reversible.
- Validate all messages from content scripts and page contexts.
- Keep blocking counters tied to real observed events.
- Run browser tests for each claimed browser and record what was not tested.
- Review UI claims for overstatement, especially around YouTube and full ad blocking.
