import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { PageShell } from '../../components/PageShell';
import { Toggle } from '../../components/Toggle';
import { useExtensionState } from '../../components/useExtensionState';
import { useTheme } from '../../components/useTheme';

const STEP_TITLES = ['Welcome', 'Privacy and permissions', 'Starting settings'] as const;

export default function App() {
  const { data, loading, busy, error, refresh, send, openPage } = useExtensionState();
  const [step, setStep] = useState(0);
  const [completed, setCompleted] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useTheme(data?.settings.theme ?? 'system');

  useEffect(() => {
    headingRef.current?.focus();
  }, [step, completed]);

  async function handleFinish(): Promise<void> {
    const ok = await send({ type: 'COMPLETE_ONBOARDING' });
    if (ok) {
      setCompleted(true);
    }
  }

  return (
    <PageShell
      active="onboarding"
      title="Set up OmniShield"
      subtitle="Three short steps to review what this build does, how your data stays local, and how network protection starts."
    >
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}

      {loading && !data ? (
        <p role="status" className="text-sm text-[color:var(--os-text-muted)]">
          Loading setup...
        </p>
      ) : null}

      {data && completed ? (
        <section className="os-card p-6" aria-labelledby="onboarding-done-heading">
          <span className="os-pill os-pill-protected">Setup complete</span>
          <h2
            id="onboarding-done-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-4 text-xl font-semibold text-[color:var(--os-text)]"
          >
            You are set
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[color:var(--os-text-muted)]">
            Your starting settings are saved. You can change protection, the allowlist and the
            theme at any time in Settings. Open the dashboard to see the current site state and
            local diagnostics.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void openPage('dashboard.html')}>
              Open dashboard
            </Button>
            <Button variant="secondary" onClick={() => void openPage('options.html')}>
              Open settings
            </Button>
          </div>
        </section>
      ) : null}

      {data && !completed ? (
        <>
          <ol className="flex flex-wrap gap-2" aria-label="Onboarding steps">
            {STEP_TITLES.map((title, index) => (
              <li
                key={title}
                className={`os-pill ${index === step ? 'os-pill-protected' : 'os-pill-unsupported'}`}
                aria-current={index === step ? 'step' : undefined}
              >
                {index + 1}. {title}
              </li>
            ))}
          </ol>

          <section className="os-card p-6" aria-labelledby="onboarding-step-heading">
            {step === 0 ? (
              <>
                <h2
                  id="onboarding-step-heading"
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-xl font-semibold text-[color:var(--os-text)]"
                >
                  Welcome to OmniShield
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-[color:var(--os-text-muted)]">
                  OmniShield puts you in control of protection on your browser. This build
                  includes a real filter-list pipeline, declarativeNetRequest network rules,
                  page-level cosmetic filtering with safety guards, narrow YouTube protection and
                  local diagnostics.
                </p>
                <div
                  className="mt-4 rounded-xl border p-4 text-sm leading-6"
                  style={{
                    borderColor: 'var(--os-border)',
                    background: 'var(--os-bg-elevated)',
                    color: 'var(--os-text)',
                  }}
                >
                  <strong className="font-semibold">Honest status:</strong> network filtering
                  and supported cosmetic page filtering are active. Cosmetic rules use safety
                  checks to avoid hiding navigation, articles, video players and account controls.
                  YouTube gets narrow ad-request rules and platform ad-container hiding. In-stream
                  video ads cannot be reliably removed with these extension APIs and are reported
                  as not handled.
                </div>
                <p className="mt-4 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  Next, review what OmniShield can access and why.
                </p>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <h2
                  id="onboarding-step-heading"
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-xl font-semibold text-[color:var(--os-text)]"
                >
                  Privacy and permissions
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-[color:var(--os-text-muted)]">
                  OmniShield asks only for the permissions this build uses. No account is needed.
                  Settings and diagnostics stay in this browser.
                </p>
                <dl className="mt-5 space-y-4">
                  <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                    <dt className="font-mono text-xs font-semibold text-[color:var(--os-text)]">
                      storage
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                      Saves your settings, allowlist and diagnostic events on this device.
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                    <dt className="font-mono text-xs font-semibold text-[color:var(--os-text)]">
                      tabs
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                      Reads the active tab address and title so the popup can show the current
                      site and the toolbar badge can update when you switch tabs.
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                    <dt className="font-mono text-xs font-semibold text-[color:var(--os-text)]">
                      declarativeNetRequest
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                      Applies compiled blocking, exception and safe local redirect rules. Bundled
                      lists use static rulesets; your imported lists and custom rules use dynamic
                      rules. Unpacked and developer-mode builds also use rule-match feedback for
                      real current-tab and session blocked-request counters. Production browsers
                      may not expose this feedback; OmniShield shows those values as unavailable.
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                    <dt className="font-mono text-xs font-semibold text-[color:var(--os-text)]">
                      optional host access for filter-list URLs
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                      Asked only when you add a filter-list URL, for that server only. OmniShield
                      downloads the list text as data and never executes it.
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                    <dt className="font-mono text-xs font-semibold text-[color:var(--os-text)]">
                      page script on http and https pages
                    </dt>
                    <dd className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                      Applies the supported cosmetic selectors for the current hostname and reads
                      player and ad-container state on YouTube to build local diagnostics. Page
                      filters run only for rules that pass domain and safety checks. Nothing is
                      sent outside your browser.
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  OmniShield does not collect, sell or upload browsing history. There is no
                  analytics and no remote code. You can turn local diagnostic recording off in
                  Settings, Privacy.
                </p>
              </>
            ) : null}

            {step === 2 ? (
              <>
                <h2
                  id="onboarding-step-heading"
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-xl font-semibold text-[color:var(--os-text)]"
                >
                  Starting settings
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-[color:var(--os-text-muted)]">
                  You can change these later in the popup or in Settings.
                </p>
                <div className="mt-5 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
                  <Toggle
                    id="onboarding-global-protection"
                    label="Start with global protection enabled"
                                        description={
                      data.settings.protectionEnabled
                        ? 'Network and cosmetic filtering will apply to sites that are not on your allowlist.'
                        : 'Protection will start paused everywhere. You can turn it on at any time.'
                    }
                    checked={data.settings.protectionEnabled}
                    busy={busy}
                    onChange={(next) => {
                      void send({ type: 'SET_GLOBAL_PROTECTION', enabled: next });
                    }}
                  />
                </div>
                <p className="mt-4 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  The allowlist starts empty. Add sites to pause protection for them at any time.
                </p>
              </>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                {step > 0 ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setStep((current) => Math.max(0, current - 1))}
                  >
                    Back
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[color:var(--os-text-muted)]">
                  Step {step + 1} of {STEP_TITLES.length}
                </span>
                {step < STEP_TITLES.length - 1 ? (
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => setStep((current) => Math.min(STEP_TITLES.length - 1, current + 1))}
                  >
                    Continue
                  </Button>
                ) : (
                  <Button variant="primary" disabled={busy} onClick={() => void handleFinish()}>
                    {busy ? 'Saving...' : 'Finish setup'}
                  </Button>
                )}
              </div>
            </div>
          </section>
        </>
      ) : null}
    </PageShell>
  );
}
