# Security Reporting

Status: active for OmniShield 0.5.0
Date: 2026-12-17

## Contact

Report suspected security vulnerabilities to **security@omnitrust.africa**.

Please do not open a public issue for an unpatched vulnerability. Encrypt sensitive details if you can, and send only the minimum information needed in the first email.

## What to include

- Extension version (shown in the extension pages or manifest) and browser/version.
- Operating system.
- A clear description of the issue and the affected component (filter list parsing, URL retrieval, message handling, permissions, privacy, update service and so on).
- Reproduction steps or a minimal proof of concept that does not harm others or expose real user data.
- Impact assessment, and whether you plan to disclose publicly.

## Scope

In scope:

- The OmniShield extension builds and source code in this repository.
- Filter-list and threat-feed download/validation/deployment code.
- Message validation, sender checks and permission handling.
- Privacy behavior and claims in the extension UI, website and store listing.
- Release scripts and CI configuration in this repository.

Out of scope:

- Vulnerabilities in browsers, operating systems or third-party websites.
- Issues that require an already compromised device, browser profile or malicious extension with equivalent privileges.
- Missing security headers on unrelated third-party sites linked from the website.
- Reports based only on automated scanner output without a demonstrated impact.

## Current security posture

- No independent external security audit or penetration test has been performed. Internal review findings are in [security-audit.md](security-audit.md) and [remediation-report.md](remediation-report.md).
- No bug bounty or payment program is offered. Good-faith reports are acknowledged and handled on a best-effort basis.
- Supported version: 0.5.x. Older builds may not receive security fixes.
- High and Critical findings block release under the release gates in `docs/release/release-process.md` until fixed and verified.

## Handling process

1. Acknowledge receipt within 3 business days on a best-effort basis.
2. Triage severity and request details if needed.
3. Develop and test a fix, then release a patched version and advisory where appropriate.
4. Credit reporters who request it unless they prefer to stay anonymous.

Do not test against other users, do not access data you do not own, and do not run denial-of-service attacks. Stop testing if you encounter user data and report it.
