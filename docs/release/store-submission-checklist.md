# OmniShield Store Submission Checklist

Version: 0.6.0 · Publisher: OmniTrust Africa · Date: 2026-12-20

**Submission status: Prepared — not submitted.** No store has approved or published OmniShield. Do not mark any listing as live or approved until the relevant store confirms it.

## 1. Packages to submit

| Store | File | Source build | Notes |
| --- | --- | --- | --- |
| Chrome Web Store | `releases/omnishield-0.6.0-chrome.zip` | `dist/chrome/` | Manifest V3, `manifest.json` at ZIP root. |
| Microsoft Edge Add-ons | `releases/omnishield-0.6.0-edge.zip` | `dist/edge/` | Manifest V3, `manifest.json` at ZIP root. |
| Firefox Add-ons (AMO) | `releases/omnishield-0.6.0-firefox.xpi` (same bytes as `.zip`) | `dist/firefox/` | Manifest V3, Gecko ID `omnishield@omnitrust.africa`, `strict_min_version: 140.0`. Source submission is required for bundled/minified builds; archive ready at `releases/source/omnishield-0.6.0-source.zip`. |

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
- **Privacy policy URL:** https://ocxyvii.github.io/omnishield/privacy.html (live, verified 2026-12-20).
- **Website, support URL:** https://ocxyvii.github.io/omnishield/ and https://ocxyvii.github.io/omnishield/#contact.
- **Contact:** privacy@omnitrust.africa · support@omnitrust.africa · security@omnitrust.africa.

Store data-use forms should say: no user data collected or transmitted to the developer; single purpose is browser privacy protection (network filtering, cosmetic hiding and YouTube diagnostics).

## 5. Store listing assets

| Asset | Location | Status |
| --- | --- | --- |
| Icons 16/32/48/128 | `store-assets/icons/` | Prepared from extension icons. |
| Store icon 128×128 | `store-assets/icons/128.png` | Prepared. |
| Edge logo 300×300 | `store-assets/icons/logo-300.png` | Prepared (Edge recommends 300×300, minimum 128×128). |
| Screenshots | `store-assets/screenshots/01-popup.png`, `02-dashboard-overview.png`, `03-options-updates.png`, `04-onboarding.png` | Captured from the 0.6.0 build at 1280×800 and inspected. |
| Promotional small tile (440×280) | `store-assets/promo/small-promo-440x280.png` | Prepared. |
| Promotional marquee (1400×560) | `store-assets/promo/marquee-1400x560.png` | Prepared (optional large tile). |
| Store description | This document, section 2 | Prepared. |

Chrome requires 1280×800 or 640×400 screenshots; Edge accepts 1280×800 or 640×480 (maximum 6); Firefox accepts screenshots up to 1280×800. The prepared screenshots are all 1280×800. Verify dimensions in each store dashboard before upload.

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
- Known limitations to disclose: Safari not built; Firefox counters show Unavailable; Opera/Vivaldi runtime unverified; Edge and official Firefox passed compatibility smoke but not the Stage 12 website or live YouTube suites; in-stream YouTube ads and creator sponsorships not blocked; no independent external audit; no full Adblock Plus/uBlock Origin syntax compatibility. Full list: `docs/product/known-limitations.md`.

## 8. Submission checklist

- [x] Validated Chrome, Edge and Firefox builds packaged with checksums.
- [x] Version 0.6.0 in manifest and listing copy.
- [x] Listing description, permission justifications and privacy disclosures drafted.
- [x] Icons, 300×300 Edge logo, 1280×800 screenshots and promotional tiles prepared from the 0.6.0 build.
- [x] Testing and support instructions prepared.
- [x] Firefox data collection declaration set to none in manifest.
- [x] Public website, privacy policy and support URLs live and verified: https://ocxyvii.github.io/omnishield/
- [x] Current store policies checked against official documentation on 2026-12-20 (section 9).
- [x] Listing claims audited: `docs/release/store-listing-claims-audit.md`.
- [x] Firefox source archive prepared: `releases/source/omnishield-0.6.0-source.zip`.
- [ ] Chrome Web Store developer account upload and review — **not started** (owner action).
- [ ] Microsoft Edge Partner Center upload and review — **not started** (owner action).
- [ ] Firefox Add-ons (AMO) listing, source upload and review — **not started** (owner action).
- [ ] Confirm support@, security@ and privacy@omnitrust.africa mailboxes are monitored (owner action). Custom domain is optional.

After each store responds, record only the real status (for example "Submitted — pending review" with date, or "Approved — listing URL"). Do not mark approved until confirmed in the store dashboard.

## 9. Current store policy check (2026-12-20)

| Store | Official documentation checked | Result |
| --- | --- | --- |
| Chrome Web Store | Developer Program Policies https://developer.chrome.com/docs/webstore/program-policies; Use of Permissions https://developer.chrome.com/docs/webstore/program-policies/permissions; Privacy Policy https://developer.chrome.com/docs/webstore/program-policies/privacy; Listing Requirements https://developer.chrome.com/docs/webstore/program-policies/listing-requirements; Best Practices https://developer.chrome.com/docs/webstore/program-policies/best-practices | Single purpose, minimum permissions, privacy policy link, accurate listing and remote-code limits reviewed. Broad host permissions are justified for DNR redirect transforms. `optional_host_permissions` duplicates required host patterns; accepted informational finding. Bundles are minified, not obfuscated; source is public. |
| Firefox Add-ons (AMO) | Add-on Policies https://extensionworkshop.com/documentation/publish/add-on-policies/ (last updated 2026-12-01); Source code submission https://extensionworkshop.com/documentation/publish/source-code-submission/ | No surprises, permissions necessary, no remote code, HTTPS transport and no data collection. Because the build is bundled/minified, a source archive and rebuild instructions must be uploaded with the XPI. `data_collection_permissions.required: ["none"]` matches behavior for Firefox 140+. |
| Microsoft Edge Add-ons | Developer policies https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies; Publish an extension https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension | Single purpose, accurate listing, permissions justified, privacy disclosure, no obfuscation/remote code, logo/tile/screenshot sizes and description length checked. Edge policy asks a privacy policy to primarily refer to Edge; our policy is browser-neutral. Low-risk wording difference for the owner to review if Microsoft asks. |

No store submission was performed. The owner must explicitly authorize and complete each store upload.
