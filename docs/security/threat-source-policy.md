# OmniShield Threat and Tracker Source Policy (Stage 5)

Date: 2026-12-16
Scope: tracker intelligence registry and malicious-domain threat feeds

## 1. Policy goals

1. Use reputable, maintained sources with clear licences.
2. Record source, licence, attribution, version and update time for active data.
3. Validate every update before changing active rules.
4. Reject malformed, empty, HTML, binary, oversized or mostly invalid data.
5. Keep the last known-good data when an update fails or is rejected.
6. Mark stale data as stale and keep protecting with the last known-good version.
7. Distinguish malicious infrastructure from ordinary ads and trackers.
8. Keep false-positive reports and browsing data local unless the user explicitly acts.
9. Never execute feed content. Parse text as data only.

## 2. Source registry

### 2.1 Malicious-domain feed

| Field | Value |
| --- | --- |
| Source ID | `urlhaus-filter-domains` |
| Title | URLhaus Malicious Domains Blocklist |
| Project | malware-filter `urlhaus-filter` (curated by curbengh), generated from abuse.ch URLhaus data |
| Homepage | https://gitlab.com/malware-filter/urlhaus-filter |
| Feed URL | https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt |
| Format | Plain text domain list. Lines starting with `#` or `!` are comments. `# Updated:` supplies the update time. |
| Licence | CC0-1.0 for the urlhaus-filter project data; URLhaus data is CC0. Licence link: https://creativecommons.org/publicdomain/zero/1.0/ |
| Attribution | URLhaus by abuse.ch, compiled by the malware-filter project (curbengh). This project is not endorsed by abuse.ch. |
| Refresh interval | 12 hours |
| Stale threshold | 24 hours |
| Download cap | 2,000,000 bytes |
| Entry caps | 20,000 domains, 40,000 lines, 40,000 raw entries |
| Bundled snapshot | Version `urlhaus-filter@2026-12-16T00:09:33Z`, update time `2026-12-16T00:09:33.000Z`, 15 domain-only entries |

Note: the sample contains only the first 15 valid domain-only entries from the live feed on 2026-12-16; IPv4 entries were skipped because the validator accepts hostnames only. The full feed had about 20,400 entries on that date. The small bundled snapshot is a starting point and does not claim to be the full feed.

### 2.2 Tracker intelligence registry

| Field | Value |
| --- | --- |
| Title | OmniShield curated tracker registry |
| Data licence | CC0-1.0 (project-owned selection and metadata) |
| Derived categories reviewed from | EasyPrivacy (https://easylist.to/), licence GPL-3.0-or-later OR CC-BY-SA-3.0-or-later; AdGuard Tracking Protection filter (https://github.com/AdguardTeam/AdguardFilters), licence GPL-3.0 |
| Review date | 2026-12-16 |
| Entry count | 45 domains: analytics 18, ad-attribution 8, tracking-pixel 6, tracking-redirect 6, cross-site-tracker 4, fingerprinting 3 |

The registry stores domain names, a kind, a human label and source metadata. It does not copy or execute third-party filter syntax. The categories were checked against the public documentation of the named projects. Each domain is a known tracking, measurement, attribution, redirect or fingerprinting endpoint.

### 2.3 Parameter list

The 37-name tracking parameter list and 43 protected functional parameter names are owned by OmniShield under CC0-1.0. The curated list contains well-known campaign, click identifier and email tracking keys. Functional, authentication, payment and search keys are excluded and explicitly guarded. See `packages/privacy/src/parameter-policy.ts`.

## 3. Validation rules

`parseThreatFeed` checks the following before accepting an update:

- Input is a non-empty string.
- UTF-8 byte length is at or below the source byte cap (2 MB).
- No binary control characters.
- No HTML document or `<script>` markup.
- Line count is at or below 40,000.
- Raw entry count is at or below 40,000.
- Each non-comment line must be a valid lowercase hostname with at least two labels, valid DNS label characters, a plausible alphabetic or punycode TLD, no scheme, no path, no port, no wildcard and no IPv4 address.
- Duplicate domains are removed after normalization to lowercase and no trailing dot.
- At least one valid domain is required.
- Malformed entries are rejected. A feed with more than `max(50, 25% of entries)` malformed entries is rejected.
- Valid domain count must not exceed 20,000.

On rejection, the manager records the attempt time and reason, marks the feed as rejected and keeps the last known-good domains, version and update time.

## 4. Update handling and recovery

- Bundled data is used when no stored state exists or when stored state fails sanitization.
- Stored state is sanitized on every read: domains must be valid, version and timestamp must be valid, reports and excluded domains must match limits, and invalid entries are dropped. An invalid feed record falls back to bundled data for that source.
- A valid update replaces only that source record and records version, update time, attempt time and clears the last error.
- A network failure, timeout, non-success HTTP status, rejected feed or invalid content records `update-failed` or `rejected`, keeps last known-good data active, and keeps `lastKnownGoodVersion` and `lastKnownGoodUpdatedAt`.
- A successful later update clears the error and returns the feed to `updated`.
- If the last known-good update is older than the stale threshold, the feed is marked `stale` and `stale: true`. Active rules keep using that data. The UI shows the stale warning.
- The update fetch is user-triggered from Settings or Dashboard. It uses `GET`, credentials omitted, no-store cache, redirect follow, a 15-second timeout and the 2 MB cap.
- There is no automatic background feed polling in Stage 5.
- False-positive reports are never transmitted. The manager stores domain, optional note (max 500 characters, control characters removed), timestamp, source if matched, and whether the user allowed the domain. Users can copy the domain and report it upstream themselves.
- Allowing a domain removes it from active threat rules by excluding it from the active domain list. It does not change the stored upstream snapshot. `RESET_SETTINGS` restores bundled data and clears local reports and exclusions.

## 5. Malicious infrastructure versus ordinary ads

- Ordinary ads and known malicious advertising infrastructure live in the existing static `advertising` and `malvertising` categories.
- Trackers live in the curated tracker registry under Tracking protection and the existing static `tracking` / `analytics` categories.
- Threat-feed malicious domains are a separate source with separate setting, separate rules, separate count (`MALICIOUS_REQUEST_BLOCKED`) and separate diagnostic reason.
- A blocked ad or tracker never marks a website as malware. Only a match against a validated malicious-domain feed entry produces a threat-feed match.
- Documentation and UI text do not claim that blocking an ad proves a website is malicious.

## 6. Curation and review process

For tracker registry changes:

1. Confirm the domain belongs to a tracking, measurement, attribution, redirect or fingerprinting service.
2. Prefer domains that are clearly third-party tracker infrastructure, not general-purpose first-party services.
3. Add the correct kind, label and source metadata.
4. Add or update a unit test if a new kind or pattern is introduced.
5. Run typecheck and privacy/security tests.
6. Review the tracker list at least quarterly or when a speech-protection issue is reported.

For threat feed changes:

1. Confirm source reputation, maintenance activity, licence and attribution requirements.
2. Confirm the feed format is a domain list or add a dedicated strict parser before enabling it.
3. Record the source in `THREAT_SOURCES` with caps, refresh interval and stale threshold.
4. Update unit tests for source metadata, malformed data and last-known-good recovery.
5. Never add a feed that requires sending browsing data or installing remote code.

## 7. Known limitations

- One malicious-domain source is enabled in Stage 5. Additional sources need registry entries, parser support if their format differs, and validation tests.
- The bundled snapshot is a small dated sample. It is not the full live feed.
- Live feed download in the real browser UI was not exercised against the live network in tests. Update, malformed input, HTTP failure, timeout path, stale data and recovery are covered with injected fetch tests. The source URL and wall-clock freshness should be checked before release.
- Domain-level blocking can produce false positives. The local report and allow-domain controls are the recovery path together with the site allowlist.
- Threat feed updates are user-triggered. Stale data is shown clearly and remains active.
