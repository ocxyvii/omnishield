# OmniShield Support Process

Date: 2026-12-20 · Publisher: OmniTrust Africa · Version 0.6.0

## 1. Channels

| Topic | Contact | Response target |
| --- | --- | --- |
| Installation, filter lists, false positives, general questions | support@omnitrust.africa | Best effort within 5 business days |
| Security vulnerabilities | security@omnitrust.africa (see `docs/security/reporting.md`) | Acknowledge best effort within 3 business days |
| Privacy questions or local-data deletion help | privacy@omnitrust.africa | Best effort within 5 business days |
| Bugs and feature requests | GitHub repository issues: https://github.com/ocxyvii/omnishield/issues | Best effort; no service-level agreement |

Owner action: confirm these mailboxes exist and are monitored before store submission.

## 2. What to include in a support request

- OmniShield version (0.6.0), browser and version, operating system.
- The website or page type affected, and the exact steps.
- Relevant local diagnostic entries (message, code, rule metadata). Do not send passwords, private browsing data or full sensitive URLs.
- Whether pausing the site, disabling a category or resetting settings changed the result.

## 3. Triage

1. Classify as install problem, filtering false positive, missed block, update problem, UI problem, privacy question or security report.
2. Reproduce with a controlled fixture or local test server where possible.
3. For false positives, add a narrow site exception or list correction candidate; do not pause protection globally as a permanent fix.
4. For security reports, follow `docs/security/reporting.md` and keep details private until a fix is released.
5. Record reproducible defects for the next version and note them in release notes when fixed.

## 4. Supported versions

Version 0.6.0 is the current release candidate. Version 0.5.0 packages are archived and superseded. Users on older versions should update to 0.6.0.

## 5. No paid support or bug bounty

No paid support plan, bug bounty or payment program is offered. Good-faith security reports are acknowledged and handled on a best-effort basis.
