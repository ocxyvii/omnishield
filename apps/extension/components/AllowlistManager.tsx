import { useState, type FormEvent } from 'react';
import { Button } from './Button';

interface AllowlistManagerProps {
  sites: string[];
  busy: boolean;
  onAdd: (hostname: string) => Promise<boolean>;
  onRemove: (hostname: string) => Promise<boolean>;
}

export function AllowlistManager({ sites, busy, onAdd, onRemove }: AllowlistManagerProps) {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [workingSite, setWorkingSite] = useState<string | null>(null);
  const query = search.trim().toLowerCase();
  const filteredSites = sites.filter((site) => site.toLowerCase().includes(query));

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) {
      setFormError('Enter a website address, such as example.com.');
      return;
    }
    setFormError(null);
    const ok = await onAdd(trimmed);
    if (ok) {
      setInput('');
    } else {
      setFormError('The site could not be added. Check the address and try again.');
    }
  }

  async function handleRemove(site: string): Promise<void> {
    setFormError(null);
    setWorkingSite(site);
    const ok = await onRemove(site);
    setWorkingSite(null);
    if (!ok) {
      setFormError('The site could not be removed. Try again.');
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-2 sm:flex-row">
        <div className="min-w-0 flex-1">
          <label htmlFor="allowlist-input" className="sr-only">
            Add a site to the allowlist
          </label>
          <input
            id="allowlist-input"
            name="allowlist-site"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="example.com"
            className="os-input"
            value={input}
            disabled={busy}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" disabled={busy}>
          Add to allowlist
        </Button>
      </form>

      {formError ? (
        <p role="alert" className="text-xs leading-5 text-[color:var(--os-danger)]">
          {formError}
        </p>
      ) : null}

      <p className="text-xs leading-5 text-[color:var(--os-text-muted)]">
        Sites in this list are not filtered. Adding example.com also covers subdomains such as
        news.example.com. Remove a site here to recover protection after an accidental block.
      </p>

      {sites.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
          No sites are paused. Protection applies to all supported websites.
        </p>
      ) : (
        <>
          <div>
            <label htmlFor="allowlist-search" className="sr-only">
              Search allowlisted sites
            </label>
            <input
              id="allowlist-search"
              type="search"
              className="os-input"
              placeholder="Search allowlisted sites"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <p className="mt-1 text-[11px] text-[color:var(--os-text-muted)]">
              Showing {filteredSites.length} of {sites.length} allowlisted sites.
            </p>
          </div>
          {filteredSites.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[color:var(--os-border)] px-4 py-5 text-center text-xs text-[color:var(--os-text-muted)]">
              No allowlisted sites match this search.
            </p>
          ) : (
            <ul className="space-y-2" aria-label="Allowlisted sites">
              {filteredSites.map((site) => (
                <li
                  key={site}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)] px-3 py-2"
                >
                  <span className="min-w-0 truncate font-mono text-xs text-[color:var(--os-text)]">
                    {site}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || workingSite === site}
                    aria-label={`Remove ${site} from allowlist`}
                    onClick={() => void handleRemove(site)}
                  >
                    {workingSite === site ? 'Removing...' : 'Remove'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
