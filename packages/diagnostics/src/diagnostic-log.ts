import {
  isDiagnosticLevel,
  isRuleCategory,
  type DiagnosticEvent,
  type DiagnosticInput,
} from '@omnishield/shared';
import { StorageError, type StorageArea } from '@omnishield/storage';

export const DIAGNOSTICS_KEY = 'omnishield.diagnostics';
export const MAX_DIAGNOSTIC_EVENTS = 100;

export interface DiagnosticLogOptions {
  now?: () => Date;
  maxEvents?: number;
}

function sanitizeEvent(value: unknown): DiagnosticEvent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    record.id.length === 0 ||
    record.id.length > 128 ||
    typeof record.timestamp !== 'string' ||
    !isDiagnosticLevel(record.level) ||
    typeof record.code !== 'string' ||
    record.code.length === 0 ||
    typeof record.message !== 'string'
  ) {
    return null;
  }
  const event: DiagnosticEvent = {
    id: record.id,
    timestamp: record.timestamp.slice(0, 64),
    level: record.level,
    code: record.code.slice(0, 128),
    message: record.message.slice(0, 1000),
  };
  if (
    typeof record.ruleId === 'number' &&
    Number.isInteger(record.ruleId) &&
    record.ruleId >= 0
  ) {
    event.ruleId = record.ruleId;
  }
  if (typeof record.rulesetId === 'string' && record.rulesetId.length <= 128) {
    event.rulesetId = record.rulesetId;
  }
  if (isRuleCategory(record.category)) {
    event.category = record.category;
  }
  if (typeof record.sourceList === 'string' && record.sourceList.length <= 512) {
    event.sourceList = record.sourceList;
  }
  if (typeof record.site === 'string' && record.site.length <= 253) {
    event.site = record.site;
  }
  if (typeof record.reason === 'string' && record.reason.length <= 512) {
    event.reason = record.reason;
  }
  if (typeof record.requestType === 'string' && record.requestType.length <= 64) {
    event.requestType = record.requestType;
  }
  if (Array.isArray(record.removedParams) && record.removedParams.length <= 50) {
    const params = record.removedParams.filter(
      (item): item is string =>
        typeof item === 'string' && item.length > 0 && item.length <= 128,
    );
    if (params.length === record.removedParams.length) {
      event.removedParams = params;
    }
  }
  return event;
}

function sanitizeEvents(raw: unknown): DiagnosticEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const events: DiagnosticEvent[] = [];
  for (const item of raw) {
    const event = sanitizeEvent(item);
    if (event) {
      events.push(event);
    }
  }
  return events;
}

/**
 * Local diagnostics log stored in extension storage.
 * The service worker keeps no authoritative copy in memory.
 */
export class DiagnosticLog {
  private readonly now: () => Date;
  private readonly maxEvents: number;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly area: StorageArea,
    options: DiagnosticLogOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.maxEvents = options.maxEvents ?? MAX_DIAGNOSTIC_EVENTS;
  }

  private async readEvents(): Promise<DiagnosticEvent[]> {
    let record: Record<string, unknown>;
    try {
      record = await this.area.get(DIAGNOSTICS_KEY);
    } catch (error) {
      throw new StorageError('Could not read diagnostics.', error);
    }
    return sanitizeEvents(record[DIAGNOSTICS_KEY]);
  }

  private async writeEvents(events: DiagnosticEvent[]): Promise<void> {
    try {
      await this.area.set({ [DIAGNOSTICS_KEY]: events });
    } catch (error) {
      throw new StorageError('Could not save diagnostics.', error);
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.writeQueue.then(task, task);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async list(): Promise<DiagnosticEvent[]> {
    return this.readEvents();
  }

  record(input: DiagnosticInput): Promise<DiagnosticEvent> {
    return this.enqueue(async () => {
      const events = await this.readEvents();
      const event: DiagnosticEvent = {
        id: crypto.randomUUID(),
        timestamp: this.now().toISOString(),
        level: input.level,
        code: input.code.slice(0, 128),
        message: input.message.slice(0, 1000),
        ...(input.ruleId !== undefined ? { ruleId: input.ruleId } : {}),
        ...(input.rulesetId !== undefined ? { rulesetId: input.rulesetId } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.sourceList !== undefined ? { sourceList: input.sourceList } : {}),
        ...(input.site !== undefined ? { site: input.site } : {}),
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.requestType !== undefined ? { requestType: input.requestType } : {}),
        ...(input.removedParams !== undefined
          ? {
              removedParams: input.removedParams.filter(
                (item) => typeof item === 'string' && item.length > 0 && item.length <= 128,
              ),
            }
          : {}),
      };
      if (event.removedParams && event.removedParams.length > 50) {
        event.removedParams = event.removedParams.slice(0, 50);
      }
      events.push(event);
      await this.writeEvents(events.slice(-this.maxEvents));
      return event;
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      await this.writeEvents([]);
    });
  }
}
