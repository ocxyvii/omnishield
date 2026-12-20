# OmniShield Live Website Verification

Date: 2026-12-20 (UTC)
Public URL: https://ocxyvii.github.io/omnishield/
Verified against deployed commits: `e4bb026`, `31c3db3` and `802eb60` (GitHub Pages workflow success; CI success on `31c3db3` and `802eb60`). The download hash check was repeated after the `802eb60` deployment and matched the final deterministic packages.

## 1. Method

- `curl` HTTP status and byte checks for every page, stylesheet, favicon and download.
- Playwright Chromium (channel `chromium`, version 148.0.7778.96) live checks at desktop 1280×900 and mobile 375×812:
  - console errors and page errors;
  - failed requests and HTTP responses ≥ 400;
  - title, `lang`, single `h1`, `main#main`, skip link, favicon and horizontal overflow;
  - broken images;
  - navigation clicks between pages;
  - internal link requests;
  - anchor existence and `#install` anchor scroll;
  - downloaded file byte comparison and SHA-256 verification.

## 2. Page results

| Page | HTTP | Desktop | Mobile | Console errors | Failed / ≥400 requests | Overflow | Broken images |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| `/omnishield/` (index.html) | 200 | title present, `lang=en`, 1 `h1`, `main#main`, skip link, favicon | same checks passed | 0 | 0 | none | 0 |
| `/omnishield/docs.html` | 200 | title present, `lang=en`, 1 `h1`, `main#main`, skip link, favicon | same checks passed | 0 | 0 | none | 0 |
| `/omnishield/privacy.html` | 200 | title present, `lang=en`, 1 `h1`, `main#main`, skip link, favicon | same checks passed | 0 | 0 | none | 0 |
| `/omnishield/security.html` | 200 | title present, `lang=en`, 1 `h1`, `main#main`, skip link, favicon | same checks passed | 0 | 0 | none | 0 |

Titles:

- index: `OmniShield — Privacy-first browser protection by OmniTrust Africa`
- docs: `Documentation — OmniShield`
- privacy: `Privacy Policy — OmniShield`
- security: `Security Reporting — OmniShield`

## 3. Assets and navigation

| Check | Result |
| --- | --- |
| `styles.css` | HTTP 200, `text/css` |
| `favicon.svg` | HTTP 200, `image/svg+xml` |
| Navigation clicks: index → docs → privacy → security → index | All landed on the expected page and title |
| `#install` anchor click | After smooth scroll, `#install` top 0 px, bottom 755 px in a 900 px viewport; visible |
| All in-page anchors (`#main`, `#overview`, `#features`, `#compatibility`, `#install`, `#downloads`, `#releases`, `#contact`) | All targets exist; none missing |
| Base path `/omnishield/` | All relative links resolve under `/omnishield/` |

## 4. Download verification

Every live download was fetched from `https://ocxyvii.github.io/omnishield/downloads/` and compared with the local site file and release checksums.

| File | HTTP | Bytes | Live byte compare | SHA-256 |
| --- | ---: | ---: | --- | --- |
| `omnishield-0.6.0-chrome.zip` | 200 | 178958 | identical | `35bbde739f286316b6cc1abdfc15bc9b158906f6c5a5cadc425f394a89fb523a` |
| `omnishield-0.6.0-edge.zip` | 200 | 178958 | identical | `46fadf708b3a3db4efdd8b847bda5bf44b10eb432cf9df9520b1917866c048d5` |
| `omnishield-0.6.0-firefox.zip` | 200 | 179032 | identical | `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac` |
| `omnishield-0.6.0-firefox.xpi` | 200 | 179032 | identical | `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac` |
| `SHA256SUMS.txt` | 200 | 612 | identical | listed hashes match the ZIP files |
| `RELEASE_NOTES.md` | 200 | 3956 | identical | n/a |

## 5. Limits

- Mailto links (`support@`, `security@`, `privacy@omnitrust.africa`) cannot be tested by HTTP. The owner must confirm these mailboxes exist and are monitored.
- External GitHub links were checked separately: `https://github.com/ocxyvii/omnishield` returned HTTP 200.
- Live checks used Chromium only, at two viewport sizes. They do not prove rendering in every browser or assistive technology.
- Verification is date-bound. Re-run after any site or deployment change.
