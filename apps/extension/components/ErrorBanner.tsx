import type { ReactNode } from 'react';

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
  children?: ReactNode;
}

export function ErrorBanner({ message, onRetry, children }: ErrorBannerProps) {
  return (
    <div role="alert" className="os-alert flex items-start gap-3">
      <span aria-hidden="true" className="mt-0.5 font-bold">
        !
      </span>
      <div className="min-w-0 flex-1">
        <p>{message}</p>
        {children}
      </div>
      {onRetry ? (
        <button type="button" className="os-link-button shrink-0" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}
