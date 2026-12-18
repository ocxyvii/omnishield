import { describe, expect, it } from 'vitest';
import {
  FILTER_UPDATE_INTERVAL_HOURS,
  FilterEngine,
  type FilterFetch,
  type FilterFetchResponse,
} from '@omnishield/filtering';
import { FakeDnrPort } from '../helpers/fake-dnr';
import { MemoryStorageArea } from '../helpers/memory-storage';

const LIST_V1 = '[Adblock Plus 2.0]\n! Title: Update Test List\n! Version: 1\n/update/v1.js$script\n';
const LIST_V2 = '[Adblock Plus 2.0]\n! Title: Update Test List\n! Version: 2\n/update/v2.js$script\n';

function makeResponse(
  body: string,
  options: { status?: number; url?: string; headers?: Record<string, string> } = {},
): FilterFetchResponse {
  const status = options.status ?? 200;
  const headers = new Map(
    Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    ...(options.url ? { url: options.url } : {}),
    headers: { get: (name) => headers.get(name.toLowerCase()) ?? null },
    text: async () => body,
  };
}

function createHarness() {
  const storage = new MemoryStorageArea();
  const dnr = new FakeDnrPort();
  let now = new Date('2026-12-17T10:00:00.000Z');
  let online = true;
  let fetchImpl: FilterFetch = async () =>
    makeResponse(LIST_V1, { url: 'https://lists.example.test/update.txt' });
  const events: Array<{ level: string; code: string; message: string }> = [];
  const engine = new FilterEngine({
    storage,
    dnr,
    now: () => now,
    isOnline: () => online,
    fetch: (url, init) => fetchImpl(url, init),
    recordEvent: (event) => {
      events.push(event);
    },
  });
  return {
    storage,
    dnr,
    engine,
    events,
    setFetch(next: FilterFetch) {
      fetchImpl = next;
    },
    setOnline(value: boolean) {
      online = value;
    },
    advanceMinutes(minutes: number) {
      now = new Date(now.getTime() + minutes * 60_000);
    },
    now: () => now,
  };
}

async function addUrlList(engine: FilterEngine): Promise<string> {
  await engine.initialize();
  await engine.addSubscriptionUrl('https://lists.example.test/update.txt', 'advertising');
  const state = await engine.getState();
  return state.subscriptions.find((item) => item.sourceType === 'url')!.id;
}

describe('filter update service', () => {
  it('checks schedule, validates, deploys, records history and skips unchanged content', async () => {
    const harness = createHarness();
    const id = await addUrlList(harness.engine);
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v1.js']);

    harness.setFetch(async () => makeResponse(LIST_V2, { url: 'https://lists.example.test/update.txt' }));
    await harness.engine.runFilterUpdates('manual');
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v2.js']);

    let centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({
      listId: id,
      trigger: 'manual',
      outcome: 'updated',
      changed: true,
      versionBefore: '1',
      versionAfter: '2',
      error: null,
    });
    expect(centre.history[0]?.steps.map((step) => step.step)).toEqual([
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
    ]);
    expect(centre.history[0]?.steps.every((step) => step.status === 'ok')).toBe(true);
    expect(centre.changelog[0]).toMatchObject({
      listId: id,
      versionBefore: '1',
      versionAfter: '2',
    });
    expect(centre.changelog[0]?.summary).toContain('Updated from 1 to 2');
    expect(centre.retry).toEqual([]);

    // Same content again is validated but not deployed a second time.
    await harness.engine.runFilterUpdates('manual');
    centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({ outcome: 'unchanged', changed: false });
    expect(
      centre.history[0]?.steps.find((step) => step.step === 'deploy'),
    ).toMatchObject({ status: 'skipped' });
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v2.js']);
    expect(centre.changelog).toHaveLength(1);
    expect(centre.schedule.intervalHours).toBe(FILTER_UPDATE_INTERVAL_HOURS);
    expect(centre.schedule.retryMaxMinutes).toBe(240);
  });

  it('handles HTTP 304 as unchanged and keeps last-known-good rules', async () => {
    const harness = createHarness();
    await addUrlList(harness.engine);
    harness.setFetch(async () => makeResponse('', { status: 304 }));
    await harness.engine.runFilterUpdates('manual');
    const centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({ outcome: 'unchanged', changed: false });
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v1.js']);
  });

  it('applies exponential retry backoff and avoids extra upstream requests', async () => {
    const harness = createHarness();
    const id = await addUrlList(harness.engine);
    let calls = 0;
    harness.setFetch(async () => {
      calls += 1;
      throw new Error('network down');
    });

    await harness.engine.runFilterUpdates('manual');
    let centre = await harness.engine.getUpdateCentreState();
    expect(calls).toBe(1);
    expect(centre.history[0]).toMatchObject({ listId: id, outcome: 'failed' });
    expect(centre.history[0]?.steps.find((step) => step.step === 'retrieve')).toMatchObject({
      status: 'failed',
    });
    expect(centre.retry[0]).toMatchObject({ listId: id, attempts: 1 });
    const firstRetry = Date.parse(centre.retry[0]!.nextRetryAt!);
    expect(firstRetry - harness.now().getTime()).toBe(5 * 60_000);
    expect(await harness.engine.getState()).toMatchObject({
      stats: { dynamicRuleCount: 1 },
    });

    // A scheduled check before the retry time makes no request.
    harness.advanceMinutes(2);
    await harness.engine.runScheduledUpdates();
    expect(calls).toBe(1);

    // At the retry time it makes one request and backs off to 10 minutes.
    harness.advanceMinutes(4);
    await harness.engine.runScheduledUpdates();
    expect(calls).toBe(2);
    centre = await harness.engine.getUpdateCentreState();
    expect(centre.retry[0]).toMatchObject({ listId: id, attempts: 2 });
    const secondRetry = Date.parse(centre.retry[0]!.nextRetryAt!);
    expect(secondRetry - harness.now().getTime()).toBe(10 * 60_000);
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v1.js']);
  });

  it('skips network requests while offline and keeps core blocking active', async () => {
    const harness = createHarness();
    await addUrlList(harness.engine);
    let calls = 0;
    harness.setFetch(async () => {
      calls += 1;
      return makeResponse(LIST_V2);
    });
    harness.setOnline(false);
    await harness.engine.runFilterUpdates('manual');
    expect(calls).toBe(0);
    const centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({ outcome: 'skipped-offline' });
    expect(centre.history[0]?.steps.find((step) => step.step === 'retrieve')).toMatchObject({
      status: 'skipped',
    });
    expect(harness.dnr.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/update/v1.js']);
  });

  it('restores the last-known-good content and rules when deployment fails', async () => {
    const harness = createHarness();
    const id = await addUrlList(harness.engine);
    const beforeRules = structuredClone(harness.dnr.dynamicRules);
    harness.setFetch(async () => makeResponse(LIST_V2));
    harness.dnr.failNextUpdateDynamicRules = new Error('dynamic rule quota reached');

    await harness.engine.runFilterUpdates('manual');
    const state = await harness.engine.getState();
    const record = state.subscriptions.find((item) => item.id === id);
    expect(record).toMatchObject({
      version: '1',
      status: 'update-failed',
    });
    expect(record?.lastError).toContain('Deployment failed');
    expect(harness.dnr.dynamicRules).toEqual(beforeRules);

    const centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({ outcome: 'failed', changed: false });
    expect(centre.history[0]?.steps.find((step) => step.step === 'deploy')).toMatchObject({
      status: 'failed',
    });
    expect(
      centre.history[0]?.steps.find((step) => step.step === 'preserve-last-good'),
    ).toMatchObject({ status: 'ok' });
    expect(centre.changelog).toEqual([]);
    expect(centre.retry[0]).toMatchObject({ listId: id, attempts: 1 });
  });

  it('schedules the next check and handles a run with no URL lists', async () => {
    const harness = createHarness();
    await harness.engine.initialize();
    await harness.engine.runScheduledUpdates();
    const centre = await harness.engine.getUpdateCentreState();
    expect(centre.history[0]).toMatchObject({ outcome: 'skipped-no-url-lists' });
    expect(centre.schedule.lastScheduledCheckAt).toBe(harness.now().toISOString());
    expect(Date.parse(centre.schedule.nextScheduledCheckAt) - harness.now().getTime()).toBe(
      FILTER_UPDATE_INTERVAL_HOURS * 3_600_000,
    );
  });
});
