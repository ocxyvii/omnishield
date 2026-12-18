# OmniShield Store Submission Checklist

Version: 0.5.0 · Publisher: OmniTrust Africa · Date: 2026-12-17

**Submission status: Prepared — not submitted.** No store has approved or published OmniShield. Do not mark any listing as live or approved until the relevant store confirms it.

## 1. Packages to submit

| Store | File | Source build | Notes |
| --- | --- | --- | --- |
| Chrome Web Store | `releases/omnishield-0.5.0-chrome.zip` | `dist/chrome/` | Manifest V3, `manifest.json` at ZIP root. |
| Microsoft Edge Add-ons | `releases/omnishield-0.5.0-edge.zip` | `dist/edge/` | Manifest V3, `manifest.json` at ZIP root. |
| Firefox Add-ons (AMO) | `releases/omnishield-0.5.0-firefox.zip` (same bytes as `.xpi`) | `dist/firefox/` | Manifest V3, Gecko ID `omnishield@omnitrust.africa`, `strict_min_version: 140.0`. Source submission may be requested by AMO. |

Checksums: `releases/SHA256SUMS.txt`. Manifest: `releases/release-manifest.json`. Release notes: `releases/RELEASE_NOTES.md`.

## 2. Listing copy

**Name:** OmniShield

**Short summary (132 chars or fewer):** Privacy-first protection from OmniTrust Africa: local network filtering, page cosmetics and YouTube diagnostics.

**Category:** Privacy & Security (Chrome/Edge), Privacy & Security (Firefox).

**Languages:** English.

**Full description:**

> OmniShield is a privacy-first browser extension from OmniTrust Africa. It runs locally, needs no account and keeps your settings in your browser.
>
> OmniShield deploys declarativeNetRequest rules compiled from bundled, project-owned filter lists. It blocks matching advertising, tracking, analytics, malvertising, annoyance and social requests, removes known tracking parameters from links through safe local redirects, and can hide matching page elements with safety guards. Narrow YouTube protection handles two observed ad-request paths and platform ad containers, leaves playback and creator content alone and reports what it handled.
>
> Filter lists can be added from HTTPS URLs or local files. The update service validates lists as data, checks duplicates and unsupported syntax, compiles rules, checks browser capacity, deploys and verifies them. If anything fails, the last-known-good list and installed rules stay active. Updates run on a 12-hour schedule with retry backoff, can be checked manually and never execute downloaded JavaScript. Core blocking works offline.
>
> What OmniShield does not do: it is not a full uBlock Origin or Adblock Plus replacement, does not block YouTube in-stream ads or creator sponsorships, does not build for Safari and does not collect telemetry, browsing history or accounts.
>
> Permissions are explained in the extension and in the privacy policy. Diagnostics and settings stay in your browser profile.

**Do not claim:** 100% ad blocking, support for every filter-list syntax, Edge/Opera/Vivaldi runtime verification, Firefox signed-store availability, Safari support, external audit or bug bounty.

## 3. Permissions and justifications

| Permission | Listing justification |
| --- | --- |
| `storage` | Stores user settings, allowlist, local diagnostics, filter-list content/metadata, update history and deployment snapshots on the device. |
| `tabs` | Reads the active tab URL/title to show current-site status and update the toolbar badge. No history is stored. |
| `alarms` | Runs the periodic wake-up that checks the 12-hour filter update schedule, avoiding continuous background work or excessive upstream requests. |
| `declarativeNetRequest` | Installs, verifies and rolls back static/dynamic blocking and safe local redirect rules. |
| `declarativeNetRequestFeedback` | Enables local rule-match counters in developer-mode/unpacked Chromium builds where available; Firefox reports unavailable. |
| `host_permissions` `http://*/*`, `https://*/*` | Required for declarativeNetRequest redirect transforms (safe tracking-parameter removal) and blocking scope. Content scripts also match these origins for cosmetic filtering. |
| `optional_host_permissions` `http://*/*`, `https://*/*` | Requests one server origin when the user adds a filter-list URL, instead of asking for that origin at install. |
| Content script on http/https, all frames | Applies safety-guarded element hiding, restores elements when disabled and runs read-only YouTube player diagnostics. No page text is transmitted outside the browser. |
| Web accessible `redirect/*` | Local safe no-op redirect resources only (`noop.js`, `noop.txt`, `noop.html`). |

No `webRequest`, `scripting`, `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management` or `nativeMessaging`. There is no remote code and no `externally_connectable`.

## 4. Privacy disclosures

- **Data collected:** None. No account, telemetry, analytics, crash reporting or remote logging. No browsing history collected, sold or shared.
- **Local data:** Settings, allowlist, local diagnostics (up to 100 events), filter lists/update history, threat snapshots and deployment snapshots stored in browser extension storage; uninstalling removes them.
- **Network:** HTTPS-only filter-list and configured threat-feed downloads (user-added or scheduled) with credentials omitted, 15-second timeout, 2 MB cap; loopback HTTP allowed for local testing only. No browsing data is sent. Standard request metadata (IP, user agent) is visible to the server being fetched.
- **Remote code:** None. Downloaded lists are parsed as data and never executed.
- **Data sale/sharing:** None.
- **Privacy policy URL:** host `docs/privacy-policy.md` as `privacy.html` on the project website (GitHub Pages) once published. Until then, provide the repository-hosted policy URL in the store dashboard.
- **Contact:** privacy@omnitrust.africa · support@omnitrust.africa · security@omnitrust.africa.

Store data-use forms should say: no user data collected or transmitted to the developer; single purpose is browser privacy protection (network filtering, cosmetic hiding and YouTube diagnostics).

## 5. Store listing assets

| Asset | Location | Status |
| --- | --- | --- |
| Icons 16/32/48/128 | `store-assets/icons/` | Prepared from extension icons. |
| Store icon 128×128 | `store-assets/icons/128.png` | Prepared. |
| Screenshots | `store-assets/screenshots/01-popup.png`, `02-dashboard-overview.png`, `03-options-updates.png`, `04-onboarding.png` | Regenerate with `bun run screenshots` after build; inspect before upload. |
| Promotional small tile (440×280) | Not produced | Optional. Create from a dashboard screenshot if the store requires it. |
| Store description | This document, section 2 | Prepared. |

Chrome/Edge need at least one 1280×800 or 640×400 screenshot; Firefox accepts screenshots up to 1280×800. Verify each dimension in the store dashboard before upload.

## 6. Testing instructions for reviewers

1. Install the package in a clean browser profile with no other extensions.
2. Open the onboarding page (shown on install) and finish or skip it.
3. Open the toolbar popup. Confirm global protection is on and the current-site panel shows real data (or Unavailable where the browser does not expose match feedback).
4. Visit a test page served by a local server with a blocked ad URL from the bundled list (for example `/ads/banner.js` from the bundled advertising demo list) and confirm it fails to load while a control script loads.
5. Open Dashboard → Filter lists. Add a URL list over HTTPS or import a local filter-list file. Run Updates → Check for updates now. Confirm history and changelog appear, and that a failed URL keeps the previous list and rules.
6. Disable a category or pause a site; confirm behavior changes and persists across restart.
7. Open Settings → export settings, import settings and reset to defaults (reset asks for confirmation).
8. Check Dashboard → Diagnostics for local events. No network requests should go to OmniTrust servers.
9. YouTube (optional, live network): open a watch page, confirm playback starts, controls work and the diagnostic panel separates blocked requests, hidden elements and handled/unhandled ad cases.

No test credentials, accounts or paid services are needed. Filter updates use public internet URLs only when added by the reviewer; no OmniShield server is required.

## 7. Support and reporting

- Support: support@omnitrust.africa
- Security: security@omnitrust.africa — see `docs/security/reporting.md`
- Privacy: privacy@omnitrust.africa
- Documentation: `docs/user/installation.md`, `docs/product/user-guide.md`, website `docs.html`
- Known limitations to disclose: Safari not built; Firefox counters show Unavailable; Edge/Opera/Vivaldi runtime unverified; in-stream YouTube ads and creator sponsorships not blocked; no independent external audit; no full Adblock Plus/uBlock Origin syntax compatibility.

## 8. Submission checklist

- [x] Validated Chrome, Edge and Firefox builds packaged with checksums.
- [x] Version 0.5.0 in manifest and listing copy.
- [x] Listing description, permission justifications and privacy disclosures drafted.
- [x] Icons and screenshots captured (review screenshots before upload).
- [x] Testing and support instructions prepared.
- [x] Firefox data collection declaration set to none in manifest.
- [ ] Chrome Web Store developer account upload and review — **not started**.
- [ ] Microsoft Edge Partner Center upload and review — **not started**.
- [ ] Firefox Add-ons (AMO) listing, source submission if requested, and review — **not started**.
- [ ] Replace placeholder contact/domain hosting if a custom domain is chosen; verify website URL is live before submission.

After each store responds, record only the real status (for example "Submitted — pending review" with date, or "Approved — listing URL"). Do not mark approved until confirmed in the store dashboard.
