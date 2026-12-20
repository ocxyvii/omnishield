import type {
  FilterUpdateChangelogEntry,
  FilterUpdateHistoryEntry,
  FilterUpdateStep,
  RuleCategory,
  UpdateOutcome,
  UpdateTrigger,
} from '@omnishield/shared';

export const FILTER_UPDATE_STATE_KEY = 'omnishield.filtering.updates.v1';
export const FILTER_UPDATE_INTERVAL_HOURS = 12;
export const FILTER_UPDATE_RETRY_BASE_MINUTES = 5;
export const FILTER_UPDATE_RETRY_MAX_MINUTES = 240;
export const FILTER_UPDATE_MAX_HISTORY = 50;
export const FILTER_UPDATE_MAX_CHANGELOG = 50;

export interface StoredRetryState {
  attempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
}

export interface StoredUpdateState {
  schemaVersion: 1;
  lastScheduledCheckAt: string | null;
  lastManualCheckAt: string | null;
  nextScheduledCheckAt: string | null;
  retry: Record<string, StoredRetryState>;
  history: FilterUpdateHistoryEntry[];
  changelog: FilterUpdateChangelogEntry[];
}

export const UPDATE_STEP_NAMES = [
  'schedule',
  'retrieve',
  'validate-response',
  'integrity-format',
  'parse-rules',
  'duplicates-unsupported',
  'compile-rules',
  'validate-capacity',
  'deploy',
  'verify-deployment',
  'preserve-last-good',
  'record-result',
] as const;

export type UpdateStepName = (typeof UPDATE_STEP_NAMES)[number];

export function createUpdateSteps(): FilterUpdateStep[] {
  return UPDATE_STEP_NAMES.map((step) => ({ step, status: 'skipped', detail: 'Not reached.' }));
}

export function setUpdateStep(
  steps: FilterUpdateStep[],
  step: UpdateStepName,
  status: FilterUpdateStep['status'],
  detail: string,
): void {
  const entry = steps.find((item) => item.step === step);
  if (entry) {
    entry.status = status;
    entry.detail = detail;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength ? value : null;
}

function safeIso(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

const OUTCOMES: readonly UpdateOutcome[] = [
  'updated',
  'unchanged',
  'failed',
  'skipped-offline',
  'skipped-backoff',
  'skipped-no-url-lists',
];

function sanitizeStep(raw: unknown): FilterUpdateStep | null {
  if (!isRecord(raw)) return null;
  const step = safeString(raw.step, 64);
  const detail = typeof raw.detail === 'string' ? raw.detail.slice(0, 500) : null;
  const status = raw.status;
  if (
    !step ||
    detail === null ||
    (status !== 'ok' && status !== 'unchanged' && status !== 'skipped' && status !== 'failed')
  ) {
    return null;
  }
  return { step, status, detail };
}

function sanitizeHistoryEntry(raw: unknown): FilterUpdateHistoryEntry | null {
  if (!isRecord(raw)) return null;
  const id = safeString(raw.id, 128);
  const listId = safeString(raw.listId, 128);
  const listTitle = safeString(raw.listTitle, 256);
  const trigger = raw.trigger === 'manual' || raw.trigger === 'scheduled' ? raw.trigger : null;
  const startedAt = safeIso(raw.startedAt);
  const finishedAt = safeIso(raw.finishedAt);
  const outcome = typeof raw.outcome === 'string' && (OUTCOMES as readonly string[]).includes(raw.outcome)
    ? (raw.outcome as UpdateOutcome)
    : null;
  if (!id || !listId || !listTitle || !trigger || !startedAt || !finishedAt || !outcome) return null;
  if (!Array.isArray(raw.steps) || raw.steps.length > 20) return null;
  const steps = raw.steps.map(sanitizeStep).filter((item): item is FilterUpdateStep => item !== null);
  if (steps.length !== raw.steps.length) return null;
  return {
    id,
    listId,
    listTitle,
    trigger,
    startedAt,
    finishedAt,
    outcome,
    versionBefore: typeof raw.versionBefore === 'string' ? raw.versionBefore.slice(0, 256) : null,
    versionAfter: typeof raw.versionAfter === 'string' ? raw.versionAfter.slice(0, 256) : null,
    changed: raw.changed === true,
    steps,
    error: typeof raw.error === 'string' ? raw.error.slice(0, 500) : null,
  };
}

function sanitizeChangelogEntry(raw: unknown): FilterUpdateChangelogEntry | null {
  if (!isRecord(raw)) return null;
  const timestamp = safeIso(raw.timestamp);
  const listId = safeString(raw.listId, 128);
  const listTitle = safeString(raw.listTitle, 256);
  const summary = safeString(raw.summary, 500);
  if (!timestamp || !listId || !listTitle || !summary) return null;
  return {
    timestamp,
    listId,
    listTitle,
    versionBefore: typeof raw.versionBefore === 'string' ? raw.versionBefore.slice(0, 256) : null,
    versionAfter: typeof raw.versionAfter === 'string' ? raw.versionAfter.slice(0, 256) : null,
    summary,
  };
}

export function defaultUpdateState(): StoredUpdateState {
  return {
    schemaVersion: 1,
    lastScheduledCheckAt: null,
    lastManualCheckAt: null,
    nextScheduledCheckAt: null,
    retry: {},
    history: [],
    changelog: [],
  };
}

export function sanitizeUpdateState(raw: unknown): StoredUpdateState {
  const base = defaultUpdateState();
  if (!isRecord(raw)) return base;
  const retry: Record<string, StoredRetryState> = {};
  if (isRecord(raw.retry)) {
    for (const [id, value] of Object.entries(raw.retry)) {
      if (
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id) ||
        id === '__proto__' ||
        id === 'constructor' ||
        id === 'prototype' ||
        id in Object.prototype
      ) {
        continue;
      }
      if (!isRecord(value)) continue;
      const attempts =
        typeof value.attempts === 'number' && Number.isInteger(value.attempts) && value.attempts >= 0 && value.attempts <= 100
          ? value.attempts
          : 0;
      retry[id] = {
        attempts,
        nextRetryAt: safeIso(value.nextRetryAt),
        lastError: typeof value.lastError === 'string' ? value.lastError.slice(0, 500) : null,
      };
      if (Object.keys(retry).length >= 200) break;
    }
  }
  const history = Array.isArray(raw.history)
    ? raw.history
        .map(sanitizeHistoryEntry)
        .filter((item): item is FilterUpdateHistoryEntry => item !== null)
        .slice(0, FILTER_UPDATE_MAX_HISTORY)
    : [];
  const changelog = Array.isArray(raw.changelog)
    ? raw.changelog
        .map(sanitizeChangelogEntry)
        .filter((item): item is FilterUpdateChangelogEntry => item !== null)
        .slice(0, FILTER_UPDATE_MAX_CHANGELOG)
    : [];
  return {
    schemaVersion: 1,
    lastScheduledCheckAt: safeIso(raw.lastScheduledCheckAt),
    lastManualCheckAt: safeIso(raw.lastManualCheckAt),
    nextScheduledCheckAt: safeIso(raw.nextScheduledCheckAt),
    retry,
    history,
    changelog,
  };
}

export function updateRetryDelayMinutes(attempts: number): number {
  const exponent = Math.max(0, Math.min(attempts - 1, 10));
  return Math.min(FILTER_UPDATE_RETRY_MAX_MINUTES, FILTER_UPDATE_RETRY_BASE_MINUTES * 2 ** exponent);
}

export function updateHistoryId(nowMs: number, listId: string): string {
  return `upd-${nowMs.toString(36)}-${listId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'list'}`;
}

export function updateOutcomeLabel(outcome: UpdateOutcome): string {
  switch (outcome) {
    case 'updated':
      return 'Updated';
    case 'unchanged':
      return 'Unchanged';
    case 'failed':
      return 'Failed';
    case 'skipped-offline':
      return 'Skipped offline';
    case 'skipped-backoff':
      return 'Waiting for retry';
    case 'skipped-no-url-lists':
      return 'No URL lists';
  }
}

export type UpdateRuleCategory = RuleCategory;
export type UpdateTriggerType = UpdateTrigger;
