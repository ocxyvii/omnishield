import { useState } from 'react';
import type { ClientRequest, DashboardState } from '@omnishield/shared';
import { Button } from './Button';
import { formatTimestamp } from './format';

interface UpdatesPanelProps {
  data: DashboardState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
  openPage: (path: string) => Promise<void>;
}

export function UpdatesPanel({ data, busy, send, openPage }: UpdatesPanelProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const urlLists = data.filterEngine.subscriptions.filter(
    (subscription) => subscription.sourceType === 'url' && subscription.sourceUrl !== null,
  );
  const failedLists = data.filterEngine.subscriptions.filter(
    (subscription) => subscription.status === 'update-failed',
  );
  const updates = data.updates;

  async function handleCheckNow(): Promise<void> {
    setMessage(null);
    setRefreshing(true);
    const ok = await send({ type: 'RUN_FILTER_UPDATES' });
    setRefreshing(false);
    setMessage(
      ok
        ? 'Update check finished. The result is in the update history below.'
        : 'The update check could not complete. The last known-good lists stay active.',
    );
  }

  return (
    <div className="space-y-4">
      {message ? (
        <p role="status" className="os-notice">
          {message}
        </p>
      ) : null}
      <p className="text-xs leading-5 text-[color:var(--os-text-muted)]">
        Bundled lists ship with the extension and update when the extension updates. URL lists
        are checked every {updates.schedule.intervalHours} hours when the browser is online. Failed
        updates retry with backoff from {updates.schedule.retryBaseMinutes} to{' '}
        {updates.schedule.retryMaxMinutes} minutes. If a download or deployment fails, the last
        known-good list and installed rules stay active. Downloads are parsed as data only.
      </p>
      <dl className="grid gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">Next scheduled check</dt>
          <dd className="mt-1 font-medium text-[color:var(--os-text)]">
            {formatTimestamp(updates.schedule.nextScheduledCheckAt)}
          </dd>
        </div>
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">Last scheduled check</dt>
          <dd className="mt-1 font-medium text-[color:var(--os-text)]">
            {updates.schedule.lastScheduledCheckAt
              ? formatTimestamp(updates.schedule.lastScheduledCheckAt)
              : 'Not run yet'}
          </dd>
        </div>
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">Last manual check</dt>
          <dd className="mt-1 font-medium text-[color:var(--os-text)]">
            {updates.schedule.lastManualCheckAt
              ? formatTimestamp(updates.schedule.lastManualCheckAt)
              : 'Not run yet'}
          </dd>
        </div>
      </dl>
      <dl className="grid gap-2 text-xs sm:grid-cols-3">
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">URL lists installed</dt>
          <dd className="mt-1 text-base font-semibold text-[color:var(--os-text)]">
            {urlLists.length}
          </dd>
        </div>
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">Lists with update failure</dt>
          <dd className="mt-1 text-base font-semibold text-[color:var(--os-text)]">
            {failedLists.length}
          </dd>
        </div>
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3">
          <dt className="text-[11px] text-[color:var(--os-text-muted)]">Total update failures</dt>
          <dd className="mt-1 text-base font-semibold text-[color:var(--os-text)]">
            {data.filterEngine.stats.updateFailures}
          </dd>
        </div>
      </dl>
      {urlLists.length > 0 ? (
        <ul className="space-y-2" aria-label="URL filter lists">
          {urlLists.map((subscription) => (
            <li
              key={subscription.id}
              className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[color:var(--os-text)]">
                  {subscription.title}
                </span>
                <span
                  className={
                    subscription.status === 'update-failed'
                      ? 'os-pill os-pill-error'
                      : 'os-pill os-pill-protected'
                  }
                >
                  {subscription.status === 'update-failed' ? 'Update failed' : 'OK'}
                </span>
              </div>
              <p className="mt-1 break-all text-[11px] text-[color:var(--os-text-muted)]">
                {subscription.sourceUrl}
              </p>
              <p className="mt-1 text-[11px] text-[color:var(--os-text-muted)]">
                Last update {formatTimestamp(subscription.updatedAt)}
                {subscription.lastAttemptAt
                  ? ` · Last attempt ${formatTimestamp(subscription.lastAttemptAt)}`
                  : ''}
              </p>
              {subscription.lastError ? (
                <p className="mt-1 text-[11px] text-[color:var(--os-danger)]">
                  {subscription.lastError}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
          No URL filter lists are installed.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={busy || refreshing}
          onClick={() => void handleCheckNow()}
        >
          {refreshing ? 'Checking for updates...' : 'Check for updates now'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void openPage('dashboard.html#filter-lists')}
        >
          Manage filter lists in Dashboard
        </Button>
      </div>
      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Update history</h3>
        {updates.history.length === 0 ? (
          <p className="mt-2 text-xs text-[color:var(--os-text-muted)]">No update checks have run yet.</p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="Update history">
            {updates.history.slice(0, 10).map((entry) => (
              <li key={entry.id} className="rounded-lg border border-[color:var(--os-border)] p-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[color:var(--os-text)]">{entry.listTitle}</span>
                  <span className={entry.outcome === 'failed' ? 'os-pill os-pill-error' : 'os-pill os-pill-protected'}>
                    {entry.outcome === 'updated'
                      ? 'Updated'
                      : entry.outcome === 'unchanged'
                        ? 'Unchanged'
                        : entry.outcome === 'failed'
                          ? 'Failed'
                          : entry.outcome === 'skipped-offline'
                            ? 'Skipped offline'
                            : entry.outcome === 'skipped-backoff'
                              ? 'Waiting for retry'
                              : 'No URL lists'}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[color:var(--os-text-muted)]">
                  {entry.trigger === 'manual' ? 'Manual' : 'Scheduled'} check ·{' '}
                  {formatTimestamp(entry.finishedAt)}
                  {entry.versionAfter ? ` · Version ${entry.versionAfter}` : ''}
                </p>
                {entry.error ? (
                  <p className="mt-1 text-[11px] text-[color:var(--os-danger)]">{entry.error}</p>
                ) : null}
                <details className="mt-1 text-[11px] text-[color:var(--os-text-muted)]">
                  <summary className="cursor-pointer">Update steps</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                    {entry.steps.map((step) => (
                      <li key={step.step}>
                        {step.step}: {step.status} - {step.detail}
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
        <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Changelog</h3>
        {updates.changelog.length === 0 ? (
          <p className="mt-2 text-xs text-[color:var(--os-text-muted)]">No applied filter-list changes yet.</p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="Filter-list changelog">
            {updates.changelog.slice(0, 10).map((entry, index) => (
              <li key={`${entry.timestamp}-${entry.listId}-${index}`} className="text-xs">
                <span className="font-semibold text-[color:var(--os-text)]">{entry.listTitle}</span>{' '}
                <span className="text-[color:var(--os-text-muted)]">
                  {formatTimestamp(entry.timestamp)} · {entry.summary}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {updates.retry.length > 0 ? (
        <div className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4">
          <h3 className="text-sm font-semibold text-[color:var(--os-text)]">Retry schedule</h3>
          <ul className="mt-2 space-y-1 text-xs text-[color:var(--os-text-muted)]">
            {updates.retry.map((entry) => (
              <li key={entry.listId}>
                {entry.listTitle}: attempt {entry.attempts + 1}
                {entry.nextRetryAt ? ` after ${formatTimestamp(entry.nextRetryAt)}` : ''}
                {entry.lastError ? ` · ${entry.lastError}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
