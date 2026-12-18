interface ToggleProps {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  busy?: boolean;
}

export function Toggle({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
  busy = false,
}: ToggleProps) {
  const labelId = `${id}-label`;
  const descriptionId = description ? `${id}-description` : undefined;

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label
          id={labelId}
          htmlFor={id}
          className="block cursor-pointer text-sm font-semibold leading-5 text-[color:var(--os-text)]"
        >
          {label}
        </label>
        {description ? (
          <p
            id={descriptionId}
            className="mt-1 text-xs leading-5 text-[color:var(--os-text-muted)]"
          >
            {description}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
        className="os-toggle mt-0.5"
      >
        <span className="os-toggle-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
