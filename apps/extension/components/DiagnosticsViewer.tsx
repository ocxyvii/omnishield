import { useEffect, useState } from 'react';
import { MAX_DIAGNOSTIC_EVENTS } from '@omnishield/diagnostics';
import {
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  type ClientRequest,
  type DiagnosticEvent,
} from '@omnishield/shared';
import { Button } from './Button';
import { formatTimestamp } from './format';

interface DiagnosticsViewerProps {
  events: DiagnosticEvent[];
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => Promise<void>;
}

const PAGE_SIZE = 20;
type LevelFilter = 'all' | 'info' | 'warn' | 'error';
type KindFilter = 'all' | 'blocked' | 'recovery-errors';

function levelPillClass(level: DiagnosticEvent['level']): string {
  if (level === 'warn') {
    return 'os-pill os-pill-warn';
  }
  if (level === 'error') {
    return 'os-pill os-pill-error';
  }
  return 'os-pill os-pill-info';
}

function isRecoveryOrError(event: DiagnosticEvent): boolean {
  return (
    event.level !== 'info' ||
    event.code.includes('RECOVERY') ||
    event.code.includes('ERROR') ||
    event.code.includes('FAILED') ||
    event.code.includes('REJECTED')
  );
}

function hasMatchMetadata(event: DiagnosticEvent): boolean {
  return (
    event.code === 'REQUEST_BLOCKED' ||
    event.ruleId !== undefined ||
    event.rulesetId !== undefined ||
    event.category !== undefined ||
    event.sourceList !== undefined ||
    event.site !== undefined ||
    event.reason !== undefined ||
    event.requestType !== undefined ||
    event.removedParams !== undefined
  );
}

export function DiagnosticsViewer({
  events,
  busy,
  send,
  onRefresh,
  onOpenSettings,
}: DiagnosticsViewerProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [search, levelFilter, kindFilter, categoryFilter]);

  const orderedEvents = [...events].reverse();
  const query = search.trim().toLowerCase();
  const filteredEvents = orderedEvents.filter((event) => {
    const matchesSearch =
      query.length === 0 ||
      [
        event.code,
        event.message,
        event.level,
        event.ruleId !== undefined ? String(event.ruleId) : '',
        event.rulesetId ?? '',
        event.category ?? '',
        event.sourceList ?? '',
        event.site ?? '',
        event.reason ?? '',
        event.requestType ?? '',
        (event.removedParams ?? []).join(' '),
      ].some((value) => value.toLowerCase().includes(query));
    const matchesLevel = levelFilter === 'all' || event.level === levelFilter;
    const matchesKind =
      kindFilter === 'all' ||
      (kindFilter === 'blocked' && event.code === 'REQUEST_BLOCKED') ||
      (kindFilter === 'recovery-errors' && isRecoveryOrError(event));
    const matchesCategory =
      categoryFilter === 'all' || event.category === categoryFilter;
    return matchesSearch && matchesLevel && matchesKind && matchesCategory;
  });

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageEvents = filteredEvents.slice(startIndex, startIndex + PAGE_SIZE);

  async function handleClear(): Promise<void> {
    const ok = await send({ type: 'CLEAR_DIAGNOSTICS' });
    if (ok) {
      setConfirmClear(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="dash-diagnostics-viewer-heading" className="os-section-title">
            Local diagnostic events
          </h2>
          <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
            Local event log, newest first. Up to {MAX_DIAGNOSTIC_EVENTS} events are stored. Rule
            metadata is shown only when the browser exposes it.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void onRefresh()}>
            Refresh
          </Button>
          {confirmClear ? (
            <>
              <Button variant="danger" size="sm" disabled={busy} onClick={() => void handleClear()}>
                Confirm clear diagnostics
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || events.length === 0}
              onClick={() => setConfirmClear(true)}
            >
              Clear diagnostics
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void onOpenSettings()}
          >
            Open settings
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="diagnostics-search" className="sr-only">
            Search diagnostics
          </label>
          <input
            id="diagnostics-search"
            type="search"
            className="os-input"
            placeholder="Search diagnostics"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="diagnostics-level" className="sr-only">
            Filter by level
          </label>
          <select
            id="diagnostics-level"
            className="os-input"
            value={levelFilter}
            onChange={(event) => setLevelFilter(event.target.value as LevelFilter)}
          >
            <option value="all">All levels</option>
            <option value="info">Info</option>
            <option value="warn">Warning</option>
            <option value="error">Error</option>
          </select>
        </div>
        <div>
          <label htmlFor="diagnostics-kind" className="sr-only">
            Filter by event type
          </label>
          <select
            id="diagnostics-kind"
            className="os-input"
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value as KindFilter)}
          >
            <option value="all">All event types</option>
            <option value="blocked">Blocked requests</option>
            <option value="recovery-errors">Recovery and errors</option>
          </select>
        </div>
        <div>
          <label htmlFor="diagnostics-category" className="sr-only">
            Filter by request category
          </label>
          <select
            id="diagnostics-category"
            className="os-input"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
          >
            <option value="all">All request categories</option>
            {RULE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {RULE_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="text-[11px] text-[color:var(--os-text-muted)]">
        Showing {filteredEvents.length === 0 ? 0 : startIndex + 1}–
        {Math.min(startIndex + PAGE_SIZE, filteredEvents.length)} of {filteredEvents.length} matching
        events ({events.length} stored).
      </p>

      {pageEvents.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-6 text-center text-xs text-[color:var(--os-text-muted)]">
          {events.length === 0
            ? 'No diagnostic events recorded yet.'
            : 'No diagnostic events match these filters.'}
        </p>
      ) : (
        <ol className="space-y-2" aria-label="Diagnostic events">
          {pageEvents.map((event) => (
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
              <p className="mt-2 text-xs leading-5 text-[color:var(--os-text)]">{event.message}</p>
              {hasMatchMetadata(event) ? (
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Matched rule</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.ruleId !== undefined
                        ? `Rule ${event.ruleId}${event.rulesetId ? ` (${event.rulesetId})` : ''}`
                        : 'Unavailable'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Request category</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.category ? RULE_CATEGORY_LABELS[event.category] : 'Unavailable'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Source list</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.sourceList ?? 'Unavailable'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Site context</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.site ?? 'Unavailable'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Blocking reason</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.reason ?? 'Unavailable'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[color:var(--os-text-muted)]">Request type</dt>
                    <dd className="text-right font-medium text-[color:var(--os-text)]">
                      {event.requestType ?? 'Unavailable'}
                    </dd>
                  </div>
                  {event.removedParams !== undefined ? (
                    <div className="flex justify-between gap-2 sm:col-span-2">
                      <dt className="text-[color:var(--os-text-muted)]">Removed parameters</dt>
                      <dd className="text-right font-mono text-[10px] font-medium text-[color:var(--os-text)]">
                        {event.removedParams.length > 0
                          ? event.removedParams.join(', ')
                          : 'Curated tracking parameters'}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {filteredEvents.length > PAGE_SIZE ? (
        <nav aria-label="Diagnostics pagination" className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={currentPage <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Previous page
          </Button>
          <span className="text-xs text-[color:var(--os-text-muted)]">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
          >
            Next page
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
