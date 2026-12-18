import type { DashboardState } from '@omnishield/shared';

interface BlockingActivityPanelProps {
  data: DashboardState;
  compact?: boolean;
}

function countLabel(value: number | null, available: boolean): string {
  if (!available || value === null) {
    return 'Unavailable';
  }
  return String(value);
}

export function BlockingActivityPanel({ data, compact = false }: BlockingActivityPanelProps) {
  const activity = data.blockingActivity;
  const feedbackAvailable = activity.feedbackAvailable;
  const trackingEnabled = data.filterEngine.categories.tracking;
  const trackingEffective =
    trackingEnabled &&
    data.settings.protectionEnabled &&
    data.activeSite.supported &&
    !data.activeSite.sitePaused;
  const trackingStatus = !trackingEnabled
    ? 'Off'
    : trackingEffective
      ? 'On'
      : data.settings.protectionEnabled
        ? 'Paused on this page'
        : 'Paused (global protection off)';
  const showYoutube = data.youtube.active || data.youtube.page !== null;

  const rows: Array<{ testId: string; label: string; value: string; scope: string }> = [
    {
      testId: 'current-tab-network',
      label: 'Network requests blocked',
      value: countLabel(activity.currentTabNetworkBlocked, feedbackAvailable),
      scope: 'Current tab, since extension worker started',
    },
    {
      testId: 'session-network',
      label: 'Network requests blocked',
      value: countLabel(activity.sessionNetworkBlocked, feedbackAvailable),
      scope: 'Browser session, since extension worker started',
    },
    {
      testId: 'current-tab-trackers',
      label: 'Trackers blocked',
      value: countLabel(activity.currentTabTrackersBlocked, feedbackAvailable),
      scope: 'Current tab, tracking rules',
    },
    {
      testId: 'session-trackers',
      label: 'Trackers blocked',
      value: countLabel(activity.sessionTrackersBlocked, feedbackAvailable),
      scope: 'Browser session, tracking rules',
    },
    {
      testId: 'current-tab-malvertising',
      label: 'Malvertising rule matches',
      value: countLabel(activity.currentTabMalvertisingMatches, feedbackAvailable),
      scope: 'Current tab, malicious advertising infrastructure rules',
    },
    {
      testId: 'current-tab-threat-feed',
      label: 'Threat-feed matches',
      value: countLabel(activity.currentTabThreatFeedMatches, feedbackAvailable),
      scope: 'Current tab, known malicious infrastructure',
    },
    {
      testId: 'session-parameter-removals',
      label: 'Tracking-parameter removals',
      value: countLabel(activity.sessionParameterRemovals, feedbackAvailable),
      scope: 'Browser session, tracking-parameter policy',
    },
    {
      testId: 'current-tab-cosmetic',
      label: 'Elements hidden',
      value: countLabel(activity.currentTabCosmeticHidden, activity.currentTabCosmeticHidden !== null),
      scope: 'Current tab, from the page report',
    },
  ];

  if (showYoutube) {
    rows.push({
      testId: 'current-tab-youtube',
      label: 'YouTube network requests blocked',
      value: countLabel(activity.currentTabYoutubeNetworkBlocked, feedbackAvailable),
      scope: 'Current tab, YouTube rules',
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
          Blocking activity
        </h3>
        <span className={feedbackAvailable ? 'os-pill os-pill-protected' : 'os-pill os-pill-warn'}>
          {feedbackAvailable ? 'Rule-match feedback available' : 'Rule-match feedback unavailable'}
        </span>
      </div>
      <dl className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-2'}`}>
        {rows.map((row) => (
          <div
            key={row.testId}
            data-testid={`activity-${row.testId}`}
            className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3"
          >
            <dt className="text-[11px] leading-4 text-[color:var(--os-text-muted)]">{row.label}</dt>
            <dd
              data-testid={`activity-${row.testId}-value`}
              className="mt-1 text-lg font-semibold text-[color:var(--os-text)]"
            >
              {row.value}
            </dd>
            <dd className="mt-1 text-[10px] leading-4 text-[color:var(--os-text-muted)]">
              Scope: {row.scope}
            </dd>
          </div>
        ))}
      </dl>
      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[color:var(--os-text)]">
            Tracking protection
          </span>
          <span className={trackingEffective ? 'os-pill os-pill-protected' : 'os-pill os-pill-warn'}>
            {trackingStatus}
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
          Trackers category is {trackingEnabled ? 'enabled' : 'disabled'}. Tracker counts use
          tracking rules only and are not combined with malvertising matches.
        </p>
      </div>
      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[color:var(--os-text)]">Threat-feed protection</span>
          <span
            className={
              data.threatIntelligence.feeds.length > 0
                ? 'os-pill os-pill-protected'
                : 'os-pill os-pill-unsupported'
            }
          >
            {data.threatIntelligence.feeds.length > 0
              ? `${data.threatIntelligence.activeDomainCount} active domains`
              : 'No feed loaded'}
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
          Malicious-domain matches come from the validated local threat feed and are counted
          separately from ordinary advertising or malvertising filter rules. A blocked ad never
          marks a website as malware.
        </p>
      </div>
      <p className="text-[11px] leading-5 text-[color:var(--os-text-muted)]">{activity.note}</p>
    </div>
  );
}
