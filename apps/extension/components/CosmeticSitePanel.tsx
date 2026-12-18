import type { ClientRequest, CosmeticSiteState, DashboardState } from '@omnishield/shared';
import { Button } from './Button';
import { Toggle } from './Toggle';
import { formatTimestamp } from './format';

interface CosmeticSitePanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
  compact?: boolean;
}

function pauseReasonText(cosmetic: CosmeticSiteState): string {
  switch (cosmetic.pauseReason) {
    case 'global-protection-off':
      return 'Global protection is off, so cosmetic filtering is paused.';
    case 'site-paused':
      return 'This site is on your allowlist. Protection and cosmetic filtering are paused here.';
    case 'cosmetic-site-paused':
      return 'Cosmetic filtering is turned off for this site. Network rules can still run.';
    case 'temporary-exception':
      return cosmetic.temporaryExceptionExpiresAt
        ? `A temporary cosmetic exception is active until ${formatTimestamp(cosmetic.temporaryExceptionExpiresAt)}.`
        : 'A temporary cosmetic exception is active.';
    default:
      return 'Supported cosmetic selectors are applied on this page after safety checks.';
  }
}

export function CosmeticSitePanel({ data, busy, send, compact = false }: CosmeticSitePanelProps) {
  const site = data.activeSite;
  const cosmetic = data.cosmetic;
  const hostname = site.supported ? site.hostname : null;
  const report = cosmetic.report;

  if (!hostname) {
    return (
      <section className="os-card p-4" aria-labelledby="cosmetic-site-heading">
        <h2 id="cosmetic-site-heading" className="text-sm font-semibold text-[color:var(--os-text)]">
          Cosmetic filtering
        </h2>
        <p className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Cosmetic filtering is not available on this page type.
        </p>
      </section>
    );
  }

  return (
    <section className="os-card p-4" aria-labelledby="cosmetic-site-heading">
      <h2
        id="cosmetic-site-heading"
        className={`text-sm font-semibold text-[color:var(--os-text)]`}
      >
        Cosmetic filtering on {hostname}
      </h2>
      <p className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
        {pauseReasonText(cosmetic)}
      </p>
      <div className="mt-3">
        <Toggle
          id="cosmetic-site-toggle"
          label="Cosmetic filtering on this site"
          description="Turns page element hiding on or off while keeping network filter rules."
          checked={!cosmetic.siteDisabled}
          busy={busy}
          disabled={!site.supported}
          onChange={(next) => {
            void send({
              type: 'SET_COSMETIC_SITE_PAUSED',
              hostname,
              paused: !next,
            });
          }}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {cosmetic.temporaryExceptionExpiresAt ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              void send({ type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION', hostname });
            }}
          >
            Clear temporary exception
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              void send({
                type: 'SET_TEMPORARY_COSMETIC_EXCEPTION',
                hostname,
                minutes: 60,
              });
            }}
          >
            Temporary exception (1 hour)
          </Button>
        )}
      </div>

      {compact ? (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs">
          <span className="text-[color:var(--os-text-muted)]">Hidden on this page</span>
          <span className="font-semibold text-[color:var(--os-text)]">
            {report ? report.hiddenCount : 'No report yet'}
          </span>
        </div>
      ) : (
        <>
          <div className="mt-4">
            <h3 className="text-xs font-semibold text-[color:var(--os-text)]">
              Rules applied on this page
            </h3>
            {!report ? (
              <p className="mt-2 rounded-xl border border-dashed border-[color:var(--os-border)] px-3 py-4 text-xs text-[color:var(--os-text-muted)]">
                No page report yet. Keep this page open and press Refresh.
              </p>
            ) : report.appliedRules.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-[color:var(--os-border)] px-3 py-4 text-xs text-[color:var(--os-text-muted)]">
                {report.enabled
                  ? 'No cosmetic selectors apply to this page.'
                  : 'Cosmetic filtering is paused, so no selectors are applied.'}
              </p>
            ) : (
              <ul className="mt-2 space-y-2" aria-label="Applied cosmetic rules">
                {report.appliedRules.map((rule) => (
                  <li key={rule.ruleKey} className="os-event">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="break-all text-[11px] font-semibold text-[color:var(--os-text)]">
                        {rule.selector}
                      </code>
                      <span className="os-pill os-pill-unsupported">{rule.category}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                      {rule.sources
                        .map(
                          (source) =>
                            `${source.listTitle} (line ${source.lineNumber}): ${source.rawText}`,
                        )
                        .join(' | ')}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[color:var(--os-text-muted)]">
                        Hid {rule.hiddenCount} element{rule.hiddenCount === 1 ? '' : 's'}
                        {rule.skippedCount > 0
                          ? `, skipped ${rule.skippedCount} unsafe match${rule.skippedCount === 1 ? '' : 'es'}`
                          : ''}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          void send({
                            type: 'SET_COSMETIC_RULE_DISABLED',
                            hostname,
                            ruleKey: rule.ruleKey,
                            disabled: true,
                          });
                        }}
                      >
                        Disable rule on this site
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {cosmetic.disabledRuleKeys.length > 0 ? (
            <div className="mt-4">
              <h3 className="text-xs font-semibold text-[color:var(--os-text)]">
                Disabled rules on this site
              </h3>
              <ul className="mt-2 space-y-2">
                {cosmetic.disabledRuleKeys.map((ruleKey) => (
                  <li
                    key={ruleKey}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--os-border)] p-2"
                  >
                    <code className="min-w-0 break-all text-[11px] text-[color:var(--os-text-muted)]">
                      {ruleKey}
                    </code>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void send({
                          type: 'SET_COSMETIC_RULE_DISABLED',
                          hostname,
                          ruleKey,
                          disabled: false,
                        });
                      }}
                    >
                      Re-enable
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {report ? (
            <dl className="mt-4 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
              {[
                ['Hidden elements', report.hiddenCount],
                ['Skipped unsafe matches', report.skippedUnsafe],
                ['Initial scan', `${report.metrics.initialScanMs.toFixed(2)} ms`],
                ['Mutation batches', report.metrics.mutationBatches],
                ['Mutation records', report.metrics.mutationRecords],
                ['Added nodes processed', report.metrics.addedNodesProcessed],
                ['Selector checks', report.metrics.selectorChecks],
                ['Last flush', `${report.metrics.lastFlushMs.toFixed(2)} ms`],
                ['Observer active', report.metrics.observerActive ? 'Yes' : 'No'],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">{label}</dt>
                  <dd className="font-medium text-[color:var(--os-text)]">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      )}
    </section>
  );
}
