# OmniShield Advanced Threat Model

Stage 13 adversarial security assessment (internal review)
Version: 0.5.0 (uncommitted Stage 13 working tree on base commit `5fa0d3b`)
Date: 2026-12-19
Status: Internal security engineering review. **No independent external audit has occurred.**

This threat model goes beyond the Stage 9 security notes. It focuses on realistic misuse of untrusted filter data, extension messaging, storage corruption, update infrastructure, and the build and release pipeline. Related documents: [adversarial testing report](adversarial-testing-report.md), [privacy data flow](privacy-data-flow.md), [permission review](permission-review.md), [external audit package](external-audit-package.md), [security audit](security-audit.md), [threat model](threat-model.md).

## 1. Assets

| Asset | Why it matters |
| --- | --- |
| Browsing privacy and history | The extension runs on all HTTP/HTTPS pages. Page URLs, titles, form content and visited sites must not leak to OmniTrust Africa or list providers. |
| Local settings and allowlist | User-chosen paused sites, exceptions and protection choices affect what is blocked. Tampering changes protection behaviour. |
| Diagnostic events and page reports | Local records of blocking activity, rule metadata and hidden element counts. They can reveal sites the user visited if they contain full URLs or query strings. |
| Filter rules and last-known-good content | Untrusted lists become blocking, exception, redirect and cosmetic rules. Corrupted rules can break sites or consume browser quotas. |
| Extension storage integrity | `chrome.storage.local` holds filter content, subscription metadata, update state, settings, diagnostics and threat state. |
| Browser stability and page functionality | Malformed data must not hang the service worker or content script, exhaust quotas, or crash the dashboard. |
| Release and update integrity | Users rely on the extension build and filter updates not being replaced by an attacker. |

## 2. Actors and capabilities

| Actor | Capability | Goal |
| --- | --- | --- |
| Hostile web page | Controls its DOM, scripts, requests and response bodies. Cannot call extension APIs directly. | Evade blocking, make the extension hide content, cause CPU/memory denial of service, spoof extension UI or messages. |
| Malicious or compromised filter-list source | Returns arbitrary text and headers to a user-added URL list. Can redirect or change the body over time. | Inject unsafe rules, crash the parser/worker, pollute object prototypes, bypass safety checks, exhaust quotas or storage. |
| Malicious or compromised threat feed | Returns arbitrary domain text from the fixed feed URL. | Same as above, plus false blocks of benign domains. |
| Malicious local storage value | Any process that can write the browser profile, or a bug that writes malformed state. | Prototype pollution, unbounded memory use, crash on startup. |
| Malicious extension page / compromised UI message | An extension origin script or devtools injection. | Send malformed commands to privileged handlers. |
| Supply-chain attacker | Can alter dependencies, CI or build inputs. | Insert code into the release or update pipeline. |
| Network attacker | Can intercept or alter traffic. | Downgrade to HTTP, tamper with lists, inject content. |

## 3. Threat register

| ID | Threat | Vector | Existing controls | Residual risk | Stage 13 action |
| --- | --- | --- | --- | --- | --- |
| T-01 | Prototype-property lookup crash or pollution | Stored subscription ID such as `toString`, or state keys on `Object.prototype`, reach plain-object lookup. | Own-property checks, reject all `Object.prototype` keys and prototype-like IDs, sanitize loaded state. | Low after fixes. | **S13-F01 fixed.** `getBundledText` returned `Object.prototype.toString` for ID `toString`, so `parseFilterList` crashed with `input.text.split is not a function`. Fixed with own-property lookups and rejection lists. |
| T-02 | Resource exhaustion by duplicate rule flood | Two or many lists repeat the same 20,000 rules with different source metadata. Normalized `sources` arrays grow without limit and merge work becomes quadratic. | Each normalized rule keeps at most `MAX_RULE_SOURCES = 32` sources; compiler `mergeSources` also caps at 32. | Low. Duplicate accounting remains bounded. | **S13-F02 fixed.** Cap applied in `packages/filtering/normalizer/types.ts`, `normalizer.ts` and `compiler/compiler.ts`. |
| T-03 | Oversized domain option lists | A rule with thousands of `domain=` or cosmetic domain entries expands compile work and rule size. | 1,000-entry cap for network domain options and cosmetic domain entries, with a `too-long` diagnostic. | Low. A legitimate list with more than 1,000 domains in one rule must split the rule. | **S13-F03 fixed.** `parser/options.ts`, `parser/parser.ts`. |
| T-04 | Unbounded site lists in settings | Imported or stored settings contain very large paused/cosmetic/parameter/temporary/disabled-rule lists. | `MAX_PAUSED_SITES = 500`, 500 for cosmetic-disabled and parameter-exception sites, 200 temporary exceptions, 2,000 disabled cosmetic rules. Snapshot validation rejects larger arrays. `normalizePausedSites` stops at 500. | Low. Legitimate users are unlikely to exceed these caps. | **S13-F04 fixed.** `packages/core/src/protection.ts`, `packages/shared/src/protocol.ts`. |
| T-05 | Expensive or excessive cosmetic selectors | A list or page uses `:has()` or tens of thousands of hiding rules to slow rendering. | `:has()` rejected by selector safety; compiled cosmetic rules capped at 5,000 per kind (hide and exception) with a `rule-limit` diagnostic; existing selector safety, visibility guards and MutationObserver batching remain. | Medium: cosmetic work still depends on page DOM size and mutation rate. Accepted with batching and limits. | **S13-F05 fixed.** `cosmetic/safety.ts`, `cosmetic/types.ts`, `cosmetic/compiler.ts`. |
| T-06 | Spoofed or control characters in list metadata | A malicious list sets a title with control or bidirectional formatting characters that spoof UI text or logs. | Metadata values strip C0/C1 controls and bidi formatting, collapse whitespace and have per-field length caps (title 256, version/expires/last-modified 128, licence 256, URL fields 1,024). Unknown metadata keys are ignored. | Low. | **S13-F06 fixed.** `parser/parser.ts`. |
| T-07 | Oversized or sensitive diagnostics | A crafted message or storage record adds `url`, `query` or huge fields to diagnostics. | Diagnostic log accepts only id/timestamp/level/code/message and known fixed metadata keys; code capped at 128, message at 1,000, timestamp at 64; unknown fields dropped; max 100 events. | Low. | **S13-F07 fixed.** `diagnostics/src/diagnostic-log.ts`. |
| T-08 | Oversized stored filter content | Corrupted or tampered storage holds >2 MB text that is parsed on startup. | On read, subscription content over `FILTER_LIST_MAX_BYTES` (2 MB) is treated as absent. Downloads also enforce the cap while streaming. | Low. | **S13-F08 fixed.** `filtering/subscriptions/manager.ts`. |
| T-09 | Malicious filter list data | HTML, binary content, truncated lists, insecure redirects, malformed regexes, unsafe redirects or exceptions overriding blocks. | HTTPS/loopback only, credential-free, `no-store`, 15-second timeout, 2 MB streaming cap, final-URL check, content-type/body validation, data-only parsing, DNR validation and capacity preflight, rollback, only safe local redirects allowed. | Medium: user-added lists are trusted to define blocking policy and can cause false positives. | Verified with adversarial tests; no new bypass found. |
| T-10 | Content-script/page message spoofing | A page or frame tries to call privileged background handlers or push fake reports. | Privileged handlers accept only extension-page senders; content-script messages require extension runtime ID, supported http/https tab URL; exact-shape validators; non-main-frame reports do not change site state. | Low. Verified by existing tests and source review. |
| T-11 | Page-script observability of cosmetic hiding | A page can detect hidden elements and observer timing through DOM APIs and layout. | Marked inline styles and local-only processing; no page-facing API. | Accepted. Anti-detection is not a goal. |
| T-12 | Outbound privacy leak | A content script, UI page or analytics code sends browsing data. | No analytics, telemetry, accounts or remote logging. Network capability exists only in background-injected fetch for subscriptions and threat updates. Source scan test enforces this. | Residual: list provider sees IP and time of update, as documented. | Verified by `tests/security/extension-surface.test.ts`; privacy policy wording corrected for bundled lists and user-triggered feed update. |
| T-13 | Network tampering or downgrade | HTTP list URL, HTTPS-to-HTTP redirect, credential leak in URL or cookies sent to list server. | HTTPS or loopback only; URLs with credentials rejected; final URL rechecked; `credentials: omit`. | Low. | Verified by existing and new tests. |
| T-14 | Malicious update supplies bad rules | Update list contains bad data, fails validation or deployment; previous rules lost. | Validate, compile, capacity check, deploy, verify, rollback to previous rules and content; last-known-good preserved on failure/offline. | Low. | Verified by existing and adversarial update tests. |
| T-15 | Broadcast host access and content-script scope | Required `http://*/*` and `https://*/*` permissions and all-frame content scripts give a broad surface if the extension is compromised. | Isolated world, no page message bridge, no `innerHTML`/`eval`/remote code, narrow sender checks, curated DOM guards. | Accepted design risk. Documented in [permission review](permission-review.md). | Reviewed. |
| T-16 | Supply-chain compromise | Dependencies, GitHub Actions or build artifacts altered. | `bun audit --audit-level=high` (no high/critical at audit time), lockfile, CI checks, build hashing. Actions are pinned by major tag, not commit SHA; release artifacts are not signed. | Medium. | Accepted and listed as release follow-up in [external audit package](external-audit-package.md). |
| T-17 | Local profile access | A local attacker reads extension storage. | Browser profile permissions only; OmniShield does not encrypt storage. | Accepted; documented in privacy policy. | No change. |

## 4. Trust boundary map

| Boundary | Principal / input | Privilege on this side | Controls |
| --- | --- | --- | --- |
| Web page (main world) to content script | Untrusted page DOM and page scripts | Content script runs in an isolated world with extension APIs and DOM access to its matched frame | Content script does not accept page messages or evaluate page strings. DOM runtime uses a constrained selector parser, safety guards and marked inline styles. No `innerHTML`, `eval`, `new Function` or remote code. |
| Content script to background worker | Page reports, ping/pong, ready messages | Background holds filter engine, DNR and storage access | Sender ID must match the extension; tab ID required; sender URL must classify as a supported HTTP/HTTPS web page; reports and pong data use exact-key validators; non-main-frame reports are ignored for site state. |
| Extension pages to background worker | Popup, dashboard, options and onboarding requests | Privileged commands that change settings, subscriptions and rules | Sender ID must match the extension and sender URL protocol must be an extension page; every request is validated by exact-key protocol guards; hostnames are normalized again in service code. |
| Background worker to content script | Cosmetic config, ping, recovery | Config can hide elements in a page | Outbound messages are generated by extension code. Content script validates message shape, sender ID and hostname match before applying config. |
| Filter/threat download to parser/compiler | Remote text fetched from user-configured list URL or fixed threat-feed URL | Text enters parser and can become DNR rules or safer cosmetic rules | HTTPS (loopback HTTP for tests only), no credentials, no-store cache, 15-second timeout, streamed 2 MB cap, redirect final-URL check, HTML/binary/size validation, data-only parsing, limits, preflight capacity checks, deployment verification and rollback. |
| Extension storage to runtime state | Settings, subscription content, update state, diagnostics | Corrupted data is parsed into engine and UI state | Sanitizers and validators on read; unknown fields dropped; list/site/content/diagnostic caps; own-property checks and prototype-key rejection. |
| Build inputs to release artifacts | Source, lockfile, generated rulesets, CI scripts | Released extension code | Lint, typecheck, tests, build hash manifest and build validation. No artifact signing yet. |

## 5. Stage 13 findings summary

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| S13-F01 | High | Stored subscription ID `toString` resolved `Object.prototype.toString` in bundled list lookup and crashed the parser. | Fixed and regression-tested |
| S13-F02 | High | Duplicate-rule flood across lists grew normalized `sources` without bound and made source merging quadratic. | Fixed and tested with two 20,000-line lists |
| S13-F03 | Medium | Network and cosmetic domain option lists had no entry limit. | Fixed with a 1,000-entry cap and diagnostic |
| S13-F04 | Medium | Stored/imported site exception lists were unbounded. | Fixed with explicit caps in core and protocol validation |
| S13-F05 | Medium | Cosmetic compiler accepted `:has()` and had no compiled-rule ceiling. | Fixed with selector rejection and a 5,000-rule cap |
| S13-F06 | Medium | List metadata was not sanitized for controls, bidi characters or length. | Fixed |
| S13-F07 | Low | Diagnostics accepted oversized fields and unknown keys such as URL/query. | Fixed with caps and field allowlist |
| S13-F08 | Low | Stored filter content over 2 MB could still be parsed on read. | Fixed with a 2 MB read cap |

All Critical/High findings are fixed in code. No open Critical or High internal finding remains. This is an internal finding list, not an external audit result.

## 6. Accepted residual risks

1. Broad `host_permissions` and all-frame content scripts remain required for DNR redirect transforms and cosmetic filtering.
2. HTTPS-only lists are trusted as data without signatures or pinned hashes. A compromised list server can change what is blocked for users who add that list.
3. GitHub Actions are pinned by major tag, not by commit SHA. Release artifacts are not signed.
4. Local storage is not encrypted by OmniShield.
5. Page scripts can observe cosmetic hiding and DOM changes.
6. A list or threat-feed provider can correlate requests by IP address and time. Updates are user-triggered or 12-hour scheduled and send no browsing data.
7. No independent external audit or penetration test has been performed.
8. Browser-brand and headed PiP/YouTube runtime coverage limits from earlier stages remain documented elsewhere. Do not claim them as verified.

## 7. Pass criteria assessment

| Criterion | Status |
| --- | --- |
| All Critical/High internal findings resolved or explicitly blocked from release | Met for the internal review: none open. |
| No unexplained outbound browsing-info transmission | Met for reviewed code; only user-added list downloads and user-triggered fixed feed updates use the network. |
| No unbounded resource consumption from malformed filter data | Met for tested parser/compiler/storage paths with explicit caps. A long-duration soak test was not done. |
| Performance impact measured and documented | Met in [performance comparison report](../testing/performance-comparison-report.md) and [resource usage report](../testing/resource-usage-report.md). |
| No fabricated benchmark claims | Met: all numbers come from the committed result files; limits are stated. |
