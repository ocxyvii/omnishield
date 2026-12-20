# OmniShield Store Listing Claims Audit

Date: 2026-12-20
Scope: `site/*.html`, `README.md`, `docs/release/store-submission-checklist.md`, `docs/release/store-submission-readiness.md`, `docs/user/installation.md`, `store-assets/README.md`, package manifests and 0.6.0 release notes.

## 1. Forbidden claims scan

Searched for: blocks every/all ads, 100%, completely/fully anonymous, stops all malware, independently certified, approved by Google/Mozilla/Microsoft/security authorities, security authority, military-grade, unblockable, guarantee, stable release, zero-data, incognito.

Result: **No positive use of a forbidden claim was found.** The only matches are explicit negative statements that tell writers not to make such claims, for example:

- `docs/release/store-submission-checklist.md`: "**Do not claim:** 100% ad blocking, support for every filter-list syntax, Edge/Opera/Vivaldi runtime verification, Firefox signed-store availability, Safari support, external audit or bug bounty."
- `docs/release/release-notes-0.6.0.md`: "No claim of 100% ad blocking, complete anonymity, malware elimination or certification is made."
- `docs/release/package-validation-report.md`: "not a stable release."

## 2. Claim-by-claim support check

| Claim used in listings/site | Evidence | Verdict |
| --- | --- | --- |
| Local, privacy-first extension; no account; no telemetry | Source scan, privacy tests, network API scan in Stage 13 adversarial report | Supported |
| Blocks matching advertising, tracking, analytics, malvertising, annoyance and social requests | Bundled static rulesets (24 compiled rules, 6 rulesets); Chromium network blocking tests; Stage 12 fixtures | Supported with "matching" wording |
| Removes known tracking parameters with safe local redirects | 37 curated parameter names; Chromium tests; documented path/functional-parameter trade-off | Supported; keep "known" and "safe local redirect" wording |
| Safety-guarded cosmetic hiding | Compile-time safety checks and DOM guards; limits; Stage 12 YouTube fixture hides 4 containers; Stage 13 caps | Supported |
| YouTube narrow protection for two observed ad-request paths and platform ad containers | Stage 12 fixture and live evidence; 14 ad requests blocked in one live run; 0 of 137 core requests blocked; 1 container hidden | Supported with narrow wording; in-stream ads not blocked |
| YouTube diagnostics and player health | Stage 12 fixture/live runs; unit and integration tests | Supported; PiP unverified |
| Filter update service with 12-hour schedule, retry backoff 5–240 minutes, 15-second timeout, 2 MB cap, last-known-good rollback | Code review, unit/integration tests, Chromium updates test | Supported |
| HTTPS-only list downloads; bundled lists are local and not fetched | Code and tests; corrected privacy policy | Supported |
| Bundled URLhaus threat snapshot and user-triggered feed update | 15-domain bundled snapshot; privacy and threat-intelligence tests | Supported; not a real-time blocklist |
| Verified on Chromium 148.0.7778.96 and Brave 150.1.92.144 | Stage 7/9/15 evidence | Supported |
| Official Firefox 162.0.1 and Edge 150.0.4078.105 compatibility smoke | Stage 11 and Stage 15 `stage-11-browser-runtime-report.md` | Supported with "compatibility smoke" wording |
| Opera and Vivaldi builds validated; runtime unverified | Manifest/build validation only | Supported and disclosure accurate |
| Not approved in any store; prepared, not submitted | No store upload occurred | Accurate |
| No independent external security audit | Internal reviews only | Accurate and disclosed |
| Firefox rule-match counters unavailable | Capability tests and Firefox runtime output | Accurate |
| Safari not built | No Safari output | Accurate |
| Performance: blocks fixture requests, adds one process and about 120 MB RSS in local headless tests | Stage 13 performance and resource reports | Supported with local-test caveat; no speedup claimed |
| Store status "Prepared — not submitted" | This release work | Accurate |

## 3. Platform-specific listing wording notes

- The manifest description is: "Privacy-first browser protection with network and page-level filtering from OmniTrust Africa." It makes no absolute claim.
- Short store summary (112 characters): "Privacy-first protection from OmniTrust Africa: local network filtering, page cosmetics and YouTube diagnostics."
- Detailed description keeps the limits paragraph ("not a full uBlock Origin or Adblock Plus replacement, does not block YouTube in-stream ads or creator sponsorships, does not build for Safari, does not collect telemetry, browsing history or accounts").
- Store screenshots show real extension UI captured from the 0.6.0 build. The popup screenshot places the actual popup capture on a neutral 1280×800 canvas; no UI is invented or altered.
- Promotional tile uses the product name, publisher and factual tagline. It does not claim certification, ratings, awards or "100%" protection.

## 4. Result

**PASS for listing accuracy.** Listing and website claims are tied to implementation and test evidence, and limits are disclosed. Do not add superlative claims or store-approval claims before confirmation.
