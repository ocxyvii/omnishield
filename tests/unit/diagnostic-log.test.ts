import { describe, expect, it } from 'vitest';
import { DIAGNOSTICS_KEY, DiagnosticLog } from '@omnishield/diagnostics';
import { StorageError } from '@omnishield/storage';
import { MemoryStorageArea } from '../helpers/memory-storage';

const FIXED_TIME = new Date('2026-12-15T10:00:00.000Z');

describe('DiagnosticLog', () => {
  it('records events in order with timestamps', async () => {
    const area = new MemoryStorageArea();
    const log = new DiagnosticLog(area, { now: () => FIXED_TIME });
    const first = await log.record({
      level: 'info',
      code: 'TEST_EVENT',
      message: 'First event.',
    });
    await log.record({ level: 'warn', code: 'WARN_EVENT', message: 'Second event.' });

    expect(first).toMatchObject({
      timestamp: FIXED_TIME.toISOString(),
      level: 'info',
      code: 'TEST_EVENT',
      message: 'First event.',
    });
    expect(typeof first.id).toBe('string');
    const events = await log.list();
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.code)).toEqual(['TEST_EVENT', 'WARN_EVENT']);
  });

  it('caps stored events and drops the oldest first', async () => {
    const area = new MemoryStorageArea();
    const log = new DiagnosticLog(area, { maxEvents: 3, now: () => FIXED_TIME });
    for (let index = 0; index < 5; index += 1) {
      await log.record({ level: 'info', code: `EVENT_${index}`, message: `Event ${index}.` });
    }
    const events = await log.list();
    expect(events.map((event) => event.code)).toEqual(['EVENT_2', 'EVENT_3', 'EVENT_4']);
  });

  it('clears events', async () => {
    const area = new MemoryStorageArea();
    const log = new DiagnosticLog(area);
    await log.record({ level: 'info', code: 'TEST_EVENT', message: 'Event.' });
    await log.clear();
    await expect(log.list()).resolves.toEqual([]);
  });

  it('drops corrupted events from storage', async () => {
    const area = new MemoryStorageArea();
    area.setRaw(DIAGNOSTICS_KEY, [
      { id: 'ok', timestamp: FIXED_TIME.toISOString(), level: 'info', code: 'OK', message: 'Fine.' },
      { id: 'bad', timestamp: 'x', level: 'loud', code: 5 },
      null,
      'text',
    ]);
    const log = new DiagnosticLog(area);
    const events = await log.list();
    expect(events).toHaveLength(1);
    expect(events[0]?.code).toBe('OK');
  });

  it('keeps and sanitizes matching metadata on events', async () => {
    const area = new MemoryStorageArea();
    area.setRaw(DIAGNOSTICS_KEY, [
      {
        id: 'blocked',
        timestamp: FIXED_TIME.toISOString(),
        level: 'info',
        code: 'REQUEST_BLOCKED',
        message: 'Blocked a request.',
        ruleId: 42,
        rulesetId: 'tracking',
        category: 'tracking',
        sourceList: 'OmniShield Demo Tracking List',
        site: 'example.com',
        reason: 'Matched static tracking rule',
        requestType: 'script',
      },
      {
        id: 'invalid-meta',
        timestamp: FIXED_TIME.toISOString(),
        level: 'info',
        code: 'REQUEST_BLOCKED',
        message: 'Blocked a request.',
        ruleId: -1,
        rulesetId: 'x'.repeat(200),
        category: 'unknown',
        sourceList: 7,
        site: 'y'.repeat(300),
      },
    ]);
    const log = new DiagnosticLog(area);
    const events = await log.list();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      ruleId: 42,
      rulesetId: 'tracking',
      category: 'tracking',
      sourceList: 'OmniShield Demo Tracking List',
      site: 'example.com',
      reason: 'Matched static tracking rule',
      requestType: 'script',
    });
    expect(events[1]).not.toHaveProperty('ruleId');
    expect(events[1]).not.toHaveProperty('category');
    expect(events[1]).not.toHaveProperty('site');
  });

  it('turns storage failures into StorageError', async () => {
    const area = new MemoryStorageArea();
    area.failAllGets = true;
    const log = new DiagnosticLog(area);
    await expect(log.list()).rejects.toBeInstanceOf(StorageError);
    await expect(
      log.record({ level: 'info', code: 'TEST_EVENT', message: 'Event.' }),
    ).rejects.toBeInstanceOf(StorageError);
  });
});
