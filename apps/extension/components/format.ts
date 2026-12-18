import type { UnsupportedReason } from '@omnishield/shared';

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(date);
}

export function describeUnsupportedReason(reason: UnsupportedReason | null): string {
  switch (reason) {
    case 'unsupported-scheme':
      return 'Browser pages and non-web addresses cannot be filtered by an extension.';
    case 'restricted-host':
      return 'Chrome Web Store pages do not allow extension scripts or filtering.';
    case 'no-active-tab':
      return 'No active tab was found. Open a website and try again.';
    case 'tab-unavailable':
      return 'The active tab could not be read. Reload the extension and try again.';
    case 'invalid-url':
      return 'The page address is not a valid website address.';
    default:
      return 'This page is not a regular website, so protection is not available.';
  }
}
