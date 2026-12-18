import { useEffect, useState } from 'react';
import {
  RULE_CATEGORIES,
  RULE_CATEGORY_DESCRIPTIONS,
  RULE_CATEGORY_LABELS,
  type ClientRequest,
  type FilterEngineState,
  type RuleCategory,
} from '@omnishield/shared';
import { Button } from './Button';
import { Toggle } from './Toggle';
import { formatTimestamp } from './format';

interface FilterControlsProps {
  filterEngine: FilterEngineState;
  busy: boolean;
  send: (request: ClientRequest) => Promise<boolean>;
  requestHostPermission: (url: string) => Promise<boolean>;
  showCategories?: boolean;
}

type StatusFilter = 'all' | 'enabled' | 'disabled' | 'update-failed';

export function FilterControls({
  filterEngine,
  busy,
  send,
  requestHostPermission,
  showCategories = true,
}: FilterControlsProps) {
  const [url, setUrl] = useState('');
  const [urlCategory, setUrlCategory] = useState<RuleCategory>('advertising');
  const [fileCategory, setFileCategory] = useState<RuleCategory>('advertising');
  const [customDraft, setCustomDraft] = useState(filterEngine.customRules);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmClearCustom, setConfirmClearCustom] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);

  useEffect(() => {
    setCustomDraft(filterEngine.customRules);
  }, [filterEngine.customRules]);

  const query = search.trim().toLowerCase();
  const filteredSubscriptions = filterEngine.subscriptions.filter((subscription) => {
    const matchesSearch =
      query.length === 0 ||
      [
        subscription.title,
        subscription.id,
        subscription.category,
        subscription.sourceUrl ?? '',
        subscription.fileName ?? '',
        subscription.license,
      ].some((value) => value.toLowerCase().includes(query));
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'enabled' && subscription.enabled) ||
      (statusFilter === 'disabled' && !subscription.enabled) ||
      (statusFilter === 'update-failed' && subscription.status === 'update-failed');
    return matchesSearch && matchesStatus;
  });
  const enabledCount = filterEngine.subscriptions.filter((item) => item.enabled).length;
  const urlSubscriptions = filterEngine.subscriptions.filter(
    (item) => item.sourceType === 'url' && item.sourceUrl !== null,
  );
  const lastUpdated = filterEngine.subscriptions
    .map((item) => item.updatedAt)
    .filter((value) => value.length > 0)
    .sort()
    .at(-1);

  async function handleAddUrl(): Promise<void> {
    setActionError(null);
    setActionMessage(null);
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      setActionError('Enter a valid HTTPS filter-list URL.');
      return;
    }
    const loopback =
      parsed.hostname.toLowerCase() === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
      setActionError('Only HTTPS filter-list URLs are supported. Loopback HTTP URLs are allowed for local lists.');
      return;
    }
    const granted = await requestHostPermission(parsed.toString());
    if (!granted) {
      setActionError(
        'Host access for this filter-list server was not granted. The list was not downloaded.',
      );
      return;
    }
    const ok = await send({ type: 'ADD_SUBSCRIPTION_URL', url: parsed.toString(), category: urlCategory });
    if (ok) {
      setUrl('');
      setActionMessage('Filter list added.');
    }
  }

  async function handleImportFile(file: File | undefined): Promise<void> {
    setActionError(null);
    setActionMessage(null);
    if (!file) {
      return;
    }
    if (file.size > 2_000_000) {
      setActionError('The selected filter-list file is larger than the 2 MB limit.');
      return;
    }
    try {
      const text = await file.text();
      const ok = await send({
        type: 'IMPORT_SUBSCRIPTION_FILE',
        fileName: file.name,
        text,
        category: fileCategory,
      });
      if (ok) {
        setActionMessage('Filter list file imported.');
      }
    } catch {
      setActionError('The selected file could not be read as text.');
    }
  }

  async function handleSaveCustomRules(text: string): Promise<void> {
    setActionError(null);
    setActionMessage(null);
    const ok = await send({ type: 'SET_CUSTOM_RULES', text });
    if (ok) {
      setActionMessage('Custom rules saved.');
    }
  }

  async function handleRefreshAll(): Promise<void> {
    setActionError(null);
    setActionMessage(null);
    if (urlSubscriptions.length === 0) {
      setActionMessage('No URL filter lists are installed. Bundled lists update with the extension.');
      return;
    }
    setRefreshingAll(true);
    let updated = 0;
    let failed = 0;
    for (const subscription of urlSubscriptions) {
      const ok = await send({ type: 'REFRESH_SUBSCRIPTION', id: subscription.id });
      if (ok) {
        updated += 1;
      } else {
        failed += 1;
      }
    }
    setRefreshingAll(false);
    setActionMessage(
      `Updated ${updated} of ${urlSubscriptions.length} URL lists.${
        failed > 0 ? ` ${failed} failed; last good content is kept.` : ''
      }`,
    );
  }

  async function handleRemove(id: string): Promise<void> {
    setActionError(null);
    setActionMessage(null);
    const ok = await send({ type: 'REMOVE_SUBSCRIPTION', id });
    if (ok) {
      setConfirmRemoveId(null);
      setActionMessage('Filter list removed.');
    }
  }

  return (
    <div className="space-y-4">
      {actionError ? (
        <p className="os-pill os-pill-warn" role="alert">
          {actionError}
        </p>
      ) : null}
      {actionMessage ? (
        <p role="status" className="os-notice">
          {actionMessage}
        </p>
      ) : null}

      {showCategories ? (
        <section className="os-card p-5" aria-labelledby="filter-categories-heading">
          <h2 id="filter-categories-heading" className="os-section-title">
            Protection categories
          </h2>
          <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
            Each category can be turned off independently. Bundled lists deploy as static
            declarativeNetRequest rulesets; custom and imported lists deploy as dynamic rules.
          </p>
          <div className="mt-4 space-y-3">
            {RULE_CATEGORIES.map((category) => (
              <Toggle
                key={category}
                id={`category-${category}`}
                label={RULE_CATEGORY_LABELS[category]}
                description={RULE_CATEGORY_DESCRIPTIONS[category]}
                checked={filterEngine.categories[category]}
                busy={busy}
                onChange={(next) => {
                  void send({ type: 'SET_CATEGORY_ENABLED', category, enabled: next });
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      <section className="os-card p-5" aria-labelledby="filter-subscriptions-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="filter-subscriptions-heading" className="os-section-title">
              Installed filter lists
            </h2>
            <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
              Installed subscriptions and their real rule counts. Downloading a URL list needs your
              permission for that server only. Downloaded text is parsed as data and never executed.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            {refreshingAll ? 'Refreshing URL lists...' : 'Refresh all URL lists'}
          </Button>
        </div>

        <dl className="mt-4 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Installed lists', filterEngine.subscriptions.length],
            ['Enabled lists', enabledCount],
            ['Update failures', filterEngine.stats.updateFailures],
            ['Unsupported rules', filterEngine.stats.unsupportedRules],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-3"
            >
              <dt className="text-[11px] text-[color:var(--os-text-muted)]">{label}</dt>
              <dd className="mt-1 text-base font-semibold text-[color:var(--os-text)]">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
          Last list update: {lastUpdated ? formatTimestamp(lastUpdated) : 'Unavailable'}.
          Update failures count failed downloads or refreshes since installation. Unsupported rules
          are parsed but not installed.
        </p>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <label htmlFor="filter-list-search" className="sr-only">
              Search filter lists
            </label>
            <input
              id="filter-list-search"
              type="search"
              className="os-input"
              placeholder="Search filter lists"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="filter-list-status" className="sr-only">
              Filter lists by status
            </label>
            <select
              id="filter-list-status"
              className="os-input"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
              <option value="update-failed">Update failed</option>
            </select>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-[color:var(--os-text-muted)]">
          Showing {filteredSubscriptions.length} of {filterEngine.subscriptions.length} lists.
        </p>

        {filteredSubscriptions.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
            No filter lists match this search or status filter.
          </p>
        ) : (
          <div className="mt-3 space-y-3" aria-label="Installed filter lists">
            {filteredSubscriptions.map((subscription) => (
              <article
                key={subscription.id}
                className="rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] p-4"
                aria-label={subscription.title}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
                        {subscription.title}
                      </h3>
                      <span
                        className={
                          subscription.enabled
                            ? 'os-pill os-pill-protected'
                            : 'os-pill os-pill-unsupported'
                        }
                      >
                        {subscription.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                      <span
                        className={
                          subscription.status === 'update-failed'
                            ? 'os-pill os-pill-error'
                            : 'os-pill os-pill-info'
                        }
                      >
                        {subscription.status === 'update-failed' ? 'Update failed' : 'OK'}
                      </span>
                    </div>
                    <p className="mt-1 break-all text-[11px] text-[color:var(--os-text-muted)]">
                      {RULE_CATEGORY_LABELS[subscription.category]} ·{' '}
                      {subscription.isBundled
                        ? 'Bundled'
                        : subscription.sourceType === 'url'
                          ? `URL: ${subscription.sourceUrl ?? ''}`
                          : `File: ${subscription.fileName ?? ''}`}
                    </p>
                    <dl className="mt-2 grid gap-x-4 gap-y-1 text-[11px] text-[color:var(--os-text-muted)] sm:grid-cols-2">
                      <div className="flex justify-between gap-2">
                        <dt>Version</dt>
                        <dd className="text-[color:var(--os-text)]">
                          {subscription.version ?? 'Not provided'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt>Last update</dt>
                        <dd className="text-[color:var(--os-text)]">
                          {formatTimestamp(subscription.updatedAt)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt>Last attempt</dt>
                        <dd className="text-[color:var(--os-text)]">
                          {subscription.lastAttemptAt
                            ? formatTimestamp(subscription.lastAttemptAt)
                            : 'Not attempted'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt>Licence</dt>
                        <dd className="text-[color:var(--os-text)]">{subscription.license}</dd>
                      </div>
                    </dl>
                    <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
                      Rules compiled: {subscription.rulesCompiled} · Loaded:{' '}
                      {subscription.rulesLoaded} · Parsed: {subscription.rulesParsed} · Rejected:{' '}
                      {subscription.rulesRejected} · Unsupported: {subscription.unsupportedRules}
                    </p>
                    {subscription.lastError ? (
                      <p className="mt-1 text-[11px] text-[color:var(--os-danger)]">
                        Last update error: {subscription.lastError}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        void send({
                          type: 'SET_SUBSCRIPTION_ENABLED',
                          id: subscription.id,
                          enabled: !subscription.enabled,
                        });
                      }}
                    >
                      {subscription.enabled ? 'Disable' : 'Enable'}
                    </Button>
                    {subscription.sourceType === 'url' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy || refreshingAll}
                        onClick={() => {
                          void send({ type: 'REFRESH_SUBSCRIPTION', id: subscription.id });
                        }}
                      >
                        Refresh
                      </Button>
                    ) : null}
                    {!subscription.isBundled ? (
                      confirmRemoveId === subscription.id ? (
                        <>
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleRemove(subscription.id)}
                          >
                            Confirm remove
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => setConfirmRemoveId(null)}
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmRemoveId(subscription.id)}
                        >
                          Remove
                        </Button>
                      )
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <form
            className="rounded-xl border border-[color:var(--os-border)] p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void handleAddUrl();
            }}
          >
            <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
              Add filter list from URL
            </h3>
            <label htmlFor="filter-url" className="mt-3 block text-xs text-[color:var(--os-text-muted)]">
              HTTP or HTTPS URL
            </label>
            <input
              id="filter-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              className="mt-1 w-full rounded-lg border border-[color:var(--os-border)] bg-[color:var(--os-bg)] px-3 py-2 text-xs text-[color:var(--os-text)]"
              placeholder="https://example.org/filter-list.txt"
            />
            <label htmlFor="filter-url-category" className="mt-3 block text-xs text-[color:var(--os-text-muted)]">
              Category
            </label>
            <select
              id="filter-url-category"
              value={urlCategory}
              onChange={(event) => setUrlCategory(event.target.value as RuleCategory)}
              className="mt-1 w-full rounded-lg border border-[color:var(--os-border)] bg-[color:var(--os-bg)] px-3 py-2 text-xs text-[color:var(--os-text)]"
            >
              {RULE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {RULE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="mt-3"
              disabled={busy || url.trim().length === 0}
            >
              Add URL list
            </Button>
          </form>

          <div className="rounded-xl border border-[color:var(--os-border)] p-4">
            <h3 className="text-sm font-semibold text-[color:var(--os-text)]">
              Import local filter-list file
            </h3>
            <label htmlFor="filter-file-category" className="mt-3 block text-xs text-[color:var(--os-text-muted)]">
              Category
            </label>
            <select
              id="filter-file-category"
              value={fileCategory}
              onChange={(event) => setFileCategory(event.target.value as RuleCategory)}
              className="mt-1 w-full rounded-lg border border-[color:var(--os-border)] bg-[color:var(--os-bg)] px-3 py-2 text-xs text-[color:var(--os-text)]"
            >
              {RULE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {RULE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
            <label htmlFor="filter-file" className="mt-3 block text-xs text-[color:var(--os-text-muted)]">
              Text filter list (maximum 2 MB)
            </label>
            <input
              id="filter-file"
              type="file"
              accept=".txt,text/plain"
              disabled={busy}
              className="mt-1 block w-full text-xs text-[color:var(--os-text-muted)]"
              onChange={(event) => {
                const file = event.target.files?.[0];
                void handleImportFile(file).finally(() => {
                  event.target.value = '';
                });
              }}
            />
            <p className="mt-2 text-[11px] leading-5 text-[color:var(--os-text-muted)]">
              Invalid, HTML, binary, empty, or truncated files are rejected before they are saved.
            </p>
          </div>
        </div>
      </section>

      <section className="os-card p-5" aria-labelledby="filter-custom-heading">
        <h2 id="filter-custom-heading" className="os-section-title">
          Custom filters
        </h2>
        <p className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]">
          Enter one network or cosmetic rule per line. Unsupported lines are kept for diagnostics
          and are not installed as rules.
        </p>
        <label htmlFor="filter-custom-rules" className="sr-only">
          Custom filter rules
        </label>
        <textarea
          id="filter-custom-rules"
          value={customDraft}
          onChange={(event) => setCustomDraft(event.target.value)}
          rows={6}
          spellCheck={false}
          className="mt-3 w-full rounded-lg border border-[color:var(--os-border)] bg-[color:var(--os-bg)] px-3 py-2 font-mono text-xs text-[color:var(--os-text)]"
          placeholder="||tracker.example.test^$third-party"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => void handleSaveCustomRules(customDraft)}
          >
            Save custom rules
          </Button>
          {confirmClearCustom ? (
            <>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setCustomDraft('');
                  setConfirmClearCustom(false);
                  void handleSaveCustomRules('');
                }}
              >
                Confirm clear custom rules
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmClearCustom(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy || customDraft.length === 0}
              onClick={() => setConfirmClearCustom(true)}
            >
              Clear custom rules
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
