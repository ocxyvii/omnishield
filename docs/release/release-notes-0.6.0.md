# OmniShield 0.6.0 release notes

Date: 2026-12-20
Status: **Production release candidate — controlled beta.** Not a stable release. Not submitted to any store.

OmniShield 0.6.0 is the production release candidate from OmniTrust Africa. It adds the Stage 12 real-world and YouTube test programme, Stage 13 security hardening and performance evidence, and the Stage 14 public website. It replaces the stale 0.5.0 packages with fresh builds from the reviewed 0.6.0 source.

## Highlights

- **Security hardening (Stage 13).** Fixed prototype-property lookup crashes, capped duplicate rule sources at 32, domain entries at 1,000 per rule, site lists, cosmetic rules at 5,000 per kind and diagnostic fields by allowlist. Rejected `:has()` cosmetic selectors and sanitized filter metadata. All Critical and High internal findings are fixed and regression-tested. No independent external audit has occurred.
- **YouTube reliability (Stage 12).** YouTube-specific ad-request rules now use priority 30 and win over the duplicate tracker rule. A read-only player health monitor attributes failures and can disable only the offending YouTube rule with a local allow exception. In-stream video ads and creator sponsorships are still not blocked.
- **Real-world website tests (Stage 12).** Controlled local fixtures for ten site types passed navigation, login, search, sandbox payment, media, forms and rendering after one narrow site exception. No unresolved critical breakage remained in the fixtures.
- **Performance evidence (Stage 13).** Local benchmark results: OmniShield blocked 8/11 fixture ad requests on the news page and 5/11 on shop and spa, hid 6/3/3 ad elements, and blocked 0 legitimate requests. Cost: one extra browser process and about 120 MB process-tree RSS, higher page script work, and 7.8–9.0 KB local storage. No speedup is claimed.
- **Browser compatibility.** Chromium 148.0.7778.96 and Brave 150.1.92.144 passed full compatibility tests. Official Firefox 162.0.1 and Microsoft Edge 150.0.4078.105 passed compatibility smoke tests in Stage 11. Stage 12 website and live YouTube suites ran in Chromium only. Opera and Vivaldi builds remain manifest-validated only.
- **Public website.** The static site in `site/` is deployed with GitHub Pages at https://ocxyvii.github.io/omnishield/ with relative links that work under the `/omnishield/` base path.
- **Store submission preparation.** Chrome Web Store, Firefox Add-ons and Microsoft Edge Add-ons packages, listings, permission justifications, privacy declarations, 1280×800 screenshots and promotional imagery are prepared. Submission status: **Prepared — not submitted.**

## Packages

| Browser | Source directory | Package |
| --- | --- | --- |
| Chrome | `dist/chrome/` | `releases/omnishield-0.6.0-chrome.zip` |
| Microsoft Edge | `dist/edge/` | `releases/omnishield-0.6.0-edge.zip` |
| Firefox | `dist/firefox/` | `releases/omnishield-0.6.0-firefox.zip` and `.xpi` |

Checksums: `releases/SHA256SUMS.txt`. Validation: `releases/validation.json`. Manifest: `releases/release-manifest.json`. Package validation details: `docs/release/package-validation-report.md`.

## Known limits

- Not a full uBlock Origin or Adblock Plus replacement. Unsupported filter syntax is reported in diagnostics.
- YouTube in-stream ads and creator-sponsored content are not blocked. Only two observed ad-request paths and platform ad containers are handled, and YouTube can change them at any time.
- Picture-in-picture in a headed browser is unverified.
- Safari is not built.
- Firefox rule-match debug counters show Unavailable.
- Opera and Vivaldi runtime tests are unverified. Branded Edge and Firefox did not run the Stage 12 website or live YouTube suites.
- No independent external security audit, penetration test or bug bounty exists.
- Store approval and publication have not been granted. No claim of 100% ad blocking, complete anonymity, malware elimination or certification is made.
