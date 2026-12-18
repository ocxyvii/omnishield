# OmniShield False-Positive Report

Status: Stage 8 controlled lab observation
Date: 2026-12-17
Raw data: `docs/testing/benchmark-results.json`

## 1. What was tested

The controlled lab page in `scripts/run-benchmark.mjs` includes:

- 6 legitimate network requests to local server paths.
- 6 legitimate page elements that should stay visible.
- 8 ad/tracker network requests using real ad/tracker hostnames mapped to loopback.
- 5 cosmetic ad elements.
- A landing URL with tracking parameters and a functional parameter plus fragment:
  `/landing?utm_source=news&item=42&gclid=abc#reviews`.

A false positive is a blocked legitimate request or hidden legitimate element. The tracking redirect is checked separately: it must remove `utm_source` and `gclid`, keep `item=42`, and keep fragment `#reviews`.

## 2. Results

| Configuration | Legitimate requests blocked | Legitimate elements hidden | Lab false positives | Functional parameter kept | Fragment kept |
| --- | ---: | ---: | ---: | --- | --- |
| Baseline | 0 / 6 | 0 / 6 | 0 | Yes | Yes |
| OmniShield 0.4.0 | 0 / 6 | 0 / 6 | 0 | Yes | Yes |
| uBlock Origin Lite | 0 / 6 | 0 / 6 | 0 | Yes | Yes |
| AdGuard 5.6.3 MV3 | 0 / 6 | 0 / 6 | 0 | Yes | Yes |
| Brave Shields | 0 / 6 | 0 / 6 | 0 | Yes | Yes |

OmniShield's landing URL observed at the server and in the page was `/landing?item=42#reviews`: both targeted tracking parameters were removed and the functional parameter and fragment were preserved.

## 3. Real-site page errors

- Wikipedia: 0 page errors in all configurations.
- BBC News: baseline, OmniShield, uBOL and Brave recorded 0 page errors. AdGuard recorded 3 page errors in repeat 1 and 1 in repeat 2; those are noted for transparency and not attributed to OmniShield.
- No extension-caused page crash or visible content break was observed in the benchmark runs. Page content correctness was not exhaustively verified on live sites.

## 4. Limits

- The lab has only 6 legitimate requests and 6 legitimate elements; a zero false-positive result on this page is a smoke check, not broad evidence.
- Cosmetic filtering in OmniShield uses safety guards (reserved page roles/landmarks, visibility/geometry checks, per-site toggle and temporary exception). See `tests/browser/cosmetic` and `docs/testing/cosmetic-filtering-report.md`.
- User-added URL lists can introduce false positives from their own rules. Unsupported or invalid rules are rejected with diagnostics; users can disable lists, categories or pause a site.
- Real sites change and cannot be exhaustively covered. Report suspected false positives with the site hostname, element description and OmniShield version via support@omnitrust.africa (do not include private page data).
- OmniShield does not claim zero false positives on the web.
