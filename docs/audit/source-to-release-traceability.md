# Stage 10 — Source-to-Release Traceability Audit

- Date: 2026-12-18
- Audited source commit: `5fa0d3b9bfc87251dadc9381e57285a568006977`
- Release version: `0.5.0`
- Method: read-only inspection, independent SHA-256 recomputation, clean-export rebuild, archive extraction and content checks. `validate:builds` and `release:package` were not run because they overwrite `releases/validation.json` and release artifacts.

## 1. Summary

All three release packages are traceable to the audited source and version:

- Independent SHA-256 checksums match `releases/SHA256SUMS.txt` and `releases/release-manifest.json`.
- A clean export of commit `5fa0d3b...` (`git archive HEAD`) with `bun install --frozen-lockfile` rebuilt all three targets to the **exact source directory hashes** stored in `dist/builds.json`, `releases/validation.json`, and `releases/release-manifest.json`.
- All 32 files in each archive match the corresponding rebuilt `dist/<browser>` files byte for byte.
- Manifests, permissions, entrypoints, icons, and internal pages are correct for each target.
- No unexpected executable remote code, source maps, development files, credentials, local paths, or duplicate files were found.

Minor traceability defects remain: `bun.lock` stores `apps/extension` at version `0.4.0`, several documentation files contain stale or inaccurate statements, and the build validator has two small coverage gaps.

## 2. Version and metadata coherence

| Source | Version / value | Status |
| --- | --- | --- |
| `package.json` | `0.5.0` | Match |
| `apps/extension/package.json` | `0.5.0` | Match |
| `apps/extension/wxt.config.ts` | `0.5.0` | Match |
| `dist/chrome/manifest.json`, `dist/edge/manifest.json`, `dist/firefox/manifest.json` | `0.5.0` | Match |
| `releases/release-manifest.json` | `"version": "0.5.0"` | Match |
| `releases/RELEASE_NOTES.md` compared with `docs/release/release-notes-0.5.0.md` | Byte-identical | Match |
| `site/index.html`, `site/docs.html`, `site/downloads/SHA256SUMS.txt` | `0.5.0` package names and hashes | Match |
| `bun.lock` (`apps/extension`) | `version: "0.4.0"` (line 28) | **Stale** |
| Other nine workspace package versions in `bun.lock` | Match their `package.json` files | Match |

`bun install --frozen-lockfile` still succeeds with the stale workspace version (167 packages, 6.49 s in a clean export). The release artifacts do not embed the lockfile, so the packages are still version-consistent at runtime. The lockfile metadata remains a traceability defect and should be corrected in the next normal dependency update.

## 3. Release packages and checksums

Recomputed with `shasum -a 256` and with a Bun SHA-256 script; values match `releases/SHA256SUMS.txt`, `releases/release-manifest.json`, and `site/downloads/SHA256SUMS.txt`.

| Package | Bytes | SHA-256 | Files |
| --- | ---: | --- | ---: |
| `releases/omnishield-0.5.0-chrome.zip` | 175027 | `5a817bbb3453a44447ca971118f2f79cf49dd4dd2773d6d0ba5a4645e9fb4efa` | 32 |
| `releases/omnishield-0.5.0-edge.zip` | 175027 | `d4259377864283e4e62a2ca9e4f3ef3d92477e86e4ae2d82f030d53fc30b5d71` | 32 |
| `releases/omnishield-0.5.0-firefox.zip` | 175102 | `ec5e7cf4987022ac00b78ccc088742656905a168dd29642541feccb94ac22a74` | 32 |
| `releases/omnishield-0.5.0-firefox.xpi` | 175102 | `ec5e7cf4987022ac00b78ccc088742656905a168dd29642541feccb94ac22a74` (identical copy) | 32 |

Release manifest metadata: `generatedAt: 2026-12-18T06:40:22.602Z`, `validatedAt: 2026-12-18T06:40:02.222Z`. `releases/validation.json` reports `passed: true` for all targets (chrome 38 checks, edge 38 checks, firefox 40 checks, zero failures).

Source directory hashes (build script algorithm, recorded in `dist/builds.json` and matched by `releases/validation.json`):

| Target | Directory SHA-256 | Files |
| --- | --- | ---: |
| Chrome | `4f3132188e820032052a12aaaa160e520043db9391ed4c44ab415fd08e16c1a0` | 32 |
| Edge | `d90201a64c79ae686a997ada014f670c785b4960a45803a9aba53c0a36a48282` | 32 |
| Firefox | `825e5cd04e715c030dce17f69f2c0a5e6277a1c3dea167bb671df70b9b8396bd` | 32 |

## 4. Clean-source rebuild provenance

Procedure:

1. `git archive HEAD | tar -x -C <temp-dir>` produced a clean copy containing only tracked files from commit `5fa0d3b...`.
2. `bun install --frozen-lockfile` completed with 167 packages installed.
3. `bun run build:release` rebuilt all three targets.

Observed output:

```text
Built chrome: dist/chrome (32 files, sha256 4f3132188e820032...)
Built edge: dist/edge (32 files, sha256 d90201a64c79ae68...)
Built firefox: dist/firefox (32 files, sha256 825e5cd04e715c03...)
```

All three hashes exactly reproduce the stored release-manifest source hashes. The release ZIPs were not modified; their mtimes remain `Dec 18 09:40` (the build validation timestamp), before the audit build.

## 5. Archive content and manifest verification

### 5.1 Archive integrity

- `unzip -tq` passes for all three ZIPs and the XPI.
- Each archive contains **32 files** and no duplicate names.
- `manifest.json` is at the archive root.
- No path traversal entries, `__MACOSX` entries, source maps, TypeScript sources, `node_modules`, `.env` files, test files, or generated `_metadata` directories exist.
- All 32 archive files match the rebuilt `dist/<browser>` files by SHA-256 (verified per-file with `diff` on sorted SHA-256 manifests).
- `releases/validation.json` confirms `fileCount` 32 for every target, matching the archive counts.

Note: the working tree's ignored `dist/chrome/_metadata/generated_indexed_rulesets/` directory (created when Chromium loaded the unpacked extension during the compatibility test) is **not** part of the release ZIP, not counted in the 32 build files, and not included in the build hash. The 32 release files remain identical.

### 5.2 Manifest contents

| Property | Chrome | Edge | Firefox |
| --- | --- | --- | --- |
| `manifest_version` | 3 | 3 | 3 |
| `name` | OmniShield | OmniShield | OmniShield |
| `version` | 0.5.0 | 0.5.0 | 0.5.0 |
| Permissions | `storage`, `tabs`, `alarms`, `declarativeNetRequest`, `declarativeNetRequestFeedback` | Same | Same |
| `host_permissions` | `["http://*/*", "https://*/*"]` | Same | Same |
| `optional_host_permissions` | `["http://*/*", "https://*/*"]` | Same | Same |
| Background entrypoint | `background.service_worker: "background.js"` | Same | `background.scripts` with `background.js`; `browser_specific_settings.gecko.id: "omnishield@omnitrust.africa"`; `strict_min_version: "140.0"`; `data_collection_permissions.required: ["none"]` |
| Content scripts | `content.js`, matches `http://*/*` and `https://*/*`, `all_frames: true` | Same | Same |
| DNR rulesets | 6 static rulesets (24 compiled static rules) | Same | Same |
| Icons | `icon/16.png`, `32.png`, `48.png`, `96.png`, `128.png` present | Same | Same |
| Internal pages | `popup.html`, `dashboard.html`, `options.html`, `onboarding.html`; local assets only | Same | Same |
| Redirect resources | `redirect/noop.js`, `redirect/noop.txt`, `redirect/noop.html` present | Same | Same |
| Custom CSP / externally connectable | Not set | Not set | Not set |

Chrome and Edge packages use the same MV3 service worker structure; Firefox uses MV3 background scripts with the Gecko ID and minimum version above.

### 5.3 Executable code and remote references

- Bundle scan for `eval(`, `new Function(`, `importScripts(`, `document.write(`, and `innerHTML=` found no `eval(` or `new Function(`.
- `innerHTML=` appears only inside the bundled React DOM runtime in `chunks/useTheme-DYH5rVx_.js` (minified library code). Source lint scanned 112 source files with no blocked pattern.
- No remote `<script>` tags exist in the extension HTML pages.
- External URL strings in bundles are limited to data/licence/reference strings:
  - bundled demo list homepages at `https://omnishield.example/filters/{advertising,tracking,analytics,malvertising,annoyances,social}`;
  - licence/derivation references to `https://easylist.to/` and `https://github.com/AdguardTeam/AdguardFilters` and W3C/Tailwind/React licence URLs;
  - the URLhaus threat-feed URL `https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt` and project page `https://gitlab.com/malware-filter/urlhaus-filter`.
- Source review confirms network requests occur only for user-added URL filter lists and explicit threat-feed updates. The bundled lists have no update URL and are compiled into static rulesets at build time.

### 5.4 Installability evidence

- The Chrome unpacked build loaded in real Chromium and passed 9 browser tests plus 1 Chromium compatibility test. The built `.output/chrome-mv3` files match `dist/chrome`, and all 32 files match the Chrome ZIP. This supports the Chrome ZIP as an install candidate.
- Edge and Firefox packages passed manifest and structural validation. They were not loaded in branded Edge or Firefox runtimes in this audit. The Firefox runtime test is skipped when geckodriver is absent (see `test-reproducibility-report.md`). Store submission approval is not verified or claimed.

## 6. Validation and packaging script review

- `scripts/release/validate-builds.ts` validates `dist/<target>` directories, not ZIP/XPI archive contents. The ZIP-to-dist equality in this audit was verified manually.
- Icon checks cover only `16`, `32`, `48`, and `128` (`scripts/release/validate-builds.ts:196`); `icon/96.png` is referenced by the manifests and is present in all three packages, but the validator does not check it.
- `scripts/release/package-release.ts` builds archives with the system `zip` tool and copies packages to `site/downloads`. The release manifest checksums and byte counts matched the actual files. `releases/RELEASE_NOTES.md` and `site/downloads/RELEASE_NOTES.md` match the source release notes.
- `site/downloads/SHA256SUMS.txt` matches `releases/SHA256SUMS.txt` and the recomputed archive hashes.
- `.github/workflows/ci.yml` runs lint, typecheck, unit, integration, privacy, security, capability tests, dependency audit, `build:release`, `validate:builds`, and Chromium browser/compatibility tests.
- `.github/workflows/release.yml` runs the same non-browser checks plus Chromium browser tests, builds and validates releases, captures screenshots (`continue-on-error`), packages releases, and uploads artifacts. It does **not** run the Firefox runtime test or the live YouTube test.
- `.github/workflows/pages.yml` copies `releases/*.zip`, `*.xpi`, `SHA256SUMS.txt`, and `RELEASE_NOTES.md` into `site/downloads/` before deploying the site.

## 7. Documentation traceability findings

These defects do not change package hashes, but they reduce source/documentation accuracy:

| File and line | Finding | Impact |
| --- | --- | --- |
| `README.md:40` | States "Threat-feed matches are not available because no live threat feed is connected." | **False for 0.5.0.** The extension bundles a 15-domain URLhaus snapshot, shows threat-feed matches, and real browser tests observe `MALICIOUS_REQUEST_BLOCKED`. |
| `docs/architecture/overview.md:304` | States "No `host_permissions` key is generated." | **False for 0.5.0.** All manifests require `http://*/*`, `https://*/*`. |
| `docs/privacy-policy.md:32` and `site/privacy.html:49` | Says "a bundled/configured list is scheduled for update". | **Inaccurate.** Scheduled updates filter on `sourceType === 'url'` and skip `isBundled` records (`packages/filtering/engine.ts:793,818`). Bundled lists are never fetched. |
| `docs/testing/cross-browser-report.md:1-6` | Extension version `0.4.0`, old build hashes, Stage 7 results. | Stale for 0.5.0; not updated with Stage 9/10 evidence. |
| `docs/testing/youtube-regression-report.md` | Stage 4 (`0.4.0`) report states 4 network matches by YouTube rules. | Stale evidence; the 0.5.0 live run logs `networkRequestsBlockedByYoutubeRules: 0`. See `implementation-reality-review.md`. |
| `bun.lock:28` | Workspace `apps/extension` version `0.4.0`. | Stale lockfile metadata; frozen install still passes. |

## 8. Task 2 verdict

**PASS for source-to-release traceability and checksum verification.** All release packages have verified hashes, rebuild exactly from commit `5fa0d3b...`, contain the expected 0.5.0 manifests, and contain no unexpected executable remote code or sensitive files. Firefox/Edge runtime installability is not verified, and the documentation/lockfile defects above remain open.
