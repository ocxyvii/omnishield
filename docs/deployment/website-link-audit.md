# OmniShield Website Link Audit

Date: 2026-12-20
Site: https://ocxyvii.github.io/omnishield/
Method: local static scan, live Playwright navigation and `curl` checks.

## 1. Internal links and assets

| Link / asset | Used on | Status | Result |
| --- | --- | ---: | --- |
| `index.html` | all pages | 200 | OK |
| `docs.html` | all pages | 200 | OK |
| `privacy.html` | all pages | 200 | OK |
| `security.html` | all pages | 200 | OK |
| `styles.css` | all pages | 200 | OK |
| `favicon.svg` | all pages | 200 | OK |
| `downloads/SHA256SUMS.txt` | index | 200 | OK; hashes match packages |
| `downloads/omnishield-0.6.0-chrome.zip` | index | 200 | OK; byte-identical to local package |
| `downloads/omnishield-0.6.0-edge.zip` | index | 200 | OK; byte-identical to local package |
| `downloads/omnishield-0.6.0-firefox.zip` | index | 200 | OK; byte-identical to local package |
| `downloads/omnishield-0.6.0-firefox.xpi` | index | 200 | OK; byte-identical to local package |
| `downloads/RELEASE_NOTES.md` | index | 200 | OK |

No broken internal links, missing page links, 404 responses or missing download files were found on the live site. Local preview check before deployment also reported 0 missing links and 0 console errors.

## 2. In-page anchors

| Anchor | Target exists | Notes |
| --- | --- | --- |
| `#main` | yes | Skip link target on all four pages |
| `#overview` | yes | Index section |
| `#features` | yes | Index section |
| `#compatibility` | yes | Index section |
| `#install` | yes | Index section; click scrolls it into view after smooth scroll |
| `#downloads` | yes | Index section |
| `#releases` | yes | Index section |
| `#contact` | yes | Index section |

Cross-page anchors on docs, privacy and security pages (`index.html#features`, `#compatibility`, `#downloads`, `#contact`) resolve to the index page and an existing target.

## 3. External links and contacts

| Link | Result | Note |
| --- | --- | --- |
| `https://github.com/ocxyvii/omnishield` | HTTP 200 | Repository is public |
| `https://github.com/ocxyvii/omnishield/tree/main/docs` | HTTP 200 | Public docs folder |
| `mailto:support@omnitrust.africa` | Not HTTP-testable | Owner must confirm mailbox |
| `mailto:security@omnitrust.africa` | Not HTTP-testable | Owner must confirm mailbox |
| `mailto:privacy@omnitrust.africa` | Not HTTP-testable | Owner must confirm mailbox |

## 4. Deployment base path

The project site is served from the `/omnishield/` sub-path. All links are relative, so pages, styles, favicon and downloads resolve under `/omnishield/` without a leading slash. No root-relative `/styles.css` or `/downloads/...` links exist in `site/`.

## 5. Result

**PASS for local and live internal links.** No dead internal links were found. Mailbox delivery is the only unverified link type and is an owner check.
