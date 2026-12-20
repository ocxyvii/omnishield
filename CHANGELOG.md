# Changelog

All notable changes to OmniShield are recorded here. Versions follow the extension manifest version.

## [0.6.0] - 2026-12-20

### Added

- Stage 12 real-world website compatibility suite using controlled local fixtures for news, blog, search, shopping, social, video, webmail, banking-style, authentication and single-page application sites, plus a deterministic YouTube fixture and an expanded live YouTube programme.
- YouTube player health monitor with rule attribution, single-rule recovery and expanded diagnostics; YouTube ad-request rules now use priority 30 so they win over the duplicate tracker rule.
- Stage 13 adversarial and extension-surface security tests, engine microbenchmarks and browser performance comparison.
- Stage 14 public GitHub Pages website with skip links, mobile navigation, favicon, focus-visible styles and live deployment through `.github/workflows/pages.yml`.
- Stage 15 production release candidate materials: fresh validated packages for version 0.6.0, 1280×800 store screenshots, 440×280 promotional tile, package validation report, store submission readiness, listing claims audit, release readiness scorecard and deployment verification documents.

### Security

- Fixed prototype-property lookup crash in bundled list lookup and rejected prototype-like keys in update state and settings.
- Capped normalized rule sources at 32, network and cosmetic domain entries at 1,000 per rule, site lists at 500 (200 temporary exceptions, 2,000 disabled cosmetic rules), compiled cosmetic rules at 5,000 per kind, stored content reads at 2 MB, and diagnostic fields by allowlist and length.
- Rejected `:has()` cosmetic selectors and sanitized filter-list metadata (controls, bidi characters, length caps).
- Corrected privacy policy wording: bundled lists are local and are not updated from a server; only user-added URL lists are downloaded.

### Fixed

- Player monitor no longer treats the normal SPA `emptied` media event as an unexpected interruption.
- Documentation corrections: threat-feed description, `host_permissions` description, user guide, cross-browser status and lockfile workspace version.

### Release candidate notes

- Version 0.6.0 replaces the stale 0.5.0 packages. Old 0.5.0 packages are archived under `releases/archive/0.5.0/` and are not offered on the website.
- Store status remains **Prepared — not submitted**. No store approval, external certification or stable-release label is claimed.

## [0.5.0] - 2026-12-17

### Added

- Filter update service inside `FilterEngine`: schedule check, download, response validation, integrity/format check, parsing, duplicate/unsupported detection, compilation, capacity validation, deploy, verify, rollback/preserve last-known-good, and result recording.
- Scheduled checks every 12 hours through `chrome.alarms`/`browser.alarms`; retry backoff 5, 10, 20, 40, 80, 160, 240 minutes; 15-second network timeout; offline skip; HTTP 304 and content/version comparison; manual update request `RUN_FILTER_UPDATES`; last 50 history entries and changelog entries.
- Update centre UI in `UpdatesPanel` with next check, last checks, retry schedule, update history with step details and changelog.
- Release tooling: `scripts/release/validate-builds.ts`, `scripts/release/package-release.ts`, `scripts/release/capture-screenshots.ts`, `scripts/lint.ts`.
- GitHub Actions workflows for CI, tagged releases and GitHub Pages.
- Release packages, checksums, manifest, release notes, website and store submission materials.
- Stage 8 benchmark and security audit documentation.

### Security

- Filter lists and threat feeds must use HTTPS or loopback HTTP, reject credentials and validate the final response URL.
- Streaming 2 MB download limit and HTML content-type pre-check.
- Prototype-like subscription IDs and state keys rejected.
- Privileged `handleRequest` only accepts extension-page senders; content-script listener checks runtime ID.
- Added `alarms` permission for periodic update checks.

### Fixed

- Failed filter deployment now restores the previous list content, metadata and installed rules.

## [0.4.0] - 2026-12-16

### Added

- Stage 7 cross-browser adapter layer and deterministic builds for Chrome, Edge, Brave, Opera, Vivaldi and Firefox.
- Stage 6 control centre: popup, dashboard, settings and onboarding pages.
- Stage 5 privacy protection: tracker/fingerprint rules, safe tracking-parameter removal and threat-feed handling.

## Earlier stages

Stages 1 to 4 established the MV3 extension shell, filter parser/compiler/deployment pipeline, bundled rulesets, cosmetic filtering and narrow YouTube protection.
