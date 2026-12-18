import { useState, type FormEvent } from 'react';
import type { ClientRequest, DashboardState } from '@omnishield/shared';
import { Button } from './Button';
import { Toggle } from './Toggle';
import { formatTimestamp } from './format';

interface PrivacyProtectionPanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
}

export function PrivacyProtectionPanel({ data, busy, send }: PrivacyProtectionPanelProps) {
  const { privacy, settings, filterEngine } = data;
  const [exceptionInput, setExceptionInput] = useState('');
  const [exceptionError, setExceptionError] = useState<string | null>(null);

  async function handleAddException(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = exceptionInput.trim();
    if (!trimmed) {
      setExceptionError('Enter a website address, such as example.com.');
      return;
    }
    setExceptionError(null);
    const ok = await send({
      type: 'SET_PARAMETER_SITE_EXCEPTION',
      hostname: trimmed,
      excepted: true,
    });
    if (ok) {
      setExceptionInput('');
    } else {
      setExceptionError('The site could not be added. Check the address and try again.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Toggle
          id="privacy-advertising-protection"
          label="Advertising protection"
          description="Block ad serving and promotional content. This uses the Ads category and its own ruleset."
          checked={filterEngine.categories.advertising}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_CATEGORY_ENABLED', category: 'advertising', enabled: next });
          }}
        />
        <Toggle
          id="privacy-tracking-protection"
          label="Tracking protection"
          description="Block known third-party trackers, analytics endpoints, ad-attribution hosts, tracking pixels, tracking redirects and known fingerprinting script hosts. Trackers are not labelled as malware."
          checked={filterEngine.categories.tracking}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_CATEGORY_ENABLED', category: 'tracking', enabled: next });
          }}
        />
        <Toggle
          id="privacy-malicious-domain-protection"
          label="Malicious-domain protection"
          description="Block domains in the validated local malicious-domain threat feed. This is separate from ordinary ads and from the Malicious advertising infrastructure filter category."
          checked={settings.maliciousDomainProtectionEnabled}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED', enabled: next });
          }}
        />
        <Toggle
          id="privacy-safe-parameter-removal"
          label="Safe tracking-parameter removal"
          description="Remove only curated tracking parameters such as utm_source, fbclid and gclid from main-frame GET URLs. Functional, authentication, payment and search parameters stay. URL fragments stay unchanged."
          checked={settings.safeParameterRemovalEnabled}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_SAFE_PARAMETER_REMOVAL_ENABLED', enabled: next });
          }}
        />
        <Toggle
          id="privacy-annoyance-filters"
          label="Annoyance filters"
          description="Block supported intrusive overlays and notices from the Annoyances category."
          checked={filterEngine.categories.annoyances}
          busy={busy}
          onChange={(next) => {
            void send({ type: 'SET_CATEGORY_ENABLED', category: 'annoyances', enabled: next });
          }}
        />
      </div>

      <dl className="grid gap-2 sm:grid-cols-2">
        {[
          ['Tracker rules active', privacy.trackerRuleCount],
          ['Fingerprinting script rules active', privacy.fingerprintingRuleCount],
          ['Parameter-removal rules active', privacy.parameterRuleCount],
          ['Threat-feed domain rules active', privacy.maliciousDomainRuleCount],
          ['Tracked-parameter removals this session', privacy.parameterRemovals.sessionCount],
        ].map(([label, value]) => (
          <div
            key={String(label)}
            className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] px-3 py-2 text-xs"
          >
            <dt className="text-[color:var(--os-text-muted)]">{label}</dt>
            <dd className="font-semibold text-[color:var(--os-text)]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
          Tracking-parameter exceptions
        </h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Parameter removal is skipped for these sites only. Other protection still runs. The general
          allowlist pauses all protection for a site instead.
        </p>
        <form onSubmit={(event) => void handleAddException(event)} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="parameter-exception-input" className="sr-only">
            Add a tracking-parameter exception site
          </label>
          <input
            id="parameter-exception-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="example.com"
            className="os-input min-w-0 flex-1"
            value={exceptionInput}
            disabled={busy}
            onChange={(event) => setExceptionInput(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={busy}>
            Add exception
          </Button>
        </form>
        {exceptionError ? (
          <p role="alert" className="mt-2 text-xs text-[color:var(--os-danger)]">
            {exceptionError}
          </p>
        ) : null}
        {privacy.parameterExceptionSites.length === 0 ? (
          <p className="mt-3 text-xs text-[color:var(--os-text-muted)]">
            No tracking-parameter exceptions are saved.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="Tracking-parameter exception sites">
            {privacy.parameterExceptionSites.map((site) => (
              <li
                key={site}
                className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--os-border)] px-3 py-2"
              >
                <span className="min-w-0 truncate font-mono text-xs text-[color:var(--os-text)]">
                  {site}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Remove tracking-parameter exception for ${site}`}
                  onClick={() => {
                    void send({
                      type: 'SET_PARAMETER_SITE_EXCEPTION',
                      hostname: site,
                      excepted: false,
                    });
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
          Recent tracking-parameter removals
        </h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Only parameter names and the site hostname are shown. Full URLs are never stored in this
          list.
        </p>
        {privacy.parameterRemovals.recent.length === 0 ? (
          <p className="mt-2 text-xs text-[color:var(--os-text-muted)]">
            No parameter removals have been observed since the extension worker started.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="Recent tracking-parameter removals">
            {privacy.parameterRemovals.recent.map((entry, index) => (
              <li
                key={`${entry.timestamp}-${entry.hostname}-${index}`}
                className="rounded-xl border border-[color:var(--os-border)] px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[color:var(--os-text)]">{entry.hostname}</span>
                  <time dateTime={entry.timestamp} className="text-[11px] text-[color:var(--os-text-muted)]">
                    {formatTimestamp(entry.timestamp)}
                  </time>
                </div>
                <p className="mt-1 font-mono text-[11px] text-[color:var(--os-text-muted)]">
                  {entry.removedParameters.length > 0
                    ? entry.removedParameters.join(', ')
                    : 'Curated tracking parameters'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
          Fingerprinting protection: what it does and does not cover
        </h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          {privacy.fingerprinting.approach}
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div>
            <h4 className="text-xs font-semibold text-[color:var(--os-text)]">Protected</h4>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
              {privacy.fingerprinting.protects.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-[color:var(--os-text)]">Not protected</h4>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
              {privacy.fingerprinting.doesNotProtect.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
          Deliberately avoided: {privacy.fingerprinting.avoidedTechniques.join(' ')}
        </p>
      </div>
    </div>
  );
}
