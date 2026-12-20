# OmniShield Permissions Explained

Version 0.6.0 · Publisher: OmniTrust Africa · Date: 2026-12-20

OmniShield asks only for permissions used by its features. The 0.6.0 Chrome, Edge and Firefox builds request the same permission set.

| Permission / scope | Why it is needed | What it is not used for |
| --- | --- | --- |
| `storage` | Saves settings, allowlist and paused sites, diagnostics (max 100 events), filter lists (max 2 MB each), update history (max 50) and deployment state in browser-local storage. | No cloud sync, no account, no remote backup. |
| `tabs` | Reads the active tab URL/title to show current-site status and updates the toolbar badge. | URLs and titles are not written to diagnostics or sent off device. |
| `alarms` | Wakes the worker every 5 minutes to check the 12-hour filter update schedule and retry backoff. | No continuous background work. No network call unless a URL list is due. |
| `declarativeNetRequest` | Installs, verifies and rolls back static, dynamic and session blocking/redirect rules. | Does not read request bodies or page content. |
| `declarativeNetRequestFeedback` | Enables local rule-match counters in builds where the browser exposes debug feedback. | Counters are local; in production or Firefox where feedback is unavailable, the UI shows "Unavailable". |
| Host permissions `http://*/*`, `https://*/*` | Required for declarativeNetRequest blocking scope and safe tracking-parameter redirect transforms (redirect transforms need host access in Chromium). Content scripts also match these origins for cosmetic filtering. | No `scripting` permission; the extension does not read page text through scripting APIs. |
| Optional host permissions `http://*/*`, `https://*/*` | Supports the per-origin permission request when a user adds a filter-list URL. | No request is sent to arbitrary origins except the URL list the user adds. |
| Content script on HTTP/HTTPS, all frames | Applies safety-guarded cosmetic hiding, restores elements when protection changes, and runs read-only YouTube player diagnostics on YouTube. | Runs in an isolated world. No network APIs in the content script. No page text leaves the browser. |
| Web accessible `redirect/*` | Local safe redirect targets only: `noop.js`, `noop.txt`, `noop.html`. | No remote or dynamic resources are exposed. |

## Permissions not requested

No `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management`, `nativeMessaging`, `webRequest`, `webRequestBlocking`, `scripting`, `clipboardRead`, `clipboardWrite`, `geolocation`, `notifications`, `proxy`, `privacy`, `tabCapture`, `debugger` or `unlimitedStorage`.

There is no `externally_connectable` entry, no relaxed content security policy, no remote script source and no remote code execution.

## Accepted risk

Broad host permissions and all-frame content scripts are required for filtering and safe redirects. This was reviewed and accepted in `docs/security/permission-review.md`. Optional host permissions duplicate the required host patterns to support the per-origin URL-list request flow.

## Manifest check

The built 0.6.0 manifests were inspected during package validation:

- Chrome/Edge: `manifest_version: 3`, `background.service_worker: background.js`.
- Firefox: `manifest_version: 3`, `background.scripts: ["background.js"]`, Gecko ID `omnishield@omnitrust.africa`, `strict_min_version: 140.0`, `data_collection_permissions.required: ["none"]`.
- Permissions: `storage`, `tabs`, `alarms`, `declarativeNetRequest`, `declarativeNetRequestFeedback`.
