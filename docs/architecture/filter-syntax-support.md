# OmniShield Filter Syntax Support

Status: Stage 4 network engine and cosmetic page engine
Date: 2026-12-16

## 1. Scope and compatibility statement

OmniShield implements its own filter ingestion, parser, normalizer, declarativeNetRequest (DNR) compiler, subscription manager and deployment manager. It is independent code and does not copy another project's implementation.

This document lists the syntax that OmniShield actually parses, normalizes, compiles and tests. **OmniShield does not claim full Adblock Plus or uBlock Origin compatibility.** Any rule or option not listed in the supported tables below produces a structured diagnostic and is not installed. Supported cosmetic rules are applied to pages by the Stage 3 cosmetic engine; unsupported cosmetic syntax produces diagnostics and is never executed.

### Primary references used for the design

- Chrome declarativeNetRequest API and rule limits: <https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest>
- Chrome DNR rule conditions and actions: <https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#type-RuleCondition>
- Adblock Plus filter syntax and options: <https://help.eyeo.com/adblockplus/how-to-write-filters>
- Adblock Plus filter cheatsheet: <https://adblockplus.org/filter-cheatsheet>
- uBlock Origin static filter syntax documentation: <https://github.com/gorhill/uBlock/wiki/Static-filter-syntax>
- Firefox declarativeNetRequest support: <https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/declarativeNetRequest>
- Firefox webRequest API: <https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webRequest>
- EasyList and EasyPrivacy licensing: <https://easylist.to/>
- uBlock Origin uAssets licence (GPL-3.0): <https://github.com/gorhill/uBlock>
- AdGuard Filters licence (GPL-3.0): <https://github.com/AdguardTeam/FiltersRegistry>
- URLhaus data licence (CC0): <https://urlhaus.abuse.ch/>

## 2. Pipeline

```
bundled fixture / URL download / local file / custom rules text
        │
        ▼
SubscriptionManager (source metadata, validation, last-good content, counters)
        │
        ▼
parseFilterList (typed rules + ParseDiagnostic with listId, lineNumber, rawText)
        │
        ▼
normalizeParsedList (canonical keys, sorted arrays, dedupe, conflicts, specificity)
        │
        ▼
compileNetworkRules (FNV-1a stable IDs, DNR action/condition, local validation, quotas)
        │
        ├── bundled lists: build-time static rulesets in apps/extension/public/dnr/*.json
        │                  and generated metadata in packages/filtering/subscriptions/bundled-rulesets.generated.ts
        └── user URL/file lists and custom rules: runtime dynamic rules
        │
        ▼
DeploymentManager (preflight → compare → apply → verify → rollback/preserve)
        │
        ▼
Chrome declarativeNetRequest (static rulesets, dynamic rules, optional session rules)
```

Each parsed network or cosmetic rule keeps its `SourceLocation { listId, lineNumber, rawText }`. Duplicate rules keep all sources in the normalized rule. Rejected and omitted rules stay visible in diagnostics.

## 3. Supported filter syntax

### 3.1 Comments, headers and metadata

| Syntax | Behaviour |
| --- | --- |
| `[Adblock Plus 2.0]` or other `[Adblock ...]` header | Treated as header/comment line. |
| `! comment` | Comment line. |
| `! Title:`, `! Homepage:`, `! Licence:` / `! License:`, `! Version:`, `! Expires:`, `! Redirect:`, `! Last modified:` | Parsed into list metadata and retained in subscription records. |
| Blank lines | Ignored and counted. |
| `!#if`, `!#else`, `!#endif`, `!#include`, `!#exclude` | Not executed. Produces an `unsupported-directive` diagnostic. |

### 3.2 Network patterns

| Syntax | Supported | Notes |
| --- | --- | --- |
| Plain substring pattern, e.g. `/ads/banner.js` | Yes | Compiled to DNR `urlFilter`. |
| Domain anchor `\|\|`, e.g. `\|\|tracker.example.test^` | Yes | Compiled to DNR `urlFilter` with `||`. |
| Start anchor `\|` | Yes | Compiled to leading `\|`. |
| End anchor `\|` at end | Yes | Compiled to trailing `\|`. |
| Wildcard `*` | Yes | Compiled as `*` in `urlFilter`; `||*` is rejected because DNR does not accept it. |
| Separator `^` | Yes | Kept as `^` in `urlFilter`. |
| Entity wildcard host, e.g. `\|\|example.*^` | No | `unsupported-domain` diagnostic. |
| Non-ASCII pattern or whitespace in pattern | No | Diagnostic (`unsupported-syntax` / `invalid-syntax`). |
| Pattern longer than 2048 bytes | No | `too-long` diagnostic. |
| Regular expression `/.../` | Yes, restricted | See section 3.5. |

### 3.3 Options

| Option | Supported | Mapping / rule |
| --- | --- | --- |
| `script`, `image`, `stylesheet`, `font`, `media`, `object`, `xmlhttprequest`, `subdocument`, `ping`, `websocket`, `other` | Yes | `resourceTypes` (included types) or `excludedResourceTypes` (negated types). `subdocument` maps to DNR `sub_frame`. |
| Aliases `xhr`, `css`, `frame` | Yes | Map to `xmlhttprequest`, `stylesheet`, `subdocument`. |
| Negated types, e.g. `~script`, `~image` | Yes | Added to `excludedResourceTypes`; a type cannot be both included and excluded. |
| `third-party`, `3p` | Yes | `domainType: "thirdParty"`. |
| `first-party`, `1p`, `~third-party` | Yes | `domainType: "firstParty"`. |
| `domain=a.com\|~b.a.com`, `from=...` | Yes | Include domains become `initiatorDomains`; `~` entries become `excludedInitiatorDomains`. |
| `denyallow=a.com\|b.com` | Yes, positive domains only | Becomes `excludedRequestDomains`. Negated `denyallow` entries are rejected. |
| `match-case` | Yes | `isUrlFilterCaseSensitive: true`. |
| `important` | Blocking rules only | Priority base 100. Rejected on exception rules. |
| `document` | Exception rules only | Compiles to `allowAllRequests` with `resourceTypes: ["main_frame"]`. Rejected on blocking rules or with other type options. |
| `redirect=noopjs`, `noop.txt`, `noop.html`, `empty` | Yes, safe allowlist | Compiles to a local `redirect.extensionPath` under `/redirect/`. `empty` maps to `/redirect/noop.txt`. Remote redirects and priority suffixes are rejected. |
| `badfilter`, `csp=`, `header=`, `removeparam=`, `rewrite=`, `replace=`, `uritransform=`, `urlskip=`, `method=`, `to=`, `ipaddress=`, `permissions=`, `sitekey=`, `redirect-rule=`, `cookie=`, `condition=` | No | `unsupported-option` diagnostic. |
| `popup`, `popunder`, `webrtc`, `webbundle`, `inline-script`, `inline-font`, `all` | No | `unsupported-option` diagnostic. |
| `genericblock`, `generichide`, `elemhide`, `specifichide`, `cname`, `strict1p`, `strict3p` | No | `unsupported-option` diagnostic. |
| Unknown option, negated `document`, redirect on an exception | No | `unsupported-option` diagnostic with option name. |

Domains are normalized to lowercase hostnames. Invalid domains, entity/regular-expression domains and domains listed as both included and excluded produce diagnostics. Conflicting first-party/third-party options, duplicate empty option entries and conflicting resource types produce `invalid-syntax` diagnostics.

### 3.4 Exceptions

- `@@` before a network pattern makes it an exception rule.
- Normal exceptions compile to DNR `allow`.
- `$document` exceptions compile to DNR `allowAllRequests` for `main_frame`.
- Exception precedence and protection against broad allow rules are described in section 5.
- A broad catch-all exception such as `@@*` is accepted but flagged with a `broad-exception` warning and receives the lowest DNR priority.

### 3.5 Regular expressions

- A rule whose pattern starts with `/` and has a closing `/` before `$` or end of line is parsed as a regular expression.
- Local checks reject empty expressions, expressions over 2048 bytes, non-ASCII expressions, lookahead/lookbehind/named groups, backreferences and syntax errors.
- Valid expressions become DNR `regexFilter`.
- Before dynamic deployment, the deployment manager calls the browser's `chrome.declarativeNetRequest.isRegexSupported()` and refuses deployment if the browser reports the expression unsupported.
- Bundled static lists in this stage contain no regular-expression rules. Regex rules are tested in unit and integration tests.

### 3.6 Cosmetic selectors

| Syntax | Behaviour |
| --- | --- |
| `##selector` | Generic cosmetic rule, parsed and normalized. |
| `example.test##selector` | Domain-scoped cosmetic rule, parsed and normalized. |
| `example.test,~safe.example.test##selector` | Include/exclude domain cosmetic rule, parsed and normalized. |
| `example.test#@#selector` | Cosmetic exception rule, parsed and normalized. |
| `#?#`, `#$#`, `#@$#`, `#%#`, `#@%#` | Unsupported: extended CSS, snippets and scriptlets produce `unsupported-cosmetic` diagnostics. |
| Selectors with `+js(`, `:has-text(`, `:matches-`, `:upward(`, `:xpath(`, `:style(`, `:remove(`, `:others(`, `:watch-attr(`, `:min-text-length(`, `:-abp-` | Unsupported procedural/scriptlet cosmetic filter; diagnostic. |
| Inline style actions containing `{` or `}` | Unsupported; diagnostic. |
| Empty selector, invalid selector characters, entity wildcard cosmetic domains | Diagnostics (`invalid-selector`, `invalid-domain`, `unsupported-domain`). |

**Important:** Supported cosmetic rules are parsed, normalized, deduplicated, safety-checked and resolved per hostname by the Stage 3 cosmetic engine. They are applied to the page by the content-script DOM runtime, not by declarativeNetRequest. Unsupported cosmetic syntax produces diagnostics and is never executed. Generic rules must have an explicit ad-specific hook; broad selectors, selector lists, protected tags/ancestors and unsafe element matches (landmarks, media, controls, large regions) are rejected or skipped with diagnostics/counters. The full behavior and limits are in [cosmetic filtering report](../testing/cosmetic-filtering-report.md).

## 4. Normalization and matching

- Domain values are normalized with `normalizeHostname` from `@omnishield/core`. Domains and option lists are sorted.
- Resource-type lists use the fixed order of supported types and are deduplicated.
- The canonical network key includes action, pattern kind and anchors, pattern value, party, included/excluded types, included/excluded domains, denyallow domains, case sensitivity, important, redirect token and document flag. Reordering options or domain entries produces the same key.
- Duplicate network and cosmetic rules are merged. All source locations are kept. A `duplicate-rule` info diagnostic records the related rule.
- A block rule and an exception with the same pattern and conditions produce a `conflicting-rules` info diagnostic. The exception keeps precedence through its higher priority.
- A broad catch-all exception `@@*` produces a `broad-exception` warning.
- Canonical lists are sorted with code-point comparison for deterministic output across platforms.

## 5. Priority and specificity

Chrome DNR applies the matching rule with the highest `priority`. The compiler computes specificity from 0 to 15:

| Specificity contribution | Points |
| --- | --- |
| Regular-expression pattern | +3 |
| `\|\|` domain anchor | +3 |
| Path content (`/` in pattern) | +3 |
| Start or end anchor | +2 |
| Pattern value length at least 16 / at least 32 | +1 / +1 |
| Each included initiator domain, capped at 4 | +1 each |
| Each excluded initiator domain, capped at 2 | +1 each |
| Party condition set | +1 |
| Resource type condition set | +1 |
| `denyallow` condition set | +1 |

Priority table:

| Rule kind | Priority |
| --- | --- |
| `important` blocking rule | `100 + specificity` |
| Broad catch-all exception (`@@*`, no domains) | `5` |
| Normal exception | `10 + specificity + 2` |
| Normal block / redirect rule | `10 + specificity` |

Consequences, each covered by unit tests:

1. An exception with the same pattern and conditions outranks the matching block rule by 2.
2. A broad catch-all allow rule (`@@*`) has priority 5 and cannot override any specific block rule (minimum normal block priority is 10 plus specificity).
3. A path-specific block on a host can outrank a host-level allow exception because the path adds specificity.
4. An `important` block outranks normal exceptions, including an exception for the same path.
5. Higher priority wins; equal priorities are avoided by the specificity formula for the supported subset.

## 6. declarativeNetRequest compiler

### 6.1 Rule mapping

- Network block -> `{ type: "block" }`.
- Normal exception -> `{ type: "allow" }`.
- `$document` exception -> `{ type: "allowAllRequests" }` with `resourceTypes: ["main_frame"]`.
- Safe redirect -> `{ type: "redirect", redirect: { extensionPath: "/redirect/..." } }`.
- Conditions use `urlFilter` or `regexFilter`, `isUrlFilterCaseSensitive`, `resourceTypes` or `excludedResourceTypes`, `domainType`, `initiatorDomains`, `excludedInitiatorDomains`, `excludedRequestDomains`.
- Two type sets are never both emitted. Empty arrays are not emitted.
- Cosmetic rules are compiled into a separate cosmetic catalog (with provenance) and resolved by the DOM runtime; they are not emitted as DNR rules.
- Rejected rules and quota-omitted rules are counted separately from compiled rules.

### 6.2 Stable rule IDs

- Rule IDs use FNV-1a 32-bit over the canonical key, reduced into `1..2147483647`, with linear probing into a used-ID set.
- Rules are compiled in canonical-key sort order so IDs do not depend on input line order or list order.
- Tests check identical IDs across repeated compilations, uniqueness across 500+ compiled rules and collision probing with the exported helper.

### 6.3 Limits and partitioning

The compiler uses these local capacity limits, matching Chrome's documented limits:

| Limit | Value |
| --- | --- |
| Static rulesets declared | 100 maximum (6 bundled here) |
| Enabled static rulesets | 50 maximum |
| Guaranteed static rules | 30,000 |
| Dynamic rules | 30,000 |
| Unsafe dynamic rules (redirects) | 5,000 |
| Session rules | 5,000 |
| Regex rules | 1,000 |
| Regex size | 2048 bytes |
| Rules per generated partition (helper) | 5,000 default |

- Static ruleset JSON files are produced at build time by `bun run build:rules` from project-owned fixture lists. The build currently emits 6 static rulesets with 24 compiled rules, 0 rejected and 0 unsupported lines. The advertising ruleset includes two narrow YouTube network rules; the four generic advertising cosmetic rules and one domain-specific annoyance cosmetic rule are handled by the cosmetic engine after safety checks.
- Runtime-compiled user URL lists, imported files and custom rules use dynamic rules. Session rule support exists in the deployment manager and is tested, but the current engine does not create session rules.

## 7. Deployment lifecycle

`DeploymentManager.deploy()` runs these steps:

1. Read installed state: enabled static rulesets, dynamic rules, session rules.
2. Preflight:
   - validate DNR rules locally (IDs, priorities, filters, resource types, redirect paths, regex);
   - verify desired static rulesets exist in the bundled build manifest and match its rule arrays;
   - check static ruleset count, enabled static ruleset count, static rule capacity using `getAvailableStaticRuleCount()` plus currently enabled static rules, dynamic/session rule counts and unsafe redirect counts;
   - check combined regex count;
   - call `isRegexSupported()` for every dynamic and session regex rule.
3. If preflight fails, return `failed` and change nothing.
4. Compare desired state with installed state. Return `unchanged` when all layers match.
5. Apply dynamic rules with the atomic `updateDynamicRules` call, session rules with `updateSessionRules`, and static changes with `updateEnabledRulesets`. Replacement static rulesets are enabled before old rulesets are disabled, so a working ruleset is not deleted first.
6. Verify by re-reading the installed state and comparing it with the desired state using stable serialization.
7. On any apply or verify failure, restore the previous dynamic/session rules and enabled static rulesets. Rollback removes both the observed current IDs and desired rule IDs before restoring previous rules, so an inconsistent read during verification cannot leave the failed replacement behind. Return `rolled-back` when rollback succeeds and `failed` when it does not.
8. Persist the last deployment status, message and timestamp. Every `failed` or `rolled-back` result increments the installation failure counter and records a `RULE_INSTALLATION_FAILED` diagnostic.

Static ruleset manifest entries are enabled by default so baseline protection is active immediately after extension load. The worker still reconciles the desired state on wake-up; if the browser already installed the manifest rulesets, the result is truthfully reported as `unchanged`.

## 8. Subscriptions and ingestion

`SubscriptionManager` supports:

- Bundled lists: six project-owned fixtures, one for each category except custom.
- URL lists: `http://` or `https://` only, no embedded credentials, maximum URL length 2048.
- Local file import from the options page (text, maximum 2 MB).
- Enable/disable per list, remove for non-bundled lists, refresh for URL lists.
- Custom rules text entered by the user.
- Category switches for `advertising`, `tracking`, `analytics`, `malvertising`, `annoyances`, `social` and `custom`.

Stored metadata per list includes source type, source URL or file name, category, title, licence, homepage, version, update date, last attempt date, ETag/Last-Modified, enabled flag, status, last error and content hash.

Download and import safeguards:

| Check | Behaviour |
| --- | --- |
| Size | Rejected over 2 MB. |
| Lines | Rejected over 100,000 lines. |
| Binary / invalid text | Rejected if NUL, replacement characters or control characters are present. |
| HTML response | Rejected by `text/html` content type or HTML document markers in the header. |
| Empty content | Rejected for URL lists, file imports and custom rules unless custom rules are intentionally cleared to empty. |
| No supported rules | Rejected when parsing yields zero supported network or cosmetic rules. |
| Truncated update | Rejected when the previous list had at least 20 rule lines and the update drops more than 50% of rule lines. |
| HTTP error or timeout | Non-2xx status or 15-second timeout fails the update. |
| Failed update | Existing stored content is kept. The list is marked `update-failed` with the error message and the update failure counter increases. |
| Last-good preservation | A failed update never replaces the previous content, compiled rules or installed dynamic rules. |
| Network fetch options | `GET`, `Accept` header, `credentials: "omit"`, `cache: "no-store"`, `redirect: "follow"`, timeout via `AbortController`, optional `If-None-Match` and `If-Modified-Since`. |
| Conditional update | HTTP 304 keeps content and updates last-attempt metadata. |

Downloaded content is treated only as text data. OmniShield never evaluates or executes filter-list content. The extension parses it into typed rules.

### URL host permission

The manifest declares `optional_host_permissions` for `http://*/*` and `https://*/*`. The settings page requests permission for only the origin of the URL the user adds (`chrome.permissions.request({ origins: ["<scheme>://<host>/*"] })`) before sending the add request. No broad host permission is granted at install time.

### Storage keys

| Key | Content |
| --- | --- |
| `omnishield.filtering.state.v1` | Subscription metadata, order, category switches, custom rules text, counters. |
| `omnishield.filtering.content.v1.<listId>` | Downloaded or imported list text, fetch time, hash, ETag/Last-Modified. |
| `omnishield.filtering.engine.v1` | Last deployment status, message and timestamp. |

Bundled list text comes from generated build output. It is parsed by the same pipeline at runtime for statistics and diagnostics; static DNR rules come from the build-generated manifest.

## 9. Categories and threat separation

Each category has its own switch and controls its bundled static ruleset plus dynamic lists and custom rules assigned to that category:

| Category | Bundled ruleset | Notes |
| --- | --- | --- |
| `advertising` | `advertising` | 8 compiled rules (6 advertising list rules + 2 narrow YouTube network rules) plus generic advertising cosmetic rules |
| `tracking` | `tracking` | 5 compiled rules. Trackers are labelled tracking, not malware. |
| `analytics` | `analytics` | 3 compiled rules |
| `malvertising` | `malvertising` | 3 compiled rules. Kept separate from ordinary tracking. |
| `annoyances` | `annoyances` | 2 compiled network rules plus 1 domain-specific cosmetic rule handled by the page runtime |
| `social` | `social` | 3 compiled rules |
| `custom` | none (dynamic only) | User custom rules and lists assigned to custom category. |

A subscription only contributes rules when both the subscription itself and its category are enabled. A category switch disables its bundled static ruleset through DNR. Turning a category off does not delete subscription metadata or stored content.

## 10. Diagnostics and engine statistics

The engine keeps structured diagnostics in memory for the current pipeline run and exposes them through `FilterEngine.getDiagnostics()`:

- `parse`: `ParseDiagnostic[]` with code, severity, listId, lineNumber, rawText, reason and optional option.
- `normalize`: `NormalizeDiagnostic[]` for duplicate rules, conflicting rules and broad exceptions, including related source text.
- `compile`: `CompileDiagnostic[]` for rejected rules, quota omissions and `cosmetic-not-deployed`.
- `deployment`: `DeploymentDiagnostic[]` for validation, capacity, regex support, read/apply/verify failure and rollback failure.

Real statistics shown in the UI:

| Statistic | Source |
| --- | --- |
| Total rules loaded | Rule lines parsed plus rejected/unsupported lines across bundled lists, URL/file lists and custom rules. |
| Rules parsed | Parsed supported rules before deployment. |
| Rules compiled | Active static ruleset rules plus compiled dynamic rules for enabled lists and enabled categories. |
| Rules rejected | Parse/compile diagnostics per list. |
| Unsupported rules | Diagnostics with an `unsupported-*` code. |
| Duplicates removed | Normalization and cross-list compile dedupe counts. |
| Active rulesets | Installed enabled DNR static rulesets read from the browser API. |
| Static rule count | Compiled rules in currently enabled installed static rulesets. |
| Dynamic rule count | Installed dynamic rules read from the browser API. |
| Update failures | Persisted counter incremented on failed URL/file fetch, validation or update. |
| Installation failures | Persisted counter incremented on failed or rolled-back DNR deployment. |
| Last deployment status / message / time | Persisted snapshot written after each deployment attempt. |

Per-page network request counters (`networkBlocked`) remain zero and `implemented: false`; the UI states this. Cosmetic counts and DOM metrics come from the real page report, and the YouTube network counter comes from developer-mode DNR rule-match feedback where available. No activity numbers are invented.

## 11. Filter-list licensing

- All bundled fixture lists in `tests/fixtures/filter-lists/bundled/` are project-owned demonstration rules licensed CC0-1.0. They are not copies of EasyList, EasyPrivacy, uBlock Origin filters, AdGuard filters or any other third-party list.
- No third-party filter list or proprietary implementation code is bundled in this repository.
- Users can add their own lists from URLs or local files. The subscription record shows the list's declared licence metadata. Users and distributors must respect the licence of any list they add or redistribute. Common upstream licences include:
  - EasyList and EasyPrivacy: dual GPL-3.0-or-later / CC BY-SA 3.0.
  - uBlock Origin uAssets: GPL-3.0.
  - AdGuard Filters: GPL-3.0.
  - URLhaus data: CC0.
- These licences are recorded here for compliance awareness; OmniShield does not automatically grant rights to third-party lists.

## 12. Browser support and limitations

- **Chrome / Chromium Manifest V3:** implemented and tested with Playwright's Chrome for Testing build. Static rulesets, dynamic rules, safe redirect resources, category switching and real network blocking were exercised in the browser test.
- **Firefox:** not implemented or tested in this stage. Firefox supports `declarativeNetRequest` in Manifest V3 with its own permission and host-access rules, and also exposes `webRequest`/`webRequestBlocking`. A Firefox adapter and verification are future work. No Firefox compatibility claim is made.
- **Safari:** not implemented or tested.
- **Cosmetic selectors:** supported simple selectors are applied after compile-time and runtime safety checks. Scriptlets, snippets, procedural selectors, extended CSS and inline style actions are not executed.
- **Unsupported ABP/uBO features:** snippets, scriptlets, procedural selector actions, `csp`, `removeparam`, `header`, `replace`, `badfilter`, `redirect-rule`, remote redirect resources, entity domains, `$popup`, document blocking rules, negated document type and many other options are rejected with diagnostics rather than approximated.
- **Static list updates:** bundled static lists change only with an extension build. URL/file/custom lists update at runtime as dynamic rules.
- **Session rules:** supported by the deployment manager and covered by tests, but the current engine does not create session rules.
- **Per-page blocking counters:** not implemented. Dashboard/popup statistics are engine and deployment statistics from real data, not per-page request counts.
