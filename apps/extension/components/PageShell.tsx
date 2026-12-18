import type { ReactNode } from 'react';
import { BrandLockup } from './BrandMark';

type PageKey = 'dashboard' | 'settings' | 'onboarding';

interface PageShellProps {
  active: PageKey;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ key: 'dashboard' | 'settings'; label: string; href: string }> = [
  { key: 'dashboard', label: 'Dashboard', href: 'dashboard.html' },
  { key: 'settings', label: 'Settings', href: 'options.html' },
];

export function PageShell({ active, title, subtitle, children }: PageShellProps) {
  return (
    <div className="os-page">
      <header className="border-b border-[color:var(--os-border)] bg-[color:var(--os-bg-elevated)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <a href="dashboard.html" className="no-underline">
            <BrandLockup />
          </a>
          <nav aria-label="Main navigation" className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.key}
                href={item.href}
                className="os-nav-link"
                aria-current={active === item.key ? 'page' : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-[color:var(--os-text)]">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[color:var(--os-text-muted)]">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="space-y-6">{children}</div>
      </main>

      <footer className="mx-auto w-full max-w-5xl px-5 pb-8">
        <p className="border-t border-[color:var(--os-border)] pt-5 text-xs leading-5 text-[color:var(--os-text-muted)]">
          OmniShield by OmniTrust Africa. Settings and diagnostics stay in this browser. No
          account is required.
        </p>
      </footer>
    </div>
  );
}
