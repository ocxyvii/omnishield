# OmniShield User Guide

This guide covers the OmniShield 0.6.0 release candidate for Chrome, Edge and Chromium-based browsers.
OmniShield is made by OmniTrust Africa.
All settings, filter lists and diagnostics stay in your browser.
No account is needed.

## 1. Install and first-run setup

1. Build the extension with `bun run build:chrome`.
2. Open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select `dist/chrome` (or extract the Chrome ZIP and select that folder).
5. Open the OmniShield popup from the toolbar.

On first install, OmniShield opens the setup page.
Setup has three steps:

1. **Welcome**: what this build does and does not handle.
2. **Privacy and permissions**: why OmniShield asks for `storage`, `tabs`, `declarativeNetRequest`, optional filter-list host access and the page script.
3. **Starting settings**: choose whether global protection starts on.

Click **Finish setup** when you are done.
The popup shows **Finish setting up OmniShield** until setup is complete.
You can open setup again at any time in **Settings > General > First-run setup**.
You can also use **Restart first-run setup**.

## 2. Popup

The popup shows the live state of the current browser window.
It does not load the diagnostic history.

### Global protection

The **Global protection** switch turns protection on or off for every site.
The **Pause all protection** / **Resume all protection** button does the same action.
When global protection is off, per-site settings and filter lists are kept.

### Current website

The popup shows the current hostname and page title.
A status pill shows one of these states:

- **Protected**: protection applies to this site.
- **Paused on this site**: the site is on your allowlist.
- **Global protection off**: global protection is off.
- **Not available**: the page is not a regular website, such as a browser page or the Chrome Web Store.

For a supported site, use these quick actions:

- **Protection on this site**: turn protection on or off for this site.
- **Add to allowlist**: pause protection on this site.
- **Remove from allowlist**: restore protection on this site. Use this to recover from an accidental block.

### Blocking activity

The popup shows real counters with their scope:

- **Network requests blocked**: current tab and browser session, since the extension worker started.
- **Trackers blocked**: current tab and browser session, using tracking rules only.
- **Malvertising rule matches**: current tab, using malicious advertising infrastructure rules only.
- **Elements hidden**: current tab, from the page report.
- **YouTube network requests blocked**: current tab, when a YouTube page is active.

Each counter says **Unavailable** when the browser API does not provide the value.
The tracking status shows whether tracking protection is on, off or paused.
The threat-feed row shows the bundled snapshot status, domain count and local malicious-domain match count where browser feedback is available.

### YouTube protection

On YouTube pages, the popup shows YouTube protection status.
It shows the YouTube network count, hidden platform ad containers and unhandled advertising cases.
Click **Open YouTube diagnostics** to see the full YouTube panel on the dashboard.
In-stream video ads are not blocked and are reported as not handled.

### Engine summary and links

The **Filter engine** card shows compiled rules, active rulesets, rejected and unsupported rules, and cosmetic selectors.
It shows **Network engine active** when rule deployment is healthy.
Use **Open full dashboard** for all sections and diagnostics.
Use **Settings** for configuration.
Use **Diagnostics** to jump to the local diagnostic event log.

## 3. Dashboard

The dashboard has six sections.
Use the section bar at the top to jump to a section.

### Overview

- **Global protection**: current global switch.
- **Current website**: current site status, allowlist state and page script state. You can also pause or resume protection for the current site here.
- **Real blocking activity**: current-tab and session counters with scope and availability.
- **Enabled protection categories**: on or off state for each category.
- **Filtering engine**: network, cosmetic and YouTube status, rules installed, rules compiled, cosmetic selectors, rejected and unsupported rules, deployment status and browser capabilities.
- **Recent local diagnostic events**: the five newest events.
- **YouTube protection**: shown on YouTube pages or when a YouTube report exists.

### Protection

Controls these categories independently:

- **Ads**
- **Trackers**
- **Analytics**
- **Malicious advertising infrastructure**
- **Annoyances**
- **Social widgets**
- **Custom filters**

Each category uses its own rules.
Turning one category off does not turn off the other categories.

### Websites

- **Allowlisted sites**: add, search and remove sites. Protection is paused on these sites. Removing a site restores protection and lets you recover from an accidental block.
- **Per-site rules**: allowlist count, sites with cosmetic filtering off, temporary cosmetic exceptions, disabled cosmetic rules, and recent site exception events. Each exception has a control to remove it.
- **Cosmetic filtering on the current site**: per-site toggle, one-hour temporary exception, applied rules with their source list and hidden count, and controls to disable or re-enable a rule on the site.

### Filter lists

This section shows installed subscriptions with real data:

- Enabled or disabled state.
- Version, or **Not provided**.
- Last update and last attempt time.
- Source: bundled, URL or local file.
- Licence.
- Rule counts: compiled, loaded, parsed, rejected and unsupported.
- Update status and the last update error.
- Update failure total and unsupported rule total.

Use the search box and status filter to find lists.
Use **Enable** / **Disable** to change a list.
Use **Refresh** for a URL list.
Use **Remove** for a non-bundled list. OmniShield asks you to confirm before it removes the list.
**Refresh all URL lists** updates every URL list in order.
If a refresh fails, the last good list stays active.

You can add a list from an HTTP or HTTPS URL.
Chrome asks for host access for that server only.
You can also import a local text file up to 2 MB.
Invalid, empty, binary, HTML or truncated files are rejected.

**Custom filters** accepts one rule per line.
Use **Save custom rules** to save them.
Use **Clear custom rules** and then **Confirm clear custom rules** to remove them.
Unsupported lines are counted in diagnostics and are not installed.

### Diagnostics

The local diagnostics viewer shows stored events, newest first.
Up to 100 events are stored.
The list shows 20 events per page.
Use **Search diagnostics**, **Filter by level**, **Filter by event type** and **Filter by request category** to narrow the list.

Each blocked-request event shows the metadata that the browser exposes:

- Matched rule ID and ruleset ID.
- Request category.
- Source list.
- Site context.
- Blocking reason.
- Request type.
- Timestamp.

If the browser does not expose a value, the viewer shows **Unavailable**.
Recovery and error events appear in the same log. Use **Recovery and errors** to show them.
Use **Clear diagnostics** and then **Confirm clear diagnostics** to remove local events.

### Settings

This section shows a summary of current settings and links to each Settings page section.

## 4. Settings

### General

- **Global protection** switch.
- **First-run setup**: open onboarding or restart first-run setup.
- **Allowlist**: add, search and remove sites.

### Privacy

- **Record local diagnostic events**: turn local diagnostic recording on or off. Turning it off stops new events. Existing events stay until you clear them.
- **Clear diagnostic events**: asks for confirmation first.
- **Open diagnostics viewer**: opens the dashboard diagnostics section.

### Notifications

- **Show confirmation messages**: show a short local message in OmniShield pages after an action is saved.
- OmniShield does not send browser notifications, email or remote messages.

### Updates

Shows URL filter lists, their last update and last attempt time, update failures and errors.
Use **Refresh all URL lists** to update them.
Bundled lists update when the extension updates.
Use **Manage filter lists in Dashboard** to open the Filter lists section.

### Appearance

Choose **System**, **Dark** or **Light**.
**System** follows your browser appearance setting.

### Import/export

- **Export settings** downloads a local JSON file with your settings.
- **Import settings** reads a local OmniShield settings JSON file.
- Import asks you to confirm before it replaces your settings.
- Import replaces settings only. Filter lists, custom rules and diagnostics stay unchanged.
- Export and import work without a network connection.

The export format is:

```json
{
  "format": "omnishield-settings",
  "version": 1,
  "exportedAt": "2026-12-16T00:00:00.000Z",
  "settings": {
    "schemaVersion": 1,
    "protectionEnabled": true,
    "pausedSites": [],
    "cosmeticDisabledSites": [],
    "temporaryCosmeticExceptions": [],
    "disabledCosmeticRules": [],
    "theme": "system",
    "onboardingComplete": false,
    "notificationsEnabled": true,
    "diagnosticsEnabled": true
  }
}
```

Import accepts this wrapped file or a plain settings object.
Invalid JSON or invalid settings are rejected with an error message.

### Reset

**Reset all settings** asks for confirmation first.
Reset does these things:

- Turns global protection on.
- Clears the allowlist, cosmetic site exceptions and disabled cosmetic rules.
- Resets theme, confirmation messages and diagnostic recording to defaults.
- Marks onboarding as not complete.
- Resets filter categories to on.
- Clears custom rules.
- Removes imported and URL filter lists.
- Keeps bundled filter lists and keeps diagnostic events.

## 5. Where the numbers come from

OmniShield does not invent statistics.
Each number has a source:

| Displayed value | Source | Scope or limit |
| --- | --- | --- |
| Network requests blocked | `declarativeNetRequest.onRuleMatchedDebug` matches for blocking or redirect rules | Current tab or session, since the extension worker started. Unavailable if the browser does not expose feedback. |
| Trackers blocked | Same feedback, tracking category rules only | Separate from malvertising matches. |
| Malvertising rule matches | Same feedback, malicious advertising infrastructure rules only | Not a live threat-feed match count. |
| Elements hidden | Page report from the content script | Current tab. Unavailable when no page report exists. |
| YouTube network requests blocked | Same feedback, YouTube rule IDs only | Current tab. |
| YouTube hidden elements, errors and recoveries | YouTube page report from the content script | Current tab on YouTube. |
| Rules installed | `declarativeNetRequest` enabled static rulesets and dynamic rules | Static and dynamic counts are shown separately. |
| Rules compiled, parsed, rejected and unsupported | Filter parser and compiler | Per filter list and total. |
| Filter list update failures | Subscription manager counters and list status | Failed downloads or refreshes keep the last good list. |
| Threat-feed matches | Matches against the bundled URLhaus snapshot and user-triggered feed updates | Current tab and session where browser feedback is available. Unavailable when feedback is not exposed. |

Counters reset when the extension worker restarts.
The UI states this scope next to the counters.
The popup requests state without diagnostic events, so it stays light.
The diagnostic log is bounded to 100 events and the viewer pages through results.

## 6. Offline use

OmniShield works without a network connection.
Protection, settings, allowlist, theme, diagnostics, export, import and reset all work locally.
Only adding or refreshing a URL filter list needs a network connection.
If a URL list download fails, OmniShield shows an error and keeps the last good list.

## 7. Troubleshooting

### A site is broken or blocked by mistake

1. Open the popup on the site.
2. Click **Add to allowlist** to pause protection on that site.
3. Or open **Dashboard > Websites** and remove the site from the allowlist to restore protection.
4. For cosmetic issues only, turn off cosmetic filtering for the site or set a one-hour temporary exception.
5. To restore one hidden element, disable that rule on the site in **Dashboard > Websites**.

### Counters show Unavailable

The browser did not expose rule-match feedback.
This can happen outside unpacked or developer-mode builds.
OmniShield shows **Unavailable** instead of guessing a number.
Elements hidden can still come from the page report.

### A filter list update failed

Open **Settings > Updates** or **Dashboard > Filter lists** to read the last error.
The last good list stays active.
Check the URL and your network connection, then click **Refresh**.

### Import fails

Check that the file is valid JSON and contains OmniShield settings.
You can export a fresh file from **Settings > Import/export** and edit it.

## 8. Known limits

- In-stream YouTube video ads are not blocked and are reported as not handled.
- Creator sponsorship labels and sponsor segments are not removed.
- The threat feed is a bundled snapshot with user-triggered updates, not a real-time blocklist. Domains outside the snapshot are not blocked by threat-feed rules.
- Per-tab and session network counters need browser rule-match feedback. Production browsers may not expose it.
- Counters are kept in memory and reset when the extension worker restarts.
- This build targets Chromium only. Firefox and Safari are not supported.
- Full Adblock Plus or uBlock Origin syntax is not claimed. Unsupported rules are reported and not installed.
