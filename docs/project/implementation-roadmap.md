# OmniShield Implementation Roadmap

Status: Proposed
Date: 2026-12-15

The repository currently has no application code. This roadmap starts after the assessment. Each stage has a gate. A stage is not complete until its gate is met with executed checks.

## Stage 0: Repository baseline (partly complete)

Goal: Put the repository into a known, reproducible state.

Tasks:
- Confirm the correct remote and branch.
- Create `README.md` with product status and honest capability statements.
- Create root `.gitignore` that excludes `.freebuff/`, build output, dependencies and local test artifacts.
- Initialize Git if needed, commit the assessment, and push only on owner request.

Gate:
- `git status` shows a clean tree after commit.
- Remote contains the assessment files.
- No `.freebuff/` files are tracked.

## Stage 1: Foundation and shared core skeleton (next stage)

Goal: Create a minimal, buildable TypeScript workspace with a shared core and no browser-specific logic.

Tasks:
- Choose and add package tooling (Bun workspaces are the default candidate because Bun is installed).
- Add strict TypeScript configuration.
- Define package boundaries: `core`, `adapters/chromium`, `adapters/firefox` (empty or interface-only), `ui`, `shared`.
- Define engine interfaces: filter parser, rule compiler, request matcher, cosmetic rule registry, settings store, diagnostics event model.
- Add test runner and a few real unit tests for types and interfaces. Use tests only for behavior that exists.
- Add a diagnostic for unsupported syntax.

Gate:
- One install command and one test command run from a clean tree.
- Type checking passes.
- Unit tests pass for implemented behavior only.
- No claim of ad blocking exists yet.

## Stage 2: Filter engine core

Goal: Parse a documented subset of network and cosmetic filters and compile them into browser-neutral rules.

Tasks:
- Implement line parsing with categories: network, cosmetic, exception, comment, unsupported.
- Implement domain matching, resource type matching and third-party matching for the supported subset.
- Implement cosmetic selector parsing with scope.
- Record unsupported lines with reason codes.
- Build a conformance test suite using synthetic, license-clean fixtures.
- Document supported syntax and known gaps.

Gate:
- Unit tests cover each supported syntax class and error path.
- Unsupported syntax produces diagnostics, not silent drops.
- No real browser is required for these tests.

## Stage 3: Chromium adapter (Chrome and Edge)

Goal: Apply real rules in Chrome and Edge and count real observed blocking events.

Tasks:
- Create Manifest V3 manifest with minimal permissions.
- Compile network rules to declarative network rules and handle browser rule limits with explicit reporting.
- Add cosmetic rule injection with per-site controls.
- Add local settings storage and service-worker restart safety.
- Add popup with real counters, global pause and per-site pause.
- Add a local test page and manual verification steps.
- Verify in real Chrome and real Edge profiles separately.

Gate:
- Real test page evidence shows blocked requests match the browser's recorded matches.
- Pause and exceptions work after browser and service-worker restart.
- Unsupported rules are visible in diagnostics.
- Chrome and Edge are reported separately, with versions.

## Stage 4: Firefox adapter

Goal: Support Firefox with its own adapter and manifest.

Tasks:
- Add Firefox manifest and adapter boundaries.
- Verify API differences against the current Firefox version.
- Run the same core tests and a Firefox-specific integration check.
- Record verified behavior and gaps.

Gate:
- A real Firefox profile passes the defined test page checks.
- Any feature not supported in Firefox is documented, not hidden.

## Stage 5: Controls, exceptions and diagnostics UI

Goal: Make protection transparent and controllable.

Tasks:
- Per-site settings and exceptions across all blocking paths.
- Diagnostics view with rule matches, skipped rules and unsupported syntax counts.
- User-initiated local export.
- Clear offline behavior.
- Accessible and simple UI text.

Gate:
- Settings persist across restarts.
- Diagnostics match engine events.
- No fake or placeholder counters exist.

## Stage 6: Filter-list operations and updates

Goal: Use real filter lists with license compliance and safe updates.

Tasks:
- Select lists with compatible licenses and record provenance.
- Add license notices.
- Build validation for list updates: schema, size, source and integrity.
- Keep a previous known-good list and provide rollback.
- Never deliver executable code through updates.

Gate:
- License review is documented.
- Update validation tests pass.
- Rollback is verified.

## Stage 7: YouTube compatibility module

Goal: Provide a limited, isolated module with honest reporting.

Tasks:
- Define the module's scope and limits before coding.
- Keep the module behind a flag and independent of the core engine.
- Prefer safe network and cosmetic rules over page script changes.
- Build regression checks for playback, navigation and login.
- Test against the current YouTube interface and record results.

Gate:
- Module can be disabled without affecting core blocking.
- Tests show what works and what does not.
- UI text and documentation do not claim full YouTube ad blocking.

## Stage 8: Safari evaluation and adapter

Goal: Assess and, if feasible, implement Safari support.

Tasks:
- Evaluate Safari extension format and content blocker conversion limits.
- Map engine features to Safari capabilities.
- Build an adapter only after the evaluation is accepted.
- Test in Safari and document distribution constraints.

Gate:
- Safari is claimed only after a tested build exists.
- Gaps are listed in the product documentation.

## Stage 9: Release hardening

Goal: Prepare a release without overclaiming.

Tasks:
- Reproducible builds from a lockfile.
- Permission review and privacy policy.
- Security review of message passing, content scripts and rule updates.
- Store packaging for each verified browser.
- Release notes listing tested browsers, versions, known limits and unverified areas.

Gate:
- All checks pass from a clean environment.
- Release notes match observed test evidence.

## Immediate next stage

Stage 1: Foundation and shared core skeleton.

Reason: There is no code, no build and no Git baseline. The first implementation work must create a reproducible TypeScript workspace and browser-neutral engine interfaces before any blocking feature is written. This keeps the shared core independent from browser APIs and prevents later rework for Firefox and Safari.

Prerequisite for Stage 1: complete Stage 0 baseline actions so the assessment is tracked in Git.
