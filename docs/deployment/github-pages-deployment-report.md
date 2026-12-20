# OmniShield GitHub Pages Deployment Report

Date: 2026-12-20
Status: **Deployed and verified.** Public URL: https://ocxyvii.github.io/omnishield/

## 1. Repository and owner authorization

- Repository: https://github.com/ocxyvii/omnishield (public).
- Default branch: `main`.
- Deployment authorization: the owner explicitly asked to push changes to GitHub and use GitHub Pages so the product can be tested.
- Pushed commits:
  - `e4bb026` — Stage 10–15 work, 0.6.0 build, packages and website fixes.
  - `31c3db3` — CI fixes, 300×300 Edge logo and source archive.
  - `802eb60` — deterministic ZIP packaging and Stage 15 release readiness/deployment documentation.
- Local base commit before the push: `5fa0d3b` (Stage 9). The remote repository had no refs before the push.
- Repository history note: the original README commit was not present locally or remotely (Stage 10 audit). The owner approved publishing the local history; `git push origin main` created `main` without force. No history was rewritten.

## 2. GitHub Pages configuration

- Pages was enabled through the GitHub REST API with `POST /repos/ocxyvii/omnishield/pages` and body `{"build_type":"workflow"}`. Response: **HTTP 201**.
- Pages settings reported in the response: `html_url: https://ocxyvii.github.io/omnishield/`, `build_type: workflow`, `public: true`, `https_enforced: true`.
- `GET /repos/ocxyvii/omnishield/pages` before this step returned HTTP 404 (Pages was not enabled).
- Before setup, https://ocxyvii.github.io/omnishield/ returned HTTP 404 "Site not found". This was an expected pre-deployment state.

## 3. Workflow runs

Workflow file: `.github/workflows/pages.yml` (trigger: push to `main` and `workflow_dispatch`; permissions `contents: read`, `pages: write`, `id-token: write`).

| Run | Commit | Workflow | Result |
| --- | --- | --- | --- |
| 50582195159 | `e4bb026` | Deploy website to GitHub Pages | **success** — checkout, copy downloads into site, configure Pages, upload static site and deploy all succeeded |
| 50582673355 | `31c3db3` | Deploy website to GitHub Pages | **success** |
| 50582673354 | `31c3db3` | CI (lint, typecheck, tests, build validation; Chromium extension tests) | **success** for both jobs |
| 50584113187 | `802eb60` | Deploy website to GitHub Pages | **success** |
| 50584113184 | `802eb60` | CI (lint, typecheck, tests, build validation; Chromium extension tests) | **success** for both jobs |

The first CI run on `e4bb026` failed for two workflow reasons, both fixed in `31c3db3`:

1. Type check failed on a `Bun` global type used in `scripts/release/capture-screenshots.ts`; replaced with Node `fs/promises` read + base64.
2. Playwright 1.60.0 does not support Chromium on the `ubuntu-latest` runner image (Ubuntu 26.04); `ci.yml` and `release.yml` now pin `ubuntu-24.04`.

## 4. Site changes included before deployment

- Added explicit "A product of OmniTrust Africa" attribution.
- Changed `Storage status:` to `Store status:`.
- Added skip link and `#main` target on all pages.
- Added favicon link and `site/favicon.svg`.
- Added `:focus-visible` styles and mobile navigation layout.
- Added repository links in documentation and footers.
- Updated privacy effective date and 0.6.0 release content.
- Updated compatibility rows with Stage 11 official Firefox and Edge results.
- All links are relative and work under the `/omnishield/` project base path.
- Site predated this stage; it was inspected and fixed, not rebuilt.

## 5. Published downloads

`site/downloads/` contains the fresh 0.6.0 packages and was confirmed live and byte-identical to local files:

| File | Live HTTP | Bytes | SHA-256 confirmed |
| --- | --- | ---: | --- |
| `downloads/omnishield-0.6.0-chrome.zip` | 200 | 178958 | `35bbde73...a89fb523a` |
| `downloads/omnishield-0.6.0-edge.zip` | 200 | 178958 | `46fadf70...866c048d5` |
| `downloads/omnishield-0.6.0-firefox.zip` | 200 | 179032 | `cce10663...3c38c593fac` |
| `downloads/omnishield-0.6.0-firefox.xpi` | 200 | 179032 | `cce10663...3c38c593fac` |
| `downloads/SHA256SUMS.txt` | 200 | 612 | byte-identical |
| `downloads/RELEASE_NOTES.md` | 200 | 3956 | byte-identical |

The stale 0.5.0 packages are archived in `releases/archive/0.5.0/` and are not linked from the site.

## 6. Result

The website is live at https://ocxyvii.github.io/omnishield/ through GitHub Pages. Live page, link and download verification is recorded in [live-website-verification.md](live-website-verification.md) and [website-link-audit.md](website-link-audit.md).
