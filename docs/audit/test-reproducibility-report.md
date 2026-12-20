# Stage 10 — Test Reproducibility Report

- Date: 2026-12-18
- Audited commit: `5fa0d3b9bfc87251dadc9381e57285a568006977`
- Environment: macOS (darwin), Bun 1.4.2, no `node` executable, no `gh` CLI. Playwright Chromium 148.0.7778.96 installed. `geckodriver` is not installed at `/tmp/omni-browsers/geckodriver/geckodriver`.
- Documentation command source: `README.md` section "Tests and checks".

## 1. Summary

The non-browser suite and the real-Chromium browser tests are reproducible from a clean export of the tracked source. A clean `git archive HEAD` copy installed with `bun install --frozen-lockfile` (167 packages), passed lint, typecheck, all Vitest tests, and reproduced all three release build hashes.

The following limitations remain:

- Firefox runtime test **skips** because geckodriver is missing and exits 0; it was not exercised for 0.5.0.
- Live YouTube test passed, but it depends on external YouTube/network and does not assert ad blocking or the YouTube-rule counter.
- No real-browser test forces a deployment failure to prove rollback; rollback is covered by unit tests with a fake DNR port.
- `test:browser` rebuilds `dist/chrome` and overwrites `dist/builds.json` with Chrome only until `build:release` is run again.

## 2. Clean-install reproducibility

Procedure in a temporary directory outside the project:

```text
git archive HEAD | tar -x -C <temp>
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:privacy
bun run test:security
bun run test:compat:capabilities
bun run build:release
```

Observed results:

| Step | Result |
| --- | --- |
| `bun install --frozen-lockfile` | Exit 0, 167 packages installed in 6.49 s. Stale `bun.lock` workspace version did not block install. |
| `bun run lint` | Exit 0: `Lint passed: 112 source files scanned, no blocked patterns found.` |
| `bun run typecheck` | Exit 0. |
| `bun run test:unit` | Exit 0. |
| `bun run test:integration` | Exit 0. |
| `bun run test:privacy` | Exit 0. |
| `bun run test:security` | Exit 0. |
| `bun run test:compat:capabilities` | Exit 0. |
| `bun run build:release` | Exit 0; three targets, 32 files each, hashes match `releases/release-manifest.json` exactly. |

The temp copy was deleted after the run. No hidden local file was needed for these steps; the tracked source plus the lockfile was sufficient.

## 3. Full test results (main workspace)

| Command | Result | Detail |
| --- | --- | --- |
| `bun run lint` | PASS | 112 source files, no blocked patterns. |
| `bun run typecheck` | PASS | Root and extension TypeScript checks. |
| `bun run test` | PASS | 22 test files, **192 tests passed** (unit 113, integration 23, privacy 44, security 5, capabilities 7). |
| `bun run test:browser` | PASS | 9 Playwright tests passed in 2.0 min against real Chromium with the unpacked extension. Covers extension/UI, network blocking, cosmetic filtering, SPA, frames, updates, privacy, diagnostics, and YouTube UI fixtures. |
| `BROWSER_TARGET=chrome bun x playwright test -c playwright.compat.config.ts tests/browser-compatibility/chromium.spec.ts` | PASS | 1 test passed in 1.1 min; Chromium 148.0.7778.96. |
| `bun x playwright test -c playwright.youtube.config.ts` | PASS | 1 live test passed in 57.8 s. See section 5. |
| `bun run test:compat:firefox` | **SKIPPED (exit 0)** | 1 test skipped: geckodriver missing at `/tmp/omni-browsers/geckodriver/geckodriver`. |
| `bun audit --audit-level=high` | PASS | 0 vulnerabilities across 197 packages. |

## 4. Test design and coverage findings

### 4.1 Real browser evidence vs mocks

- Unit and integration tests use in-memory/fake implementations (`FakeDnrPort`, memory storage) for failure injection and deterministic time. This is appropriate for rollback, quota, retry, backoff, and malformed-input logic.
- Browser tests use real Chromium with the unpacked extension and controlled local HTTP servers. They do not mock extension APIs for blocking, cosmetic, privacy, or update-network behavior.
- Browser tests require a prior build of `.output/chrome-mv3` (the documented `test:browser` and `test:youtube` scripts run `build:chrome`; direct `bun x playwright test` needs `dist/chrome` as appropriate).
- `tests/browser-compatibility/chromium.spec.ts` loads `dist/<TARGET>` and generates Chromium's ignored `_metadata/` directory inside that build folder. This does not change the 32 build files or release archives, but it means the `dist/chrome` folder can contain extra browser-generated metadata after the test.

### 4.2 Tests that can pass without exercising the intended behavior

1. **Firefox compatibility test skip:** `tests/browser-compatibility/firefox.spec.ts:369-371` calls `test.skip(...)` when geckodriver, Firefox binary, or build output is missing. Playwright returns exit 0. A CI or developer invocation can therefore look successful without running any Firefox check. The release workflow does not run the Firefox test at all.
2. **Live YouTube ad-blocking assertion gap:** `tests/youtube/live-youtube.spec.ts` logs `adRequests`, `blockedAdRequests`, and `networkRequestsBlockedByYoutubeRules`, but its explicit assertions cover core-request blocking, media error state, control checks, and page errors. It does not assert `adRequestCount > 0`, `blockedAdRequests > 0`, or `networkRequestsBlockedByYoutubeRules > 0`. The 2026-12-18 run did observe 4/4 blocked ad requests and `networkRequestsBlockedByYoutubeRules: 0`, but another run with no ad requests could pass without exercising ad blocking.
3. **YouTube rule shadowing not tested:** the two YouTube rules have priority 20 and the `doubleclick.net` tracker rule has priority 26. In the default configuration, the tracker rule wins for the tested ad requests. No live test disables tracking protection while keeping advertising protection to prove the YouTube-specific rules still fire.
4. **No forced deployment failure in a real browser:** rollback after DNR apply/verify failure is covered by unit tests with `FakeDnrPort`, not by a real Chromium test that forces rule deployment failure.
5. **Scheduled alarm behavior:** unit tests cover backoff and scheduling logic with a controlled clock; browser tests confirm alarm registration/state, but not a real elapsed 12-hour scheduled update.
6. **Timeouts/large payloads in the real browser:** URL list validation (HTTPS, size cap, timeout, HTML rejection, rollback) is split between unit/integration tests and a real Chromium update test. The browser test covers success and failure recovery, not every rejection branch in Chromium.

### 4.3 External dependencies

- `tests/youtube/live-youtube.spec.ts` depends on `https://www.youtube.com/watch?v=jNQXAC9IVRw`, `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, YouTube's SPA behavior, and network access. It is inherently non-deterministic. In the Stage 10 run, six `googlevideo.com` CDN fetch failures (`ERR_NAME_NOT_RESOLVED`) occurred from external DNS but did not block playback; all four ad requests were blocked and the test passed. Earlier Stage 7 evidence recorded live-test failures.
- The live YouTube test is excluded from both `.github/workflows/ci.yml` and `.github/workflows/release.yml`, so release gating does not depend on it.
- The Firefox test depends on external geckodriver and a Firefox binary path; its defaults are `/tmp/omni-browsers/geckodriver/geckodriver` and Playwright's `firefox-1522/Nightly.app` path, overridable by `GECKODRIVER` and `FIREFOX_BINARY`.

### 4.4 Missing failure-path and environment coverage

- No Firefox 0.5.0 runtime evidence because geckodriver is absent.
- No Edge, Opera, or Vivaldi branded runtime evidence. The Chromium compatibility test ran only for `BROWSER_TARGET=chrome`.
- No store-package installation test (ZIP/XPI installed through a browser store or drag-and-drop install); Chrome evidence uses an unpacked extension whose files match the ZIP.
- No real-browser forced DNR deployment failure/rollback test.
- No test for Firefox MV3 background-script lifecycle differences in 0.5.0.

### 4.5 Hidden local state and side effects

- No hidden local state was needed for the clean non-browser run.
- Browser tests need Playwright Chromium (installed from the documented command) and built extension output.
- `bun run test:browser` runs `bun run build:chrome`, which overwrites `dist/chrome` and rewrites `dist/builds.json` with only the Chrome target. Run `bun run build:release` afterward to restore the three-target manifest.
- The live YouTube test and compatibility test use temporary profiles/directories and clean them up.
- Tests did not modify tracked source or release files. `git status --short` was empty after the test runs (before audit files were created).

## 5. Live YouTube test evidence (2026-12-18)

Run result: 1 passed in 57.8 s.

- Playback: first video `currentTime` 5.33 s / duration 19.021 s; after SPA navigation `currentTime` 3.33 s / duration 634.601 s; media error null in both.
- Checks: pause-resume, seek, volume-mute, fullscreen, captions, quality passed; picture-in-picture `unsupported`; failed checks = 0.
- Playback network: 36 core playback requests observed; blocked core requests = 0; 6 core requests failed with `ERR_NAME_NOT_RESOLVED` on a CDN host (not an extension block).
- Ads: 4 ad requests observed; 4 blocked with `net::ERR_BLOCKED_BY_CLIENT`; diagnostics `networkRequestsBlockedByYoutubeRules: 0` (see `implementation-reality-review.md` section 6).
- Cosmetic: `#player-ads` hidden; player/title/owner/description/controls visible; detected cases 1, not handled 0; player errors 0; recovery events 0.
- Test-case diagnostic fields: `testCasesPassed: 0`, `testCasesFailed: 0`.

## 6. CI and release workflow test coverage

- **CI (`.github/workflows/ci.yml`):** runs install, lint, typecheck, unit, integration, privacy, security, capability tests, `bun audit`, `build:release`, `validate:builds`, Chromium browser tests, and Chromium compatibility test. It does not run Firefox compatibility or live YouTube tests.
- **Release (`.github/workflows/release.yml`):** runs the same non-browser gates, Chromium browser tests, `build:chrome` via `test:browser`, Chromium compatibility, then `build:release`, `validate:builds`, screenshots (`continue-on-error`), and `release:package`. It does not run the Firefox compatibility test or live YouTube test.
- **Clean-install command coverage:** all README commands are present in `package.json`. The `verify` script covers lint, typecheck, unit/integration/privacy/security/capability tests, and Chrome build, but not browser tests or release validation.

## 7. Task 4 verdict

**PASS with limits for test reproducibility.** The non-browser suite and real Chromium tests reproduce from a clean tracked-source export. Firefox runtime verification for 0.5.0 is missing because the test skips without geckodriver, live YouTube testing is external and under-asserted for ad blocking, and real-browser rollback failure injection is missing. The stale `docs/testing/cross-browser-report.md` (0.4.0) should not be used as 0.5.0 evidence.
