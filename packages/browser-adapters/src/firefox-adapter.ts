import type { BrowserCapabilities, BrowserTarget } from '@omnishield/shared';
import type { StorageArea } from '@omnishield/storage';
import type { DnrPort } from '@omnishield/filtering';
import { detectBrowserCapabilities } from './capabilities';
import type {
  ActionPort,
  ActiveTab,
  AlarmsPort,
  BrowserAdapter,
  MessageSenderInfo,
  RuntimePort,
  TabsPort,
} from './types';

type AnyRecord = Record<string, unknown>;

function firefoxApi(): AnyRecord {
  const scope = globalThis as unknown as { browser?: AnyRecord; chrome?: AnyRecord };
  const api = scope.browser ?? scope.chrome;
  if (!api) {
    throw new Error('Firefox browser API is not available.');
  }
  return api;
}

function mapTab(tab: AnyRecord): ActiveTab | null {
  if (typeof tab.id !== 'number') {
    return null;
  }
  return {
    id: tab.id,
    url: typeof tab.url === 'string' ? tab.url : null,
    title: typeof tab.title === 'string' ? tab.title : null,
    windowId: typeof tab.windowId === 'number' ? tab.windowId : 0,
  };
}

function mapSender(sender: AnyRecord): MessageSenderInfo {
  const tab = (sender.tab ?? null) as AnyRecord | null;
  return {
    id: typeof sender.id === 'string' ? sender.id : null,
    tabId: tab && typeof tab.id === 'number' ? tab.id : null,
    url:
      typeof sender.url === 'string'
        ? sender.url
        : tab && typeof tab.url === 'string'
          ? tab.url
          : null,
    origin: typeof sender.origin === 'string' ? sender.origin : null,
    frameId: typeof sender.frameId === 'number' ? sender.frameId : null,
  };
}

function createFirefoxStorageArea(api: AnyRecord): StorageArea {
  const storage = api.storage as { local: AnyRecord };
  const local = storage.local;
  return {
    async get(keys) {
      return (await (local.get as (keys: unknown) => Promise<Record<string, unknown>>)(keys)) ?? {};
    },
    async set(items) {
      await (local.set as (items: unknown) => Promise<void>)(items);
    },
    async remove(keys) {
      await (local.remove as (keys: unknown) => Promise<void>)(keys);
    },
  };
}

function createFirefoxTabsPort(api: AnyRecord): TabsPort {
  const tabs = api.tabs as AnyRecord;
  return {
    async queryActiveTab() {
      const result = (await (tabs.query as (query: unknown) => Promise<AnyRecord[]>)({
        active: true,
        lastFocusedWindow: true,
      })) as AnyRecord[];
      const first = result[0];
      return first ? mapTab(first) : null;
    },
    async getTab(tabId) {
      try {
        const tab = (await (tabs.get as (id: number) => Promise<AnyRecord>)(tabId)) as AnyRecord;
        return mapTab(tab);
      } catch {
        return null;
      }
    },
    async queryAllTabs() {
      const result = (await (tabs.query as (query: unknown) => Promise<AnyRecord[]>)({})) as AnyRecord[];
      const mapped: ActiveTab[] = [];
      for (const tab of result) {
        const item = mapTab(tab);
        if (item) {
          mapped.push(item);
        }
      }
      return mapped;
    },
    async sendMessageToTab(tabId, message) {
      return await (tabs.sendMessage as (id: number, payload: unknown) => Promise<unknown>)(
        tabId,
        message,
      );
    },
    onActivated(listener) {
      const event = tabs.onActivated as {
        addListener: (callback: (info: { tabId: number }) => void) => void;
        removeListener: (callback: (info: { tabId: number }) => void) => void;
      };
      const callback = (info: { tabId: number }): void => listener(info.tabId);
      event.addListener(callback);
      return () => event.removeListener(callback);
    },
    onUpdated(listener) {
      const event = tabs.onUpdated as {
        addListener: (
          callback: (tabId: number, changeInfo: { url?: string; status?: string }) => void,
        ) => void;
        removeListener: (
          callback: (tabId: number, changeInfo: { url?: string; status?: string }) => void,
        ) => void;
      };
      const callback = (
        tabId: number,
        changeInfo: { url?: string; status?: string },
      ): void => {
        listener(tabId, { url: changeInfo.url, status: changeInfo.status });
      };
      event.addListener(callback);
      return () => event.removeListener(callback);
    },
  };
}

function createFirefoxActionPort(api: AnyRecord): ActionPort {
  const action = api.action as AnyRecord | undefined;
  return {
    async setBadge(tabId, text, color) {
      if (!action) {
        return;
      }
      if (typeof action.setBadgeText === 'function') {
        await (action.setBadgeText as (details: unknown) => Promise<void>)({ tabId, text });
      }
      if (typeof action.setBadgeBackgroundColor === 'function') {
        await (action.setBadgeBackgroundColor as (details: unknown) => Promise<void>)({
          tabId,
          color,
        });
      }
    },
    async clearBadge(tabId) {
      if (action && typeof action.setBadgeText === 'function') {
        await (action.setBadgeText as (details: unknown) => Promise<void>)({ tabId, text: '' });
      }
    },
  };
}

function createFirefoxRuntimePort(api: AnyRecord): RuntimePort {
  return {
    onMessage(handler) {
      const runtime = api.runtime as AnyRecord;
      const event = runtime.onMessage as {
        addListener: (callback: (message: unknown, sender: AnyRecord) => unknown) => void;
      };
      event.addListener((message: unknown, sender: AnyRecord) => {
        return new Promise((resolve) => {
          let settled = false;
          const sendResponse = (response: unknown): void => {
            if (!settled) {
              settled = true;
              resolve(response);
            }
          };
          const result = handler(message, mapSender(sender), sendResponse);
          if (result !== true && !settled) {
            settled = true;
            resolve(undefined);
          }
        });
      });
    },
    onInstalled(handler) {
      const runtime = api.runtime as AnyRecord;
      const event = runtime.onInstalled as {
        addListener: (callback: (details: { reason?: string }) => void) => void;
      };
      event.addListener((details) => handler({ reason: details.reason ?? 'install' }));
    },
    onStartup(handler) {
      const runtime = api.runtime as AnyRecord;
      const event = runtime.onStartup as { addListener: (callback: () => void) => void };
      event.addListener(() => handler());
    },
    async openPage(path) {
      const runtime = api.runtime as { getURL: (value: string) => string };
      const tabs = api.tabs as { create: (properties: { url: string }) => Promise<unknown> };
      await tabs.create({ url: runtime.getURL(path) });
    },
  };
}

function createFirefoxDnrPort(api: AnyRecord): DnrPort {
  const dnr = api.declarativeNetRequest as AnyRecord | undefined;
  const requireMethod = (name: string): ((...args: unknown[]) => Promise<unknown>) => {
    const method = dnr?.[name];
    if (typeof method !== 'function') {
      throw new Error(`Firefox declarativeNetRequest.${name} is not available.`);
    }
    return method.bind(dnr) as (...args: unknown[]) => Promise<unknown>;
  };

  return {
    async getDynamicRules() {
      const rules = await requireMethod('getDynamicRules')();
      return rules as Awaited<ReturnType<DnrPort['getDynamicRules']>>;
    },
    async getSessionRules() {
      if (!dnr || typeof dnr.getSessionRules !== 'function') {
        throw new Error('Firefox declarativeNetRequest session rules are not available.');
      }
      const rules = await (dnr.getSessionRules as () => Promise<unknown>)();
      return rules as Awaited<ReturnType<DnrPort['getSessionRules']>>;
    },
    async updateDynamicRules(options) {
      await requireMethod('updateDynamicRules')(options);
    },
    async updateSessionRules(options) {
      if (!dnr || typeof dnr.updateSessionRules !== 'function') {
        throw new Error('Firefox declarativeNetRequest session rules are not available.');
      }
      await (dnr.updateSessionRules as (value: unknown) => Promise<void>)(options);
    },
    async getEnabledRulesets() {
      const ids = await requireMethod('getEnabledRulesets')();
      return Array.isArray(ids) ? [...ids] : [];
    },
    async updateEnabledRulesets(options) {
      await requireMethod('updateEnabledRulesets')(options);
    },
    async getAvailableStaticRuleCount() {
      const count = await requireMethod('getAvailableStaticRuleCount')();
      return typeof count === 'number' ? count : 0;
    },
    async isRegexSupported(regex) {
      const result = (await requireMethod('isRegexSupported')({ regex })) as {
        isSupported?: boolean;
        reason?: string;
      };
      return {
        isSupported: Boolean(result.isSupported),
        ...(result.reason === undefined ? {} : { reason: result.reason }),
      };
    },
    onRuleMatchedDebug(listener) {
      const event = dnr?.onRuleMatchedDebug as
        | {
            addListener: (callback: (info: AnyRecord) => void) => void;
            removeListener: (callback: (info: AnyRecord) => void) => void;
          }
        | undefined;
      if (!event || typeof event.addListener !== 'function') {
        return () => undefined;
      }
      const callback = (info: AnyRecord): void => {
        const rule = (info.rule ?? {}) as AnyRecord;
        const request = (info.request ?? {}) as AnyRecord;
        listener({
          ruleId: typeof rule.ruleId === 'number' ? rule.ruleId : 0,
          rulesetId: typeof rule.rulesetId === 'string' ? rule.rulesetId : 'unknown',
          tabId: typeof request.tabId === 'number' ? request.tabId : null,
          url: typeof request.url === 'string' ? request.url : '',
          ...(typeof request.type === 'string' ? { requestType: request.type } : {}),
        });
      };
      event.addListener(callback);
      return () => event.removeListener(callback);
    },
  };
}

function probeCapabilities(api: AnyRecord, buildTarget?: BrowserTarget): BrowserCapabilities {
  const runtime = api.runtime as { getManifest?: () => { manifest_version?: number } } | undefined;
  const manifest = runtime?.getManifest?.() ?? {};
  const dnr = api.declarativeNetRequest as AnyRecord | undefined;
  const dnrMethods: Record<string, boolean> = {
    staticRulesets:
      typeof dnr?.getEnabledRulesets === 'function' &&
      typeof dnr?.updateEnabledRulesets === 'function',
    dynamicRules:
      typeof dnr?.getDynamicRules === 'function' && typeof dnr?.updateDynamicRules === 'function',
    sessionRules:
      typeof dnr?.getSessionRules === 'function' && typeof dnr?.updateSessionRules === 'function',
    regexRules: typeof dnr?.isRegexSupported === 'function',
    redirectTransform: Boolean(dnr),
    debugFeedback: typeof (dnr?.onRuleMatchedDebug as { addListener?: unknown } | undefined)?.addListener === 'function',
  };
  const quotas: Record<string, number> = {};
  const readQuota = (key: string, target: keyof NonNullable<Parameters<typeof detectBrowserCapabilities>[0]['runtime']['dnrQuotas']>): void => {
    const value = dnr?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      quotas[target] = value;
    }
  };
  readQuota('MAX_NUMBER_OF_STATIC_RULES', 'maxStaticRules');
  readQuota('MAX_NUMBER_OF_DYNAMIC_RULES', 'maxDynamicRules');
  readQuota('MAX_NUMBER_OF_SESSION_RULES', 'maxSessionRules');
  readQuota('MAX_NUMBER_OF_REGEX_RULES', 'maxRegexRules');
  readQuota('MAX_NUMBER_OF_ENABLED_STATIC_RULESETS', 'maxEnabledStaticRulesets');

  const scope = globalThis as unknown as { navigator?: { userAgent?: string } };
  return detectBrowserCapabilities({
    manifestVersion: manifest.manifest_version ?? 0,
    userAgent: scope.navigator?.userAgent ?? '',
    buildTarget: buildTarget ?? 'firefox',
    runtime: {
      storage: Boolean((api.storage as AnyRecord | undefined)?.local),
      tabs: Boolean(api.tabs),
      action: Boolean(api.action),
      dnr: Boolean(dnr),
      dnrMethods,
      dnrQuotas: quotas,
      permissionsRequest: typeof (api.permissions as AnyRecord | undefined)?.request === 'function',
    },
  });
}

function createFirefoxAlarmsPort(api: AnyRecord): AlarmsPort | undefined {
  const alarms = api.alarms as AnyRecord | undefined;
  if (
    !alarms ||
    typeof alarms.create !== 'function' ||
    typeof alarms.get !== 'function' ||
    !alarms.onAlarm
  ) {
    return undefined;
  }
  return {
    create(name, info) {
      return (alarms.create as (name: string, info: unknown) => Promise<void> | void)(name, info);
    },
    async get(name) {
      const alarm = await (alarms.get as (name: string) => Promise<{ name?: string } | undefined>)(name);
      return alarm ? { name: alarm.name ?? name } : undefined;
    },
    onAlarm(listener) {
      const event = alarms.onAlarm as {
        addListener: (callback: (alarm: { name?: string }) => void) => void;
      };
      event.addListener((alarm) => {
        if (alarm.name) listener(alarm.name);
      });
    },
  };
}

export function createFirefoxAdapter(options: { target?: BrowserTarget } = {}): BrowserAdapter {
  const api = firefoxApi();
  const capabilities = probeCapabilities(api, options.target);
  const runtime = api.runtime as { id?: string };
  const alarms = createFirefoxAlarmsPort(api);
  return {
    extensionId: runtime.id ?? '',
    getCapabilities: () => ({ ...capabilities, networkFiltering: { ...capabilities.networkFiltering } }),
    storage: createFirefoxStorageArea(api),
    tabs: createFirefoxTabsPort(api),
    action: createFirefoxActionPort(api),
    runtime: createFirefoxRuntimePort(api),
    dnr: createFirefoxDnrPort(api),
    ...(alarms ? { alarms } : {}),
  };
}
