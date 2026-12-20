# OmniShield Uninstallation and Reset Guide

Version 0.6.0 · Publisher: OmniTrust Africa · A product of OmniTrust Africa · Date: 2026-12-20

## 1. Remove the extension

- **Chrome / Chromium / Brave:** open `chrome://extensions` (or `brave://extensions`), find OmniShield, click **Remove**, and confirm.
- **Microsoft Edge:** open `edge://extensions`, find OmniShield, click **Remove**, and confirm.
- **Firefox temporary add-on:** open `about:debugging#/runtime/this-firefox`, find OmniShield, click **Remove**. Temporary add-ons are also removed when Firefox closes.
- **Firefox signed add-on (when available):** open `about:addons`, find OmniShield, click the menu and choose **Remove**.

## 2. Remove local data without uninstalling

- Dashboard → Settings → **Reset** restores default settings and filter configuration after confirmation.
- Dashboard → Diagnostics → **Clear** deletes local diagnostic events.
- Filter lists can be removed individually in Dashboard → Filter lists.
- Allowlisted or paused sites can be removed in Settings → General or Dashboard → Websites.

## 3. What uninstalling removes

Uninstalling removes OmniShield's local extension storage managed by the browser, including settings, allowlist, diagnostics, filter lists, update history and threat snapshots. Exported settings files that you saved yourself remain on your device until you delete them.

## 4. Before you remove it

- If you use custom URL filter lists, export your settings first if you want a record (Dashboard → Settings → Import/export).
- Removing the extension restores pages and requests it changed. Reload open tabs to see the change immediately.
