# OmniShield Privacy Policy

Publisher: OmniTrust Africa
Product: OmniShield browser extension
Effective date: 2026-12-20
Version: 0.6.0

## Summary

OmniShield is a privacy-first browser extension. It runs on your device. It does not require an account, does not collect or sell browsing history, does not include analytics or telemetry, and does not send your browsing data to OmniTrust Africa.

## Data we collect

**We do not collect personal data.** OmniShield has no account system, no cloud sync, no advertising identifier and no remote logging.

## Data stored on your device

The extension stores the following in your browser's local extension storage (`chrome.storage.local` / `browser.storage.local`):

- Settings: protection toggle, theme, onboarding completion, category switches, privacy controls and site allowlist/pause lists.
- Diagnostic events: up to 100 recent local events with fixed messages, codes, timestamps and rule metadata. They do not contain page content or full browsing URLs. You can clear them in the dashboard.
- Filter-list metadata, downloaded filter-list text and the last-known-good copy, plus the update history/changelog (up to 50 entries each).
- Threat-intelligence snapshots and local rule counts.
- Deployment snapshots and counters.

This data stays in your browser profile unless you export settings yourself. It is not encrypted by OmniShield; protect access to your device and browser profile.

## Network requests

OmniShield makes network requests only in these cases:

1. **Filter-list updates.** Only URL filter lists that you add are downloaded. Bundled lists are local files that ship with the extension and are not fetched or updated from a server. When you add a filter-list URL, the extension sends a `GET` request to that URL immediately. It checks again when you start a manual check in Updates, or when the 12-hour schedule or retry backoff makes the list due. Requests omit cookies/credentials (`credentials: omit`), use `no-store`, have a 15-second timeout and a 2 MB response cap. No browsing data is sent. Retry backoff runs from 5 to 240 minutes; while offline, checks are skipped. Downloads are parsed as data only; downloaded JavaScript is never executed.
2. **Threat-intelligence feed updates.** A bundled snapshot ships with the extension. An update sends a `GET` request to the fixed threat-feed URL only when you start an update in the dashboard. The same HTTPS-only, credential-free, size-capped fetch rules apply.
3. **Browser rule evaluation.** The browser applies declarativeNetRequest rules locally. OmniShield does not see the request contents; debug counters (where the browser exposes them) stay local.
4. **Web pages you visit.** Pages make their own requests as usual. OmniShield can block or safely redirect matching requests and hide matching page elements locally.

Third-party filter-list and threat-feed servers may receive standard request information such as your IP address and user agent as part of serving the file. Their privacy practices are governed by their own policies. Only add list URLs you trust. OmniShield never sends your browsing history to those servers.

## Permissions and why they are needed

| Permission | Purpose |
| --- | --- |
| `storage` | Save settings, allowlist, diagnostics, filter lists and update state locally. |
| `tabs` | Read the active tab address/title to show current-site status and update the toolbar badge. |
| `alarms` | Run the periodic filter update check (every few minutes to wake and check the 12-hour schedule). |
| `declarativeNetRequest` | Apply compiled blocking, exception and safe redirect rules and verify/roll back deployments. |
| `declarativeNetRequestFeedback` | Show real current-tab and session blocked-request counters in developer-mode builds where the browser exposes match feedback. |
| `host_permissions` on `http://*/*` and `https://*/*` | Apply declarativeNetRequest blocking and safe redirect transforms (tracking-parameter removal requires host access in Chromium). |
| `optional_host_permissions` on `http://*/*` and `https://*/*` | Request one origin when you add a filter-list URL. |
| Content script on `http://*/*` and `https://*/*` | Apply safety-guarded cosmetic hiding, restore elements on config change/disable and run read-only YouTube diagnostics. No page text leaves the browser. |
| Web accessible `redirect/*` | Local safe redirect targets (`noop.js`, `noop.txt`, `noop.html`). |

No `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management`, `nativeMessaging`, `webRequest` or `scripting` permission is requested.

## Data sharing and sale

We do not sell, rent, share or transfer your data. We do not use data for advertising, profiling or credit decisions.

## Data retention and deletion

Local data remains until you remove it. You can clear diagnostics in the dashboard, remove filter lists, reset settings or uninstall the extension. Uninstalling removes extension storage through your browser. Exported settings files are controlled by you.

## Children

OmniShield is a general-purpose privacy tool and is not directed to children under 13. We do not knowingly collect data from anyone.

## Changes to this policy

We will update this policy and its effective date when behavior changes. Material changes will be noted in release notes. Continued use after an update means you accept the updated policy.

## Contact

Privacy questions: privacy@omnitrust.africa
Support: support@omnitrust.africa
Security reports: security@omnitrust.africa

Do not include passwords, private browsing data or other sensitive information in emails.
