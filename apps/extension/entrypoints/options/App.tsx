import { useState } from 'react';
import type { ThemePreference } from '@omnishield/shared';
import { AllowlistManager } from '../../components/AllowlistManager';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { NoticeBanner } from '../../components/NoticeBanner';
import { PageShell } from '../../components/PageShell';
import { PrivacyProtectionPanel } from '../../components/PrivacyProtectionPanel';
import { SettingsTransferPanel } from '../../components/SettingsTransferPanel';
import { ThreatIntelligencePanel } from '../../components/ThreatIntelligencePanel';
import { Toggle } from '../../components/Toggle';
import { UpdatesPanel } from '../../components/UpdatesPanel';
import { useExtensionState } from '../../components/useExtensionState';
import { useTheme } from '../../components/useTheme';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

const SETTINGS_SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'updates', label: 'Updates' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'import-export', label: 'Import/export' },
  { id: 'reset', label: 'Reset' },
];

export default function App() {
  const { data, loading, busy, error, notice, refresh, send, openPage, requestHostPermission, clearNotice } =
    useExtensionState();
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearDiagnostics, setConfirmClearDiagnostics] = useState(false);
  useTheme(data?.settings.theme ?? 'system');

  async function handleReset(): Promise<void> {
    const ok = await send({ type: 'RESET_SETTINGS' });
    if (ok) {
      setConfirmReset(false);
    }
  }

  async function handleClearDiagnostics(): Promise<void> {
    const ok = await send({ type: 'CLEAR_DIAGNOSTICS' });
    if (ok) {
      setConfirmClearDiagnostics(false);
    }
  }

  async function handleRestartSetup(): Promise<void> {
    const ok = await send({ type: 'SET_ONBOARDING_COMPLETE', complete: false });
    if (ok) {
      await openPage('onboarding.html');
    }
  }

  async function handleAdd(hostname: string): Promise<boolean> {
    return send({ type: 'ADD_ALLOWLIST_ENTRY', hostname });
  }

  async function handleRemove(hostname: string): Promise<boolean> {
    return send({ type: 'REMOVE_ALLOWLIST_ENTRY', hostname });
  }

  return (
    <PageShell
      active="settings"
      title="Settings"
      subtitle="Control protection, privacy, notifications, updates, appearance, import/export and reset. All settings and filter data stay on this device."
    >
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
      {notice ? <NoticeBanner message={notice} onDismiss={clearNotice} /> : null}

      {loading && !data ? (
        <p role="status" className="text-sm text-[color:var(--os-text-muted)]">
          Loading settings...
        </p>
      ) : null}

      {data ? (
        <>
          <nav aria-label="Settings sections" className="os-card flex flex-wrap gap-1 p-2">
            {SETTINGS_SECTIONS.map((section) => (
              <a key={section.id} href={`#${section.id}`} className="os-nav-link">
                {section.label}
              </a>
            ))}
          </nav>

          <section id="general" className="os-card scroll-mt-6 p-5" aria-labelledby="settings-general-heading">
            <h2 id="settings-general-heading" className="os-section-title">
              General
            </h2>
            <div className="mt-4">
              <Toggle
                id="settings-global-protection"
                label="Global protection"
                description={
                  data.settings.protectionEnabled
                    ? 'Protection decisions and network filtering are enabled for sites that are not on your allowlist.'
                    : 'Protection is paused for every site. Per-site settings are kept.'
                }
                checked={data.settings.protectionEnabled}
                busy={busy}
                onChange={(next) => {
                  void send({ type: 'SET_GLOBAL_PROTECTION', enabled: next });
                }}
              />
            </div>
            <div className="mt-4 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
              <h3 className="text-sm font-semibold text-[color:var(--os-text)]">First-run setup</h3>
              <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                Review the onboarding steps and permissions at any time, or restart the first-run
                setup prompt.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => void openPage('onboarding.html')}>
                  Open onboarding
                </Button>
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => void handleRestartSetup()}>
                  Restart first-run setup
                </Button>
              </div>
            </div>
            <div className="mt-5">
              <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Allowlist</h3>
              <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                Protection is paused on these sites. The same list controls the per-site toggle in
                the popup. Remove a site to recover protection after an accidental block.
              </p>
              <div className="mt-4">
                <AllowlistManager
                  sites={data.settings.pausedSites}
                  busy={busy}
                  onAdd={handleAdd}
                  onRemove={handleRemove}
                />
              </div>
            </div>
            <p className="mt-4 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3 text-xs leading-5 text-[color:var(--os-text-muted)]">
              {data.engineStatus.summary}
            </p>
          </section>

          <section id="privacy" className="os-card scroll-mt-6 p-5" aria-labelledby="settings-privacy-heading">
            <h2 id="settings-privacy-heading" className="os-section-title">
              Privacy
            </h2>
            <div className="mt-4">
              <Toggle
                id="settings-diagnostics-enabled"
                label="Record local diagnostic events"
                description="Save short local events for blocked requests, errors and recovery actions. Events stay in this browser and are capped at 100 entries. No event leaves this device."
                checked={data.settings.diagnosticsEnabled}
                busy={busy}
                onChange={(next) => {
                  void send({ type: 'SET_DIAGNOSTICS_ENABLED', enabled: next });
                }}
              />
            </div>
            <p className="mt-3 text-xs leading-5 text-[color:var(--os-text-muted)]">
              Turning recording off stops new events. Existing events stay until you clear them.
              Currently {data.events.length} local events are stored.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmClearDiagnostics ? (
                <>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleClearDiagnostics()}
                  >
                    Confirm clear diagnostics
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmClearDiagnostics(false)}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || data.events.length === 0}
                  onClick={() => setConfirmClearDiagnostics(true)}
                >
                  Clear diagnostic events
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void openPage('dashboard.html#diagnostics')}
              >
                Open diagnostics viewer
              </Button>
            </div>
            <div className="mt-6 border-t border-[color:var(--os-border)] pt-5">
              <h3 className="text-base font-semibold text-[color:var(--os-text)]">
                Privacy engine and tracker defence
              </h3>
              <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                Independent controls for advertising, tracking, malicious domains, safe
                tracking-parameter removal, annoyance filters and per-site exceptions. Every
                control maps to deployed rules or measured protection behaviour.
              </p>
              <div className="mt-4">
                <PrivacyProtectionPanel data={data} busy={busy} send={send} />
              </div>
              <div className="mt-4">
                <ThreatIntelligencePanel
                  data={data}
                  busy={busy}
                  send={send}
                  requestHostPermission={requestHostPermission}
                />
              </div>
            </div>
          </section>

          <section
            id="notifications"
            className="os-card scroll-mt-6 p-5"
            aria-labelledby="settings-notifications-heading"
          >
            <h2 id="settings-notifications-heading" className="os-section-title">
              Notifications
            </h2>
            <div className="mt-4">
              <Toggle
                id="settings-notifications-enabled"
                label="Show confirmation messages"
                description="Show a short message in OmniShield pages after an action is saved. OmniShield does not send browser notifications, email or remote messages."
                checked={data.settings.notificationsEnabled}
                busy={busy}
                onChange={(next) => {
                  void send({ type: 'SET_NOTIFICATIONS_ENABLED', enabled: next });
                }}
              />
            </div>
          </section>

          <section id="updates" className="os-card scroll-mt-6 p-5" aria-labelledby="settings-updates-heading">
            <h2 id="settings-updates-heading" className="os-section-title">
              Updates
            </h2>
            <div className="mt-3">
              <UpdatesPanel data={data} busy={busy} send={send} openPage={openPage} />
            </div>
          </section>

          <section id="appearance" className="os-card scroll-mt-6 p-5" aria-labelledby="settings-appearance-heading">
            <h2 id="settings-appearance-heading" className="os-section-title">
              Appearance
            </h2>
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold text-[color:var(--os-text)]">Theme</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {THEME_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className="os-segment"
                    aria-pressed={data.settings.theme === option.value}
                    disabled={busy}
                    onClick={() => {
                      void send({ type: 'SET_THEME', theme: option.value });
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
                System follows your browser appearance setting.
              </p>
            </fieldset>
          </section>

          <section
            id="import-export"
            className="os-card scroll-mt-6 p-5"
            aria-labelledby="settings-transfer-heading"
          >
            <h2 id="settings-transfer-heading" className="os-section-title">
              Import/export
            </h2>
            <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
              Export and import your user settings as a local JSON file. This works without a
              network connection.
            </p>
            <div className="mt-4">
              <SettingsTransferPanel data={data} busy={busy} send={send} />
            </div>
          </section>

          <section id="reset" className="os-card scroll-mt-6 p-5" aria-labelledby="settings-reset-heading">
            <h2 id="settings-reset-heading" className="os-section-title">
              Reset
            </h2>
            <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
              This turns protection back on, clears your allowlist and cosmetic site exceptions,
              resets the theme, notification and diagnostic recording settings, marks onboarding as
              not finished, resets filter categories, clears custom rules and removes imported
              filter lists. Diagnostic events are kept.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmReset ? (
                <>
                  <Button variant="danger" disabled={busy} onClick={() => void handleReset()}>
                    Confirm reset
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => setConfirmReset(false)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button variant="danger" disabled={busy} onClick={() => setConfirmReset(true)}>
                  Reset all settings
                </Button>
              )}
            </div>
          </section>
        </>
      ) : null}
    </PageShell>
  );
}
