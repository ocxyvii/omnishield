# OmniShield Product Requirements

Status: Draft for review
Date: 2026-12-15
Owner: OmniTrust Africa

## 1. Product summary

OmniShield is a privacy-first browser extension that blocks intrusive ads and known tracking infrastructure. Blocking runs locally in the browser. No account is required. Core blocking does not depend on a paid cloud service.

The product targets Chrome, Edge and Firefox first. Safari support is a later goal and must not be claimed until it is implemented and tested on Safari.

## 2. Goals

1. Block intrusive advertising network requests where the browser API permits it.
2. Remove supported advertising elements from pages with cosmetic filtering.
3. Reduce exposure to known tracking and malicious advertising infrastructure.
4. Provide a YouTube module that is isolated, measured and honestly reported.
5. Give users clear controls, per-site settings, exceptions and diagnostics.
6. Keep all browsing data local by default.
7. Share one core engine across browsers, with thin browser-specific adapters.
8. Keep a credible path to Safari without claiming current support.
9. Never fake blocking, statistics, test results or success messages.

## 3. Non-goals

- OmniShield does not promise removal of every advertisement on every website.
- OmniShield does not promise full YouTube ad blocking. YouTube delivers ads through the same paths as video content, and the platform changes frequently.
- OmniShield does not bypass paywalls, DRM or access controls.
- OmniShield does not sell, share or remotely upload browsing history.
- OmniShield does not download or execute arbitrary remote JavaScript.
- OmniShield does not require an account or subscription for core blocking.
- OmniShield does not disable site functionality just to hide an ad.

## 4. Users and use cases

### 4.1 Everyday user

Installs the extension, browses normally, sees fewer intrusive ads and trackers, and can turn protection off for a site in one step.

### 4.2 Privacy-conscious user

Reviews permissions, inspects what was blocked on a page, controls which filter lists are active, and verifies that data stays local.

### 4.3 Site owner or tester

Adds a per-site exception, reports a broken page with diagnostics, and confirms that an exception restores site behavior.

### 4.4 Developer or auditor

Runs the shared engine tests, checks browser-specific behavior in each target browser, and verifies rule-list licenses and provenance.

## 5. Functional requirements

### 5.1 Network blocking

- FR-NET-01: The extension must block matching network requests through the strongest browser API available for the target browser.
- FR-NET-02: The extension must use declarative rules where required by the browser platform and must not claim capabilities the platform does not provide.
- FR-NET-03: Blocking must use real filter rules. The extension must not simulate blocking or display fabricated counters.
- FR-NET-04: The extension must not silently reject unsupported filter syntax. It must record and surface unsupported rules in diagnostics.
- FR-NET-05: Rule updates must be validated, versioned and traceable. Rule updates must not deliver executable code.
- FR-NET-06: The extension must respect per-site exceptions in every blocking path.

### 5.2 Cosmetic filtering

- FR-COS-01: The extension must support documented cosmetic filter syntax for element hiding.
- FR-COS-02: The extension must support generic and site-specific cosmetic rules with clear scope.
- FR-COS-03: The extension must let users disable cosmetic filtering per site when hiding breaks the page.
- FR-COS-04: The extension must not inject scripts that alter site behavior beyond the documented scope of the feature.

### 5.3 Tracking and malicious infrastructure protection

- FR-TRK-01: The extension must support rule lists that cover tracking and malicious advertising domains.
- FR-TRK-02: Each bundled or suggested list must have a recorded source, license and update method.
- FR-TRK-03: The extension must follow the license terms of any list it uses. Proprietary or incompatible lists must not be copied into the repository.

### 5.4 YouTube compatibility module

- FR-YT-01: The YouTube module must be separate from the general engine, with its own tests and feature flag.
- FR-YT-02: The module must be disabled or rolled back independently if it breaks YouTube.
- FR-YT-03: The UI must describe what the module does and does not block.
- FR-YT-04: The module must not claim full YouTube ad blocking without repeatable evidence.
- FR-YT-05: The module must not break playback, login, comments, history or other core site functions.

### 5.5 Controls and settings

- FR-CTL-01: Users must be able to pause protection globally and for a single site.
- FR-CTL-02: Per-site settings must persist locally and be visible on the page and in the popup.
- FR-CTL-03: Users must be able to view active filter lists and enable or disable supported lists.
- FR-CTL-04: Users must be able to reset settings to a known default state.
- FR-CTL-05: Settings must remain usable when offline.

### 5.6 Diagnostics and transparency

- FR-DIA-01: The extension must show real counters derived from actual observed events, with a clear time window.
- FR-DIA-02: Diagnostics must show which rules matched, which rules were skipped and why.
- FR-DIA-03: Diagnostics must never report placebo or estimated numbers as actual counts.
- FR-DIA-04: The extension must provide a local export of diagnostics that the user triggers explicitly.
- FR-DIA-05: Errors in rule parsing or engine startup must be visible to the user or developer.

### 5.7 Privacy

- FR-PRV-01: Browsing history must stay on the device.
- FR-PRV-02: The extension must not transmit page URLs, browsing history or telemetry to OmniTrust or third parties without explicit user action.
- FR-PRV-03: The extension must request the minimum host permissions needed for its features.
- FR-PRV-04: The privacy policy and UI must state exactly what data is stored locally and for how long.
- FR-PRV-05: No account is needed.

## 6. Non-functional requirements

- NFR-01: Shared core logic must be written in TypeScript with strict type checking.
- NFR-02: Browser-specific code must stay in adapter modules. Core logic must not depend on one browser's global objects.
- NFR-03: The build must be reproducible from a lockfile.
- NFR-04: Core engine unit tests must run without a browser. Browser integration tests must run in real browser targets before compatibility is claimed.
- NFR-05: The extension must handle startup and service-worker restart safely without losing user settings.
- NFR-06: The UI must remain responsive with large filter lists.
- NFR-07: Code and filter-list licenses must be compatible and documented.
- NFR-08: Unsupported filter syntax must produce visible diagnostics, not silent drops.
- NFR-09: No remotely downloaded JavaScript may run in the extension or in target pages.
- NFR-10: Documentation and UI must not claim support for a browser until that browser has been tested.

## 7. Browser scope

| Browser | Target | Status | Notes |
| --- | --- | --- | --- |
| Chrome | Primary | Not started | Manifest V3 adapter. |
| Edge | Primary | Not started | Chromium adapter, separate verification. |
| Firefox | Primary | Not started | Separate manifest and API differences must be verified. |
| Safari | Later | Not started | Needs a separate conversion path and App Store review. Not supported today. |

## 8. Permissions policy

- Request host permissions only where required for the selected feature.
- Prefer optional permissions for broad host access when a feature can work without it.
- Document each permission and the reason for it in user-facing text.
- Do not request permissions for analytics, accounts or cloud sync.

## 9. Acceptance criteria for version 0.1

Version 0.1 is not a full product. It is a tested foundation. It is acceptable only when:

1. The repository has a reproducible build and test command.
2. The shared filter parser handles a documented syntax subset and reports unsupported lines.
3. The Chromium adapter applies real declarative network rules and cosmetic rules in a real Chrome or Edge profile.
4. A real test page shows real blocked-request counts that match browser evidence.
5. Per-site pause and global pause work and persist.
6. Firefox behavior is either tested and reported, or clearly marked not tested.
7. The YouTube module is either absent or marked experimental with explicit limitations.
8. No claims are made beyond tested behavior.

## 10. Open decisions

- Which filter syntax subset is required for 0.1.
- Which filter lists are used and how their licenses are handled.
- The exact storage format for settings and diagnostics.
- The test-page strategy and browser automation tool for each target.
- Whether Firefox uses Manifest V3 with its supported blocking APIs or a different manifest strategy.
