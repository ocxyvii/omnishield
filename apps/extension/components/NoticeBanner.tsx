interface NoticeBannerProps {
  message: string;
  onDismiss: () => void;
}

export function NoticeBanner({ message, onDismiss }: NoticeBannerProps) {
  return (
    <div role="status" className="os-notice flex items-start gap-3">
      <span aria-hidden="true" className="mt-0.5 font-bold">
        ✓
      </span>
      <p className="min-w-0 flex-1">{message}</p>
      <button type="button" className="os-link-button shrink-0" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
