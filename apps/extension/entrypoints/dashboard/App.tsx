import { useEffect } from 'react';
import {
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  type DiagnosticEvent,
  type SiteState,
} from '@omnishield/shared';
import { AllowlistManager } from '../../components/AllowlistManager';
import { BlockingActivityPanel } from '../../components/BlockingActivityPanel';
import { Button } from '../../components/Button';
import { CategoryToggles } from '../../components/CategoryToggles';
import { CosmeticSitePanel } from '../../components/CosmeticSitePanel';
import { DiagnosticsViewer } from '../../components/DiagnosticsViewer';
import { ErrorBanner } from '../../components/ErrorBanner';
import { FilterControls } from '../../components/FilterControls';
import { NoticeBanner } from '../../components/NoticeBanner';
import { PageShell } from '../../components/PageShell';
import { PerSiteRulesPanel } from '../../components/PerSiteRulesPanel';
import { PrivacyProtectionPanel } from '../../components/PrivacyProtectionPanel';
import { StatusPill } from '../../components/StatusPill';
import { ThreatIntelligencePanel } from '../../components/ThreatIntelligencePanel';
import { Toggle } from '../../components/Toggle';
import { YoutubeDiagnosticsPanel } from '../../components/YoutubeDiagnosticsPanel';
import { describeUnsupportedReason, formatTimestamp } from '../../components/format';
import { useExtensionState } from '../../components/useExtensionState';
import { useTheme } from '../../components/useTheme';

const SECTION_LINKS = [
  { id: 'overview', label: 'Overview' },
  { id: 'protection', label: 'Protection' },
  { id: 'privacy-engine', label: 'Privacy engine' },
  { id: 'websites', label: 'Websites' },
  { id: 'filter-lists', label: 'Filter lists' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'settings', label: 'Settings' },
];

function capabilityLabel(available: boolean): string {
  return available ? 'Available' : 'Not available';
}

function levelPillClass(level: DiagnosticEvent['level']): string {
  if (level === 'warn') {
    return 'os-pill os-pill-warn';
  }
  if (level === 'error') {
    return 'os-pill os-pill-error';
  }
  return 'os-pill os-pill-info';
}

function CurrentSiteDetails({
  site,
  busy,
  onToggleSite,
}: {
  site: SiteState;
  busy: boolean;
  onToggleSite: (paused: boolean) => void;
}) {
  if (!site.supported || !site.hostname) {
    return (
      <>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-[color:var(--os-text)]">Unsupported page</p>
          <StatusPill status="unsupported" />
        </div>
        <p className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
          {describeUnsupportedReason(site.reason)}
        </p>
        {site.url ? (
          <p className="mt-2 break-all font-mono text-[11px] text-[color:var(--os-text-muted)]">
            {site.url}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold text-[color:var(--os-text)]">
          {site.hostname}
        </p>
        <StatusPill status={site.status} />
      </div>
      <dl className="mt-3 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[color:var(--os-text-muted)]">Allowlist</dt>
          <dd className="font-medium text-[color:var(--os-text)]">
            {site.sitePaused ? 'Site is paused' : 'Site is not paused'}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[color:var(--os-text-muted)]">Page script</dt>
          <dd className="font-medium text-[color:var(--os-text)]">
            {site.contentScriptReady ? 'Connected' : 'Not connected'}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[color:var(--os-text-muted)]">Effective protection</dt>
          <dd className="font-medium text-[color:var(--os-text)]">
            {site.protected ? 'Protected' : 'Not protected'}
          </dd>
        </div>
      </dl>
      <div className="mt-3">
        <Toggle
          id="dash-site-protection"
          label="Protection on this site"
          description="Turn this off to add the site to the allowlist and recover protection after an accidental block."
          checked={!site.sitePaused}
          busy={busy}
          onChange={(next) => onToggleSite(!next)}
        />
      </div>
    </>
  );
}

export default function App() {
  const { data, loading, busy, error, notice, refresh, send, openPage, requestHostPermission, clearNotice } =
    useExtensionState();
  useTheme(data?.settings.theme ?? 'system');

  useEffect(() => {
    if (!loading && data && window.location.hash) {
      const target = window.location.hash.slice(1);
      if (SECTION_LINKS.some((item) => item.id === target) || target === 'youtube' || target === 'cosmetic') {
        document.getElementById(target)?.scrollIntoView({ block: 'start' });
      }
    }
  }, [loading, data]);

  async function handleAdd(hostname: string): Promise<boolean> {
    return send({ type: 'ADD_ALLOWLIST_ENTRY', hostname });
  }

  async function handleRemove(hostname: string): Promise<boolean> {
    return send({ type: 'REMOVE_ALLOWLIST_ENTRY', hostname });
  }

  const recentEvents = data ? [...data.events].reverse().slice(0, 5) : [];

  return (
    <PageShell
      active="dashboard"
      title="Dashboard"
      subtitle="Live protection state, real blocking counters, filter lists and local diagnostics. Nothing on this page is uploaded."
    >
      {error ? <ErrorBanner message={error} onRetry={() => void refresh()} /> : null}
      {notice ? <NoticeBanner message={notice} onDismiss={clearNotice} /> : null}

      {loading && !data ? (
        <p role="status" className="text-sm text-[color:var(--os-text-muted)]">
          Loading dashboard...
        </p>
      ) : null}

      {data ? (
        <>
          <nav aria-label="Dashboard sections" className="os-card flex flex-wrap gap-1 p-2">
            {SECTION_LINKS.map((item) => (
              <a key={item.id} href={`#${item.id}`} className="os-nav-link">
                {item.label}
              </a>
            ))}
          </nav>

          <section id="overview" className="scroll-mt-6 space-y-4" aria-labelledby="dash-overview-heading">
            <h2 id="dash-overview-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Overview
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="os-card p-5" aria-labelledby="dash-global-heading">
                <h3 id="dash-global-heading" className="os-section-title">
                  Global protection
                </h3>
                <div className="mt-4">
                  <Toggle
                    id="dash-global-protection"
                    label="Global protection"
                    description={
                      data.settings.protectionEnabled
                        ? 'Protection decisions are enabled for supported sites that are not on your allowlist.'
                        : 'Protection is paused for every site. Your allowlist is kept.'
                    }
                    checked={data.settings.protectionEnabled}
                    busy={busy}
                    onChange={(next) => {
                      void send({ type: 'SET_GLOBAL_PROTECTION', enabled: next });
                    }}
                  />
                </div>
              </section>

              <section className="os-card p-5" aria-labelledby="dash-site-heading">
                <h3 id="dash-site-heading" className="os-section-title">
                  Current website
                </h3>
                <CurrentSiteDetails
                  site={data.activeSite}
                  busy={busy}
                  onToggleSite={(paused) => {
                    if (data.activeSite.hostname) {
                      void send({
                        type: 'SET_SITE_PAUSED',
                        hostname: data.activeSite.hostname,
                        paused,
                      });
                    }
                  }}
                />
              </section>

              <section className="os-card p-5 md:col-span-2" aria-labelledby="dash-activity-heading">
                <h3 id="dash-activity-heading" className="os-section-title">
                  Real blocking activity
                </h3>
                <div className="mt-3">
                  <BlockingActivityPanel data={data} />
                </div>
              </section>

              <section className="os-card p-5" aria-labelledby="dash-categories-heading">
                <div className="flex items-center justify-between gap-3">
                  <h3 id="dash-categories-heading" className="os-section-title">
                    Enabled protection categories
                  </h3>
                  <a href="#protection" className="os-link-button">
                    Change categories
                  </a>
                </div>
                <ul className="mt-3 space-y-2">
                  {RULE_CATEGORIES.map((category) => (
                    <li key={category} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[color:var(--os-text)]">
                        {RULE_CATEGORY_LABELS[category]}
                      </span>
                      <span
                        className={
                          data.filterEngine.categories[category]
                            ? 'os-pill os-pill-protected'
                            : 'os-pill os-pill-unsupported'
                        }
                      >
                        {data.filterEngine.categories[category] ? 'On' : 'Off'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="os-card p-5" aria-labelledby="dash-engine-heading">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 id="dash-engine-heading" className="os-section-title">
                    Filtering engine
                  </h3>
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
                <dl className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Network filtering</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.engineStatus.networkFilteringImplemented ? 'Active' : 'Not implemented'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Cosmetic filtering</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.engineStatus.cosmeticFilteringImplemented
                        ? 'Active with safety guards'
                        : 'Not implemented'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">YouTube protection</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.engineStatus.youtubeProtectionImplemented
                        ? 'Narrow network + page rules'
                        : 'Not implemented'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Rules installed</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.filterEngine.stats.staticRuleCount} static +{' '}
                      {data.filterEngine.stats.dynamicRuleCount} dynamic
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Rules compiled</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.filterEngine.stats.rulesCompiled}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Cosmetic selectors compiled</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.filterEngine.stats.cosmeticRulesCompiled}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Rejected / unsupported rules</dt>
                    <dd className="font-medium text-[color:var(--os-text)]">
                      {data.filterEngine.stats.rulesRejected} / {data.filterEngine.stats.unsupportedRules}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[color:var(--os-text-muted)]">Last deployment</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {data.filterEngine.stats.lastDeploymentStatus}
                      {data.filterEngine.stats.lastDeploymentAt
                        ? ` (${formatTimestamp(data.filterEngine.stats.lastDeploymentAt)})`
                        : ''}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  {data.engineStatus.summary}
                </p>
                <dl className="mt-3 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                  {[
                    ['Browser adapter', `${data.capabilities.browserLabel} (${data.capabilities.engine})`],
                    ['Manifest version', data.capabilities.manifestVersion || 'Unknown'],
                    ['Local storage API', capabilityLabel(data.capabilities.storage)],
                    ['Tabs API', capabilityLabel(data.capabilities.tabs)],
                    ['Toolbar badge API', capabilityLabel(data.capabilities.actionBadge)],
                    ['declarativeNetRequest API', capabilityLabel(data.capabilities.declarativeNetRequest)],
                    ['Static rulesets', capabilityLabel(data.capabilities.networkFiltering.staticRulesets)],
                    ['Dynamic rules', capabilityLabel(data.capabilities.networkFiltering.dynamicRules)],
                    ['Session rules', capabilityLabel(data.capabilities.networkFiltering.sessionRules)],
                    ['Regex rules', capabilityLabel(data.capabilities.networkFiltering.regexRules)],
                    ['Redirect transforms', capabilityLabel(data.capabilities.networkFiltering.redirectTransform)],
                    ['Rule-match feedback', capabilityLabel(data.capabilities.dnrFeedback)],
                    [
                      'Rule quotas',
                      `${data.capabilities.networkFiltering.maxStaticRules ?? '?'} static / ${data.capabilities.networkFiltering.maxDynamicRules ?? '?'} dynamic / ${data.capabilities.networkFiltering.maxSessionRules ?? '?'} session`,
                    ],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="flex justify-between gap-2">
                      <dt className="text-[color:var(--os-text-muted)]">{label}</dt>
                      <dd className="text-right font-medium text-[color:var(--os-text)]">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                  {data.capabilities.contentScripts.hostAccessNote}
                </p>
                <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                  {data.capabilities.storageBehavior} {data.capabilities.updateBehavior.staticData}
                </p>
                {data.capabilities.unsupportedFeatures.length > 0 ? (
                  <div className="mt-3 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
                    <p className="text-[11px] font-semibold text-[color:var(--os-text)]">
                      Unsupported or limited in this browser
                    </p>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                      {data.capabilities.unsupportedFeatures.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="mt-3 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                    All Stage 7 features are available in this browser build.
                  </p>
                )}
                <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                  Safari is not built or tested in Stage 7. It needs a separate port.
                </p>
              </section>

              <section className="os-card p-5 md:col-span-2" aria-labelledby="dash-recent-heading">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 id="dash-recent-heading" className="os-section-title">
                    Recent local diagnostic events
                  </h3>
                  <a href="#diagnostics" className="os-link-button">
                    Open diagnostics
                  </a>
                </div>
                {recentEvents.length === 0 ? (
                  <p className="mt-3 rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
                    No diagnostic events recorded yet.
                  </p>
                ) : (
                  <ol className="mt-3 space-y-2" aria-label="Recent diagnostic events">
                    {recentEvents.map((event) => (
                      <li key={event.id} className="os-event">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={levelPillClass(event.level)}>{event.level}</span>
                          <span className="font-mono text-[11px] text-[color:var(--os-text-muted)]">
                            {event.code}
                          </span>
                          <time
                            dateTime={event.timestamp}
                            className="ml-auto text-[11px] text-[color:var(--os-text-muted)]"
                          >
                            {formatTimestamp(event.timestamp)}
                          </time>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text)]">
                          {event.message}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <YoutubeDiagnosticsPanel data={data} busy={busy} send={send} />
          </section>

          <section id="protection" className="scroll-mt-6 space-y-4" aria-labelledby="dash-protection-heading">
            <h2 id="dash-protection-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Protection
            </h2>
            <section className="os-card p-5" aria-labelledby="dash-protection-card-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 id="dash-protection-card-heading" className="os-section-title">
                    Protection categories
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                    Ads, trackers, malicious advertising infrastructure, annoyances and custom
                    filters are controlled independently. Each category deploys its own rules.
                  </p>
                </div>
                <a href="#filter-lists" className="os-link-button">
                  Custom filters
                </a>
              </div>
              <div className="mt-4">
                <CategoryToggles filterEngine={data.filterEngine} busy={busy} send={send} />
              </div>
            </section>
          </section>

          <section id="privacy-engine" className="scroll-mt-6 space-y-4" aria-labelledby="dash-privacy-heading">
            <h2 id="dash-privacy-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Privacy engine and tracker defence
            </h2>
            <section className="os-card p-5" aria-labelledby="dash-privacy-controls-heading">
              <h3 id="dash-privacy-controls-heading" className="os-section-title">
                Privacy controls and protection scope
              </h3>
              <div className="mt-4">
                <PrivacyProtectionPanel data={data} busy={busy} send={send} />
              </div>
            </section>
            <section className="os-card p-5" aria-labelledby="dash-threat-heading">
              <h3 id="dash-threat-heading" className="os-section-title">
                Malicious-domain feeds and false-positive reports
              </h3>
              <div className="mt-4">
                <ThreatIntelligencePanel
                  data={data}
                  busy={busy}
                  send={send}
                  requestHostPermission={requestHostPermission}
                />
              </div>
            </section>
          </section>

          <section id="websites" className="scroll-mt-6 space-y-4" aria-labelledby="dash-websites-heading">
            <h2 id="dash-websites-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Websites
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="os-card p-5" aria-labelledby="dash-allowlist-heading">
                <h3 id="dash-allowlist-heading" className="os-section-title">
                  Allowlisted sites
                </h3>
                <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                  Protection is paused on these sites. Changes apply to the popup toggle right away.
                </p>
                <div className="mt-4">
                  <AllowlistManager
                    sites={data.settings.pausedSites}
                    busy={busy}
                    onAdd={handleAdd}
                    onRemove={handleRemove}
                  />
                </div>
              </section>
              <section className="os-card p-5" aria-labelledby="dash-site-rules-heading">
                <h3 id="dash-site-rules-heading" className="os-section-title">
                  Per-site rules
                </h3>
                <div className="mt-3">
                  <PerSiteRulesPanel data={data} busy={busy} send={send} />
                </div>
              </section>
            </div>
            <div id="cosmetic" className="scroll-mt-6">
              <CosmeticSitePanel data={data} busy={busy} send={send} />
            </div>
          </section>

          <section id="filter-lists" className="scroll-mt-6 space-y-4" aria-labelledby="dash-filter-lists-heading">
            <h2 id="dash-filter-lists-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Filter lists
            </h2>
            <FilterControls
              filterEngine={data.filterEngine}
              busy={busy}
              send={send}
              requestHostPermission={requestHostPermission}
              showCategories={false}
            />
          </section>

          <section id="diagnostics" className="scroll-mt-6 space-y-4" aria-labelledby="dash-diagnostics-heading">
            <h2 id="dash-diagnostics-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Diagnostics
            </h2>
            <div className="os-card p-5">
              <DiagnosticsViewer
                events={data.events}
                busy={busy}
                send={send}
                onRefresh={refresh}
                onOpenSettings={() => openPage('options.html')}
              />
            </div>
          </section>

          <section id="settings" className="scroll-mt-6 space-y-4" aria-labelledby="dash-settings-heading">
            <h2 id="dash-settings-heading" className="text-lg font-semibold text-[color:var(--os-text)]">
              Settings
            </h2>
            <section className="os-card p-5" aria-labelledby="dash-settings-card-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 id="dash-settings-card-heading" className="os-section-title">
                    Settings and configuration
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
                    General, Privacy, Notifications, Updates, Appearance, Import/export and Reset
                    live in the Settings page.
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={() => void openPage('options.html')}>
                  Open settings
                </Button>
              </div>
              <dl className="mt-4 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <dt className="text-[color:var(--os-text-muted)]">Theme</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">
                    {data.settings.theme === 'system'
                      ? 'System'
                      : data.settings.theme === 'light'
                        ? 'Light'
                        : 'Dark'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[color:var(--os-text-muted)]">Confirmation messages</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">
                    {data.settings.notificationsEnabled ? 'On' : 'Off'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[color:var(--os-text-muted)]">Local diagnostic recording</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">
                    {data.settings.diagnosticsEnabled ? 'On' : 'Off'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[color:var(--os-text-muted)]">First-run setup</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">
                    {data.settings.onboardingComplete ? 'Complete' : 'Not complete'}
                  </dd>
                </div>
              </dl>
              <nav aria-label="Settings sections" className="mt-4 flex flex-wrap gap-1">
                <a href="options.html#general" className="os-nav-link">General</a>
                <a href="options.html#privacy" className="os-nav-link">Privacy</a>
                <a href="options.html#notifications" className="os-nav-link">Notifications</a>
                <a href="options.html#updates" className="os-nav-link">Updates</a>
                <a href="options.html#appearance" className="os-nav-link">Appearance</a>
                <a href="options.html#import-export" className="os-nav-link">Import/export</a>
                <a href="options.html#reset" className="os-nav-link">Reset</a>
              </nav>
            </section>
          </section>
        </>
      ) : null}
    </PageShell>
  );
}
