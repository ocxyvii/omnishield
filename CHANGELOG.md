# Changelog

All notable changes to OmniShield are recorded here. Versions follow the extension manifest version.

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
