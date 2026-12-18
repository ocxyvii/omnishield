# OmniShield Cosmetic Filtering Report

Status: Stage 3 cosmetic page engine implemented and browser-tested
Date: 2026-12-16

See also [filter syntax support](../architecture/filter-syntax-support.md), [filter engine test report](filter-engine-test-report.md) and [YouTube protection design](../architecture/youtube-protection-design.md).

## 1. What was implemented

Stage 3 adds a page-level cosmetic engine. Network rules remain in declarativeNetRequest; page hiding is handled separately in the content script and reported separately.

### Rule catalog and resolution

- `packages/filtering/cosmetic/` compiles parsed cosmetic rules into a catalog:
  - generic rules (`##selector`), domain-scoped rules (`example.test##selector`) and include/exclude rules (`example.test,~safe.example.test##selector`);
  - cosmetic exceptions (`example.test#@#selector`);
  - user custom cosmetic rules;
  - YouTube-specific selectors injected as a domain-specific `advertising` source list named `youtube-protection` (see the YouTube design document).
- `FilterEngine.analyze` builds the cosmetic catalog from enabled lists and enabled categories. Provenance stays attached to every compiled rule: list ID, list title, line number and raw rule text.
- `resolveCosmeticPageConfig` resolves only the rules for the current hostname, applies exclusion domains, lets exceptions win and applies user controls:
  - global protection off;
  - site allowlist (`pausedSites`);
  - per-site cosmetic disable (`cosmeticDisabledSites`);
  - temporary cosmetic exception with an expiry timestamp (`temporaryCosmeticExceptions`);
  - per-site disabled rule keys (`disabledCosmeticRules`).
- Disabled or unsafe cosmetic rules are reported with diagnostics; they are not silently treated as applied.

### Selector safety

Safety is enforced twice: when compiling and when matching elements in the page.

Compile-time checks:

- Only simple CSS selectors are accepted. Selector lists with commas, procedural/extended pseudo selectors, scriptlets and inline styles are not supported and produce diagnostics.
- Broad or ambiguous selectors are rejected: bare tags, universal selectors, substring/partial attribute selectors, selectors without an ad-specific hook when generic, and selectors aimed at protected content.
- Generic rules must contain an explicit ad-specific class, ID, attribute or tag hook (for example `ad-slot`, `ad-banner`, `data-ad-slot`, `sponsored-block`). Generic words alone such as `.promo-card` are not accepted as a generic hiding rule.
- Protected tags and ancestors are rejected (for example `html`, `body`, `main`, `nav`, `form`, `video` and related landmarks).
- Domain-specific rules may use site-specific hooks, but the same broad/protected-content checks still apply.

Runtime element checks (`packages/filtering/dom-runtime/guards.ts`):

- Protected page landmarks and roles are skipped: navigation, search, banners, forms, main/article content, interactive controls, inputs and media.
- Media and player elements are protected (`video`, `audio`, player containers and control bars).
- Protected tokens such as `site-nav`, `search`, `account`, `video-player` and similar control/navigation tokens are skipped even when a custom selector matches them.
- Very large regions are skipped.
- Skipped matches are counted separately (`skippedCount`, `skippedUnsafe`) and never hidden.

### DOM runtime

`packages/filtering/dom-runtime/runtime.ts` provides `CosmeticDomRuntime`:

- Applies the resolved configuration for the current page.
- Hides elements with inline `display: none !important`, records the original inline style, sets `data-omni-cosmetic-hidden="true"` and `data-omni-hidden-rule`.
- Tracks hidden elements in a map and does not repeat hiding work for the same element/rule.
- Observes DOM mutations with `MutationObserver`, batches added-node and relevant attribute mutations with debounce, a max-wait and a flush time/node budget.
- Handles dynamic insertion, lazy content, SPA route changes and nested frames. On navigation the runtime resets page state and asks the background for fresh hostname config.
- Restores original styles when a rule is disabled, a config revision arrives, the site is paused, a temporary exception is active or the runtime is destroyed.
- Sends a page report with applied rules, provenance, hidden/skip counts and measured DOM work.

### Content script and controls

- The content script runs on `http://*/*` and `https://*/*` with `allFrames: true` and `runAt: document_idle`.
- Only the top frame sends cosmetic and YouTube page reports; frames still apply their own hostname config.
- New background requests: `SET_COSMETIC_SITE_PAUSED`, `SET_TEMPORARY_COSMETIC_EXCEPTION`, `CLEAR_TEMPORARY_COSMETIC_EXCEPTION`, `SET_COSMETIC_RULE_DISABLED`.
- UI:
  - `CosmeticSitePanel` shows page report, application state, temporary exception, per-site cosmetic toggle and per-rule disable/re-enable.
  - Applied-rule diagnostics list selector, category, provenance and hidden/skip counts.
  - Measured DOM work is shown on the dashboard.
- The YouTube page selectors are injected only on YouTube hosts; the runtime still applies the same safety checks to them.

## 2. Test fixtures and tests

Controlled fixtures are in `tests/fixtures/pages/cosmetic/`:

| Fixture | Purpose |
| --- | --- |
| `static.html` | Supported ad containers, protected/legit content, hidden-overlay targets and decoy classes. |
| `dynamic.html` | Late and lazy content inserted after initial scan. |
| `spa.html` | Client-side route replacement with `pushState`/`popstate`. |
| `frame-host.html` / `frame.html` | Nested same-origin frame with host and frame ads. |

Automated tests:

- `tests/unit/cosmetic.test.ts` (7 tests): selector safety, compiler/provenance, deterministic catalog order, hostname resolution, exceptions, pause/temporary exception, disabled rules.
- `tests/browser/cosmetic/cosmetic.spec.ts` (2 tests, real unpacked Chrome extension):
  1. static hiding, legitimate content preservation, unsafe-rule rejection, guarded navigation selector, per-rule disable/re-enable, temporary exception, per-site cosmetic toggle;
  2. dynamic insertion/lazy content, SPA route change, nested frame handling and measured metrics.

## 3. Observed browser results

Command: `bun run test:browser -- tests/browser/cosmetic/cosmetic.spec.ts` then full `bun run test:browser` (run on 2026-12-16).

- Cosmetic spec: **2 passed**.
- Full browser suite: **5 passed** (`extension.spec.ts` 2, `network-blocking.spec.ts` 1, `cosmetic.spec.ts` 2), 29.1 seconds.
- Page errors collected by the cosmetic tests: none.
- Extension page errors: none.

Observed behavior in the controlled tests:

- Baseline page: 4 bundled ad elements hidden (`.ad-slot`, `.ad-banner`, `[data-ad-slot]`, `.sponsored-block`), 6 hidden after custom rules, while navigation, search form/input, account button, article, copy, promotion mention, content block and video player stayed visible.
- Custom rules: the 4 unsafe selectors (`##div`, `##.content`, `##nav`, `##[class*="ad"]`) were rejected (`cosmeticRulesRejected >= 4`). The guarded `.site-nav` rule matched the page but was skipped by runtime guards (`skippedCount >= 1`) and the navigation remained visible.
- Disabling `.custom-sponsored-box` restored only that element; re-enabling hid it again; static ads stayed hidden.
- Temporary exception restored all hidden ads and reported `pauseReason: temporary-exception`; clearing it hid them again.
- Per-site cosmetic toggle restored all ads and reported `cosmetic-site-paused`; turning it back on hid them again.
- Dynamic page: late ad, lazy sponsored block and lazy banner hidden; lazy legitimate content and dynamic navigation stayed visible.
- SPA page: route A ad hidden, route B ad hidden after navigation; old route record removed; route B legit article visible.
- Nested frame: host ad hidden and frame ad hidden; frame article visible.

### Measured DOM work (one observed run)

| Metric | Static page | Dynamic page | SPA route change |
| --- | ---: | ---: | ---: |
| Initial scan | 1.20 ms | 1.90 ms | 0.20 ms |
| Initial elements scanned | 30 | 13 | 13 |
| Mutation batches | 0 | 1 | 0 (route reset scan) |
| Mutation records | 0 | 3 | 1 |
| Added nodes processed | 0 | 3 | 0 |
| Selector checks | 11 | 12 | 8 |
| Hidden elements | 6 | 3 | 1 |
| Restored elements | 4 | 0 | 1 |
| Last flush | 0.00 ms | 0.70 ms | 0.00 ms |
| Skipped unsafe | 1 | 0 | 0 |
| Observer active | true | true | true |

These numbers are from one run on the test machine; they show that work is batched and small on the controlled pages, not a performance guarantee for arbitrary sites.

## 4. Limits and non-claims

- No scriptlet, snippet, procedural/extended CSS or inline style cosmetic syntax is executed.
- No selector is evaluated against arbitrary page content or text; text-based and `:has-text` rules are unsupported.
- Generic rules are deliberately conservative. A selector that hides an ad on one site but uses a non-ad hook must be added as a domain-specific rule, and can still be skipped by element guards.
- The runtime does not attempt to defeat anti-adblock or re-render the same ad element aggressively; it applies ordinary supported selectors and reports what it did.
- Metrics cover cosmetic runtime work only. They do not measure network, style recalculation or whole-page performance.
- The toolbar popup bubble was not opened; the popup page was driven as an extension page, as in earlier stages.
- Only Chromium was tested. No Firefox or Safari claim is made.
