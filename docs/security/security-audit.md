# OmniShield Internal Security Audit

Version reviewed: 0.5.0 (Stage 8 findings, Stage 9 update service)
Date: 2026-12-17
Auditor: OmniShield development (internal review)

## 1. Scope and status

**This is an internal source and configuration review. It is not an independent external security audit or penetration test.** No third party has audited OmniShield.

Reviewed:

- Filter-list and threat-feed retrieval (`packages/filtering/subscriptions/manager.ts`, `packages/threat-intelligence/src/manager.ts`).
- Permission and trust boundaries: manifest permissions, background message handling (`apps/extension/background/service.ts`), content-script messaging (`apps/extension/entrypoints/content.ts`).
- Filter update service (schedule, retry, rollback, persisted state) added in Stage 9.
- Store/update handling for prototype-like IDs and state keys.
- Extension page CSP, remote code and HTML injection paths.
- Release scripts and CI gates.
- Dependency audit (`bun audit --audit-level=high`): 0 vulnerabilities in 197 packages at audit time.

## 2. Findings summary

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| H-1 | High | Plain HTTP subscription URLs and HTTPS-to-HTTP redirects were allowed, permitting list tampering or downgrade. | Fixed |
| M-1 | Medium | Download body reads were unbounded after headers, allowing memory exhaustion from a large or streamed response. | Fixed |
| M-2 | Medium | Subscription IDs and state-map keys could collide with prototype properties (`__proto__`, `constructor`, `toString`). | Fixed |
| M-3 | Medium | Privileged `handleRequest` accepted messages from content-script senders because it checked only `sender.id`. | Fixed |
| L-1 | Low | Content-script listener did not verify `sender.id` matched the extension runtime ID. | Fixed |
| L-2 | Low | Broad required `http://*/*` and `https://*/*` host permissions remain for DNR redirect transforms. | Accepted and documented |
| L-3 | Low | Local diagnostic events retain a small ring buffer of rule metadata; no page content or full URLs. | Accepted and documented |
| L-4 | Low | Cosmetic CSS selector cost and DOM mutation work can be abused by hostile page markup. | Mitigated by selector limits, guards and batching; documented |
| I-1 | Informational | `optional_host_permissions` duplicates required host permissions. | Retained for the existing per-origin `permissions.request` flow and documentation clarity |

Details and fixes are in [remediation-report.md](remediation-report.md).

## 3. Trust boundary review after fixes

- Extension pages (`chrome-extension:` / `moz-extension:` / `safari-web-extension:`) are the only senders accepted for privileged client requests.
- Content-script messages are handled separately, require the extension runtime ID and a supported http/https tab, and only accept the fixed ping/pong and report shapes.
- URL lists and threat feeds require HTTPS (loopback HTTP allowed for local tests), reject credentials in URLs, re-check the final response URL after redirects, use `credentials: omit`, `cache: no-store`, a 15-second timeout and a 2 MB streaming cap.
- HTML content-type and HTML markers are rejected for filter lists. Empty, binary and truncated data is rejected.
- Downloaded text is parsed and compiled into constrained rules. No download is evaluated or executed.
- Subscription state uses own-property lookups and rejects prototype-like IDs.
- Update deployment follows validate -> compile -> capacity check -> deploy -> verify. On failure, rollback restores previous installed rules and previous list content/metadata. Last-known-good data remains active when offline or when the source fails.
- Scheduled checks use a 5-minute alarm only to test whether the 12-hour schedule or retry backoff is due. A failed list backs off 5, 10, 20, 40, 80, 160, then 240 minutes; there is no tight polling loop.

## 4. Privacy review

- Manifest requests `storage`, `tabs`, `alarms`, `declarativeNetRequest`, `declarativeNetRequestFeedback`, host permissions and a content script on http/https. No cookies, webRequest, scripting, history, identity, downloads or management permission.
- No analytics, telemetry, account system, remote logging or browsing-history upload exists.
- Settings, diagnostics, filter content and update history stay in local extension storage.
- The extension contacts only a filter-list or configured threat-feed URL that is user-added/configured or scheduled for update, plus the browser's own rule evaluation.
- Privacy policy `docs/privacy-policy.md` and store disclosures must be checked against the manifest before each submission. The Stage 9 manifest adds `alarms`; disclosures are updated for it.

## 5. Residual risks and limits

- No independent external audit, fuzzing campaign or formal verification has been done.
- Broad host permissions and content-script scope remain a wide capability surface by design; they should be reviewed whenever features change.
- Local extension storage is not encrypted beyond the browser profile's protection.
- User-added URL lists are trusted only as data, but a malicious list can still cause false positives or block legitimate content. Users control which lists they add and can disable them.
- Browser bugs, zero-days and compromised local profiles are out of scope.
- Firefox runtime re-verification was not run during Stage 9 because geckodriver was absent in the environment; Edge/Opera/Vivaldi branded runtime tests remain unverified.
- Dependency audit reflects the lockfile at audit time; CI re-runs it on every push and release.

## 6. Release gate verdict

No open High or Critical finding remains from this internal review after the Stage 8 fixes. This verdict does not replace external audit and must not be described as an external certification.
