import type { DnrPort } from '@omnishield/filtering';
import type { BrowserCapabilities, BrowserTarget } from '@omnishield/shared';
import type { StorageArea } from '@omnishield/storage';
import { detectBrowserCapabilities } from './capabilities';
import { createBrowserClient } from './extension-api';
import type {
  ActionPort,
  ActiveTab,
  AlarmsPort,
  BrowserAdapter,
  ExtensionClient,
  MessageSenderInfo,
  RuntimePort,
  TabsPort,
} from './types';

function readRuntimeError(): Error | null {
  const error = chrome.runtime.lastError;
  return error ? new Error(error.message ?? 'Chrome runtime error') : null;
}

function mapTab(tab: chrome.tabs.Tab): ActiveTab | null {
  if (typeof tab.id !== 'number') {
    return null;
  }
  return {
    id: tab.id,
    url: tab.url ?? null,
    title: tab.title ?? null,
    windowId: tab.windowId,
  };
}

function mapSender(sender: chrome.runtime.MessageSender): MessageSenderInfo {
  return {
    id: sender.id ?? null,
    tabId: sender.tab?.id ?? null,
    url: sender.url ?? sender.tab?.url ?? null,
    origin: sender.origin ?? null,
    frameId: sender.frameId ?? null,
  };
}

function createChromeStorageArea(): StorageArea {
  return {
    get(keys) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.get(keys, (items) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(items as Record<string, unknown>);
        });
      });
    },
    set(items) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.set(items, () => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
    remove(keys) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.remove(keys, () => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
  };
}

function createTabsPort(): TabsPort {
  return {
    queryActiveTab() {
      return new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          const first = tabs[0];
          resolve(first ? mapTab(first) : null);
        });
      });
    },
    getTab(tabId) {
      return new Promise((resolve, reject) => {
        chrome.tabs.get(tabId, (tab) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(mapTab(tab));
        });
      });
    },
    queryAllTabs() {
      return new Promise((resolve, reject) => {
        chrome.tabs.query({}, (tabs) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          const mapped: ActiveTab[] = [];
          for (const tab of tabs) {
            const item = mapTab(tab);
            if (item) {
              mapped.push(item);
            }
          }
          resolve(mapped);
        });
      });
    },
    sendMessageToTab(tabId, message) {
      return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, message, (response: unknown) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(response);
        });
      });
    },
    onActivated(listener) {
      const chromeListener = (activeInfo: chrome.tabs.OnActivatedInfo): void => {
        listener(activeInfo.tabId);
      };
      chrome.tabs.onActivated.addListener(chromeListener);
      return () => chrome.tabs.onActivated.removeListener(chromeListener);
    },
    onUpdated(listener) {
      const chromeListener = (
        tabId: number,
        changeInfo: chrome.tabs.OnUpdatedInfo,
      ): void => {
        listener(tabId, { url: changeInfo.url, status: changeInfo.status });
      };
      chrome.tabs.onUpdated.addListener(chromeListener);
      return () => chrome.tabs.onUpdated.removeListener(chromeListener);
    },
  };
}

function createActionPort(): ActionPort {
  const setBadgeText = (tabId: number, text: string): Promise<void> => {
    if (!chrome.action?.setBadgeText) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      chrome.action.setBadgeText({ tabId, text }, () => {
        const error = readRuntimeError();
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  };

  const setBadgeColor = (tabId: number, color: string): Promise<void> => {
    if (!chrome.action?.setBadgeBackgroundColor) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      chrome.action.setBadgeBackgroundColor({ tabId, color }, () => {
        const error = readRuntimeError();
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  };

  return {
    async setBadge(tabId, text, color) {
      await setBadgeText(tabId, text);
      await setBadgeColor(tabId, color);
    },
    async clearBadge(tabId) {
      await setBadgeText(tabId, '');
    },
  };
}

function openPage(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.tabs.create({ url: chrome.runtime.getURL(path) }, () => {
      const error = readRuntimeError();
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function createChromeDnrPort(): DnrPort {
  return {
    getDynamicRules() {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.getDynamicRules((rules) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(rules as unknown as Awaited<ReturnType<DnrPort['getDynamicRules']>>);
        });
      });
    },
    getSessionRules() {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.getSessionRules((rules) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(rules as unknown as Awaited<ReturnType<DnrPort['getSessionRules']>>);
        });
      });
    },
    updateDynamicRules(options) {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.updateDynamicRules(
          options as unknown as chrome.declarativeNetRequest.UpdateRuleOptions,
          () => {
            const error = readRuntimeError();
            if (error) {
              reject(error);
              return;
            }
            resolve();
          },
        );
      });
    },
    updateSessionRules(options) {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.updateSessionRules(
          options as unknown as chrome.declarativeNetRequest.UpdateRuleOptions,
          () => {
            const error = readRuntimeError();
            if (error) {
              reject(error);
              return;
            }
            resolve();
          },
        );
      });
    },
    getEnabledRulesets() {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.getEnabledRulesets((rulesetIds) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve([...rulesetIds]);
        });
      });
    },
    updateEnabledRulesets(options) {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.updateEnabledRulesets(
          options as unknown as chrome.declarativeNetRequest.UpdateRulesetOptions,
          () => {
            const error = readRuntimeError();
            if (error) {
              reject(error);
              return;
            }
            resolve();
          },
        );
      });
    },
    getAvailableStaticRuleCount() {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.getAvailableStaticRuleCount((count) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve(count);
        });
      });
    },
    isRegexSupported(regex) {
      return new Promise((resolve, reject) => {
        chrome.declarativeNetRequest.isRegexSupported({ regex }, (result) => {
          const error = readRuntimeError();
          if (error) {
            reject(error);
            return;
          }
          resolve({
            isSupported: result.isSupported,
            ...(result.reason === undefined ? {} : { reason: result.reason }),
          });
        });
      });
    },
    onRuleMatchedDebug(listener) {
      type DebugInfo = {
        rule: { ruleId: number; rulesetId?: string };
        request: { tabId?: number; url: string; type?: string };
      };
      const dnr = chrome.declarativeNetRequest as unknown as {
        onRuleMatchedDebug?: {
          addListener: (callback: (info: DebugInfo) => void) => void;
          removeListener: (callback: (info: DebugInfo) => void) => void;
        };
      };
      const event = dnr.onRuleMatchedDebug;
      if (!event) {
        return () => undefined;
      }
      const chromeListener = (info: DebugInfo): void => {
        listener({
          ruleId: info.rule.ruleId,
          rulesetId: info.rule.rulesetId ?? 'unknown',
          tabId: typeof info.request.tabId === 'number' ? info.request.tabId : null,
          url: info.request.url,
          ...(info.request.type ? { requestType: info.request.type } : {}),
        });
      };
      event.addListener(chromeListener);
      return () => event.removeListener(chromeListener);
    },
  };
}

function createRuntimePort(): RuntimePort {
  return {
    onMessage(handler) {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        const result = handler(message, mapSender(sender), (response) => {
          sendResponse(response);
        });
        return result === true ? true : undefined;
      });
    },
    onInstalled(handler) {
      chrome.runtime.onInstalled.addListener((details) => {
        handler({ reason: details.reason });
      });
    },
    onStartup(handler) {
      chrome.runtime.onStartup.addListener(() => {
        handler();
      });
    },
    openPage,
  };
}

function probeChromeCapabilities(buildTarget?: BrowserTarget): BrowserCapabilities {
  const manifest = chrome.runtime.getManifest();
  const dnr = chrome.declarativeNetRequest as unknown as Record<string, unknown> | undefined;
  const scope = globalThis as unknown as {
    navigator?: { userAgent?: string; brave?: unknown };
  };
  const method = (name: string): boolean => typeof dnr?.[name] === 'function';
  const event = dnr?.onRuleMatchedDebug as { addListener?: unknown } | undefined;
  const quotas: Record<string, number> = {};
  const readQuota = (
    key: string,
    target: keyof NonNullable<
      Parameters<typeof detectBrowserCapabilities>[0]['runtime']['dnrQuotas']
    >,
  ): void => {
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

  return detectBrowserCapabilities({
    manifestVersion: manifest.manifest_version ?? 0,
    userAgent: scope.navigator?.userAgent ?? '',
    buildTarget,
    braveAvailable: Boolean(scope.navigator?.brave),
    runtime: {
      storage: Boolean(chrome.storage?.local),
      tabs: Boolean(chrome.tabs),
      action: Boolean(chrome.action),
      dnr: Boolean(chrome.declarativeNetRequest),
      dnrMethods: {
        staticRulesets: method('getEnabledRulesets') && method('updateEnabledRulesets'),
        dynamicRules: method('getDynamicRules') && method('updateDynamicRules'),
        sessionRules: method('getSessionRules') && method('updateSessionRules'),
        regexRules: method('isRegexSupported'),
        redirectTransform: Boolean(chrome.declarativeNetRequest),
        debugFeedback: typeof event?.addListener === 'function',
      },
      dnrQuotas: quotas,
      permissionsRequest: typeof chrome.permissions?.request === 'function',
    },
  });
}

function createChromeAlarmsPort(): AlarmsPort | undefined {
  if (!chrome.alarms?.create || !chrome.alarms?.onAlarm) {
    return undefined;
  }
  return {
    create(name, info) {
      chrome.alarms.create(name, info);
    },
    async get(name) {
      const alarm = await chrome.alarms.get(name);
      return alarm ? { name: alarm.name } : undefined;
    },
    onAlarm(listener) {
      chrome.alarms.onAlarm.addListener((alarm) => {
        if (alarm.name) listener(alarm.name);
      });
    },
  };
}

export function createChromeAdapter(options: { target?: BrowserTarget } = {}): BrowserAdapter {
  const capabilities = probeChromeCapabilities(options.target);
  const alarms = createChromeAlarmsPort();
  return {
    extensionId: chrome.runtime.id,
    getCapabilities: () => ({ ...capabilities, networkFiltering: { ...capabilities.networkFiltering } }),
    storage: createChromeStorageArea(),
    tabs: createTabsPort(),
    action: createActionPort(),
    runtime: createRuntimePort(),
    dnr: createChromeDnrPort(),
    ...(alarms ? { alarms } : {}),
  };
}

export function createChromeClient(): ExtensionClient {
  return createBrowserClient();
}
