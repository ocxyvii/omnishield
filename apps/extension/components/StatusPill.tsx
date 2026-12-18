import type { ProtectionStatus } from '@omnishield/shared';

const LABELS: Record<ProtectionStatus, string> = {
  protected: 'Protected',
  'paused-global': 'Global protection off',
  'paused-site': 'Paused on this site',
  unsupported: 'Not available',
};

export function StatusPill({ status }: { status: ProtectionStatus }) {
  return <span className={`os-pill os-pill-${status}`}>{LABELS[status]}</span>;
}
