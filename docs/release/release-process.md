# OmniShield Release Process

Status: Release process for version 0.6.0
Date: 2026-12-17

## 1. Release principles

- Package only builds that passed all mandatory checks and manifest/ruleset validation.
- Never claim store approval, store publication or browser support that has not been tested.
- Keep download and update data as data only. No remotely downloaded JavaScript.
- A failed check stops the release. Do not bypass a failed gate by editing hashes or removing assertions.
- Keep privacy disclosures aligned with manifest permissions and runtime behavior.

## 2. Release gates

A release must not be published or submitted if any item below is true:

| Gate | Check | Evidence |
| --- | --- | --- |
| Extension installs | Chrome/Chromium browser tests load the unpacked build and extension pages respond. Firefox runtime is tested where geckodriver is available; otherwise mark as unverified. | `bun run test:browser`, `bun run test:compat:chromium`, `tests/browser-compatibility/firefox.spec.ts` |
| Critical tests pass | Lint, typecheck, unit, integration, privacy, security and capability tests pass. | CI logs; `bun run verify` |
| Blocking is simulated | Real Chromium network blocking test passes; blocking is not mocked. | `tests/browser/network-blocking.spec.ts` |
| YouTube playback regression | Live YouTube test shows playback still starts and advances with no critical regression, or the release is held. | `bun run test:youtube`, `docs/testing/youtube-*.md` |
| High-severity security issues | No open High or Critical finding in `docs/security/security-audit.md` or `remediation-report.md`. | Audit and remediation report |
| Privacy disclosures accurate | `docs/privacy-policy.md`, manifest permissions and store disclosures match runtime behavior. | Manifest validation and audit |
| Compatibility claims verified | Only browsers with observed runtime tests are marked verified. Edge/Opera/Vivaldi remain explicitly unverified until tested. | `docs/testing/cross-browser-report.md` |
| Update safety | Tests prove failed updates/deployments preserve or restore last-known-good content and rules. | `tests/unit/filter-updates.test.ts` |
| Dependency security | `bun audit --audit-level=high` reports no high/critical vulnerability. | CI log |
| Build integrity | Only `dist/chrome`, `dist/edge`, `dist/firefox` hashes recorded in `dist/builds.json` and rechecked in `releases/validation.json` are packaged. | `bun run validate:builds` |

## 3. Versioning

1. Update the version in `package.json`, `apps/extension/package.json` and `apps/extension/wxt.config.ts` together.
2. Add a section to `CHANGELOG.md` and create `docs/release/release-notes-<version>.md`.
3. Update release history on `site/index.html` and the store listing documents.
4. Tag the release commit as `v<version>` only after CI passes and the release manager signs off the gates.

## 4. Exact production build commands

Run from the repository root `/Users/brian/Downloads/OmniShield`:

```bash
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:privacy
bun run test:security
bun run test:compat:capabilities
bun run audit
bun run test:browser
BROWSER_TARGET=chrome bun run test:compat:chromium
bun run test:youtube
bun run build:release
bun run validate:builds
bun run screenshots
bun run release:package
```

For a single target, use `bun run build:chrome`, `bun run build:edge` or `bun run build:firefox`. These write `dist/<target>/`; `bun run build:release` builds Chrome, Edge and Firefox together and records all three hashes in `dist/builds.json`.

Optional additional checks where the tooling exists:

```bash
bun run test:compat:firefox   # needs geckodriver and Firefox
bun run test:youtube          # live network; review any failure before release
```

## 5. Artifacts and exact store targets

| Store | Exact directory or ZIP to submit |
| --- | --- |
| Chrome Web Store | `releases/omnishield-0.6.0-chrome.zip` (source directory `dist/chrome/`) |
| Microsoft Edge Add-ons | `releases/omnishield-0.6.0-edge.zip` (source directory `dist/edge/`) |
| Firefox Add-ons (AMO) | `releases/omnishield-0.6.0-firefox.zip` (identical copy: `releases/omnishield-0.6.0-firefox.xpi`; source directory `dist/firefox/`) |

Each ZIP stores `manifest.json` at its root. Checksums are in `releases/SHA256SUMS.txt`; metadata is in `releases/release-manifest.json`; notes are in `releases/RELEASE_NOTES.md`. Website downloads are copied to `site/downloads/`.

## 6. CI/CD

- `.github/workflows/ci.yml` runs on pushes to `main` and pull requests: dependency install, lint, typecheck, unit/integration/privacy/security tests, browser capability tests, dependency audit, production builds and build validation. A separate job runs Chromium extension and compatibility tests.
- `.github/workflows/release.yml` runs on version tags `v*` and manual dispatch. It runs the same mandatory checks and browser tests, rebuilds all release targets, validates them, captures screenshots best-effort, packages validated builds, uploads artifacts and creates a GitHub release for a tag. Any mandatory step failure stops packaging and release creation.
- `.github/workflows/pages.yml` publishes `site/` with GitHub Pages. No paid infrastructure is required.

If the repository is not connected to GitHub yet, enable GitHub Pages with **Source: GitHub Actions** after pushing the repository. No live URL is claimed in this document.

## 7. Post-package checks

1. Run `shasum -a 256 -c releases/SHA256SUMS.txt` where the file paths resolve (compare artifact lines manually if needed; directory lines refer to `dist/`).
2. Inspect `releases/validation.json` and confirm every listed target has `"passed": true`.
3. Install each ZIP in a clean test profile where the browser is available and confirm the extension loads and core blocking works.
4. Confirm store submission status. Until each store approves, report the status as **Prepared — not submitted** or **Submitted — pending review**.

## 8. Rollback

- Keep the previous release ZIPs and checksums. To roll back a store listing, upload the previous validated package as a new version through the store dashboard.
- Tagged GitHub releases retain the previous artifacts. Do not delete them during an incident.
- Runtime filter updates keep last-known-good list content and installed rules when a download or deployment fails. Users can also disable or remove a URL list in the dashboard.

## 9. Sign-off record for 0.6.0

| Item | Status |
| --- | --- |
| Lint, typecheck, unit, integration, privacy, security, capability tests | Passed locally: lint 114 files, typecheck passed, 218 tests in 24 files passed. |
| Dependency audit | Passed locally: 0 vulnerabilities in 197 packages. |
| Chrome browser tests | Passed locally: 10 browser tests in Chromium 148.0.7778.96; Chromium compatibility test passed (57.8 s). |
| Edge runtime | Passed compatibility smoke in official Edge 150.0.4078.105 (1.3 m) on 2026-12-20. Website and live YouTube suites not run in Edge. |
| Firefox runtime | Passed compatibility smoke in official Firefox 162.0.1 (58.6 s) on 2026-12-20 with geckodriver 0.37.1. Temporary unsigned add-on; rule-match counters unavailable. |
| Opera/Vivaldi runtime | Not verified in branded browsers; manifest-validated only. |
| Live YouTube check | 2026-12-20 on 0.6.0: deterministic fixture passed (17.4 s); live regression passed on retry (1.4 m) with playback, controls, zero blocked core playback requests and zero page errors. Stage 12 expanded programme evidence remains in `docs/testing/youtube-*.md`; PiP unverified. |
| Website deployment | GitHub Pages workflow succeeded; live site verified at https://ocxyvii.github.io/omnishield/ with matching download hashes. CI passed on commit `31c3db3`. |
| Store submission | Prepared, not submitted. No approval or publication claimed. |
