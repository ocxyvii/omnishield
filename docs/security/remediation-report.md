# OmniShield Remediation Report

Version: 0.5.0
Date: 2026-12-17
Related: [security-audit.md](security-audit.md)

## 1. Fixed findings

### H-1 — Plain HTTP subscriptions and HTTPS downgrade redirects

- **Risk:** A user-added list or a redirect could load filter content over unencrypted HTTP, allowing tampering or downgrade from HTTPS.
- **Fix:** `isUrlInput` in `packages/shared/src/protocol.ts` and URL validation in `packages/filtering/subscriptions/manager.ts` and `packages/threat-intelligence/src/manager.ts` accept only HTTPS, or HTTP for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`). URLs with embedded credentials are rejected. Responses check the final URL (`response.url`) is still permitted after redirects.
- **UI:** `apps/extension/components/FilterControls.tsx` validation text updated to say HTTPS (or localhost for testing).
- **Tests:** HTTPS/loopback validation and redirect rejection cases in `tests/unit/filter-subscriptions.test.ts`, `tests/privacy/threat-intelligence.test.ts`, `tests/security/privacy-security.test.ts`.

### M-1 — Uncapped download body size

- **Risk:** A server could return a very large or slow streamed response after headers and exhaust worker memory.
- **Fix:** Subscription and threat-feed downloads use a streamed reader with a 2 MB cap. HTML `Content-Type` is rejected before reading. Oversized responses are rejected with a clear error and last-known-good content stays active.
- **Tests:** `tests/unit/filter-subscriptions.test.ts` (`rejects oversized streamed bodies`, header/content-type checks) and `tests/privacy/threat-intelligence.test.ts`.

### M-2 — Prototype-like subscription IDs and state keys

- **Risk:** IDs such as `__proto__`, `constructor` or `toString` could index into object prototypes if state used plain property access.
- **Fix:** ID validation rejects prototype-like names; state maps use own-property checks and sanitization. `packages/filtering/update-state.ts` sanitizes loaded update state before use.
- **Tests:** `tests/unit/filter-subscriptions.test.ts`, `tests/security/privacy-security.test.ts`.

### M-3 — Privileged handler accepted content-script senders

- **Risk:** Content-script-origin messages could reach privileged request handling because only `sender.id` was checked.
- **Fix:** `handleRequest` in `apps/extension/background/service.ts` rejects senders whose URL is not an extension page (`chrome-extension:`, `moz-extension:`, `safari-web-extension:`). Content-script messages go through the separate validated path.
- **Tests:** `tests/integration/background-service.test.ts` and `tests/security/privacy-security.test.ts` cover wrong-sender rejection. Existing trusted-sender fixtures were updated to use extension-page URLs.

### L-1 — Content-script sender ID check

- **Risk:** The content-script message listener did not verify that `sender.id` matched the extension runtime ID.
- **Fix:** `apps/extension/entrypoints/content.ts` rejects messages whose sender ID does not match `runtimeApi.id`.
- **Tests:** Existing browser and integration tests exercise content-script messaging after the change.

## 2. Accepted or mitigated findings

- **L-2 Broad host permissions:** Required for declarativeNetRequest redirect transforms (safe tracking-parameter removal) in Chromium. Documented in privacy policy, threat model, README and store permission justifications. Optional duplicate host permissions retained for the per-origin request flow.
- **L-3 Diagnostics:** Fixed messages, codes, timestamps and rule metadata only; capped at 100 events; no full URLs or page content. Clearable by the user. Documented.
- **L-4 Cosmetic selector and DOM cost:** Compile-time selector safety, cost limits, reserved-role/visibility guards, MutationObserver batching, per-site toggle and temporary exceptions. Covered by `tests/unit/cosmetic.test.ts` and `tests/browser/cosmetic/`. Residual risk accepted and documented.
- **I-1 Duplicate host permission declarations:** Retained because the subscription flow calls `permissions.request` for one origin; documented as low/informational.

## 3. Stage 9 update-service hardening

- Added an explicit 12-step update pipeline with result recording and history.
- Failed fetch, validation or deployment updates keep the previous list content and metadata. Failed deployment restores both the previous content snapshot and the previous installed rules.
- Scheduled checks skip while offline; retry backoff avoids frequent upstream requests.
- Update state is persisted separately and sanitized on load.
- No remote JavaScript execution path was added; lists are parsed as data only.

## 3a. Verification-gate follow-up findings (fixed)

An independent review after release preparation found and fixed these defects:

- **Alarm schedule reset defect (Medium):** `apps/extension/entrypoints/background.ts` created the 5-minute alarm on every worker wake. Recreating an alarm with the same name can reset its schedule and delay updates. The alarm adapters now expose `get()`, and the worker creates the alarm only when it is missing. The new browser test confirms the alarm exists with a 5-minute period.
- **Retry cap mismatch (Low):** The engine capped backoff at 360 minutes while the UI, docs and release notes stated 240 minutes. The constant is now 240 minutes; a unit assertion checks the reported maximum.
- **Content-Type validation gap (Low):** URL list refresh and add validation did not receive the response `Content-Type` header. The fetch helper now returns it and both validation paths pass it through, so HTML responses are rejected by header as well as by body inspection.
- **Outdated capability text (Low):** Browser capability descriptions still said URL lists update only on manual refresh. Chromium and Firefox capability profiles now describe the 12-hour schedule, retry backoff, manual check and last-known-good behavior.
- **Loose UI response validation (Low):** The extension state hook checked only that `updates` was an object. It now validates the schedule, history, changelog and retry item shapes before rendering.
- **Release workflow gaps (Low):** CI/release commands now use `bun x` consistently, and the Pages workflow copies the Firefox `.xpi` file into the site downloads folder.
- **Missing real-browser update coverage (Medium):** Added `tests/browser/updates.spec.ts`. It proves in Chromium that manual updates download and install a new real blocking rule, remove the old rule, show 12-step history/changelog in the UI, and keep the last-known-good rule active after a 503 download failure and after an HTML validation failure with retry backoff.

## 4. Verification evidence

- `bun run typecheck` passed after all changes.
- `bun run lint` passed (source safety scan; no eval/new Function/innerHTML/dangerous HTML/remote scripts).
- Unit: 113 tests passed (including 6 new filter-update tests).
- Integration: 23 tests passed.
- Privacy: 44 tests passed.
- Security: 5 tests passed.
- Browser capability tests pass (see final Stage 9 output).
- `bun audit --audit-level=high`: 0 vulnerabilities in 197 packages.
- Browser tests in Chromium 148.0.7778.96: 9/9 passed, including the new filter update real-browser test; Chromium compatibility test passed.
- Live YouTube test (`bun run test:youtube`): passed with real playback, SPA navigation, player controls, 4/4 ad requests blocked and 0 core requests blocked.
- Release build validation passed for Chrome, Edge and Firefox; only validated builds are packaged.
- Unverified: real Edge/Opera/Vivaldi runtime, Firefox Stage 9 re-run (geckodriver absent), independent external security audit, and store review/publication.
