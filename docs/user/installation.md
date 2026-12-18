# OmniShield Installation Guide

Version 0.5.0 · OmniTrust Africa · Date: 2026-12-17

OmniShield is not yet approved or published in any browser store. The store status is **prepared**. Until a store listing is live, install a validated package from `releases/` or load a tested build unpacked.

## 1. Build and verify from source

Requirements: Bun 1.4.2 (or newer 1.4.x), and a Chromium/Firefox browser for loading.

From the repository root:

```bash
bun install --frozen-lockfile
bun run lint
bun run typecheck
bun run test
bun run build:release
bun run validate:builds
bun run release:package
```

`bun run build:release` builds Chrome, Edge and Firefox into:

```text
dist/chrome/
dist/edge/
dist/firefox/
```

`bun run release:package` writes validated packages to `releases/`:

```text
releases/omnishield-0.5.0-chrome.zip
releases/omnishield-0.5.0-edge.zip
releases/omnishield-0.5.0-firefox.zip
releases/omnishield-0.5.0-firefox.xpi
releases/SHA256SUMS.txt
releases/release-manifest.json
releases/RELEASE_NOTES.md
```

## 2. Install in Chrome (unpacked)

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked**.
4. Select the exact folder `dist/chrome` (it contains `manifest.json` at its root). Do not select the repository root or `dist`.
5. The onboarding page opens. Pin OmniShield from the toolbar extensions menu if needed.
6. After rebuilding, click the reload icon on `chrome://extensions`.

Branded Google Chrome may reject command-line side-loading; use developer mode or a Chromium test build. The browser test uses Chrome for Testing / Playwright Chromium 148.0.7778.96.

## 3. Install in Microsoft Edge (unpacked)

1. Open `edge://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select `dist/edge`.
4. After rebuilding, reload the extension.

Edge runtime support is not yet verified on a real Edge browser in this repository; treat it as unverified until tested. The Edge ZIP is manifest-validated and uses the same Chromium code path as Chrome/Brave.

## 4. Install in Firefox (temporary / unsigned)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on**.
3. Select `dist/firefox/manifest.json`.
4. Firefox asks you to grant site access for content scripts; open the extension permissions/site access controls and allow access on sites where cosmetic filtering should run.
5. A temporary add-on is removed when Firefox closes. Store signing through Firefox Add-ons (AMO) is required for normal installation; it has not been submitted or approved.

The Firefox build targets Firefox 140 or newer (`strict_min_version: 140.0`) and add-on ID `omnishield@omnitrust.africa`.

## 5. Verify the ZIP packages

Compare hashes with `releases/SHA256SUMS.txt`:

```bash
shasum -a 256 releases/omnishield-0.5.0-chrome.zip
shasum -a 256 releases/omnishield-0.5.0-edge.zip
shasum -a 256 releases/omnishield-0.5.0-firefox.zip
```

Each ZIP contains `manifest.json` at the archive root. Extract it into an empty folder and load that folder unpacked for a manual check.

## 6. First run and filter updates

- The onboarding page explains protection and permissions. Complete it to dismiss the popup prompt.
- Bundled project-owned filter lists deploy immediately and keep blocking if an update source is offline.
- In **Updates** (options or dashboard), **Check for updates now** runs a manual check. Scheduled checks run when due while online; failed downloads retry with backoff and keep the previous list content and rules.
- URL filter lists are optional. Only add lists you trust: downloads go over HTTPS, are parsed as data and cannot execute JavaScript.
- To test the update service without waiting: add a local HTTPS test server URL, or use the included unit tests (`tests/unit/filter-updates.test.ts`).

## 7. Permissions explained

| Permission | Why OmniShield needs it |
| --- | --- |
| `storage` | Save settings, allowlist, diagnostics, filter lists and update history locally. |
| `tabs` | Show the current site in the popup and update the toolbar badge. |
| `alarms` | Run the periodic filter-update check. |
| `declarativeNetRequest` | Apply and verify network blocking/redirect rules. |
| `declarativeNetRequestFeedback` | Show real local blocked-request counters where the browser supports debug feedback. |
| Host permissions on `http://*/*`, `https://*/*` | Needed for declarativeNetRequest redirect transforms (safe tracking-parameter removal) and blocking scope. |
| Optional host permissions | Request only the list server origin when adding a URL list. |
| Content script on http/https pages | Apply safety-guarded cosmetic hiding and read-only YouTube diagnostics. |
| Web accessible `redirect/*` | Local no-op redirect targets. |

OmniShield does not request cookies, history, bookmarks, downloads, identity, webRequest or scripting, and does not execute remote code.

## 8. Uninstall or reset

- Reset settings and filter lists in the extension's Settings page.
- Uninstall from `chrome://extensions`, `edge://extensions` or `about:addons` (or remove the temporary add-on in `about:debugging`).
- Uninstalling removes local extension storage managed by the browser.

## 9. Troubleshooting

- **Extension does not load:** confirm you selected a directory containing `manifest.json`, not its parent, and that the build passed `bun run validate:builds`.
- **Firefox counters show Unavailable:** Firefox does not expose rule-match debug feedback. This is expected.
- **Filter check fails:** the previous last-known-good list and rules stay active. Check your connection, that the list URL uses HTTPS (or loopback HTTP) and that the server returns filter-list text rather than HTML. The history panel shows which step failed.
- **Some ads remain:** OmniShield is not a full uBlock Origin replacement. In-stream YouTube ads and creator sponsorships are not blocked. Unsupported filter syntax is reported in diagnostics.
- **Need help:** support@omnitrust.africa · Security: security@omnitrust.africa · Privacy: privacy@omnitrust.africa
