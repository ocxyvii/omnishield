import type { SiteState } from '@omnishield/shared';
import { BlockingActivityPanel } from '../../components/BlockingActivityPanel';
import { BrandLockup } from '../../components/BrandMark';
import { Button } from '../../components/Button';
import { CosmeticSitePanel } from '../../components/CosmeticSitePanel';
import { ErrorBanner } from '../../components/ErrorBanner';
import { NoticeBanner } from '../../components/NoticeBanner';
import { StatusPill } from '../../components/StatusPill';
import { Toggle } from '../../components/Toggle';
import { describeUnsupportedReason } from '../../components/format';
import { useExtensionState } from '../../components/useExtensionState';
import { useTheme } from '../../components/useTheme';

function siteToggleDescription(site: SiteState): string {
  switch (site.status) {
    case 'protected':
      return 'This site is not on your allowlist. Network filtering rules can block matching requests on this site.';
    case 'paused-site':
      return 'This site is on your allowlist, so protection is paused here.';
    case 'paused-global':
      return 'Global protection is off. This site setting is saved for later.';
    default:
      return '';
  }
}

export default function App() {
  const { data, loading, busy, error, notice, refresh, send, openPage, clearNotice } =
    useExtensionState({ includeEvents: false });
  useTheme(data?.settings.theme ?? 'system');

  if (loading && !data) {
    return (
      <main className="os-popup p-5" aria-busy="true">
        <BrandLockup compact />
        <p role="status" className="mt-6 text-sm text-[color:var(--os-text-muted)]">
          Loading protection status...
        </p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="os-popup p-5">
        <BrandLockup compact />
        <div className="mt-5">
          <ErrorBanner
            message={error ?? 'OmniShield could not load its state.'}
            onRetry={() => void refresh()}
          />
        </div>
      </main>
    );
  }

  const site = data.activeSite;
  const globalEnabled = data.settings.protectionEnabled;
  const youtube = data.youtube;
  const showYoutube = youtube.active || youtube.page !== null;

  return (
    <main className="os-popup">
      <header className="flex items-center justify-between gap-3 border-b border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] px-4 py-3">
        <BrandLockup compact />
        <button
          type="button"
          className="os-icon-btn"
          aria-label="Open settings"
          onClick={() => void openPage('options.html')}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
            <circle cx="15" cy="7" r="2" />
            <circle cx="9" cy="17" r="2" />
          </svg>
        </button>
      </header>

      <div className="space-y-3 p-4">
        {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
        {notice ? <NoticeBanner message={notice} onDismiss={clearNotice} /> : null}

        {!data.settings.onboardingComplete ? (
          <section
            className="os-card p-4"
            style={{ borderColor: 'var(--os-accent)' }}
            aria-labelledby="onboarding-prompt-title"
          >
            <h2
              id="onboarding-prompt-title"
              className="text-sm font-semibold text-[color:var(--os-text)]"
            >
              Finish setting up OmniShield
            </h2>
            <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
              Take the short first-run tour to review permissions and choose your starting
              settings.
            </p>
            <Button
              variant="primary"
              size="sm"
              className="mt-3"
              onClick={() => void openPage('onboarding.html')}
            >
              Start onboarding
            </Button>
          </section>
        ) : null}

        <section className="os-card p-4" aria-labelledby="popup-global-heading">
          <h2 id="popup-global-heading" className="sr-only">
            Global protection
          </h2>
          <Toggle
            id="popup-global-protection"
            label="Global protection"
            description={
              globalEnabled
                ? 'Network filtering and protection decisions are enabled for sites that are not on your allowlist.'
                : 'Protection is paused for every site. Filter lists and categories are kept.'
            }
            checked={globalEnabled}
            busy={busy}
            onChange={(next) => {
              void send({ type: 'SET_GLOBAL_PROTECTION', enabled: next });
            }}
          />
          <div className="mt-3">
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              disabled={busy}
              onClick={() => {
                void send({ type: 'SET_GLOBAL_PROTECTION', enabled: !globalEnabled });
              }}
            >
              {globalEnabled ? 'Pause all protection' : 'Resume all protection'}
            </Button>
          </div>
        </section>

        <section className="os-card p-4" aria-labelledby="popup-site-heading">
          <h2 id="popup-site-heading" className="sr-only">
            Current website
          </h2>
          {site.supported && site.hostname ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[color:var(--os-text)]">
                    {site.hostname}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[color:var(--os-text-muted)]">
                    {site.title || 'Current website'}
                  </p>
                </div>
                <StatusPill status={site.status} />
              </div>
              <div className="mt-4">
                <Toggle
                  id="popup-site-protection"
                  label="Protection on this site"
                  description={siteToggleDescription(site)}
                  checked={!site.sitePaused}
                  busy={busy}
                  onChange={(next) => {
                    if (site.hostname) {
                      void send({
                        type: 'SET_SITE_PAUSED',
                        hostname: site.hostname,
                        paused: !next,
                      });
                    }
                  }}
                />
              </div>
              <div className="mt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  disabled={busy}
                  onClick={() => {
                    if (site.hostname) {
                      void send({
                        type: 'SET_SITE_PAUSED',
                        hostname: site.hostname,
                        paused: !site.sitePaused,
                      });
                    }
                  }}
                >
                  {site.sitePaused ? 'Remove from allowlist' : 'Add to allowlist'}
                </Button>
              </div>
              <p className="mt-3 text-[11px] text-[color:var(--os-text-muted)]">
                Page script: {site.contentScriptReady ? 'connected' : 'not connected on this page'}
              </p>
            </>
          ) : (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[color:var(--os-text)]">
                  Unsupported page
                </p>
                <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  {describeUnsupportedReason(site.reason)}
                </p>
              </div>
              <StatusPill status="unsupported" />
            </div>
          )}
        </section>

        <section className="os-card p-4" aria-labelledby="popup-activity-heading">
          <h2 id="popup-activity-heading" className="sr-only">
            Blocking activity
          </h2>
          <BlockingActivityPanel data={data} compact />
        </section>

        {showYoutube ? (
          <section className="os-card p-4" aria-labelledby="popup-youtube-heading">
            <div className="flex items-center justify-between gap-2">
              <h2 id="popup-youtube-heading" className="text-sm font-semibold text-[color:var(--os-text)]">
                YouTube protection
              </h2>
              <span className="os-pill os-pill-protected">Active</span>
            </div>
            <dl className="mt-2 space-y-1 text-[11px] text-[color:var(--os-text-muted)]">
              <div className="flex justify-between gap-3">
                <dt>Network requests blocked by YouTube rules</dt>
                <dd className="font-medium text-[color:var(--os-text)]">
                  {data.blockingActivity.feedbackAvailable
                    ? (data.blockingActivity.currentTabYoutubeNetworkBlocked ?? 'Unavailable')
                    : 'Unavailable'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Cosmetic elements hidden</dt>
                <dd className="font-medium text-[color:var(--os-text)]">
                  {youtube.page?.cosmeticElementsHidden ?? 'Unavailable'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Advertising cases not handled</dt>
                <dd className="font-medium text-[color:var(--os-text)]">
                  {youtube.page?.advertisingCasesNotHandled ?? 'Unavailable'}
                </dd>
              </div>
            </dl>
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              className="mt-3"
              onClick={() => void openPage('dashboard.html#youtube')}
            >
              Open YouTube diagnostics
            </Button>
          </section>
        ) : null}

        <CosmeticSitePanel data={data} busy={busy} send={send} compact />

        <section className="os-card p-4" aria-labelledby="popup-engine-heading">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="popup-engine-heading"
              className="text-sm font-semibold text-[color:var(--os-text)]"
            >
              Filter engine
            </h2>
            <span
              className={
                data.filterEngine.stats.lastDeploymentStatus === 'failed' ||
                data.filterEngine.stats.lastDeploymentStatus === 'rolled-back'
                  ? 'os-pill os-pill-error'
                  : 'os-pill os-pill-protected'
              }
            >
              {data.filterEngine.stats.lastDeploymentStatus === 'failed' ||
              data.filterEngine.stats.lastDeploymentStatus === 'rolled-back'
                ? 'Deployment failed'
                : 'Network engine active'}
            </span>
          </div>
          <dl className="mt-2 space-y-1 text-[11px] text-[color:var(--os-text-muted)]">
            <div className="flex justify-between gap-3">
              <dt>Compiled rules</dt>
              <dd className="font-medium text-[color:var(--os-text)]">
                {data.filterEngine.stats.rulesCompiled}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Active rulesets</dt>
              <dd className="font-medium text-[color:var(--os-text)]">
                {data.filterEngine.stats.activeRulesets.length}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Rejected / unsupported</dt>
              <dd className="font-medium text-[color:var(--os-text)]">
                {data.filterEngine.stats.rulesRejected} / {data.filterEngine.stats.unsupportedRules}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Cosmetic selectors</dt>
              <dd className="font-medium text-[color:var(--os-text)]">
                {data.filterEngine.stats.cosmeticRulesCompiled}
              </dd>
            </div>
          </dl>
          <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
            Engine status: {data.engineStatus.stage}. Supported cosmetic selectors are applied on
            pages with safety guards. Open the dashboard for page rules and YouTube diagnostics.
          </p>
        </section>

        <nav aria-label="OmniShield pages" className="grid grid-cols-1 gap-2">
          <Button variant="primary" size="sm" fullWidth onClick={() => void openPage('dashboard.html')}>
            Open full dashboard
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" fullWidth onClick={() => void openPage('options.html')}>
              Settings
            </Button>
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              onClick={() => void openPage('dashboard.html#diagnostics')}
            >
              Diagnostics
            </Button>
          </div>
        </nav>
      </div>
    </main>
  );
}
