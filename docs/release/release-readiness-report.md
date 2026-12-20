# OmniShield 0.6.0 Production Release Readiness Report

Date: 2026-12-20
Publisher: OmniTrust Africa
Decision owner: repository owner
Prepared by: release engineering review (internal)

## Final decision

# READY FOR CONTROLLED BETA

Version 0.6.0 is ready for controlled beta distribution through the public website and validated packages. It is **not** labelled stable, is **not** submitted to any store, and has **no** independent external security audit.

Store submission remains an owner action after explicit approval. The product is not ready for a broad public stable release or store publication until the owner completes the store steps and the follow-up items in section 6.

## Part A — Release gate review

| Stage | Report or evidence | Gate outcome |
| --- | --- | --- |
| Stage 10 repository integrity | `docs/audit/stage-10-repository-integrity.md`, `source-to-release-traceability.md`, `test-reproducibility-report.md`, `implementation-reality-review.md` | Source-to-release traceability PASS for 0.5.0. History preservation originally FAIL: the remote was empty and the original README commit was absent. With the owner's explicit push request, `main` was pushed normally (no force) at `e4bb026`; the remote now holds the project history from the local root commit. Original README commit is unrecoverable and remains documented. CI is green on `31c3db3`. |
| Stage 11 Firefox and Edge runtime | `docs/testing/stage-11-browser-runtime-report.md` | PASS — official Firefox 162.0.1 and official Microsoft Edge 150.0.4078.105 passed compatibility smoke, including the 0.6.0 re-run on 2026-12-20. |
| Stage 12 YouTube and real-world compatibility | `docs/testing/youtube-expanded-test-report.md`, `youtube-player-health-report.md`, `website-compatibility-matrix.md`, `false-positive-remediation-log.md`, `youtube-fixture.spec.ts`, `live-youtube.spec.ts` | PASS with limits — ten controlled website fixtures passed with one narrow banking exception and zero unresolved critical breakage; Stage 12 live YouTube passed once and later showed live-site variability. On 2026-12-20 the 0.6.0 deterministic fixture passed (17.4 s) and the live regression passed on retry (1.4 m): 4 ad requests blocked, 41 core playback requests with 0 blocked, 1 cosmetic element hidden, 0 player errors. |
| Stage 13 security and performance | `docs/security/adversarial-testing-report.md`, `advanced-threat-model.md`, `privacy-data-flow.md`, `permission-review.md`, `external-audit-package.md`, `docs/testing/performance-comparison-report.md`, `resource-usage-report.md`, `engine-performance-results.json` | PASS internally — all Critical and High internal findings fixed and regression-tested; 17 new adversarial/extension-surface tests; 0 dependency vulnerabilities. No external audit. Performance costs measured and disclosed. |
| Stage 14 website deployment | `docs/deployment/github-pages-deployment-report.md`, `live-website-verification.md`, `website-link-audit.md` | PASS — GitHub Pages enabled (HTTP 201), workflow runs succeeded for `e4bb026` and `31c3db3`, live site returns 200, pages and downloads verified, no broken internal links, live download hashes match. |
| Stage 15 release candidate | `docs/release/package-validation-report.md`, `store-submission-readiness.md`, `store-listing-claims-audit.md`, this report | PASS — fresh 0.6.0 packages built, validated, installed and tested; store packages, listing and policies prepared; claims audited. |

## Part B — Release versioning

- Previous version: 0.5.0 with stale packages.
- New version: **0.6.0**. The code changed after 0.5.0 (Stage 12 YouTube logic, Stage 13 security fixes and caps, website/doc corrections). Reusing 0.5.0 with different package bytes would break traceability.
- Semantic versioning: minor bump for new functionality and fixes while remaining pre-1.0. It is not 1.0.0 and not labelled stable.
- Version coherence verified in `package.json`, `apps/extension/package.json`, `apps/extension/wxt.config.ts`, `bun.lock`, all three built manifests, `releases/release-manifest.json`, release notes and site downloads.
- Stale 0.5.0 packages and checksums moved to `releases/archive/0.5.0/` and removed from the website.

## Part C — Package validation summary

Detailed evidence: `docs/release/package-validation-report.md`.

| Check | Chrome | Edge | Firefox |
| --- | --- | --- | --- |
| Built from reviewed source (`e4bb026`) | yes | yes | yes |
| Version 0.6.0 and manifest inspected | yes | yes | yes |
| Permissions and content-script scope inspected | yes | yes | yes |
| Assets and icons present (32 files) | yes | yes | yes |
| Archive integrity, root `manifest.json`, no extra entries | yes | yes | yes |
| ZIP content equals `dist/<target>` | yes | yes | yes |
| Checksums recomputed and matched | yes | yes | yes |
| Runtime install and compatibility test | Chromium 148.0.7778.96 passed; extracted ZIP also loaded and popup rendered | Edge 150.0.4078.105 passed | Firefox 162.0.1 passed |
| Deterministic package bytes | yes | yes | yes (XPI identical to ZIP) |

Deterministic ZIP packaging fix: `scripts/release/package-release.ts` now normalizes file times and excludes browser `_metadata`. Two consecutive packaging runs produced identical hashes. Package hashes:

- Chrome: `35bbde739f286316b6cc1abdfc15bc9b158906f6c5a5cadc425f394a89fb523a`
- Edge: `46fadf708b3a3db4efdd8b847bda5bf44b10eb432cf9df9520b1917866c048d5`
- Firefox ZIP/XPI: `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac`

Source archive: `releases/source/omnishield-0.6.0-source.zip` (git archive of code commit `e4bb026`). Clean extraction + `bun install --frozen-lockfile` + `bun run build:release` reproduced all three build directory hashes exactly. Later commits after `e4bb026` change packaging script determinism, tests, docs and store assets only; extension source is unchanged.

Quality checks on final code:

- Lint: passed, 114 files.
- Typecheck: passed.
- Tests: 218 passed in 24 files (unit, integration, privacy, security, capability, adversarial).
- Dependency audit: 0 vulnerabilities in 197 packages.
- Chromium extension browser tests: 10 passed (2.8 m).
- Build validation: Chrome 38/38, Edge 38/38, Firefox 40/40 checks passed.
- CI on GitHub (`31c3db3`): both jobs passed.

## Part D — Store submission preparation

Details per store: `docs/release/store-submission-readiness.md` and `docs/release/store-submission-checklist.md`. Official policy pages were checked on 2026-12-20 for Chrome Web Store, Firefox Add-ons and Microsoft Edge Add-ons. No package was uploaded and no submission was made.

## Part E — Listing accuracy

Audit: `docs/release/store-listing-claims-audit.md`.

- Forbidden claims scan found no positive use of "blocks every ad", "100% YouTube ads", "completely anonymous", "stops all malware", "independently certified", "approved by security authorities" or similar.
- All claims are tied to implementation or test evidence; limits are disclosed.
- Store status remains **Prepared — not submitted**.

## Part F — Release documentation index

| Required document | Location |
| --- | --- |
| Release notes | `docs/release/release-notes-0.6.0.md`, `releases/RELEASE_NOTES.md` |
| Installation guide | `docs/user/installation.md` |
| Uninstallation guide | `docs/user/uninstall.md`, user guide section 8 |
| Troubleshooting guide | `docs/user/troubleshooting.md` |
| Privacy policy | `docs/privacy-policy.md`, live `privacy.html` |
| Permissions explanation | `docs/user/permissions.md`, `docs/security/permission-review.md` |
| Known limitations | `docs/product/known-limitations.md` |
| Support process | `docs/support/support-process.md` |
| Security reporting policy | `docs/security/reporting.md`, live `security.html` |
| Filter-list attribution | `docs/release/filter-list-attribution.md` |
| Version history | `docs/release/version-history.md`, `CHANGELOG.md` |
| Deployment evidence | `docs/deployment/github-pages-deployment-report.md`, `live-website-verification.md`, `website-link-audit.md` |
| Package validation | `docs/release/package-validation-report.md` |
| Store preparation | `docs/release/store-submission-readiness.md`, `store-submission-checklist.md` |
| Listing accuracy | `docs/release/store-listing-claims-audit.md` |

## Part G — Release readiness scorecard

| Category | Result | Evidence | Outstanding action |
| --- | --- | --- | --- |
| Core functionality | **PASS** | 218 Vitest tests; 10 real Chromium extension tests; network blocking, cosmetics, privacy, updates, rollback and diagnostics verified. | None for controlled beta. |
| Browser compatibility | **PASS** | Chromium 148.0.7778.96 and Brave 150.1.92.144 full compatibility; official Firefox 162.0.1 and Edge 150.0.4078.105 compatibility smoke passed on 0.6.0; Opera/Vivaldi manifest-only. | Run Opera/Vivaldi runtime tests before claiming them; signed Firefox install/update test. |
| YouTube reliability | **PASS** | 0.6.0 fixture passed 17.4 s; 0.6.0 live regression passed 1.4 m (4/4 matching ad requests blocked, 0/41 core playback requests blocked, 0 errors); Stage 12 expanded report exists. | Re-run live expanded YouTube programme before store submission or stable launch; headed PiP unverified. |
| Website compatibility | **PASS** | Stage 12 ten controlled site fixtures passed with one narrow bank exception and documented limits; 0 legitimate requests blocked in Stage 13 fixtures. | Optional public-site spot checks and Firefox/Edge website-suite runs. |
| Privacy | **PASS** | No account, telemetry or remote logging; source scan confirms only list/feed downloads; privacy policy corrected, live and accurate; no data collection declared. | Owner confirms privacy mailbox is monitored; local storage is not encrypted (documented). |
| Security | **PASS** | Stage 13 internal adversarial review: all Critical/High findings fixed; 17 new tests; 0 dependency vulnerabilities; permission review and threat model present. | Independent external audit is not done; broad host permissions accepted risk; pin Actions to commit SHAs and sign artifacts. |
| Performance | **PASS** | Stage 13 local browser benchmark and engine microbenchmarks; measured cost one extra process, about 120 MB RSS, higher script time, 7.8–9.0 KB storage; no speedup claim. | Long-duration soak/leak test and valid startup benchmark. |
| Repository integrity | **PASS** | Remote `main` pushed normally with owner approval; CI green on `31c3db3` and `802eb60`; 0.6.0 clean-source rebuild matches build hashes; lockfile version fixed. | Original README commit is unrecoverable; documented in Stage 10 audit. |
| Packaging | **PASS** | Fresh 0.6.0 builds; deterministic ZIPs; checksums, manifest, validation report, source archive; archives match dist; Chrome ZIP loaded from extracted archive; Firefox/Edge builds run in official browsers. | None. |
| Documentation | **PASS** | All Part F documents exist; site claims match reports; known limitations and stale statements corrected. | Keep docs updated each release. |
| Store compliance | **PASS** | Official Chrome, Firefox AMO and Edge policies checked 2026-12-20; listings accurate; assets sized correctly; privacy/support URLs live; claims audit clean. | Owner must create/sign in to store accounts, authorize submission, upload packages/source, and review the Edge browser-neutral privacy-policy wording. No store has approved anything. |
| Maintenance readiness | **PASS** | Update schedule/rollback, versioning process, CI workflows on `ubuntu-24.04`, support process, security reporting and rollback plan documented. | Owner confirms mailboxes; pin Actions to commit SHAs; sign release artifacts; no long-term support SLA exists. |

No critical failure is overridden by an average. All gates required for a controlled beta are verified with the limits listed above.

## 6. Exact outstanding actions

Owner actions before public/store release:

1. Test the 0.6.0 Chrome package from https://ocxyvii.github.io/omnishield/ in Chrome (`chrome://extensions` → Developer mode → Load unpacked → extracted folder), or load `dist/chrome`.
2. Create or sign in to Chrome Web Store, Microsoft Partner Center and Firefox Add-ons (AMO) developer accounts.
3. Explicitly authorize store uploads. Upload the 0.6.0 packages from `releases/`, complete listings/privacy/permission fields, and for AMO upload `releases/source/omnishield-0.6.0-source.zip` with the build instructions in `docs/release/store-submission-readiness.md`.
4. Review the Edge policy wording request that a privacy policy primarily refer to Edge; add an Edge-specific note if needed.
5. Confirm support@, security@ and privacy@omnitrust.africa mailboxes are real and monitored.
6. Decide whether to commission an independent external security audit before a stable 1.0 release.
7. Optional hardening before stable: pin GitHub Actions to commit SHAs, sign release artifacts and remove duplicate `optional_host_permissions`.
8. Re-run the live YouTube expanded programme and headed PiP check before stable release or store submission.

Do not upload to stores, publish a GitHub release, tag a stable version or make a public launch announcement without explicit owner approval. No such action was taken in this work.
