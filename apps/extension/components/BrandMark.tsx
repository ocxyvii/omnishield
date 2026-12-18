export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="9" fill="var(--os-accent-soft)" />
      <path
        d="M16 5.5 25 9v6.4c0 5.4-3.6 9.4-9 11.1-5.4-1.7-9-5.7-9-11.1V9l9-3.5Z"
        fill="none"
        stroke="var(--os-accent)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="m11.8 16 2.9 2.9 5.6-6"
        fill="none"
        stroke="var(--os-accent-strong)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <BrandMark size={compact ? 30 : 32} />
      <div className="leading-tight">
        <p className="text-sm font-semibold tracking-tight text-[color:var(--os-text)]">
          OmniShield
        </p>
        <p className="text-[11px] text-[color:var(--os-text-muted)]">by OmniTrust Africa</p>
      </div>
    </div>
  );
}
