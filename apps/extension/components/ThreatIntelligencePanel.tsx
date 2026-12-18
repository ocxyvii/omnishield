import { useState, type FormEvent } from 'react';
import type { ClientRequest, DashboardState, ThreatFeedStatus } from '@omnishield/shared';
import { Button } from './Button';
import { formatTimestamp } from './format';

interface ThreatIntelligencePanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
  requestHostPermission?: (url: string) => Promise<boolean>;
}

function statusLabel(status: ThreatFeedStatus): string {
  switch (status) {
    case 'bundled':
      return 'Bundled snapshot';
    case 'updated':
      return 'Updated';
    case 'stale':
      return 'Stale';
    case 'update-failed':
      return 'Update failed: last known-good kept';
    case 'rejected':
      return 'Update rejected: last known-good kept';
    default:
      return status;
  }
}

function statusClass(status: ThreatFeedStatus): string {
  if (status === 'updated' || status === 'bundled') {
    return 'os-pill os-pill-protected';
  }
  return 'os-pill os-pill-warn';
}

export function ThreatIntelligencePanel({
  data,
  busy,
  send,
  requestHostPermission,
}: ThreatIntelligencePanelProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [domain, setDomain] = useState('');
  const [note, setNote] = useState('');
  const [allowDomain, setAllowDomain] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const threat = data.threatIntelligence;

  async function handleUpdate(sourceId: string, feedUrl: string): Promise<void> {
    setMessage(null);
    setUpdatingId(sourceId);
    try {
      if (requestHostPermission) {
        const granted = await requestHostPermission(feedUrl);
        if (!granted) {
          setMessage('Permission for the feed source was not granted. Last known-good data is still active.');
          return;
        }
      }
      const ok = await send({ type: 'UPDATE_THREAT_FEED', sourceId });
      setMessage(
        ok
          ? 'Threat feed update checked and validated.'
          : 'Threat feed update failed. Last known-good data is still active.',
      );
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleReport(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = domain.trim();
    if (!trimmed) {
      setFormError('Enter a domain name, such as example.com.');
      return;
    }
    setFormError(null);
    const ok = await send({
      type: 'REPORT_FALSE_POSITIVE',
      domain: trimmed,
      note,
      allowDomain,
    });
    if (ok) {
      setDomain('');
      setNote('');
      setAllowDomain(false);
    } else {
      setFormError('The report could not be saved. Check the domain and try again.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Malicious-domain threat feed</h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          {threat.activeDomainCount} active feed domains are available for blocking. Feed data is
          local. This is known malicious infrastructure intelligence, not a statement that an
          ordinary advertisement makes a website malware.
        </p>
        <div className="mt-3 space-y-3">
          {threat.feeds.map((feed) => (
            <article
              key={feed.sourceId}
              aria-label={`Threat feed ${feed.title}`}
              className="rounded-xl border border-[color:var(--os-border)] p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-[color:var(--os-text)]">{feed.title}</h4>
                  <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                    {feed.description}
                  </p>
                </div>
                <span className={statusClass(feed.status)}>{statusLabel(feed.status)}</span>
              </div>
              <dl className="mt-2 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Licence</dt>
                  <dd className="text-right font-medium text-[color:var(--os-text)]">
                    {feed.license}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Version</dt>
                  <dd className="break-all text-right font-mono text-[10px] text-[color:var(--os-text)]">
                    {feed.version}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Last known-good update</dt>
                  <dd className="text-right font-medium text-[color:var(--os-text)]">
                    {formatTimestamp(feed.lastKnownGoodUpdatedAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Domains / excluded</dt>
                  <dd className="text-right font-medium text-[color:var(--os-text)]">
                    {feed.domainCount} / {feed.excludedDomainCount}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Last attempt</dt>
                  <dd className="text-right font-medium text-[color:var(--os-text)]">
                    {feed.lastAttemptAt ? formatTimestamp(feed.lastAttemptAt) : 'Not attempted'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[color:var(--os-text-muted)]">Stale after</dt>
                  <dd className="text-right font-medium text-[color:var(--os-text)]">
                    {feed.staleAfterHours} hours {feed.stale ? '(stale now)' : ''}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                Attribution: {feed.attribution} Source:{' '}
                <a href={feed.homepage} target="_blank" rel="noreferrer" className="underline">
                  {feed.homepage}
                </a>
              </p>
              {feed.lastError ? (
                <p role="alert" className="mt-2 text-[11px] leading-5 text-[color:var(--os-danger)]">
                  Last error: {feed.lastError}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || updatingId === feed.sourceId}
                  onClick={() => void handleUpdate(feed.sourceId, feed.feedUrl)}
                >
                  {updatingId === feed.sourceId ? 'Updating...' : 'Update from source'}
                </Button>
                <a
                  href={feed.licenseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="os-link-button"
                >
                  Licence
                </a>
              </div>
            </article>
          ))}
        </div>
        {message ? (
          <p role="status" className="mt-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
            {message}
          </p>
        ) : null}
      </div>

      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">False-positive reports</h3>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Reports stay in this browser. OmniShield does not transmit reports or browsing data. If
          you choose to allow a domain, threat-feed rules stop blocking it immediately.
        </p>
        <form onSubmit={(event) => void handleReport(event)} className="mt-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="threat-report-domain" className="sr-only">
                Domain to report as a false positive
              </label>
              <input
                id="threat-report-domain"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="example.com"
                className="os-input"
                value={domain}
                disabled={busy}
                onChange={(event) => setDomain(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="threat-report-note" className="sr-only">
                Optional false-positive note
              </label>
              <input
                id="threat-report-note"
                type="text"
                autoComplete="off"
                placeholder="Optional note"
                className="os-input"
                value={note}
                disabled={busy}
                maxLength={500}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
          </div>
          <label className="flex items-start gap-2 text-xs leading-5 text-[color:var(--os-text-muted)]">
            <input
              type="checkbox"
              checked={allowDomain}
              disabled={busy}
              onChange={(event) => setAllowDomain(event.target.checked)}
            />
            Also allow this domain in threat-feed rules
          </label>
          {formError ? (
            <p role="alert" className="text-xs text-[color:var(--os-danger)]">
              {formError}
            </p>
          ) : null}
          <Button type="submit" variant="secondary" size="sm" disabled={busy}>
            Save false-positive report
          </Button>
        </form>
        {threat.reports.length === 0 ? (
          <p className="mt-3 text-xs text-[color:var(--os-text-muted)]">
            No false-positive reports are saved.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="False-positive reports">
            {threat.reports.map((report) => (
              <li
                key={report.id}
                className="rounded-xl border border-[color:var(--os-border)] px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[color:var(--os-text)]">{report.domain}</span>
                  <span className="text-[11px] text-[color:var(--os-text-muted)]">
                    {formatTimestamp(report.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                  {report.allowDomain ? 'Allowed in threat-feed rules. ' : ''}
                  {report.note || 'No note.'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
