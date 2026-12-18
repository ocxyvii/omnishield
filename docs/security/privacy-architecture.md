# OmniShield Privacy Architecture (Stage 5)

Status: Stage 5 privacy engine, tracker defence and malvertising protection
Date: 2026-12-16

This document describes what OmniShield protects, how the privacy engine works, what data stays local, and what the Stage 5 security review checked. It also states what is not protected.

## 1. Privacy principles

1. Do not collect browsing history. Do not send visited URLs to OmniTrust.
2. Keep diagnostics local. Do not add telemetry, crash reporting or analytics.
3. Block only known third-party tracking infrastructure. Never block first-party application requests by domain alone.
4. Never guess about URL parameters. Remove only curated tracking parameter names.
5. Never create a distinctive browser fingerprint. Do not randomise or spoof browser APIs.
6. Separate malicious-domain intelligence from ordinary ads and trackers. A blocked ad never proves a website is malware.
7. A disabled setting must remove its rules. Do not show inactive protection as active.
8. Mark a protection feature complete only after a real Chromium test shows the behaviour.

No telemetry is implemented in Stage 5. If telemetry is proposed later, the proposal must first document the exact fields, purpose, retention period and user controls. It must use a separate, explicit, informed opt-in. It must not reuse the diagnostic log.

## 2. Components

### packages/privacy

- `tracker-registry.ts` holds a curated list of 45 known tracker and fingerprinting domains. It records the tracking kind, source metadata and licence. Kinds are analytics, ad attribution, tracking pixel, tracking redirect, cross-site tracker and fingerprinting. The source is project-owned CC0 data selected from categories documented by EasyPrivacy and the AdGuard Tracking Protection filter. No third-party filter syntax is copied or executed.
- `parameter-policy.ts` holds 37 curated tracking parameter names and 43 protected functional parameter names. It exposes a pure URL policy used by tests and tools. It removes a parameter only when its name is on the curated list. It preserves order, encoding, all other parameters and the exact fragment. It skips sensitive paths and URLs with protected parameters.
- `privacy-rules.ts` builds browser-neutral DNR session rules and rule metadata:
  - third-party blocking rules for known trackers and fingerprinting hosts;
  - one main-frame GET redirect rule with `queryTransform.removeParams` for curated parameters only;
  - blocking rules for active malicious-domain feed entries.
- `fingerprinting.ts` documents the conservative fingerprinting approach and its limits.

### packages/threat-intelligence

- `sources.ts` declares supported malicious-domain feeds with source, licence, attribution, format, size limit, refresh interval, stale threshold and bundled snapshot metadata.
- `parser.ts` parses a strict domain list. It rejects empty, binary, HTML, oversized, over-line-limit and mostly malformed inputs.
- `manager.ts` stores the last known-good feed locally, records version, update time, last attempt time and last error, keeps last-known-good data on failed or rejected updates, detects stale data, stores false-positive reports locally and can exclude one domain from active feed rules.

### Filter engine and background service integration

- `FilterEngine` receives a privacy context from storage and the threat manager. It builds privacy session rules in every `analyze()` pass and deploys them through the existing `DeploymentManager` with validation, verification and rollback.
- Session rules are used so browser restart or disabling a setting removes them cleanly. Existing static rulesets, dynamic subscription rules and the deployment pipeline are unchanged.
- `apps/extension/background/service.ts` builds the privacy view, handles new requests, records real DNR debug feedback and keeps separate counters for trackers, malvertising infrastructure rules, threat-feed matches and tracking-parameter removals.
- The browser implementation adds `host_permissions` for `http://*/*` and `https://*/*`. Chromium requires host access for DNR redirect transforms. Content scripts already matched these origins. The extension does not use this permission to read page text or send browsing data.

## 3. Tracker intelligence

### Blocking model

The tracker registry has 45 domains: 18 analytics, 8 ad-attribution, 6 tracking-pixel, 6 tracking-redirect, 4 cross-site-tracker and 3 fingerprinting hosts.

- Normal tracker rules match `domainType: "thirdParty"`, the specific `requestDomains` domain, and exclude `main_frame`. A first-party request to the same site is not blocked by these rules.
- Tracking-redirect domains also match `main_frame`, because the redirect host itself is the tracking click endpoint.
- Fingerprinting hosts are blocked as third-party subresources. Their rules use the tracking control and are counted as tracking rules, not malware.
- Rules use `excludedInitiatorDomains` and `excludedRequestDomains` for paused sites. Pausing a site stops these rules for that site.
- The Tracking protection control maps to the existing `tracking` category. Turning it off removes all tracker and fingerprinting session rules. Turning it on deploys them again.
- Existing static analytics and tracking lists remain independent categories. The curated tracker registry is controlled by Tracking protection. Analytics static rules have their own category.

### Context and limits

- Detection uses the request domain and third-party context. It does not inspect page content, cookies or URLs for tracking.
- A tracker on a new or unlisted domain is not blocked by the registry until the registry is updated.
- First-party analytics or application endpoints on the visited site own domain are not blocked by the registry. This avoids breaking legitimate first-party functionality.
- The registry is a curated list, not a live copy of a third-party filter list.

## 4. Tracking parameter protection

### Safe removal rules

- The curated list has 37 names, including `utm_*`, `gclid`, `fbclid`, `msclkid`, `mc_cid`, `_hsenc`, `hsCtaTracking` and similar well-known tracking keys.
- The DNR rule applies to `main_frame` requests, method `get`, and only the curated names in `queryTransform.removeParams`. It never removes unknown keys. Functional keys such as `q`, `code`, `state`, `token`, `payment_intent`, `item`, `size` and `lang` are not in the list.
- Because the removal list only contains known tracking names, authentication, payment and search parameters survive. The pure policy adds a second guard: it skips sensitive paths such as `/login`, `/checkout`, `/payment`, `/account` and `/oauth`, and skips any URL that contains a protected functional parameter.
- The DNR rule cannot test paths. It relies on the curated allowlist and never lists a functional parameter. This trade-off is tested and documented.
- URL fragments are not modified. The real browser test requested `?utm_source=news&item=42&gclid=abc123&size=M#reviews` and observed the server receiving `/landing?item=42&size=M` while the page URL stayed `?item=42&size=M#reviews`.
- The engine records removed parameter names by reading the original request URL in memory from DNR debug feedback and intersecting its query keys with the curated list. It stores only names, site hostname and time, never the full URL. Up to 20 recent removals are shown in the UI and up to 100 local diagnostic events are kept with a `removedParams` field.
- Exceptions: the general allowlist pauses all protection. `parameterExceptionSites` skips only parameter removal for the site or its subdomains. Both are applied through DNR exclusions. The UI exposes parameter exceptions separately from the allowlist.
- The independent `safeParameterRemovalEnabled` setting removes the redirect rule when off. Global protection off removes all privacy session rules.

### Browser evidence

In real Chromium, enabling/disabling the setting, adding/removing a parameter exception, and the default rule all changed the URL actually requested from the local server. See `docs/testing/privacy-protection-report.md`.

## 5. Fingerprinting protection

Protection is intentionally conservative:

- Known fingerprinting script and service hosts (`fingerprintjs.com`, `fpjs.io`, `fingerprint.com`) are blocked as third-party resources under Tracking protection.
- The browser test maps `fingerprintjs.com` to a local test server and shows no `/fp.js` request while tracking protection is on, and a real request when it is off.
- OmniShield does not modify or randomise Canvas, WebGL, AudioContext, screen size, timezone, language, user-agent or other browser APIs. It adds no distinctive CSS, DOM or JavaScript hooks.
- OmniShield cannot stop first-party or self-hosted fingerprinting, a site own script using browser features, server-side correlation (IP address, TLS, timing, login identity), or a new unlisted fingerprinting host.
- OmniShield does not control browser-level anti-fingerprinting features. Documented browser controls remain the responsibility of the browser and user.

The UI shows both the protected and not-protected lists from the live privacy state.

## 6. Malvertising and malicious-domain protection

- The active source registry, validation and update policy are in `docs/security/threat-source-policy.md`.
- The bundled snapshot is a dated 15-domain subset of the maintained URLhaus Malicious Domains Blocklist from `malware-filter` (CC0-1.0). Metadata records version, update time, source URL, homepage, licence and attribution.
- Active malicious domains become high-priority session block rules, matched by request domain. Paused sites are excluded by initiator and request domain. The `maliciousDomainProtectionEnabled` setting removes these rules when off.
- Malicious-domain matches use the separate code `MALICIOUS_REQUEST_BLOCKED`, separate counters and separate diagnostic reason. They are not added to ordinary malvertising filter-rule counts.
- The diagnostic reason states that a match is a threat-feed match, not a judgement about the website itself. Malvertising rules are about malicious advertising infrastructure. Ordinary ads are not labelled as malware.
- Updates validate the whole feed before replacing data. Malformed, HTML, binary, oversized, empty or mostly invalid feeds are rejected. Failed or rejected updates keep the last known-good domains and version. Stale feeds keep working but show a stale warning.
- False-positive reports stay in local storage. OmniShield does not send them anywhere. The user can optionally allow that domain in threat-feed rules, which removes its active rule immediately. Notes are length-limited and control characters are removed.
- The threat feed download uses user-triggered `GET` with credentials omitted, no-store cache, follow redirects, a 15-second timeout and a 2 MB size cap. Feed content is parsed as data only.

## 7. User controls

| Control | Setting or request | Stops when disabled | Evidence |
| --- | --- | --- | --- |
| Advertising protection | `SET_CATEGORY_ENABLED` category `advertising` | Disables the advertising static ruleset and YouTube network rules in that ruleset | Existing filter engine and browser tests |
| Tracking protection | `SET_CATEGORY_ENABLED` category `tracking` | Removes tracker and fingerprinting session rules | Real browser test: local tracker and fingerprinting requests reached server when off |
| Malicious-domain protection | `SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED` | Removes threat-feed malicious-domain rules | Real browser test: mapped malicious host request reached server when off |
| Safe tracking-parameter removal | `SET_SAFE_PARAMETER_REMOVAL_ENABLED` | Removes the redirect rule | Real browser test: tracking parameters stayed in the URL when off |
| Annoyance filters | `SET_CATEGORY_ENABLED` category `annoyances` | Disables the annoyance ruleset and rules | Existing category and filter tests |
| Per-site exceptions | `SET_SITE_PAUSED`, `ADD_ALLOWLIST_ENTRY`, `REMOVE_ALLOWLIST_ENTRY` | Excludes the site from privacy session rules and pauses protection | Unit and integration tests; existing allowlist tests |
| Parameter exception | `SET_PARAMETER_SITE_EXCEPTION` | Skips only parameter removal for the site | Real browser test: `utm_source` stayed for the excepted site |

All controls are on the Settings page under Privacy and on the Dashboard under Privacy engine. Existing popup controls stay in place.

## 8. Data inventory and privacy

| Data | Storage | Sent to OmniTrust? | Notes |
| --- | --- | --- | --- |
| Privacy settings | `chrome.storage.local` -> `omnishield.settings` | No | Safe parameter, malicious-domain and parameter exception choices |
| Tracker/threat counters | In memory in service worker | No | Reset when worker restarts; counts only real DNR debug matches |
| Recent parameter removals | In memory, max 20 | No | Hostname, parameter names, timestamp; no full URL |
| Diagnostic events | `chrome.storage.local` -> `omnishield.diagnostics` | No | Max 100; may include rule id, ruleset, category, source list, site hostname, reason, removed parameter names; no full URL or page content |
| Threat feed state | `chrome.storage.local` -> `omnishield.threat.state.v1` | No | Domains, version, timestamps, last error, local reports and excluded domains |
| False-positive reports | Same local threat state | No | Domain, note (max 500 chars), timestamp and allow choice; never auto-transmitted |
| Active tab URL/title | Read in memory from tabs API | No | Used for active site state and badge; not written to diagnostics or settings |
| Feed download | Triggered only by user action | Request goes to feed source | No browsing data is added to the request; credentials omitted |

- No account, login, cloud sync, telemetry, analytics or crash reporting is present.
- The extension does not store full visited URLs in diagnostics. The page reports already used by cosmetic and YouTube features store page URL in memory per tab for current-page comparison, and existing Stage 3/4 reports are unchanged; they are not uploaded.
- Settings and threat state are sanitized on read. Corrupted threat state falls back to the bundled snapshot. Reports and diagnostic events are bounded.
- `RESET_SETTINGS` restores default settings, restores bundled threat data and clears local false-positive reports, then resets filter configuration.
- Storage is local browser storage. It is not encrypted by OmniShield beyond browser-profile and operating-system protection.

## 9. Security review

| Review item | Result |
| --- | --- |
| Content-script isolation | Content scripts still match all http/https pages and frames. They use the existing isolated world and DOM runtime safety guards. No `innerHTML`, `outerHTML`, `eval`, `new Function`, `document.write` or `dangerouslySetInnerHTML` is added. Stage 5 parameter removal does not inject page scripts. A static security test checks the content script for these sinks. |
| Background message validation | New requests have strict exact-key validators: boolean-only toggles, hostname input for exceptions, source id length cap, bounded domain/note/allowDomain shapes. Service rejects wrong sender, unknown fields, invalid hostnames and invalid domains. Tests cover valid and malformed shapes. Invalid messages do not change rules. |
| Storage access | Only `chrome.storage.local` is used. Threat state and settings are sanitized on read. Reports, excluded domains, feeds and diagnostics have caps. Existing diagnostics recording switch still applies. Corrupt state falls back safely. |
| Filter subscription trust | Existing URL/file subscription parsing, size limits, permission checks and rollback are unchanged. Threat feeds use a separate strict domain-list parser and do not enter the filter-list compiler. Both parse untrusted text as data only. |
| URL parsing | Pure parameter policy uses the URL parser for scheme, host and path checks, splits the raw query without re-encoding preserved segments and never touches fragments. Sensitive paths and protected parameters have explicit guards. Feed domains reject URLs, paths, ports, wildcards and IPv4 entries. Tracker domains are validated ASCII domains before rule construction. |
| Redirect handling | DNR redirects are limited to two safe forms: local extension paths matching `/^\/(?!\/)[A-Za-z0-9._/-]*$/` without `..`, or `queryTransform.removeParams` with non-empty safe ASCII names on `main_frame` GET only. Combining extensionPath and transform, using regexFilter, adding URL changes such as host or addOrReplaceParams, or using POST is rejected by `validateDnrRules`. Remote redirect targets are rejected. Tests cover unsafe transforms. |
| Dependency vulnerabilities | `bun audit` on 2026-12-16 reported: `No vulnerabilities found (checked 196 packages)`. Dependency versions remain pinned in `bun.lock`. |
| Update integrity | Threat updates are validated before replacing data, capped at 2 MB and 20,000 domains, and keep last known-good version on failure or rejection. Fetch uses credentials omitted, no-store cache, redirect follow and 15-second timeout. False-positive reports are local only. Existing filter-list update validation and rollback are unchanged. |
| Permissions | `storage`, `tabs`, `declarativeNetRequest`, `declarativeNetRequestFeedback`. Stage 5 adds `host_permissions` for `http://*/*` and `https://*/*` because Chromium requires host access for DNR redirect transforms. Content scripts already matched those origins. Optional host permissions remain for the existing user URL flow. No `webRequest`, `scripting`, `cookies`, `history`, `bookmarks`, `downloads`, `identity`, `management` or `nativeMessaging`. |
| Data exposure | UI renders untrusted values as escaped text. New panels show no full URLs. Diagnostic metadata is optional and bounded. No new network call occurs in the background without a user action except browser evaluation of local DNR rules. No telemetry exists. |

### Security test evidence

- `tests/security/privacy-security.test.ts` passes 5 tests: strict request validation, strict imported-settings validation, redirect-transform validation, content-script sink scan, and local-only report/fetch checks.
- `tests/privacy` passes 43 tests, including malformed feeds, stale feeds, failed updates, recovery, false positives, parameter safety, tracker registry and service integration.
- Real Chromium test `tests/browser/privacy.spec.ts` passes and records actual network/URL evidence.

## 10. Known limitations and future work

- Only Chromium is implemented and tested. Firefox, Edge and Safari are not verified.
- Fingerprinting protection blocks known third-party hosts only. It does not stop first-party or browser-feature fingerprinting. It does not spoof APIs.
- The DNR parameter rule cannot check paths. The pure parameter policy can. DNR removal relies on the curated allowlist never containing functional keys.
- DNR restrictions apply to main-frame GET requests. In-page application navigations that use `history.pushState` are not rewritten by browser network rules. The pure policy is ready for a future page-level integration if needed.
- Threat-feed live URL update was tested with injected fetch in integration tests, not against a live server in the browser suite. Bundled snapshot blocking and user-triggered update UI wiring are tested in the browser.
- DNR feedback (`onRuleMatchedDebug`) is a developer/unpacked feature. Production store builds may not expose it, so live counters and recorded parameter names are unavailable there even though blocking still works. The UI labels this as unavailable instead of inventing counts.
- The bundled URLhaus snapshot is a small dated sample, not the full 20,000+ domain feed. Users can update from source to fetch the full validated feed.
- `host_permissions` broadens install-time access. This is documented and justified by the redirect transform requirement, but it should be reviewed if the parameter-removal design changes.
- No formal external security audit or penetration test has been performed.

## 11. Relation to other documents

- Source policy: [threat-source-policy.md](threat-source-policy.md)
- Test evidence: [privacy-protection-report.md](../testing/privacy-protection-report.md)
- Existing security baseline: [threat-model.md](threat-model.md)
