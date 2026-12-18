import type { ClientRequest, DashboardState } from '@omnishield/shared';
import { Button } from './Button';
import { formatTimestamp } from './format';

interface PerSiteRulesPanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
}

const SITE_EVENT_CODES = new Set([
  'SITE_PROTECTION_CHANGED',
  'ALLOWLIST_CHANGED',
  'COSMETIC_SITE_CHANGED',
  'TEMPORARY_COSMETIC_EXCEPTION',
  'TEMPORARY_COSMETIC_EXCEPTION_CLEARED',
  'COSMETIC_RULE_CHANGED',
]);

export function PerSiteRulesPanel({ data, busy, send }: PerSiteRulesPanelProps) {
  const settings = data.settings;
  const recentSiteEvents = [...data.events]
    .reverse()
    .filter((event) => SITE_EVENT_CODES.has(event.code))
    .slice(0, 5);
  const hasConfiguredRules =
    settings.pausedSites.length > 0 ||
    settings.cosmeticDisabledSites.length > 0 ||
    settings.temporaryCosmeticExceptions.length > 0 ||
    settings.disabledCosmeticRules.length > 0;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Per-site rules</h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Site exceptions are stored locally. Remove an exception to restore protection on that
          site.
        </p>
      </div>

      {!hasConfiguredRules ? (
        <p className="rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
          No per-site rules are configured.
        </p>
      ) : (
        <div className="space-y-3">
          {settings.pausedSites.length > 0 ? (
            <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
              <p className="text-xs font-semibold text-[color:var(--os-text)]">
                Allowlisted sites ({settings.pausedSites.length})
              </p>
              <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                Protection is paused on these sites. Manage them in the allowlist above.
              </p>
            </div>
          ) : null}

          {settings.cosmeticDisabledSites.length > 0 ? (
            <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
              <p className="text-xs font-semibold text-[color:var(--os-text)]">
                Cosmetic filtering off ({settings.cosmeticDisabledSites.length})
              </p>
              <ul className="mt-2 space-y-2">
                {settings.cosmeticDisabledSites.map((site) => (
                  <li key={site} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-[color:var(--os-text)]">{site}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void send({
                          type: 'SET_COSMETIC_SITE_PAUSED',
                          hostname: site,
                          paused: false,
                        });
                      }}
                    >
                      Turn cosmetic filtering on
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {settings.temporaryCosmeticExceptions.length > 0 ? (
            <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
              <p className="text-xs font-semibold text-[color:var(--os-text)]">
                Temporary cosmetic exceptions ({settings.temporaryCosmeticExceptions.length})
              </p>
              <ul className="mt-2 space-y-2">
                {settings.temporaryCosmeticExceptions.map((entry) => (
                  <li
                    key={`${entry.hostname}-${entry.expiresAt}`}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-[11px] text-[color:var(--os-text)]">
                      <span className="font-mono">{entry.hostname}</span> until{' '}
                      {formatTimestamp(entry.expiresAt)}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void send({
                          type: 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION',
                          hostname: entry.hostname,
                        });
                      }}
                    >
                      Clear temporary exception
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {settings.disabledCosmeticRules.length > 0 ? (
            <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
              <p className="text-xs font-semibold text-[color:var(--os-text)]">
                Disabled cosmetic rules ({settings.disabledCosmeticRules.length})
              </p>
              <ul className="mt-2 space-y-2">
                {settings.disabledCosmeticRules.map((entry) => (
                  <li
                    key={`${entry.hostname}-${entry.ruleKey}`}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="min-w-0 break-all text-[11px] text-[color:var(--os-text)]">
                      <span className="font-mono">{entry.hostname}</span> ·{' '}
                      <code>{entry.ruleKey}</code>
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void send({
                          type: 'SET_COSMETIC_RULE_DISABLED',
                          hostname: entry.hostname,
                          ruleKey: entry.ruleKey,
                          disabled: false,
                        });
                      }}
                    >
                      Re-enable rule
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      <div>
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
          Recently configured site exceptions
        </h3>
        {recentSiteEvents.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-4 text-xs text-[color:var(--os-text-muted)]">
            No recent site changes are recorded.
          </p>
        ) : (
          <ol className="mt-2 space-y-2" aria-label="Recent site exception events">
            {recentSiteEvents.map((event) => (
              <li key={event.id} className="os-event">
                <div className="flex flex-wrap items-center gap-2">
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
      </div>
    </div>
  );
}
