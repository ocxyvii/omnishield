import type { StorageArea } from '@omnishield/storage';

/**
 * In-memory StorageArea with failure controls and value cloning.
 * It behaves like chrome.storage.local: values are serialized copies.
 */
export class MemoryStorageArea implements StorageArea {
  private readonly data = new Map<string, unknown>();
  failAllGets = false;
  failAllSets = false;
  failNextGet: Error | null = null;
  failNextSet: Error | null = null;

  async get(keys: string | string[] | null): Promise<Record<string, unknown>> {
    if (this.failNextGet) {
      const error = this.failNextGet;
      this.failNextGet = null;
      throw error;
    }
    if (this.failAllGets) {
      throw new Error('storage area is unavailable for reads');
    }
    const result: Record<string, unknown> = {};
    const list = keys === null ? [...this.data.keys()] : Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      if (this.data.has(key)) {
        result[key] = structuredClone(this.data.get(key));
      }
    }
    return result;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    if (this.failNextSet) {
      const error = this.failNextSet;
      this.failNextSet = null;
      throw error;
    }
    if (this.failAllSets) {
      throw new Error('storage area is unavailable for writes');
    }
    for (const [key, value] of Object.entries(items)) {
      this.data.set(key, structuredClone(value));
    }
  }

  async remove(keys: string | string[]): Promise<void> {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      this.data.delete(key);
    }
  }

  setRaw(key: string, value: unknown): void {
    this.data.set(key, structuredClone(value));
  }

  raw(key: string): unknown {
    return structuredClone(this.data.get(key));
  }
}
