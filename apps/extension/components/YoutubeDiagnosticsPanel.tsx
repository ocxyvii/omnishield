import type { ClientRequest, DashboardState } from '@omnishield/shared';
import { Button } from './Button';

interface YoutubeDiagnosticsPanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
}

export function YoutubeDiagnosticsPanel({ data, busy, send }: YoutubeDiagnosticsPanelProps) {
  const youtube = data.youtube;
  if (!youtube.active && !youtube.page) {
    return null;
  }
  const page = youtube.page;
  const player = page?.player;
  const classification = page?.classification;
  const health = page?.health;
  const counters: Array<[string, number | string]> = [
    ['Network requests blocked by YouTube rules', youtube.networkRequestsBlockedByYoutubeRules],
    ['Cosmetic elements hidden', page?.cosmeticElementsHidden ?? 0],
    ['Cosmetic advertising elements', classification?.cosmeticAdvertisingElements ?? 0],
    ['Promotional containers (not counted as ads)', classification?.cosmeticPromotionalElements ?? 0],
    ['Sponsored labels', classification?.sponsoredLabels ?? 0],
    ['Creator sponsored content (not removed)', classification?.creatorSponsoredContent ?? 0],
    ['Product placements (not removed)', classification?.productPlacements ?? 0],
    ['Advertising cases detected', page?.advertisingCasesDetected ?? 0],
    ['Advertising cases not handled', page?.advertisingCasesNotHandled ?? 0],
    ['Creator sponsorship labels (left unchanged)', page?.creatorSponsoredLabelsDetected ?? 0],
    ['Player health', health?.status ?? 'Unknown'],
    ['Player health issues', health?.issues.length ?? 0],
    ['Player errors', page?.playerErrors ?? 0],
    ['Recovery events', page?.recoveryEvents ?? 0],
    ['Regression test cases passed', youtube.testCasesPassed],
    ['Regression test cases failed', youtube.testCasesFailed],
  ];

  return (
    <section id="youtube" className="os-card scroll-mt-6 p-5" aria-labelledby="dash-youtube-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="dash-youtube-heading" className="os-section-title">
          YouTube protection
        </h2>
        <span className="os-pill os-pill-protected">Narrow network + page rules</span>
      </div>
      <p className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
        Platform ad containers are hidden after safety checks. Creator sponsored content is not
        removed. In-stream video ads are reported as not handled and are never counted as blocked
        by a hidden element.
      </p>
      {!page ? (
        <p className="mt-3 rounded-xl border border-dashed border-[color:var(--os-border)] px-3 py-4 text-xs text-[color:var(--os-text-muted)]">
          Waiting for a YouTube page report. Keep the YouTube page open and press Refresh.
        </p>
      ) : (
        <>
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
            {counters.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="text-[color:var(--os-text-muted)]">{label}</dt>
                <dd className="font-medium text-[color:var(--os-text)]">{value}</dd>
              </div>
            ))}
          </dl>
          {player ? (
            <dl className="mt-4 grid gap-x-6 gap-y-2 text-[11px] sm:grid-cols-2">
              {[
                ['Player present', player.playerPresent ? 'Yes' : 'No'],
                ['Video present', player.videoPresent ? 'Yes' : 'No'],
                ['Player state', player.playerState ?? 'Unknown'],
                ['Ad state', player.adState ?? 'Unknown'],
                ['Paused', player.paused === null ? 'Unknown' : player.paused ? 'Yes' : 'No'],
                ['Ready state', player.readyState ?? 'Unknown'],
                ['Duration', player.duration === null ? 'Unknown' : `${player.duration.toFixed(1)} s`],
                ['Fullscreen', player.fullscreen ? 'Yes' : 'No'],
                ['Controls present', player.controlsPresent ? 'Yes' : 'No'],
                ['Media error', player.errorCode ?? 'None'],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">{label}</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {page.detectedSelectors.length > 0 ? (
            <p className="mt-3 break-words text-[11px] text-[color:var(--os-text-muted)]">
              Detected page containers: {page.detectedSelectors.join(', ')}
            </p>
          ) : null}
          {health && health.issues.length > 0 ? (
            <p className="mt-2 break-words text-[11px] text-[color:var(--os-text-muted)]">
              Player health issues: {health.issues.map((issue) => `${issue.code} (${issue.detail})`).join('; ')}
            </p>
          ) : null}
          {page.ruleAttribution ? (
            <p className="mt-1 break-words text-[11px] text-[color:var(--os-text-muted)]">
              Responsible rule: {page.ruleAttribution.ruleId}
              {page.ruleAttribution.sourceList ? ` from ${page.ruleAttribution.sourceList}` : ''}.
              This rule was disabled for future requests and the recovery event was recorded.
            </p>
          ) : null}
          {page.hiddenSelectors.length > 0 ? (
            <p className="mt-1 break-words text-[11px] text-[color:var(--os-text-muted)]">
              Hidden page selectors: {page.hiddenSelectors.join(', ')}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || !data.activeSite.contentScriptReady}
              onClick={() => void send({ type: 'YOUTUBE_RECOVER' })}
            >
              Recover YouTube player safely
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void send({ type: 'GET_STATE' })}>
              Refresh diagnostics
            </Button>
          </div>
          <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
            Regression test counters are produced by the automated test run. Live usage shows zero
            until test results are recorded. Per-rule network counters need developer-mode feedback
            from the browser.
          </p>
        </>
      )}
    </section>
  );
}
