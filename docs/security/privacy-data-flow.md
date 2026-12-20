# OmniShield Privacy Data Flow

Stage 13 privacy validation
Version: 0.5.0
Date: 2026-12-19
Related: [privacy policy](../privacy-policy.md), [privacy architecture](privacy-architecture.md), [advanced threat model](advanced-threat-model.md), [permission review](permission-review.md)

## 1. Summary

OmniShield stores settings, filter-list content, update state, threat state and a bounded diagnostics log in local extension storage. It has no account system, analytics, telemetry, crash reporting, remote logging or cloud sync.

Outbound network requests exist in exactly two code paths:

1. User-added URL filter-list download or refresh (background worker).
2. User-triggered threat-feed update to a fixed source URL (background worker).

No content script, popup, dashboard, options or onboarding page contains a network API. A source scan test (`tests/security/extension-surface.test.ts`) enforces this. The only `fetch` injection point is `apps/extension/entrypoints/background.ts`, passed to `FilterEngine`/`SubscriptionManager` and `ThreatManager`.

## 2. Data-flow diagram

```
 Web page (untrusted)                 Extension isolated world
 ┌──────────────────────┐             ┌─────────────────────────────┐
 │ DOM, page scripts    │──DOM events─▶│ content script              │
 │ text, forms, media   │             │ - selector safety guards    │
 └──────────────────────┘             │ - marked display:none       │
                                      │ - reports counts + hostname │
                                      └──────────────┬──────────────┘
                                                     │ runtime message
                                                     │ sender ID + tab + URL check
                                                     ▼
 Extension UI pages                   ┌─────────────────────────────┐
 ┌──────────────────────┐  messages   │ background service worker   │
 │ popup / dashboard /  │────────────▶│ - validates exact shapes    │
 │ options / onboarding │◀────────────│ - state + counters          │
 └──────────────────────┘  state      └───────┬─────────────┬───────┘
                                              │             │
                               chrome.storage.local      DNR API (local rules)
                               settings, lists,          static / dynamic / session
                               diagnostics, state        blocking, allow, redirect
                                              │
                                              │ only on user action/schedule
                                              ▼
                                   HTTPS GET to:
                                   - user-added filter-list URL
                                   - fixed threat-feed URL (user-triggered update)
                                   credentials: omit, no-store, 15 s timeout, 2 MB cap
```

## 3. Stored data inventory

| Data | Storage key / place | Retention and caps | Outbound? |
| --- | --- | --- | --- |
| Settings, allowlist, exceptions, privacy toggles | `chrome.storage.local` `omnishield.settings` | Until user changes/resets; site lists capped at 500, exceptions 200, disabled cosmetic rules 2,000 | No |
| Diagnostic events | `omnishield.diagnostics` | Last 100 events; user can clear | No |
| Subscription state and list content | `omnishield.filtering.state.v1`, `omnishield.filtering.content.v1.<id>` | Until list removed/reset; each list max 2 MB; custom rules max 2 MB; oversized stored content ignored on read | No |
| Engine deployment snapshot | `omnishield.filtering.engine.v1` | Last status/message/time only | No |
| Update state/history/changelog | `omnishield.filtering.updates.v1` | Last 50 history and 50 changelog entries; retry map capped | No |
| Disabled YouTube rule IDs | `omnishield.youtube.disabled-rules.v1` | Small numeric allowlist of known YouTube rule IDs | No |
| Threat state and false-positive reports | `omnishield.threat.state.v1` | Bundled snapshot plus user-triggered update; banner/domain data only | No |
| Theme and onboarding | Browser localStorage or extension storage keys as implemented | Until user changes | No |

Diagnostics contain fixed messages, codes, timestamps and known rule metadata keys only. Unknown fields such as `url` or `query` are dropped. Code is capped at 128, message at 1,000 and timestamp at 64 characters.

## 4. Outbound requests — validation

| Request | Trigger | Destination | Data sent | Controls | Verified |
| --- | --- | --- | --- | --- | --- |
| Filter-list download/add/refresh | User adds a list URL, manual update check, or 12-hour schedule/retry is due for a URL list | Exactly the user-added list URL (after redirect, final URL must be allowed) | HTTP GET only. No browsing data, no cookies, no referrer data added by extension. | HTTPS or loopback HTTP only; credentials in URL rejected; `credentials: 'omit'`; `cache: 'no-store'`; 15-second timeout; streamed 2 MB cap; HTML/binary/truncated rejection; final URL check; parsed as data only | Code review and tests |
| Threat-feed update | User starts an update in the dashboard | Fixed URL `https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt` | HTTP GET only, same credential-free settings | Same fetch controls; bundled snapshot ships with extension | Code review and tests |
| "Ping" to content script | Background tab/frame status check | Local extension messaging only | No network | `tabs.sendMessage` | Code review |

Bundled filter lists and the bundled threat snapshot are local build files. They are never fetched or updated from a server. The Stage 13 review found that the privacy policy said bundled/configured lists were scheduled for update. That was inaccurate and is corrected in `docs/privacy-policy.md` and `site/privacy.html`.

No other outbound request exists in extension code:

- No remote fonts, scripts, images, analytics or update checks.
- No remote code execution: downloaded list text is parsed as data only.
- No WebSocket, EventSource, XMLHttpRequest or sendBeacon.
- No network API in content scripts or extension UI pages.

## 5. Browser-side processing and page data

- **Network blocking, allowlisting and safe redirects** are done by the browser's `declarativeNetRequest` engine using local static, dynamic and session rules. The extension does not read request bodies or network responses in normal block mode.
- **Cosmetic filtering** runs in an isolated-world content script. It reads the page DOM to match selectors, hides matched elements with marked inline styles and reports counts for the current site. Page text, form values and full URLs are not stored or sent.
- **Page reports** contain hostname, hidden counts and numeric DOM metrics. They go to the background worker through runtime messaging, and are used for local UI status.
- **YouTube diagnostics** are read-only local checks on YouTube top frames. They report player health and rule IDs locally. No page text leaves the browser.
- **Current-tab status** uses the `tabs` permission to read the active tab URL/title for the popup and badge. These values stay local and are not written to diagnostics or sent off device.
- **Debug counters** use `declarativeNetRequestFeedback` where the browser exposes it. Stored data is limited to local rule metadata, request type and hostname; no request content is kept.

## 6. What third parties can see

| Party | Can observe | Cannot observe |
| --- | --- | --- |
| OmniTrust Africa | Nothing from the extension. There is no server endpoint in the extension. | Browsing history, settings, diagnostics, installed lists, filter activity |
| User-added filter-list server | IP address, user agent, request time, requested URL path, standard TLS metadata; repeat requests on the 12-hour schedule or manual check | Browsing history, pages visited, other lists, extension settings |
| Fixed threat-feed server | Same as above, only when the user starts a threat-feed update | Browsing history, pages visited, extension settings |
| Visited websites | They can detect that OmniShield is installed through blocked requests or hidden elements (page-script observability) | Extension storage, diagnostics, other sites' data |

## 7. Policy and disclosure consistency

| Disclosure item | Source checked | Result |
| --- | --- | --- |
| No account, telemetry or analytics | Manifest, source scan, package dependencies | Consistent |
| Local storage list and limits | Storage keys and repository code | Consistent |
| Bundled lists are local; only URL lists fetched | `packages/filtering/subscriptions/bundled.ts`, `manager.ts`, `engine.ts` | Policy corrected in Stage 13 to match code |
| Threat feed is user-triggered | `ThreatManager.updateSource` call paths in dashboard | Policy corrected in Stage 13 to match code |
| Permissions table | `dist/chrome/manifest.json` | Matches [permission review](permission-review.md) |
| No cookies/history/webRequest/scripting | Built manifest | Matches |
| Local storage not encrypted | Storage implementation | Stated in policy |

## 8. Limits

- This validation is source and test based. It is not an external audit.
- Live network inspection of every UI path was not performed in this stage. The source scan and unit/integration tests cover the fetch call sites.
- A malicious list provider can still learn that a user requested a particular list URL and when. This is inherent to URL-based subscriptions and is disclosed.
- Browser-level data flows outside the extension (Chrome sync, browser telemetry, crash reporting) are governed by the browser and are out of scope.
