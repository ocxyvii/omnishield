# OmniShield Engineering Risks

Status: Initial assessment
Date: 2026-12-15

## 1. Risk rating

- Likelihood: Low, Medium, High
- Impact: Low, Medium, High
- Priority follows the product principles: user safety and privacy first, then truthful functionality, then coverage.

## 2. Browser platform risks

### R-01 Manifest V3 network blocking limits
- Likelihood: High. Impact: High.
- Chrome and Edge use declarative network rules. The extension cannot inspect every request at runtime in the same way as older blocking APIs. Rule limits and rule types constrain filter coverage.
- Mitigation: Design the engine around rule compilation for declarative rules from the start. Measure rule counts against browser limits. Report unsupported filters. Do not claim full list compatibility.

### R-02 Firefox API differences
- Likelihood: High. Impact: High.
- Firefox has its own manifest and extension API behavior. A Chromium build will not be Firefox-compatible by default.
- Mitigation: Add a Firefox adapter and manifest in its own stage. Test in a real Firefox profile. Do not claim Firefox support before that test passes.

### R-03 Safari conversion path
- Likelihood: Medium. Impact: Medium.
- Safari uses a different extension model and distribution path. Some blocking features need conversion into Safari content blocker formats.
- Mitigation: Keep the core independent of browser APIs. Treat Safari as a separate adapter stage. Do not claim Safari support in the meantime.

### R-04 Service worker lifecycle in Chromium
- Likelihood: High. Impact: Medium.
- Manifest V3 service workers can stop and restart. In-memory state is lost.
- Mitigation: Store settings and counters in extension storage. Keep handlers stateless or rebuild state from storage. Test restart behavior.

### R-05 Permission scope and store review
- Likelihood: Medium. Impact: High.
- Broad host permissions can cause user distrust or store rejection.
- Mitigation: Request minimal permissions, use optional permissions where possible, and document every permission.

## 3. Filtering engine risks

### R-06 Filter syntax mismatch and silent failures
- Likelihood: High. Impact: High.
- Real filter lists include syntax the engine may not support. Silent rejection produces false confidence.
- Mitigation: Parser must classify each line and record unsupported syntax. Diagnostics must expose counts and examples. Tests must cover unsupported input.

### R-07 Filter list licensing
- Likelihood: Medium. Impact: High.
- Filter lists and existing blockers have different licenses. Copying list content or code without compliance creates legal risk.
- Mitigation: Record source, license and update process for each list. Do not copy code from proprietary or incompatible projects. Add license checks to review.

### R-08 Cosmetic filter breakage
- Likelihood: High. Impact: Medium.
- Hiding rules can break site layout or remove needed content.
- Mitigation: Scope rules carefully, allow per-site cosmetic toggle, provide a quick report path, and test on representative sites.

### R-09 Performance with large rule sets
- Likelihood: Medium. Impact: Medium.
- Large lists can slow startup, matching or page injection.
- Mitigation: Compile rules ahead of time, set measurable budgets, benchmark with representative lists, and avoid per-request work in content scripts.

### R-10 Rule update integrity
- Likelihood: Medium. Impact: High.
- Remote rule updates can introduce bad or malicious rules, or arbitrary code if designed poorly.
- Mitigation: Updates carry data only, never executable code. Validate schema, size, source and signature or hash. Keep a previous known-good version. Require explicit user control.

## 4. YouTube risks

### R-11 YouTube delivery changes
- Likelihood: High. Impact: High.
- YouTube frequently changes how it serves ads and video. Any workaround can stop working without notice.
- Mitigation: Isolate the module, keep a feature flag, test with real playback, and describe limits in the UI. Never claim full blocking.

### R-12 YouTube breakage and unintended side effects
- Likelihood: High. Impact: High.
- Aggressive script changes can break playback, login or other functions, and may violate site terms or trigger anti-adblock responses.
- Mitigation: Limit the module to safe, reviewable techniques. Prefer network and cosmetic rules. Add automated and manual regression checks for playback and navigation. Disable the module when it fails.

### R-13 User trust through overclaiming
- Likelihood: Medium. Impact: High.
- Marketing or UI that says YouTube ads are fully blocked would be false.
- Mitigation: Use measured wording, show what was blocked in a stated time window, and document known gaps.

## 5. Privacy and security risks

### R-14 Accidental data collection
- Likelihood: Medium. Impact: High.
- Diagnostics or error reporting can leak URLs or history.
- Mitigation: Keep data local. Make any export user-initiated. Review network calls in tests. Do not add analytics.

### R-15 Remote code injection
- Likelihood: Low if designed well. Impact: High.
- Downloading remote scripts or using unsafe evaluation would create a serious vulnerability.
- Mitigation: Prohibit remote code. Use strict content security policy. Review build output.

### R-16 Content script page interaction
- Likelihood: Medium. Impact: Medium.
- Page scripts can observe or interfere with extension elements.
- Mitigation: Minimize page access, use isolated worlds, avoid exposing privileged APIs to pages, and validate messages.

### R-17 Fake or misleading statistics
- Likelihood: Medium. Impact: High.
- Placeholder counters or unverified estimates violate the product principles.
- Mitigation: Count only observed engine events. Store timestamps. Label all figures with scope and time window. Test counters against real evidence.

## 6. Process and testing risks

### R-18 Unverified compatibility claims
- Likelihood: Medium. Impact: High.
- Code that compiles is not proof of browser behavior.
- Mitigation: Define a verification gate for each browser. Record what was tested, in which browser version, and what was not tested.

### R-19 Environment assumptions
- Likelihood: High. Impact: Low to Medium.
- Node.js and npm are not installed in the current shell. Bun is available through Freebuff. CI environments may differ.
- Mitigation: Pin the package manager and runtime versions. Document setup. Use CI to verify a clean environment.

### R-20 Repository baseline mismatch
- Likelihood: High (already observed). Impact: Medium.
- The workspace is not a Git repository and the GitHub remote is empty. Work can be lost if the baseline is not fixed.
- Mitigation: Initialize Git, add the correct remote, create a root `.gitignore` that excludes `.freebuff/`, commit the assessment, and push only when the owner requests it.

### R-21 Core coupling to one browser
- Likelihood: Medium. Impact: High.
- Putting browser APIs into shared code makes later Firefox and Safari work expensive.
- Mitigation: Define adapter interfaces early. Test core with fake adapters. Keep browser globals in adapter packages only.

## 7. Top risks to watch in the next stage

1. R-01 Manifest V3 rule limits and filter coverage.
2. R-06 Unsupported filter syntax.
3. R-04 Service worker state loss.
4. R-20 Repository baseline mismatch.
5. R-18 Claims that outrun real-browser tests.

## 8. Risk review rule

Every release note must state:

- What was tested.
- Which browsers and versions were used.
- What was not tested.
- Known failures and limits, especially for YouTube.
