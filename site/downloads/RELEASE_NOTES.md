# OmniShield 0.5.0 release notes

Date: 2026-12-17

OmniShield 0.5.0 is the controlled public release preparation build from OmniTrust Africa. It adds a reliable filter update service, release validation and packaging, CI release gates and a public project website.

## Highlights

- **Filter update service.** Scheduled checks every 12 hours with retry backoff from 5 to 240 minutes, 15-second network timeout, offline skip, HTTP 304/version/unchanged-content comparison, and a manual **Check for updates now** action. Update history shows all 12 steps; changelog shows applied list changes.
- **Last-known-good protection.** Lists are downloaded as data, size-capped, validated as filter text, parsed and compiled into browser rules, then capacity-checked, deployed and verified. If download, validation or deployment fails, the previous list content and installed rules are restored and kept active. Remotely downloaded JavaScript is never executed.
- **Core blocking independence.** Bundled static rulesets keep blocking when an update source is unreachable or offline.
- **Release engineering.** GitHub Actions CI for lint, typecheck, unit, integration, privacy, security, browser capability, browser tests, dependency audit, production builds, build validation and release packaging. Only validated builds are packaged.
- **Release artifacts.** Chrome Web Store ZIP, Microsoft Edge Add-ons ZIP and Firefox Add-ons ZIP/XPI with SHA-256 checksums, release manifest and release notes.
- **Public website.** Static product site under `site/` for GitHub Pages with overview, features, compatibility, installation, downloads, release history, privacy, security reporting, documentation and contact sections.
- **Store submission preparation.** Listing copy, permission justifications, privacy disclosures, testing notes, icons and captured screenshots for Chrome Web Store, Firefox Add-ons and Microsoft Edge Add-ons. Submission status is prepared; no store approval or publication is claimed.

## Security and privacy

- Remote subscription and threat-feed URLs must use HTTPS (loopback HTTP is allowed for local testing), reject embedded credentials and verify the final response URL.
- Download bodies are streamed with a 2 MB cap; HTML, binary, empty and truncated filter lists are rejected.
- Privileged extension-page requests are separated from content-script senders. Prototype-like subscription IDs and state keys are rejected.
- `alarms` permission added solely for the periodic filter update check. Existing permissions and host access are unchanged.
- No account, telemetry, remote logging or browsing-history upload. No external security audit has been performed; see `docs/security/security-audit.md`.

## Browser builds

| Browser | Source directory | Package |
| --- | --- | --- |
| Chrome | `dist/chrome/` | `releases/omnishield-0.5.0-chrome.zip` |
| Microsoft Edge | `dist/edge/` | `releases/omnishield-0.5.0-edge.zip` |
| Firefox | `dist/firefox/` | `releases/omnishield-0.5.0-firefox.zip` and `.xpi` |

Known limits: Safari is not built. Firefox rule-match debug counters are unavailable. Edge, Opera and Vivaldi runtime tests remain unverified in their branded browsers; their builds are manifest-validated. YouTube in-stream ads and creator sponsorships are not blocked. Store approval and publication have not been granted.
