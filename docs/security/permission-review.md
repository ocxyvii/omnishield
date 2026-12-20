# OmniShield Permission Review

Stage 13 security assessment
Version: 0.5.0
Date: 2026-12-19

This review checks the built Chrome/Chromium manifest (and the Firefox-specific manifest fields) against actual code paths. Stage 13 added no permissions. The built `dist/chrome/manifest.json` was inspected after `bun run build:chrome`.

## 1. Manifest permission summary

| Scope | Type | Why it exists in code | Least-privilege assessment |
| --- | --- | --- | --- |
| `storage` | Required permission | `SettingsRepository`, `DiagnosticLog`, `SubscriptionManager`, `FilterEngine` state and `ThreatManager` persist data in `chrome.storage.local`. | Required for local settings, filter lists, update history and diagnostics. No `unlimitedStorage` requested. Data sizes are capped (2 MB per list, 100 diagnostics, 50 history/changelog, bounded settings lists). |
| `tabs` | Required permission | `queryActiveTab`, `getTab`, `queryAllTabs`, `sendMessageToTab`, tab activation/update listeners for badge, popup active-site status and content-script config push. | Required for active-site state and messaging. URLs/titles are read for current-tab UI/badge; they are not written to diagnostics or sent off device. |
| `alarms` | Required permission | 5-minute alarm `omnishield-filter-update` wakes the worker to test the 12-hour schedule or retry backoff. Alarm is created only if missing. | Required for scheduled URL-list checks. No network call occurs unless a due URL list exists. No narrower permission exists. |
| `declarativeNetRequest` | Required permission | Applies static rulesets, dynamic rules, session privacy rules and redirect/allow rules; reads installed state for verification/rollback and capacity; checks regex support. | Core function of the extension. Rules are local and limited by local preflight capacity and validation checks. |
| `declarativeNetRequestFeedback` | Required permission | Subscribes to `onRuleMatchedDebug` for current-tab/session counters and rule metadata in unpacked/developer builds where exposed. | Needed for honest live counters. No request content is stored; only rule ID, ruleset, request type, hostname fallback and curated parameter names. In store builds without feedback the UI shows `Unavailable`. |
| `host_permissions`: `http://*/*`, `https://*/*` | Required host permission | DeclarativeNetRequest redirect transforms (safe tracking-parameter removal) require host access in Chromium. DNR blocking and session rules also operate across these origins. | Broad by design. Content scripts already match these origins. The extension does not use host permission to read page text via scripting APIs (no `scripting` permission). Reviewed and accepted risk. |
| `optional_host_permissions`: `http://*/*`, `https://*/*` | Optional host permission | UI requests one origin via `permissions.request` before adding a filter-list URL. | Broader pattern declaration than the logical per-origin request, but the UI requests one origin pattern at a time and URLs must be HTTPS or loopback HTTP. Duplicate of required permission retained for the existing per-origin flow; documented as accepted informational item. |
| Content script `matches`: `http://*/*`, `https://*/*`, `all_frames: true`, `run_at: document_idle` | Content script scope | Applies resolved cosmetic rules and page guards; reports hidden counts and DOM metrics; runs read-only YouTube player diagnostics on YouTube top frames. | Broad scope. Runs in isolated world; no network APIs; no HTML injection; validates sender ID and config hostname. Frames report only to main-frame UI after background hostname checks. Accepted risk with careful guards. |
| Web accessible resources `redirect/*` matching `<all_urls>` | Web accessible resource | Local safe redirect targets `/redirect/noop.js`, `/redirect/noop.txt`, `/redirect/noop.html` used by safe local redirect rules. | Limited to three static no-op files. No dynamic or remote resources are exposed. |
| Extension pages CSP | Build configuration | Default Manifest V3 extension pages CSP. | No `unsafe-eval`, no remote script sources, no inline scripts in built HTML. |

## 2. Permissions not requested

The manifest does **not** request: `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management`, `nativeMessaging`, `webRequest`, `webRequestBlocking`, `scripting`, `clipboardRead`, `geolocation`, `notifications`, `proxy`, `privacy`, `tabCapture`, `debugger`, `unlimitedStorage`.

## 3. Built manifest checks

From `tests/security/extension-surface.test.ts`:

- Required permissions exactly equal `alarms`, `declarativeNetRequest`, `declarativeNetRequestFeedback`, `storage`, `tabs`.
- `host_permissions` equals `["http://*/*", "https://*/*"]`.
- No `externally_connectable` entry, so web pages and other extensions cannot message OmniShield directly.
- No relaxed `content_security_policy`.
- No `web_accessible_resources` beyond the three `redirect/*` files.
- Content scripts match only `http://*/*` and `https://*/*`.
- Built HTML files contain no remote script sources, no inline scripts and no inline event handlers.

## 4. Permission use by feature

| Feature | Permissions used | Notes |
| --- | --- | --- |
| Block ads/trackers/malware/social/annoyances | `declarativeNetRequest`, host permissions | Static rulesets and dynamic rules are local. |
| Safe tracking-parameter removal and safe redirects | `declarativeNetRequest`, host permissions, web accessible `redirect/*` | Redirect targets are local no-op files. |
| Cosmetic filtering and restore | Content script scope, `tabs` messaging | Isolated world; safety-checked selectors; marked inline styles. |
| Site pause / allowlist / temporary exception | `storage`, `tabs` | Hostnames normalized again in service code. |
| Filter-list subscriptions | `storage`, `alarms`, `tabs`, optional host permission | HTTPS/loopback only; one origin requested on add. |
| Threat-intelligence snapshot/update | `storage`, `declarativeNetRequest` | Fixed feed URL; user-triggered update. |
| Diagnostics and live counters | `storage`, `declarativeNetRequestFeedback` | Fixed fields, capped sizes; feedback only where the browser exposes it. |
| Dashboard, popup, options, onboarding | `storage`, `tabs` messaging | Extension-page senders only; exact-shape validation. |

## 5. Comparison with disclosures

`docs/privacy-policy.md` and `site/privacy.html` list the same permissions and purposes as the built manifest. The policy states that host access is used for DNR blocking and redirect transforms, that content scripts run on HTTP/HTTPS pages, and that no cookies, history, bookmarks, downloads, identity, management, native messaging, webRequest or scripting permission is requested. The permission table and policy agree.

## 6. Recommendations and accepted risks

1. **Accepted:** Required broad host permissions and all-frame content scripts remain because DNR redirect transforms and cosmetic filtering need them. Re-review this table whenever a feature adds a permission or widens a content-script match.
2. **Accepted:** `optional_host_permissions` duplicates required host permissions. Keep it only if the per-origin `permissions.request` flow still gives useful user consent UI; otherwise remove the duplicate in a later release.
3. **Follow-up for release:** Pin GitHub Actions to commit SHAs and sign release artifacts. Neither is a manifest permission, but both affect the trust boundary that grants these permissions.
4. **Follow-up for release:** Verify the final store manifests for Chrome, Edge and Firefox after `bun run build:release` each time, because `dist/chrome` alone was inspected here.
5. **No permission change was made in Stage 13.** Any future permission addition needs a fresh review and policy update.
