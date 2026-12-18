import { useRef, useState } from 'react';
import {
  isSettingsSnapshot,
  type ClientRequest,
  type DashboardState,
  type SettingsSnapshot,
} from '@omnishield/shared';
import { Button } from './Button';

interface SettingsTransferPanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
}

export function SettingsTransferPanel({ data, busy, send }: SettingsTransferPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<SettingsSnapshot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleExport(): void {
    setError(null);
    setMessage(null);
    const payload = {
      format: 'omnishield-settings',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: data.settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `omnishield-settings-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setMessage('Settings exported as a local JSON file.');
  }

  async function handleFile(file: File | undefined): Promise<void> {
    setError(null);
    setMessage(null);
    setPendingImport(null);
    if (!file) {
      return;
    }
    if (file.size > 1_000_000) {
      setError('The selected settings file is larger than 1 MB.');
      return;
    }
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const candidate =
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        'settings' in parsed
          ? (parsed as { settings: unknown }).settings
          : parsed;
      if (!isSettingsSnapshot(candidate)) {
        setError('The file does not contain valid OmniShield settings.');
        return;
      }
      setPendingImport(candidate);
    } catch {
      setError('The selected file is not valid JSON.');
    }
  }

  async function handleConfirmImport(): Promise<void> {
    if (!pendingImport) {
      return;
    }
    setError(null);
    setMessage(null);
    const ok = await send({ type: 'IMPORT_SETTINGS', settings: pendingImport });
    if (ok) {
      setPendingImport(null);
      setMessage('Settings imported. Filter lists, custom rules and diagnostics were kept.');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } else {
      setError('The settings could not be imported. Check the file and try again.');
    }
  }

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="os-pill os-pill-warn">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="os-notice">
          {message}
        </p>
      ) : null}

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Export settings</h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Download a local JSON file with protection, allowlist, cosmetic site settings, theme,
          onboarding, notification and diagnostic recording settings. Filter lists and diagnostics
          are not included.
        </p>
        <Button variant="secondary" size="sm" className="mt-3" disabled={busy} onClick={handleExport}>
          Export settings
        </Button>
      </div>

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Import settings</h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Choose an OmniShield settings JSON file. Import replaces your current settings. Filter
          lists, custom rules and diagnostics stay unchanged.
        </p>
        <label htmlFor="settings-import-file" className="mt-3 block text-xs text-[color:var(--os-text-muted)]">
          Choose settings file
        </label>
        <input
          ref={fileInputRef}
          id="settings-import-file"
          type="file"
          accept="application/json,.json"
          disabled={busy}
          className="mt-1 block w-full text-xs text-[color:var(--os-text-muted)]"
          onChange={(event) => {
            const file = event.target.files?.[0];
            void handleFile(file);
          }}
        />
        {pendingImport ? (
          <div className="mt-3 rounded-xl border border-[color:var(--os-border)] p-3">
            <p className="text-xs font-semibold text-[color:var(--os-text)]">
              Replace current settings with this file?
            </p>
            <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
              Protection {pendingImport.protectionEnabled ? 'on' : 'off'} · Allowlist{' '}
              {pendingImport.pausedSites.length} sites · Theme {pendingImport.theme} · Onboarding{' '}
              {pendingImport.onboardingComplete ? 'complete' : 'not complete'} · Confirmations{' '}
              {pendingImport.notificationsEnabled ? 'on' : 'off'} · Diagnostics{' '}
              {pendingImport.diagnosticsEnabled ? 'on' : 'off'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => void handleConfirmImport()}
              >
                Confirm import
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setPendingImport(null);
                  if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                  }
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
