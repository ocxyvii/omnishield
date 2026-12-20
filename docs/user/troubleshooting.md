# OmniShield Troubleshooting Guide

Version 0.6.0 · Publisher: OmniTrust Africa · Date: 2026-12-20

## 1. Installation

| Problem | Check and fix |
| --- | --- |
| "Manifest file is missing or unreadable" | Select the exact folder that contains `manifest.json` (`dist/chrome`, `dist/edge`, or an extracted ZIP folder), not the repository root or `dist`. |
| Extension will not load from the store ZIP | Extract the ZIP into an empty folder and load that folder unpacked. Confirm it passed `bun run validate:builds` and that the file is the 0.6.0 package. |
| Firefox asks for site access | Firefox MV3 requires user-granted host/site access for content scripts. Open the extension permissions/site access controls and allow access on sites where cosmetics should run. |
| Firefox temporary add-on disappears | Temporary add-ons are removed on browser close. Signed AMO installation is not available; store submission has not happened. |

## 2. Filtering and pages

| Problem | Check and fix |
| --- | --- |
| Some ads remain | OmniShield is not a full uBlock Origin or Adblock Plus replacement. Matching rules only; in-stream YouTube ads and creator sponsorships are not blocked. |
| A site broke or a feature is blocked | Pause protection on that site from the popup or add it to the allowlist. Reload the tab. See whether the site can be narrowed with a temporary exception. |
| Tracking parameters still appear | Only 37 curated tracking parameters are removed, and per-site parameter exceptions or disabled parameter protection keep them. Check Settings → Privacy. |
| Custom list rules rejected | Unsupported syntax, unsafe redirects, `:has()` cosmetic selectors and over-limit rules are rejected with diagnostics. Open Diagnostics to see the rule and reason. |
| Firefox network counters show "Unavailable" | Firefox does not expose rule-match debug feedback. This is expected, not a failure. Counters are also unavailable in production browsers without debug feedback. |

## 3. Filter updates

| Problem | Check and fix |
| --- | --- |
| A filter check failed | The last-known-good list content and rules stay active. Check the connection, confirm the URL uses HTTPS (loopback HTTP is allowed only for local tests), and confirm the server returns filter text, not HTML. Updates → history shows the failed step. |
| A URL list does not update | Only user-added URL lists are downloaded. Bundled lists are local and never fetched. Check that the list is enabled and has a URL. |
| Retry is delayed | Retry backoff runs 5, 10, 20, 40, 80, 160, then 240 minutes. Use **Check for updates now** for an immediate attempt. |

## 4. Settings and data

| Problem | Check and fix |
| --- | --- |
| Settings were lost | Settings are stored in the browser profile. Clearing browser data, using a different profile, or uninstalling removes them. Re-import an exported settings file if you have one. |
| Need a clean start | Dashboard → Settings → Reset, or remove the extension and load it again. |
| Privacy questions | No account or telemetry exists. See the privacy policy at https://ocxyvii.github.io/omnishield/privacy.html. |

## 5. Contact

Support: support@omnitrust.africa
Security: security@omnitrust.africa (see `docs/security/reporting.md`)
Privacy: privacy@omnitrust.africa
