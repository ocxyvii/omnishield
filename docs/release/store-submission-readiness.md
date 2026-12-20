# OmniShield 0.6.0 Store Submission Readiness

Date: 2026-12-20
Publisher: OmniTrust Africa
Status: **Prepared — not submitted.** No package has been uploaded. No store approval or publication is claimed. Submission requires the owner's explicit authorization.

Common verified URLs (live on GitHub Pages):

- Website / homepage: https://ocxyvii.github.io/omnishield/
- Privacy policy: https://ocxyvii.github.io/omnishield/privacy.html
- Support URL: https://ocxyvii.github.io/omnishield/#contact (email support@omnitrust.africa)
- Security reporting: https://ocxyvii.github.io/omnishield/security.html (email security@omnitrust.africa)
- Source code: https://github.com/ocxyvii/omnishield
- Release notes: https://ocxyvii.github.io/omnishield/downloads/RELEASE_NOTES.md

All packages were rebuilt from source commit `e4bb026` at version `0.6.0`. Validation evidence: `docs/release/package-validation-report.md`.

## 1. Chrome Web Store

| Item | Prepared value |
| --- | --- |
| Package | `releases/omnishield-0.6.0-chrome.zip` (178,958 bytes, SHA-256 `35bbde739f286316b6cc1abdfc15bc9b158906f6c5a5cadc425f394a89fb523a`) |
| Name | OmniShield |
| Short description | Privacy-first protection from OmniTrust Africa: local network filtering, page cosmetics and YouTube diagnostics. (112 characters, within 132) |
| Detailed description | Section 2 of `docs/release/store-submission-checklist.md` |
| Category / language | Privacy & Security / English |
| Icons | `store-assets/icons/16.png`, `32.png`, `48.png`, `128.png` |
| Screenshots | `store-assets/screenshots/01-popup.png`, `02-dashboard-overview.png`, `03-options-updates.png`, `04-onboarding.png` — all 1280×800 |
| Promotional imagery | `store-assets/promo/small-promo-440x280.png` (440×280), `store-assets/promo/marquee-1400x560.png` (1400×560, optional) |
| Permission justifications | Section 3 of `docs/release/store-submission-checklist.md`; full review in `docs/security/permission-review.md` |
| Single purpose | Browser privacy protection: local declarativeNetRequest filtering, safety-guarded cosmetic hiding and read-only YouTube diagnostics |
| Privacy declarations | No user data collected or transmitted to the developer; no sale or sharing; no remote code; local storage only. See `docs/privacy-policy.md`. |
| Support URL | https://ocxyvii.github.io/omnishield/#contact |
| Privacy policy URL | https://ocxyvii.github.io/omnishield/privacy.html |

Official policy check (2026-12-20):

- Chrome Web Store Developer Program Policies: https://developer.chrome.com/docs/webstore/program-policies
- Use of Permissions: https://developer.chrome.com/docs/webstore/program-policies/permissions
- Privacy Policy: https://developer.chrome.com/docs/webstore/program-policies/privacy
- Listing Requirements: https://developer.chrome.com/docs/webstore/program-policies/listing-requirements
- Best Practices: https://developer.chrome.com/docs/webstore/program-policies/best-practices

Assessment:

- **Single purpose and minimum functionality:** One clear purpose (privacy protection) with working filtering, cosmetics, updates and diagnostics. Pass.
- **Narrowest permissions:** Required permissions match code paths. Broad host permissions `http://*/*`, `https://*/*` are needed for declarativeNetRequest redirect transforms (safe tracking-parameter removal) and blocking scope, and are declared for content scripts. `optional_host_permissions` duplicates the required host patterns; this is an accepted informational finding in `docs/security/permission-review.md`. A reviewer may ask why both exist; the owner can state it supports the per-origin filter-list request flow or remove the duplicate declaration in a later version.
- **Privacy:** No collected personal data; privacy policy is live and accurate. Dashboard privacy fields must state "no data collected" and no remote code.
- **Listing accuracy:** Description and screenshots are factual, no forbidden claims (`docs/release/store-listing-claims-audit.md`). Listing fields must be kept up to date.
- **Code readability / remote code:** Bundles are minified by the build tool, not obfuscated; there is no remote code execution and no `eval`/`new Function` in extension code. Source is public. A reviewer may request readable-code notes; the repository and clean build are available.

Owner actions before submission (not done by the release engineer):

1. Sign in to the Chrome Web Store Developer Dashboard with the owner account.
2. Upload `releases/omnishield-0.6.0-chrome.zip`.
3. Complete the store listing, privacy practices form, single-purpose field and permission justifications from the checklist.
4. Upload screenshots and promotional imagery. Select visibility and distribution carefully; a controlled beta can use limited visibility.
5. Submit and record the real status. Do not state approval until the dashboard shows it.

## 2. Firefox Add-ons (AMO)

| Item | Prepared value |
| --- | --- |
| Package | `releases/omnishield-0.6.0-firefox.xpi` (byte-identical to `releases/omnishield-0.6.0-firefox.zip`; 179,032 bytes, SHA-256 `cce106630f8126b70bf3bc4e8a1d10692d7c77c55dd3a5dbcadb53c38c593fac`) |
| Source package | `releases/source/omnishield-0.6.0-source.zip` (git archive of `e4bb026`) |
| Manifest | MV3; Gecko ID `omnishield@omnitrust.africa`; `strict_min_version: 140.0`; `data_collection_permissions.required: ["none"]`; `background.scripts: ["background.js"]` |
| Name / summary | OmniShield / Privacy-first protection from OmniTrust Africa: local network filtering, page cosmetics and YouTube diagnostics. |
| Detailed description | Section 2 of `docs/release/store-submission-checklist.md` |
| Screenshots | The four 1280×800 screenshots in `store-assets/screenshots/` |
| Permissions disclosure | Section 3 of the checklist; permission review document |
| Privacy policy URL | https://ocxyvii.github.io/omnishield/privacy.html |
| Support / homepage | https://ocxyvii.github.io/omnishield/ |

Source submission requirement (checked 2026-12-20):

- Firefox Add-on Policies: https://extensionworkshop.com/documentation/publish/add-on-policies/ (last updated 2026-12-01)
- Source code submission: https://extensionworkshop.com/documentation/publish/source-code-submission/

The build uses Bun, TypeScript and a bundler (WXT/Vite), so the XPI contains bundled/minified code. Under the source-submission policy, AMO requires matching source code and build instructions with every listed version. Prepared source steps for reviewers:

```text
Environment: macOS x86_64 was used locally; Linux Ubuntu 24.04 is expected to work.
Tools: Bun 1.4.2 (https://bun.sh), unzip.
1. Extract omnishield-0.6.0-source.zip.
2. Run: bun install --frozen-lockfile
3. Run: bun run build:release
4. Compare dist/firefox/ with the submitted XPI contents. The directory hash is
   c906894074b0dd3d0c2da289c06158746b4f959a0dc4022adb0219ce06d598c9 (32 files).
```

A clean extraction of the source archive with `bun install --frozen-lockfile` and `bun run build:release` reproduced all three 0.6.0 build hashes. The source archive includes the lockfile and build scripts. If AMO requests a separate reviewer README, add these steps to the source upload.

Assessment:

- **No surprises / accurate listing:** Listing copy and privacy policy match behavior. Pass.
- **Permissions necessary:** Core permissions and broad host access are justified by DNR redirect transforms and content scripts. Pass with the same host-permission disclosure risk noted in the security review.
- **Remote code / self-contained:** No remote scripts, no `externally_connectable`, HTTPS-only list downloads parsed as data. Pass.
- **Data collection and consent:** The add-on targets Firefox 140+ and uses `data_collection_permissions.required: ["none"]`, which match the no-collection behavior. Pass.
- **Obfuscation:** Bundled/minified code only, no obfuscation; source and lockfile provided. Pass, subject to reviewer confirmation.
- **Performance:** Stage 13 measured CPU and memory costs and documented them; one extra process and about 120 MB process-tree RSS in headless local tests. Disclosed, not a policy failure observed.

Owner actions before submission: create/sign in to an AMO developer account, upload the XPI, complete listing and privacy fields, upload the source archive with build instructions, choose distribution, submit, and record the real status.

## 3. Microsoft Edge Add-ons

| Item | Prepared value |
| --- | --- |
| Package | `releases/omnishield-0.6.0-edge.zip` (178,958 bytes, SHA-256 `46fadf708b3a3db4efdd8b847bda5bf44b10eb432cf9df9520b1917866c048d5`) |
| Name | OmniShield |
| Short description | Manifest description: "Privacy-first browser protection with network and page-level filtering from OmniTrust Africa." |
| Description | Section 2 of `docs/release/store-submission-checklist.md` (meets the 250–10,000 character requirement) |
| Logo | `store-assets/icons/logo-300.png` (300×300, meets the recommended size and 128×128 minimum) |
| Small promotional tile | `store-assets/promo/small-promo-440x280.png` (440×280) |
| Large promotional tile | `store-assets/promo/marquee-1400x560.png` (1400×560, optional) |
| Screenshots | Four 1280×800 screenshots in `store-assets/screenshots/` (allowed size 1280×800 or 640×480; maximum 6) |
| Privacy policy URL | https://ocxyvii.github.io/omnishield/privacy.html |
| Website / support | https://ocxyvii.github.io/omnishield/ and https://ocxyvii.github.io/omnishield/#contact |
| Permission justifications | Section 3 of the checklist |
| Remote code | None |
| Data usage | No personal data collected, stored remotely, sold or shared |

Official policy check (2026-12-20):

- Developer policies for the Microsoft Edge Add-ons website: https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies
- Publish a Microsoft Edge extension: https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension

Assessment:

- **Single purpose / accurate representation:** Privacy protection with local filtering, safe redirects, cosmetic hiding and YouTube diagnostics. Pass.
- **Permissions:** Only permissions needed for function are requested; permission justification text is ready. Pass.
- **Privacy policy:** Live and accurate. Note: Edge policy section 1.5.2 says a privacy policy should primarily refer to the Microsoft Edge browser rather than other browsers. Our policy is browser-neutral and names Chromium and Firefox storage APIs. This is a low-risk wording difference; the owner should review it or add an Edge-specific note if Microsoft requests it.
- **Obfuscation / remote code:** No obfuscation, no remote code. Pass.
- **Assets:** 300×300 logo, 440×280 tile, 1400×560 optional tile and 1280×800 screenshots are ready. Pass.
- **Listing fields:** Description is 250–10,000 characters; search terms must be limited to 7 or fewer unique relevant terms. Pass.

Owner actions before submission: sign in to Microsoft Partner Center, create the extension submission, upload the Edge ZIP, complete availability and properties, privacy and permissions fields, store listing assets, certification testing notes, then submit. Certification can take up to seven business days; do not claim approval before confirmation.

## 4. Cross-store package checklist

- [x] Independent packages for Chrome, Edge and Firefox built from reviewed source.
- [x] Version 0.6.0 in every manifest and in listing copy.
- [x] Checksums verified locally and on the live website.
- [x] Screenshots and promotional imagery meet documented sizes.
- [x] Privacy policy and support URLs are live.
- [x] Policies checked against official documentation on 2026-12-20.
- [x] Listing claims audited.
- [ ] Store account uploads and submissions — owner action, not started.
- [ ] Store review, approval or publication — not started; no claim is made.
