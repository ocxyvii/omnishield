# OmniShield Adversarial Testing Report

Stage 13 security assessment (internal)
Version: 0.5.0
Date: 2026-12-19
Status: **Internal tests only. No independent external penetration test or audit has occurred.**

## 1. Scope and method

The assessment used three approaches:

1. **Adversarial unit and integration tests** against the real parser, normalizer, compiler, filter engine, subscription manager, update service, settings sanitizer, protocol validators and diagnostic log.
2. **Source and build surface scan** for network APIs, remote URLs, manifest permissions and HTML script rules.
3. **Deterministic fuzzing** inside Vitest with a fixed linear-congruential seed (250 iterations).

Tests are in:

- `tests/security/adversarial-filter.test.ts` (13 tests)
- `tests/security/extension-surface.test.ts` (4 tests)
- Existing security tests in `tests/security/privacy-security.test.ts` and related privacy/unit/integration tests.

Command used:

```bash
bun x vitest run tests/security/extension-surface.test.ts tests/security/adversarial-filter.test.ts
bun x vitest run tests/security tests/unit tests/integration tests/privacy
```

## 2. Adversarial test cases

### 2.1 Malformed input

- Empty text, NUL/control characters, lone `||` and `##`, missing selector, `{}` selector, broken regex, lone `@@`, empty `domain=`.
- Unsafe redirect URL (`redirect=https://evil.example/x`) and a 10,000-character rule.
- HTML markers (`<!doctype html>`), binary content with NUL, invalid unicode replacement characters, HTML `Content-Type`, JSON `Content-Type`, and a truncated list compared with more than 60 previous rules.
- Result: parser, normalizer and compilers do not throw. Invalid content is rejected by `validateFilterListContent` with the expected codes.

### 2.2 Pathological regular expressions and long rules

- Nested quantifier `/^(a+)+$/`, lookahead `/(?=lookahead)/`, named group `/(?<named>group)/`, backreference `/(a)\1/` and very long regex patterns.
- Result: rules are rejected or compiled safely; no regex is passed unchecked to DNR.

### 2.3 Excessive domain entries

- Network rules with more than 1,000 `domain=` entries and cosmetic rules with more than 1,000 domain entries.
- Result: rejected with `too-long`; no rule with the huge domain list is compiled.

### 2.4 Duplicate-rule flood

- Two 20,000-line lists with the same rules and distinct sources are parsed, normalized and compiled.
- Result: normalized `sources` arrays stay at or below 32 entries. The test completes and keeps the duplicate count finite.

### 2.5 Exception precedence and redirects

- Block rules with allow exceptions and `$redirect=noopjs` versus `$redirect=https://...`.
- Result: only the safe local redirect `/redirect/noop.js` compiles. Unsafe redirect options produce diagnostics. Allow exceptions retain precedence through DNR priority validation. `validateDnrRules` reports no issues.

### 2.6 Metadata sanitization

- List metadata with C0/C1 controls, bidi formatting characters, whitespace floods and long values.
- Result: controls and bidi characters are removed, whitespace is collapsed, values are capped, and safe text survives.

### 2.7 Cosmetic selector safety and caps

- `:has()`, expensive or unsafe selectors, excessive selectors, and more than 5,000 compiled cosmetic rules.
- Result: `:has()` is rejected by selector safety. Compiled hide and exception lists each stop at 5,000 with a `rule-limit` diagnostic.

### 2.8 Prototype pollution and corrupted storage

- Subscription IDs `__proto__`, `constructor`, `prototype`, `toString`, `valueOf`, `hasOwnProperty`; stored update state and settings with prototype-like keys; malformed JSON structures in storage.
- Result: dangerous IDs are rejected or ignored. The `toString` bug found during this test (S13-F01) is fixed and covered by a regression test. Engine startup with corrupted storage does not throw.

### 2.9 Site list and diagnostics bounds

- Oversized paused/cosmetic/parameter/temporary/disabled-rule settings and oversized settings snapshots.
- Diagnostic storage records with 5,000-character code/message and unknown `url`, `query` and `secret` fields.
- Result: lists are truncated or rejected per limits; diagnostics store only allowed fields with code <=128, message <=1,000, timestamp <=64 characters; the `url`/`query`/`secret` values are dropped.

### 2.10 Subscription update attacks

- Oversized streamed body, HTML body, insecure HTTP redirect target, malformed URL, and a valid list after failures.
- Result: invalid updates are rejected with `INVALID_SUBSCRIPTION` and the last good content and metadata stay active. Loopback HTTP is used for test fixtures only.

### 2.11 Deterministic fuzzing

- 250 pseudo-random strings built from filter syntax tokens, control characters, bidi marks, unicode and regex fragments.
- Result: no exception. No compiled DNR rule fails `validateDnrRules`.

### 2.12 Outbound network and extension surface scan

- Scans all `.ts`, `.tsx` and `.html` files under `apps/extension` and `packages` for `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` and `sendBeacon`.
- Result: only four files mention a network API: `apps/extension/entrypoints/background.ts` (injects browser fetch), `packages/filtering/engine.ts` (type/plumbing), `packages/filtering/subscriptions/manager.ts` and `packages/threat-intelligence/src/manager.ts` (the two allowed download paths). Both managers use `credentials: 'omit'`. No content script or UI page contains a network API.
- Scans extension source for hard-coded remote URLs: none outside manifest match patterns and the example placeholder in `FilterControls.tsx`.
- Inspects `dist/chrome/manifest.json`: exact required permission set, no `externally_connectable`, no relaxed CSP, no remote scripts, content scripts match only HTTP/HTTPS. HTML files contain no inline scripts or inline event handlers.

## 3. Findings raised by testing

| ID | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| S13-F01 | High | `getBundledText('toString')` returned `Object.prototype.toString`; `parseFilterList` then crashed on `input.text.split`. | Own-property lookups in `packages/filtering/subscriptions/bundled.ts`; reject all `Object.prototype` keys in manager, order checks and update state; defensive non-string guard in parser. Regression test covers `toString`. |
| S13-F02 | High | Duplicate-rule flood grew normalized `sources` without bound and caused quadratic merge. | `MAX_RULE_SOURCES = 32` in normalizer and compiler merge. Test with two 20,000-line lists passes. |
| S13-F03 | Medium | No entry limit on `domain=` and cosmetic domain lists. | 1,000-entry cap with `too-long` diagnostic. |
| S13-F04 | Medium | No cap on stored/imported site lists. | Caps in `core/src/protection.ts` and `shared/src/protocol.ts`. |
| S13-F05 | Medium | Cosmetic compiler accepted `:has()` and had no compiled-rule cap. | Reject `:has()`; cap at 5,000 compiled rules per kind. |
| S13-F06 | Medium | Metadata kept control/bidi characters and unbounded length. | Sanitizer with per-field caps. |
| S13-F07 | Low | Diagnostic fields unbounded; unknown fields retained. | Field allowlist and caps. |
| S13-F08 | Low | Oversized stored content parsed on read. | 2 MB read cap returns no content. |
| S13-D01 | Documentation | Privacy policy claimed bundled/configured lists are scheduled for update. | Corrected in `docs/privacy-policy.md` and `site/privacy.html`: only user-added URL lists are downloaded; bundled lists are local; threat-feed update is user-triggered. |

## 4. Verified results

| Check | Result |
| --- | --- |
| Typecheck (`bun run typecheck`) | Passed after fixes |
| Targeted Vitest security + related unit suites | 80 passed across 10 files after fixes; new security files 17 tests passed |
| Build (`bun run build:chrome`) | Passed; `dist/chrome` rebuilt with 32 files, sha256 prefix `3fa30342e2b8b81e...` |
| Dependency audit (`bun audit --audit-level=high`) | No high/critical vulnerabilities in 197 packages at audit time |
| Engine microbenchmarks | Completed; see [engine-performance-results.json](../testing/engine-performance-results.json) |
| Browser baseline vs extension benchmark | Completed (5 repeats per site/config); see [performance-comparison-results.json](../testing/performance-comparison-results.json) |

## 5. Limits and unverified areas

- Tests are internal and unit/integration focused. No external penetration test, browser exploit research or formal verification was done.
- Fuzzing is deterministic and bounded to 250 iterations in Vitest. It is not a long-running coverage-guided fuzz campaign.
- Browser benchmark checks use local fixture pages, not live third-party sites.
- Headed Picture-in-Picture and live YouTube regression were not re-run in Stage 13. Earlier-stage documentation limits still apply.
- Store review and real Chrome Web Store / Edge / Firefox AMO submission behaviour were not tested.
- The extension-surface scan matches API names and URLs. It is a guard against accidental additions, not a proof against obfuscated code.
- Firefox branded runtime and Edge/Opera/Vivaldi runtime tests remain unverified, as recorded in earlier reports.

## 6. Conclusion

All Critical and High internal findings from Stage 13 are fixed and regression-tested. No open Critical or High finding remains in this internal assessment. This report must not be presented as an independent audit.
