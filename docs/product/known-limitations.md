# OmniShield 0.6.0 Known Limitations

Date: 2026-12-20 · Publisher: OmniTrust Africa

OmniShield 0.6.0 is a release candidate for controlled beta. These limits are known and disclosed. Do not present them as solved.

## Filtering and product scope

- Not a full uBlock Origin or Adblock Plus replacement. Unsupported or unsafe filter syntax is reported in diagnostics and not installed.
- Bundled filter lists are project-owned CC0 demonstration rules with 24 compiled static network rules across six categories. They do not block the whole web.
- Only 37 curated tracking parameters are removed from main-frame GET URLs. Path-sensitive exceptions are a documented design trade-off.
- The tracker registry is curated; trackers on unlisted domains are not blocked until a later release.
- The bundled URLhaus threat-intelligence snapshot contains 15 domains and is not a real-time blocklist. Feed updates are user-triggered.
- Cosmetic filtering on non-YouTube sites depends on user-supplied lists; this build does not ship generic website cosmetic rules.

## YouTube

- Only two observed ad-request paths and platform ad/promotional containers are handled.
- In-stream video ads, creator-sponsored content and product placements are not blocked or removed; they are classified and reported.
- YouTube can change its page structure or request paths at any time.
- Picture-in-picture in a headed browser is unverified.
- Live YouTube testing is date- and network-dependent. Stage 12 recorded one passing live expanded run and later reruns that hit live-page/search and playback-start variability. A clean post-change pass of the whole expanded programme is not recorded.

## Browsers

- Chrome/Chromium 148.0.7778.96 and Brave 150.1.92.144 passed full compatibility tests. Installed branded Google Chrome 150 rejects command-line side-loading; use developer mode or a store install.
- Official Firefox 162.0.1 and official Microsoft Edge 150.0.4078.105 passed compatibility smoke tests (Stage 11 and the Stage 15 re-run on 0.6.0).
- Stage 12 real-world website and live YouTube suites ran in Chromium only. They were not run in Firefox or Edge.
- Firefox rule-match debug counters show "Unavailable".
- Firefox is tested as an unsigned temporary add-on with geckodriver. Signed AMO install, add-on updates and full restart persistence are not automated.
- Opera and Vivaldi builds are manifest-validated only; runtime is unverified.
- Safari is not built. A separate Safari Web Extension port is required.

## Performance and resources

- Local measurements show one extra browser process and about 120 MB additional process-tree RSS, higher page script/main-thread work, and about 7.8–9.0 KB local storage. No speedup is claimed.
- No long-duration soak, leak test or startup benchmark is valid. The Stage 13 startup comparison was inconclusive.

## Privacy and security

- Local extension storage is not encrypted by OmniShield. Device and browser-profile access controls protect it.
- `declarativeNetRequestFeedback` counters depend on browser debug feedback; production browsers may not expose it.
- Internal review is not an independent audit. No external security audit, penetration test, certification or bug bounty exists.
- Store review and approval have not occurred.

## Store and distribution

- Store status is **Prepared — not submitted**. No store listing URL or approval exists.
- AMO will likely require a source submission because the build is bundled/minified.
- HTTP links are allowed only for loopback test servers. Remote list downloads require HTTPS.
