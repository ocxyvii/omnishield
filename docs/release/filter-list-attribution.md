# OmniShield Filter-List Attribution

Date: 2026-12-20 · Publisher: OmniTrust Africa · Version 0.6.0

## 1. Bundled filter lists

The six bundled lists are project-owned OmniShield demonstration lists distributed under **CC0-1.0**. They are not copies of EasyList, AdGuard or other third-party blocklists.

| List ID | Title | Category | Version | Licence | Homepage |
| --- | --- | --- | --- | --- | --- |
| `omnishield-advertising` | OmniShield Demo Advertising List | advertising | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/advertising |
| `omnishield-tracking` | OmniShield Demo Tracking List | tracking | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/tracking |
| `omnishield-analytics` | OmniShield Demo Analytics List | analytics | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/analytics |
| `omnishield-malvertising` | OmniShield Demo Malvertising List | malvertising | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/malvertising |
| `omnishield-annoyances` | OmniShield Demo Annoyances List | annoyances | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/annoyances |
| `omnishield-social` | OmniShield Demo Social List | social | 2026.12.1 | CC0-1.0 | https://omnishield.example/filters/social |

Notes:

- The `omnishield.example` homepages are documentation placeholders, not live list servers. Bundled lists are local and are not fetched or updated from a server.
- Source: `apps/extension/public/filters/`, compiled by `scripts/build-filter-rules.ts`.
- The lists compile to 24 static declarativeNetRequest rules in `apps/extension/public/dnr/*.json`.
- Syntax-compatibility references cited in code and docs (for example EasyList and AdGuard filter syntax documentation) are references only; no third-party list rules are redistributed.

## 2. Threat-intelligence feed

- Bundled snapshot source: URLhaus filter project by malware-filter.
- Source URL: https://gitlab.com/malware-filter/urlhaus-filter
- Feed URL: https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt
- The bundled snapshot contains 15 domains and is shipped with the extension. Updates happen only when the user requests them in the dashboard.
- The extension requires HTTPS, rejects credentials, caps downloads at 2 MB and parses downloaded content as data only. See `docs/security/threat-source-policy.md`.

## 3. User-added lists

Users may add their own filter-list URLs or import local files. OmniShield does not redistribute or claim ownership of user-added lists. Users are responsible for the licence and trustworthiness of lists they add. Downloaded lists are data only and cannot execute JavaScript.
