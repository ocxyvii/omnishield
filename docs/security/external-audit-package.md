# OmniShield External Audit Package

Stage 13 external-review readiness package
Version: 0.5.0
Prepared: 2026-12-19
Base commit: `5fa0d3b` (Stage 12 + Stage 13 changes are uncommitted in the working tree)

## 1. Status and honesty statement

**No independent external security audit, penetration test or code review has been performed on OmniShield.** This package prepares evidence so an independent reviewer can start quickly. It does not claim certification, independent verification or external approval.

The assessments linked here are internal reviews by the OmniShield development team. They must be described as internal in any public statement.

## 2. Review scope for an external reviewer

Suggested scope:

- Browser extension source: `apps/extension/` (background worker, content script, UI pages, components).
- Filtering engine: `packages/filtering/` (parser, normalizer, compiler, cosmetic safety, subscription manager, update service, bundled data).
- Threat intelligence: `packages/threat-intelligence/`.
- Core, shared, storage, diagnostics, privacy and YouTube modules: `packages/core`, `packages/shared`, `packages/storage`, `packages/diagnostics`, `packages/privacy`, `packages/youtube-protection`.
- Built artifacts: `dist/chrome/` (manifest, background bundle, content script, DNR rulesets, redirect files).
- Release and CI scripts: `.github/workflows/`, `scripts/`, `docs/release/`.
- Privacy policy and store permission justifications: `docs/privacy-policy.md`, `site/privacy.html`, `docs/store/`.

Out of scope unless separately agreed: browser engine vulnerabilities, operating-system compromise, live YouTube content changes, branded store review processes, and long-duration live-internet benchmarking.

## 3. Evidence map

| Topic | Document | Artifact / result |
| --- | --- | --- |
| Threat model | [advanced-threat-model.md](advanced-threat-model.md), [threat-model.md](threat-model.md) | Threat register, trust boundaries, residual risks |
| Adversarial testing | [adversarial-testing-report.md](adversarial-testing-report.md) | `tests/security/adversarial-filter.test.ts`, `tests/security/extension-surface.test.ts` |
| Privacy data flow | [privacy-data-flow.md](privacy-data-flow.md), [privacy-policy.md](../privacy-policy.md), [privacy-architecture.md](privacy-architecture.md) | Source scan test, fetch call-site list |
| Permission review | [permission-review.md](permission-review.md) | Built `dist/chrome/manifest.json` |
| Earlier security audit and fixes | [security-audit.md](security-audit.md), [remediation-report.md](remediation-report.md) | Stage 8/9 findings H-1, M-1, M-2, M-3, L-1 fixed; weak spots documented |
| Performance comparison | [performance-comparison-report.md](../testing/performance-comparison-report.md) | `docs/testing/performance-comparison-results.json`, `scripts/run-stage13-benchmark.mjs` |
| Resource usage | [resource-usage-report.md](../testing/resource-usage-report.md) | Shared data files plus engine results |
| Engine microbenchmarks | [engine-performance-results.json](../testing/engine-performance-results.json), `scripts/run-stage13-engine-bench.ts` | Parser/compile/update timings |
| Release gates | [release-process.md](../release/release-process.md) | Gate table and commands |
| Store disclosures | `docs/store/`, `docs/privacy-policy.md` | Permission justifications |

## 4. Stage 13 internal findings and status

| ID | Severity | Summary | Status |
| --- | --- | --- | --- |
| S13-F01 | High | `toString` subscription ID hit `Object.prototype` and crashed parser | Fixed, regression test added |
| S13-F02 | High | Duplicate-rule flood grew sources without bound and had quadratic merge | Fixed with 32-source cap, stress test added |
| S13-F03 | Medium | Oversized domain option lists | Fixed with 1,000-entry cap |
| S13-F04 | Medium | Unbounded site exception lists in settings | Fixed with caps in core and protocol |
| S13-F05 | Medium | `:has()` accepted in cosmetic selectors; no compiled rule cap | Fixed; `:has()` rejected, 5,000-rule cap |
| S13-F06 | Medium | Metadata not sanitized for controls, bidi and length | Fixed |
| S13-F07 | Low | Diagnostics kept unknown URL/query fields and unbounded strings | Fixed with allowlist and caps |
| S13-F08 | Low | Stored filter content over 2 MB parsed on read | Fixed with read cap |
| S13-D01 | Documentation | Privacy policy described bundled lists as scheduled for update | Policy and site policy corrected |

No open Critical or High internal finding remains. Two Medium design risks remain accepted and documented (broad host permissions; cosmetic DOM cost on hostile pages). Supply-chain items (Actions pinned by major tag, unsigned artifacts) are Medium residual risks.

## 5. Known limitations and unverified coverage

An external reviewer should treat these as open questions, not as verified controls:

- No independent external audit or penetration test has occurred.
- Fuzzing is deterministic and limited to 250 iterations in Vitest; no coverage-guided campaign was done.
- No long-duration memory or leak soak test was done. Resource numbers are from short 5-repeat sessions.
- Browser benchmarks use local fixture pages on `*.example.test` with a loopback server. They do not represent all live websites or network conditions.
- Startup measurement was incomplete: worker readiness was not observed for the extension launch samples, so the startup comparison is not conclusive.
- Headed Picture-in-Picture and live YouTube regression tests were not re-run in Stage 13. Treat earlier YouTube/browser reports according to their stated dates and limits.
- Firefox branded runtime and Edge/Opera/Vivaldi branded runtime tests remain unverified where earlier reports say so. Only Chromium for Testing automation was exercised in Stage 13.
- Store review, signing, publishing and live store deployment were not tested.
- Filters are trusted as data without signatures; a malicious list source can cause false positives or block benign content for users who add it.
- Local extension storage is not encrypted by OmniShield.
- The source scan for network APIs is a simple text scan. It guards against accidental changes, not determined obfuscation.

## 6. Reproduction steps

Run from the repository root on macOS with Bun and Playwright browsers installed:

```bash
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun x vitest run tests/security
bun x vitest run tests/unit tests/integration tests/privacy
bun audit --audit-level=high
bun run build:chrome
bun run scripts/run-stage13-engine-bench.ts
bun run scripts/run-stage13-benchmark.mjs
```

Observed outputs in this working tree:

- `tests/security`: `extension-surface.test.ts` 4 tests passed; `adversarial-filter.test.ts` 13 tests passed; `privacy-security.test.ts` 5 tests passed.
- Related unit suites plus security: 80 tests passed across 10 files.
- `bun audit --audit-level=high`: no vulnerabilities in 197 packages at audit time.
- `bun run build:chrome`: 32 files, sha256 prefix `3fa30342e2b8b81e...`.
- Engine benchmark: bundled compile median 1.22 ms (p95 17.138 ms, n=15); synthetic 5,000 rules median 187.155 ms (p95 214.853 ms, n=7); 500 cosmetic rules median 6.439 ms (p95 11.742 ms, n=7); 1,000-rule update median 70.484 ms (p95 85.794 ms, n=7).
- Browser benchmark: 5 samples per site/config, baseline Chromium vs unpacked `dist/chrome` extension, local fixtures. Exact numbers are in `docs/testing/performance-comparison-results.json`.

## 7. Requests for an external reviewer

1. Review trust boundaries around content script, background worker and extension pages.
2. Review parser, normalizer, compiler and cosmetic safety for bypasses or resource exhaustion not covered by the current tests.
3. Review DNR rule mapping, exception precedence and safe redirect handling.
4. Review fetch, redirect, storage-read and rollback paths for bypasses.
5. Review privacy disclosures, outbound data flows and permission justifications against the built manifest.
6. Review supply-chain and release controls (dependency pinning, Actions pinning, artifact signing, hash validation).
7. Independently reproduce the test and benchmark commands above on a clean machine.

## 8. Sign-off block (to complete only after a real external review)

| Field | Value |
| --- | --- |
| External reviewer / firm | Not engaged |
| Review dates | Not applicable |
| Scope reviewed | Not applicable |
| Findings and severity | Not applicable |
| Retest status | Not applicable |
| Public statement allowed | No external audit claim |

Do not fill this block unless an independent reviewer has actually performed the work.
