# OmniShield 0.6.0 Package Validation Report

Date: 2026-12-20
Status: **Fresh 0.6.0 production release candidate packages validated. Store status: Prepared — not submitted.**

## 1. Reviewed source and version decision

- Source commit for packaged builds: `e4bb026` (working tree at validation time, pushed to `main` at https://github.com/ocxyvii/omnishield).
- Version decision: bump from `0.5.0` to `0.6.0`. The 0.5.0 packages were stale: they did not include Stage 12 YouTube changes, Stage 13 security fixes and resource caps, or the 0.6.0 website and documentation corrections. Keeping version 0.5.0 with different bytes would break traceability. A new minor version is used, not 1.0.0, because this is a release candidate for controlled beta and is not a stable release.
- Version sources agree: `package.json`, `apps/extension/package.json`, `apps/extension/wxt.config.ts`, `bun.lock` workspace version, every `dist/<target>/manifest.json`, `releases/release-manifest.json`, `releases/RELEASE_NOTES.md` and `site/downloads/`.
- The stale 0.5.0 packages and their checksums were moved to `releases/archive/0.5.0/` and are not linked from the website or copied into site downloads.

## 2. Commands run and results

| Step | Command | Result |
| --- | --- | --- |
| Lint | `bun run lint` | Passed: 114 source files, no blocked patterns. |
| Type check | `bun run typecheck` | Passed (root and extension). |
| Unit, integration, privacy, security, capability tests | `bun run test` | Passed: 218 tests in 24 files. |
| Dependency audit | `bun run audit` | Passed: 0 vulnerabilities in 197 packages. |
| Fresh release build | `bun run build:release` | Passed: Chrome, Edge and Firefox, 32 files each. Deterministic rebuild from the source archive matched all three hashes exactly. |
| Build validation | `bun run validate:builds` | Passed: Chrome 38 checks, Edge 38 checks, Firefox 40 checks; zero failures. |
| Store screenshots and promo imagery | `bun run screenshots` | Passed: four 1280×800 screenshots, 440×280 small promo tile, 1400×560 marquee. |
| Package | `bun run release:package` | Passed: three ZIP files plus Firefox XPI, checksums, manifest and release notes. |
| Browser extension suite | `bun run test:browser` | Passed: 10 tests in Playwright Chromium 148.0.7778.96. |
| Chromium compatibility | `BROWSER_TARGET=chrome bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/chromium.spec.ts` | Passed: 1 test, Chromium 148.0.7778.96 (57.8 s). |
| Firefox compatibility | `GECKODRIVER=/tmp/omni-browsers/geckodriver/geckodriver FIREFOX_BINARY=/tmp/omni-browsers/firefox/Firefox.app/Contents/MacOS/firefox BROWSER_TARGET=firefox bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/firefox.spec.ts` | Passed: 1 test, official Firefox 162.0.1 (58.6 s). |
| Edge compatibility | `BROWSER_TARGET=edge BROWSER_EXECUTABLE='/tmp/omni-browsers/edge/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/chromium.spec.ts` | Passed: 1 test, official Microsoft Edge 150.0.4078.105 (1.3 m). |
| Chrome ZIP install check | Extracted `releases/omnishield-0.6.0-chrome.zip` and loaded it unpacked in Playwright Chromium 148 | Passed: service worker started, popup opened, manifest version `0.6.0`, popup text rendered. |

YouTube on 0.6.0 (2026-12-20): deterministic fixture `tests/youtube/youtube-fixture.spec.ts` passed in 17.4 s. Live regression `tests/youtube/live-youtube.spec.ts` passed in 1.4 m on retry after an initial `page.goto` navigation timeout before extension involvement; playback started and advanced, controls passed, and the run recorded no blocked core playback requests and no page errors. Stage 12 expanded evidence remains in `docs/testing/youtube-*.md`.

## 3. Package hashes and bytes

| Target | File | Bytes | Files | SHA-256 |
| --- | --- | ---: | ---: | --- |
| Chrome | `releases/omnishield-0.6.0-chrome.zip` | 178958 | 32 | `35bbde739f286316b6cc1abdfc15bc9b158906f6c5a5cadc425f394a89fb523a` |
| Edge | `releases/omnishield-0.6.0-edge.zip` | 178958 | 32 | `46fadf708b3a3db4efdd8b847bda5bf44b10eb432cf9df9520b1917866c048d5` |
| Firefox | `releases/omnishield-0.6.0-firefox.zip` | 179032 | 32 | `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac` |
| Firefox XPI | `releases/omnishield-0.6.0-firefox.xpi` | 179032 | 32 | `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac` (byte-identical copy) |

Packaging determinism fix (Stage 15): `scripts/release/package-release.ts` now stages each build without browser `_metadata`, normalizes file modification times and uses `zip -X`. Two consecutive packaging runs produced identical ZIP hashes. Before this fix, ZIP hashes changed on every rebuild even when build contents were identical.

Source directory hashes (recorded in `dist/builds.json`, `releases/validation.json` and `releases/release-manifest.json`):

| Target | Directory SHA-256 | Files |
| --- | --- | ---: |
| Chrome | `a68b78b21faddd0f0d5002e31f562c1a0bdf2d5945645bc9507ffdaa7f4977b4` | 32 |
| Edge | `2d3972d34b44760d1a082f7d66de27b66f7854b18ca9ceb9d0f3755fb6a1d57c` | 32 |
| Firefox | `c906894074b0dd3d0c2da289c06158746b4f959a0dc4022adb0219ce06d598c9` | 32 |

Checksums match `releases/SHA256SUMS.txt`, `releases/release-manifest.json`, `site/downloads/SHA256SUMS.txt` and the live website downloads.

## 4. Archive and manifest inspection

For each ZIP and the XPI:

- `unzip -tq` reported no errors.
- The archive contains 32 files with `manifest.json` at the root.
- `diff -r` against `dist/<target>` found no differences.
- No path traversal, `__MACOSX`, source map, TypeScript source, `node_modules` or unexpected file entries were found.
- Manifest: `manifest_version: 3`, name `OmniShield`, version `0.6.0`.
- Permissions exactly: `storage`, `tabs`, `alarms`, `declarativeNetRequest`, `declarativeNetRequestFeedback`.
- Host permissions: `http://*/*`, `https://*/*`. Optional host permissions: same patterns.
- No `content_security_policy`, no `externally_connectable`.
- Web accessible resources: `redirect/*` only.
- Chrome and Edge: `background.service_worker: background.js`, no Gecko block.
- Firefox: `background.scripts: ["background.js"]`, Gecko ID `omnishield@omnitrust.africa`, `strict_min_version: 140.0`, `data_collection_permissions.required: ["none"]`.

## 5. Source archive and Firefox source submission

`releases/source/omnishield-0.6.0-source.zip` is a `git archive` of commit `e4bb026` (full repository including lockfile, build scripts, source, docs and tests). A clean extraction to a temp folder, `bun install --frozen-lockfile` and `bun run build:release` rebuilt Chrome, Edge and Firefox with the exact source hashes in section 3. This source archive is suitable as the base for a Firefox Add-ons source submission; add a short reviewer README with these build steps if AMO requests one.

## 6. Limits

- Firefox, Edge and Chrome compatibility tests loaded `dist/<target>` builds. The Chrome archive itself was also extracted and loaded separately; Edge and Firefox archives were verified byte-for-byte against their loaded build folders.
- Store accounts, signing and store-side review were not exercised.
- No independent external security audit was performed.
